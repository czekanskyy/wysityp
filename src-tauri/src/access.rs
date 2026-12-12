//! Which files the page may read or write.
//!
//! A path is allowed when it sits inside the opened folder, inside the
//! drafts folder, or on the in-memory allow list. The page never adds to
//! that list. Dialog picks, drafts this module creates, and paths Rust
//! stored in recents or the session are the only entries.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use specta::Type;

use crate::error::{AppError, AppResult};
use crate::files::{self, Note, NoteFingerprint};
use crate::templates;

/// A note the page may show. `path` is the key later commands must send
/// back: a workspace-relative path, or a canonical absolute path.
#[derive(Debug, Clone, Serialize, Type)]
pub struct PlacedNote {
    pub path: String,
    pub text: String,
    pub fingerprint: NoteFingerprint,
    pub draft: bool,
}

/// One file restored on launch. A template uses `path` as its file name.
#[derive(Debug, Clone, Serialize, Type)]
pub struct SessionFile {
    pub path: String,
    pub text: String,
    pub fingerprint: NoteFingerprint,
    pub draft: bool,
    pub template: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct SessionRestore {
    pub files: Vec<SessionFile>,
    pub active: String,
}

/// Where a checked path lives, and the root Typst should compile against.
#[derive(Debug, Clone)]
pub struct ResolvedNote {
    /// Key the page keeps. Relative inside the open folder, otherwise canonical.
    pub key: String,
    /// Typst project root. The open folder, or the note's parent for a loose file.
    pub root: PathBuf,
    /// Path counted from `root`.
    pub relative: String,
    pub file: PathBuf,
    pub draft: bool,
    pub in_workspace: bool,
}

#[derive(Debug)]
pub struct AccessGate {
    workspace: Option<PathBuf>,
    drafts: PathBuf,
    allow: HashSet<String>,
}

impl AccessGate {
    pub fn new(drafts: PathBuf) -> Self {
        Self {
            workspace: None,
            drafts,
            allow: HashSet::new(),
        }
    }

    pub fn set_drafts(&mut self, drafts: PathBuf) {
        self.drafts = drafts;
    }

    /// Point the gate at a new drafts folder after a move. The old keys of
    /// the moved drafts leave the allow list, so a save sent to an old key
    /// is refused instead of making a new file in the old folder.
    pub fn moved_drafts(&mut self, drafts: PathBuf, old_keys: &[String]) {
        self.drafts = drafts;
        self.allow
            .retain(|key| !old_keys.iter().any(|old| old.eq_ignore_ascii_case(key)));
    }

    pub fn drafts_dir(&self) -> &Path {
        &self.drafts
    }

    pub fn set_workspace(&mut self, root: Option<PathBuf>) {
        self.workspace = root;
    }

    pub fn workspace(&self) -> Option<&Path> {
        self.workspace.as_deref()
    }

    pub fn allowed_keys(&self) -> &HashSet<String> {
        &self.allow
    }

    /// Remember a file the student picked, or one Rust itself stored.
    pub fn allow_file(&mut self, path: &Path) -> AppResult<String> {
        let file = canonical_file(path)?;
        if !is_typ_file(&file) {
            return Err(AppError::InvalidName(path.to_string_lossy().to_string()));
        }
        let key = files::canonical_key(&file)?;
        self.allow.insert(key.clone());
        Ok(key)
    }

    /// Trust paths Rust previously wrote. Missing files are skipped.
    pub fn seed_allowed(&mut self, paths: &[String]) {
        for path in paths {
            if path.starts_with("template:") {
                continue;
            }
            let _ = self.allow_file(Path::new(path));
        }
    }

    pub fn resolve(&self, path: &str) -> AppResult<ResolvedNote> {
        let trimmed = path.trim();
        if trimmed.is_empty() || trimmed.starts_with("template:") {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        let as_path = Path::new(trimmed);
        if as_path.is_absolute() {
            return self.resolve_absolute(as_path);
        }
        let Some(root) = self.workspace.as_ref() else {
            return Err(AppError::NoWorkspace);
        };
        let file = files::resolve_inside_root(root, trimmed)?;
        let relative = files::display_relative(trimmed);
        Ok(ResolvedNote {
            key: relative.clone(),
            root: files::canonical_root(root)?,
            relative,
            file,
            draft: false,
            in_workspace: true,
        })
    }

    /// Resolve a note, workspace subfolder, or the opened workspace root (`""`)
    /// for Reveal in Explorer (spec 0019, AC-4). Refuses symlinks, traversal,
    /// non-`.typ` files, and anything outside the gate.
    pub fn resolve_entry(&self, path: &str) -> AppResult<PathBuf> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            let Some(root) = self.workspace.as_ref() else {
                return Err(AppError::NoWorkspace);
            };
            let meta = std::fs::symlink_metadata(root).map_err(|err| AppError::io(root, err))?;
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(AppError::NotAllowed(root.to_string_lossy().to_string()));
            }
            return files::canonical_root(root);
        }
        if trimmed.starts_with("template:") {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        if Path::new(trimmed).is_absolute() {
            // Look at the path as sent, before anything follows a link.
            refuse_link(Path::new(trimmed), path)?;
            let resolved = self.resolve(trimmed)?;
            let meta = std::fs::symlink_metadata(&resolved.file)
                .map_err(|err| AppError::io(&resolved.file, err))?;
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err(AppError::NotAllowed(resolved.key));
            }
            return files::canonical_root(&resolved.file);
        }
        let Some(root) = self.workspace.as_ref() else {
            return Err(AppError::NoWorkspace);
        };
        // `resolve_inside_root` returns the canonical path, which has already
        // followed a link, so the link itself is checked on the joined path.
        refuse_link(&root.join(trimmed), path)?;
        let target = files::resolve_inside_root(root, trimmed)?;
        let meta = std::fs::symlink_metadata(&target).map_err(|err| AppError::io(&target, err))?;
        if meta.file_type().is_symlink() {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        if !meta.is_dir() && !is_typ_file(&target) {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        let canon_root = files::canonical_root(root)?;
        let canon_target = files::canonical_root(&target)?;
        if !canon_target.starts_with(&canon_root) {
            return Err(AppError::OutsideRoot(path.to_string()));
        }
        Ok(canon_target)
    }

    /// Resolve a note or workspace subfolder for metadata (`metadata.json`,
    /// spec 0021 AC-2). Refuses `""`, `.`, templates, non-existent paths,
    /// symlinks, loose folders, and anything outside the gate. Returns the
    /// canonical path and `is_dir` derived strictly from disk metadata.
    pub fn resolve_metadata_item(&self, path: &str) -> AppResult<(PathBuf, bool)> {
        let trimmed = path.trim();
        if trimmed.is_empty() || trimmed == "." || trimmed.starts_with("template:") {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        let canon = self.resolve_entry(trimmed)?;
        let meta = std::fs::symlink_metadata(&canon).map_err(|err| AppError::io(&canon, err))?;
        if meta.file_type().is_symlink() {
            return Err(AppError::NotAllowed(path.to_string()));
        }
        if meta.is_dir() {
            let Some(root) = self.workspace.as_ref() else {
                return Err(AppError::NotAllowed(path.to_string()));
            };
            let canon_root = files::canonical_root(root)?;
            if canon == canon_root || !canon.starts_with(&canon_root) {
                return Err(AppError::NotAllowed(path.to_string()));
            }
            return Ok((canon, true));
        }
        if meta.is_file() && is_typ_file(&canon) {
            return Ok((canon, false));
        }
        Err(AppError::NotAllowed(path.to_string()))
    }
}

/// Refuse a path that is itself a symbolic link or a junction. A path that
/// does not exist yet is left to the caller, which refuses it anyway.
fn refuse_link(candidate: &Path, sent: &str) -> AppResult<()> {
    match std::fs::symlink_metadata(candidate) {
        Ok(meta) if meta.file_type().is_symlink() => Err(AppError::NotAllowed(sent.to_string())),
        _ => Ok(()),
    }
}

impl AccessGate {
    fn resolve_absolute(&self, path: &Path) -> AppResult<ResolvedNote> {
        let file = canonical_file(path)?;
        if !is_typ_file(&file) && file.exists() && !file.is_file() {
            return Err(AppError::InvalidName(path.to_string_lossy().to_string()));
        }
        if file
            .extension()
            .is_none_or(|ext| !ext.eq_ignore_ascii_case("typ"))
        {
            return Err(AppError::InvalidName(file.to_string_lossy().to_string()));
        }
        let name = file
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        if files::is_reserved_device_name(&name) {
            return Err(AppError::InvalidName(name));
        }
        let key = files::canonical_key(&file)?;
        if let Some(root) = self.workspace.as_ref() {
            let root = files::canonical_root(root)?;
            if file.starts_with(&root) {
                let relative = file
                    .strip_prefix(&root)
                    .map_err(|_| AppError::OutsideRoot(key.clone()))?
                    .to_string_lossy()
                    .replace('\\', "/");
                return Ok(ResolvedNote {
                    key: relative.clone(),
                    root,
                    relative,
                    file,
                    draft: false,
                    in_workspace: true,
                });
            }
        }
        let drafts = files::canonical_root(&self.drafts).unwrap_or_else(|_| self.drafts.clone());
        // Only a `.typ` directly in the drafts folder is a draft. A file in a
        // subfolder is not, so a wide drafts folder never opens a whole tree.
        let draft = file.parent() == Some(drafts.as_path());
        if !draft && !self.allow.contains(&key) {
            return Err(AppError::NotAllowed(key));
        }
        let root = file
            .parent()
            .map(Path::to_path_buf)
            .filter(|parent| !parent.as_os_str().is_empty())
            .ok_or_else(|| AppError::NotAllowed(key.clone()))?;
        Ok(ResolvedNote {
            key,
            root,
            relative: name,
            file,
            draft,
            in_workspace: false,
        })
    }
}

pub fn placed_from_resolved(resolved: &ResolvedNote) -> AppResult<PlacedNote> {
    let note = files::read_note(&resolved.root, &resolved.relative)?;
    Ok(PlacedNote {
        path: resolved.key.clone(),
        text: note.text,
        fingerprint: note.fingerprint,
        draft: resolved.draft,
    })
}

pub fn note_from_placed(placed: &PlacedNote) -> Note {
    Note {
        path: placed.path.clone(),
        text: placed.text.clone(),
        fingerprint: placed.fingerprint.clone(),
    }
}

/// Duplicate a resolved `.typ` note beside the original with a safe numbered
/// sibling name (`{stem}-kopia.typ` / `{stem}-kopia-2.typ` for Polish,
/// `{stem}-copy.typ` / `{stem}-copy-2.typ` for English), keeping exact UTF-8
/// bytes and line endings intact (spec 0019, AC-1 to AC-3).
pub fn duplicate_note_file(resolved: &ResolvedNote, locale: &str) -> AppResult<(PathBuf, Note)> {
    let is_typ = resolved
        .file
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("typ"));
    if !is_typ {
        return Err(AppError::NotAllowed(resolved.key.clone()));
    }
    let meta = std::fs::symlink_metadata(&resolved.file)
        .map_err(|err| AppError::io(&resolved.file, err))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(AppError::NotAllowed(resolved.key.clone()));
    }
    let parent = resolved
        .file
        .parent()
        .ok_or_else(|| AppError::NotAllowed(resolved.key.clone()))?;
    let stem = resolved
        .file
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::InvalidName(resolved.key.clone()))?;
    let suffix = if locale.eq_ignore_ascii_case("en") {
        "copy"
    } else {
        "kopia"
    };
    let bytes = std::fs::read(&resolved.file).map_err(|err| AppError::io(&resolved.file, err))?;
    let text = String::from_utf8(bytes.clone())
        .map_err(|_| AppError::Message(format!("file is not UTF-8: {}", resolved.key)))?;
    let siblings = files::entry_names(parent)?;
    let dest = create_unique_duplicate(parent, &siblings, stem, suffix, &bytes)?;
    let canon = canonical_file(&dest)?;
    let new_key = if resolved.in_workspace {
        canon
            .strip_prefix(&resolved.root)
            .map_err(|_| AppError::OutsideRoot(canon.to_string_lossy().to_string()))?
            .to_string_lossy()
            .replace('\\', "/")
    } else {
        files::canonical_key(&canon)?
    };
    Ok((
        canon,
        Note {
            path: new_key,
            text,
            fingerprint: files::fingerprint_of(&bytes),
        },
    ))
}

fn create_unique_duplicate(
    parent: &Path,
    siblings: &[String],
    stem: &str,
    suffix: &str,
    bytes: &[u8],
) -> AppResult<PathBuf> {
    use std::io::Write;

    for index in 0..100 {
        let name = if index == 0 {
            format!("{stem}-{suffix}.typ")
        } else {
            format!("{stem}-{suffix}-{}.typ", index + 1)
        };
        if files::is_reserved_device_name(&name) || files::name_is_taken(siblings, &name, true) {
            continue;
        }
        let dest = parent.join(&name);
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dest)
        {
            Ok(mut file) => {
                if let Err(err) = file.write_all(bytes).and_then(|()| file.sync_all()) {
                    let _ = std::fs::remove_file(&dest);
                    return Err(AppError::io(&dest, err));
                }
                return Ok(dest);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(AppError::io(&dest, err)),
        }
    }
    Err(AppError::NoteNamesExhausted)
}

/// Create `untitled.typ`, then `untitled-2.typ`, through `untitled-100.typ`.
pub fn create_draft_file(drafts: &Path, locale: &str) -> AppResult<PlacedNote> {
    std::fs::create_dir_all(drafts).map_err(|err| AppError::io(drafts, err))?;
    let names = files::entry_names(drafts)?;
    let file_name = next_draft_name(&names).ok_or(AppError::Message(
        "draft-names-exhausted: every draft name is taken".to_string(),
    ))?;
    let path = drafts.join(&file_name);
    let text = templates::blank_heading(locale).to_string();
    files::write_atomically(&path, text.as_bytes())?;
    let file = canonical_file(&path)?;
    let key = files::canonical_key(&file)?;
    Ok(PlacedNote {
        path: key,
        fingerprint: files::fingerprint_of(text.as_bytes()),
        text,
        draft: true,
    })
}

fn next_draft_name(names: &[String]) -> Option<String> {
    for index in 0..100 {
        let name = if index == 0 {
            "untitled.typ".to_string()
        } else {
            format!("untitled-{}.typ", index + 1)
        };
        if !files::name_is_taken(names, &name, false) {
            return Some(name);
        }
    }
    None
}

/// Move a draft to the path the student picked. Bytes are not rewritten.
pub fn move_draft_file(from: &Path, dest: &Path) -> AppResult<PathBuf> {
    let from = canonical_file(from)?;
    if !from.is_file() {
        return Err(AppError::NotAllowed(from.to_string_lossy().to_string()));
    }
    let dest = ensure_typ(dest);
    if let Some(name) = dest.file_name().and_then(|name| name.to_str())
        && (files::is_reserved_device_name(name) || name.starts_with('.'))
    {
        return Err(AppError::InvalidName(name.to_string()));
    }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|err| AppError::io(parent, err))?;
    }
    if dest.exists() {
        let meta = std::fs::symlink_metadata(&dest).map_err(|err| AppError::io(&dest, err))?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(AppError::AlreadyExists(dest.to_string_lossy().to_string()));
        }
        if canonical_file(&dest).ok().as_ref() != Some(&from) {
            std::fs::remove_file(&dest).map_err(|err| AppError::io(&dest, err))?;
        }
    }
    if canonical_file(&dest).ok().as_ref() == Some(&from) {
        return Ok(from);
    }
    let assets_move = kept_assets_move(&from, &dest);
    if let Some((assets, dest_assets)) = &assets_move
        && dest_assets.exists()
        && canonical_file(dest_assets).ok() != canonical_file(assets).ok()
    {
        return Err(AppError::AlreadyExists(
            dest_assets.to_string_lossy().to_string(),
        ));
    }
    match std::fs::rename(&from, &dest) {
        Ok(()) => {}
        Err(_) => {
            std::fs::copy(&from, &dest).map_err(|err| AppError::io(&dest, err))?;
            // The copy landed. A missing source means another save already
            // moved it; the destination still holds the note.
            match std::fs::remove_file(&from) {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(AppError::io(&from, err)),
            }
        }
    }
    if let Some((assets, dest_assets)) = assets_move
        && assets.is_dir()
    {
        move_dir(&assets, &dest_assets)?;
    }
    canonical_file(&dest)
}

/// The assets folder keeps the draft's stem, so `#image("untitled.assets/…")`
/// still resolves after Save As renames the note.
fn kept_assets_move(from_note: &Path, dest_note: &Path) -> Option<(PathBuf, PathBuf)> {
    let stem = from_note.file_stem()?.to_str()?;
    let name = format!("{stem}.assets");
    Some((
        from_note.parent()?.join(&name),
        dest_note.parent()?.join(name),
    ))
}

fn move_dir(from: &Path, dest: &Path) -> AppResult<()> {
    if canonical_file(from).ok().as_ref() == canonical_file(dest).ok().as_ref() {
        return Ok(());
    }
    match std::fs::rename(from, dest) {
        Ok(()) => Ok(()),
        Err(_) => {
            copy_dir(from, dest)?;
            std::fs::remove_dir_all(from).map_err(|err| AppError::io(from, err))
        }
    }
}

fn copy_dir(from: &Path, dest: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dest).map_err(|err| AppError::io(dest, err))?;
    for entry in std::fs::read_dir(from).map_err(|err| AppError::io(from, err))? {
        let entry = entry.map_err(|err| AppError::io(from, err))?;
        let target = dest.join(entry.file_name());
        let kind = entry
            .file_type()
            .map_err(|err| AppError::io(entry.path(), err))?;
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target).map_err(|err| AppError::io(&target, err))?;
        }
    }
    Ok(())
}

/// Delete a draft the student never wrote in. A note, a picked file, and a
/// path that was never allowed stay on disk.
pub fn discard_draft_file(gate: &AccessGate, path: &str) -> AppResult<()> {
    let resolved = gate.resolve(path)?;
    if !resolved.draft {
        return Err(AppError::NotAllowed(path.to_string()));
    }
    let meta = match std::fs::symlink_metadata(&resolved.file) {
        Ok(meta) => meta,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(err) => return Err(AppError::io(&resolved.file, err)),
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(AppError::NotAllowed(resolved.key));
    }
    match std::fs::remove_file(&resolved.file) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(AppError::io(&resolved.file, err)),
    }
}

/// One draft the sidebar lists under Szkice (spec 0011, AC-8). `path` is
/// the canonical absolute key the gate resolves against the drafts folder.
#[derive(Debug, Clone, Serialize, Type)]
pub struct DraftEntry {
    pub name: String,
    pub path: String,
}

/// The top level `.typ` files of the drafts folder, sorted by name without
/// case. A file in a subfolder is an ordinary file, not a draft. A missing
/// or unreadable folder lists nothing.
pub fn list_drafts_in(drafts: &Path) -> Vec<DraftEntry> {
    let mut entries: Vec<DraftEntry> = list_draft_files(drafts)
        .into_iter()
        .filter_map(|file| {
            let path = files::canonical_key(&file).ok()?;
            let name = file.file_name()?.to_string_lossy().to_string();
            Some(DraftEntry { name, path })
        })
        .collect();
    entries.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
    });
    entries
}

pub fn list_draft_files(drafts: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(drafts) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if is_typ_file(&path) {
            files.push(path);
        }
    }
    files.sort();
    files
}

fn ensure_typ(path: &Path) -> PathBuf {
    match path.extension().and_then(|ext| ext.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("typ") => path.to_path_buf(),
        _ => {
            let mut name = path
                .file_name()
                .map(|name| name.to_os_string())
                .unwrap_or_default();
            name.push(".typ");
            path.with_file_name(name)
        }
    }
}

fn is_typ_file(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("typ"))
}

fn canonical_file(path: &Path) -> AppResult<PathBuf> {
    if path.exists() {
        return files::canonical_root(path);
    }
    let name = path
        .file_name()
        .ok_or_else(|| AppError::InvalidName(path.to_string_lossy().to_string()))?;
    let parent = path
        .parent()
        .filter(|parent| parent.exists())
        .ok_or_else(|| AppError::NotAllowed(path.to_string_lossy().to_string()))?;
    Ok(files::canonical_root(parent)?.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    // covers: spec 0011 AC-8, Szkice lists top level .typ files only
    #[test]
    fn lists_only_top_level_typ_drafts() {
        let drafts = tempfile::tempdir().unwrap();
        write_typ(drafts.path(), "zeta.typ", "= z\n");
        write_typ(drafts.path(), "Alfa.typ", "= a\n");
        write_typ(drafts.path(), "beta.TYP", "= b\n");
        write_typ(drafts.path(), "notes.txt", "plain\n");
        write_typ(&drafts.path().join("sub"), "nested.typ", "= n\n");
        std::fs::create_dir_all(drafts.path().join("folder.typ")).unwrap();

        let listed = list_drafts_in(drafts.path());
        let names: Vec<&str> = listed.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, ["Alfa.typ", "beta.TYP", "zeta.typ"]);
        for entry in &listed {
            assert!(Path::new(&entry.path).is_absolute(), "{}", entry.path);
            assert!(!entry.path.contains('\\'), "{}", entry.path);
        }
    }

    // covers: spec 0011 AC-8, a listed draft path opens through the gate as a draft
    #[test]
    fn a_listed_draft_resolves_as_a_draft() {
        let drafts = tempfile::tempdir().unwrap();
        write_typ(drafts.path(), "szkic.typ", "= s\n");
        let gate = AccessGate::new(drafts.path().to_path_buf());
        let listed = list_drafts_in(gate.drafts_dir());
        assert_eq!(listed.len(), 1);
        let resolved = gate.resolve(&listed[0].path).unwrap();
        assert!(resolved.draft);
        assert!(!resolved.in_workspace);
    }

    // covers: spec 0011 AC-8, an empty or missing drafts folder lists nothing
    #[test]
    fn an_empty_or_missing_drafts_folder_lists_nothing() {
        let drafts = tempfile::tempdir().unwrap();
        assert!(list_drafts_in(drafts.path()).is_empty());
        assert!(list_drafts_in(&drafts.path().join("missing")).is_empty());
    }

    fn write_typ(dir: &Path, name: &str, text: &str) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, text).unwrap();
        path
    }

    #[test]
    fn refuses_a_path_that_was_never_picked() {
        let drafts = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let secret = write_typ(outside.path(), "secret.typ", "= no\n");
        let gate = AccessGate::new(drafts.path().to_path_buf());
        let err = gate
            .resolve(&secret.to_string_lossy())
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("not open for editing"),
            "refused path should say it is not open: {err}"
        );
        assert!(gate.resolve("../secret.typ").is_err());
    }

    #[test]
    fn allows_a_picked_file_a_draft_and_a_save_as_move() {
        let drafts = tempfile::tempdir().unwrap();
        let picked_dir = tempfile::tempdir().unwrap();
        let dest_dir = tempfile::tempdir().unwrap();
        let mut gate = AccessGate::new(drafts.path().to_path_buf());

        let placed = create_draft_file(drafts.path(), "en").unwrap();
        assert!(placed.draft);
        assert!(placed.text.starts_with("= Title"));
        let resolved = gate.resolve(&placed.path).unwrap();
        assert!(resolved.draft);
        assert_eq!(resolved.relative, "untitled.typ");
        assert_eq!(
            files::canonical_key(&resolved.root).unwrap(),
            files::canonical_key(drafts.path()).unwrap()
        );

        let picked = write_typ(picked_dir.path(), "lecture.typ", "= lecture\n");
        assert!(gate.resolve(&picked.to_string_lossy()).is_err());
        gate.allow_file(&picked).unwrap();
        let loose = gate.resolve(&picked.to_string_lossy()).unwrap();
        assert!(!loose.draft);
        assert!(!loose.in_workspace);
        assert_eq!(loose.relative, "lecture.typ");
        assert_eq!(
            files::canonical_key(&loose.root).unwrap(),
            files::canonical_key(picked_dir.path()).unwrap()
        );

        let dest = dest_dir.path().join("saved.typ");
        let moved = move_draft_file(&resolved.file, &dest).unwrap();
        assert!(!resolved.file.exists());
        assert_eq!(std::fs::read_to_string(&moved).unwrap(), "= Title\n");
        gate.allow_file(&moved).unwrap();
        let saved = gate.resolve(&moved.to_string_lossy()).unwrap();
        assert!(!saved.draft);
        assert_eq!(std::fs::read_to_string(&saved.file).unwrap(), "= Title\n");

        let never = write_typ(dest_dir.path(), "other.typ", "= no\n");
        assert!(gate.resolve(&never.to_string_lossy()).is_err());
    }

    #[test]
    fn a_draft_picture_moves_with_save_as_and_keeps_its_folder_name() {
        let drafts = tempfile::tempdir().unwrap();
        let dest_dir = tempfile::tempdir().unwrap();
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        let placed = create_draft_file(drafts.path(), "pl").unwrap();
        let resolved = gate.resolve(&placed.path).unwrap();
        let saved = files::save_note_image(
            &resolved.root,
            &resolved.relative,
            "slide.png",
            b"png-bytes",
        )
        .unwrap();
        assert_eq!(saved, "untitled.assets/slide.png");
        let dest = dest_dir.path().join("lecture.typ");
        let moved = move_draft_file(&resolved.file, &dest).unwrap();
        assert!(!drafts.path().join("untitled.assets").exists());
        assert_eq!(
            std::fs::read(dest_dir.path().join("untitled.assets").join("slide.png")).unwrap(),
            b"png-bytes"
        );
        gate.allow_file(&moved).unwrap();
        let saved_note = gate.resolve(&moved.to_string_lossy()).unwrap();
        let (bytes, mime) = files::read_note_image(
            &saved_note.root,
            &saved_note.relative,
            "untitled.assets/slide.png",
        )
        .unwrap();
        assert_eq!(bytes, b"png-bytes");
        assert_eq!(mime, "image/png");
    }

    #[test]
    fn an_open_folder_accepts_relative_paths_and_adopts_its_own_files() {
        let drafts = tempfile::tempdir().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let note = write_typ(folder.path(), "note.typ", "= note\n");
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(folder.path().to_path_buf()));

        let relative = gate.resolve("note.typ").unwrap();
        assert!(relative.in_workspace);
        assert_eq!(relative.key, "note.typ");
        assert!(!relative.draft);

        let absolute = gate.resolve(&note.to_string_lossy()).unwrap();
        assert!(absolute.in_workspace);
        assert_eq!(absolute.key, "note.typ");
        assert_eq!(absolute.relative, "note.typ");
    }

    #[test]
    fn a_second_draft_uses_the_next_name_and_a_full_folder_writes_nothing() {
        let drafts = tempfile::tempdir().unwrap();
        create_draft_file(drafts.path(), "pl").unwrap();
        let second = create_draft_file(drafts.path(), "pl").unwrap();
        assert!(second.path.ends_with("untitled-2.typ"));
        assert!(second.text.starts_with("= Tytuł"));
        for index in 3..=100 {
            std::fs::write(drafts.path().join(format!("untitled-{index}.typ")), "x").unwrap();
        }
        assert!(create_draft_file(drafts.path(), "en").is_err());
        assert!(drafts.path().join("untitled.typ").is_file());
    }

    // covers: spec 0010 AC-33, only a direct child of the drafts folder is a draft
    #[test]
    fn a_note_in_a_subfolder_of_the_drafts_folder_is_not_a_draft() {
        let drafts = tempfile::tempdir().unwrap();
        let gate = AccessGate::new(files::canonical_root(drafts.path()).unwrap());
        let top = write_typ(drafts.path(), "untitled.typ", "= top\n");
        let nested = write_typ(&drafts.path().join("lectures"), "week1.typ", "= keep\n");
        let in_assets = write_typ(
            &drafts.path().join("untitled.assets"),
            "inner.typ",
            "= keep\n",
        );
        assert!(gate.resolve(&top.to_string_lossy()).unwrap().draft);
        for path in [&nested, &in_assets] {
            let err = gate.resolve(&path.to_string_lossy()).unwrap_err();
            assert!(matches!(err, AppError::NotAllowed(_)), "{err}");
            assert!(discard_draft_file(&gate, &path.to_string_lossy()).is_err());
            assert!(path.is_file());
        }
    }

    // covers: spec 0010 AC-33, a moved draft's old key leaves the allow list
    #[test]
    fn old_draft_keys_are_refused_after_the_drafts_folder_moves() {
        let old = tempfile::tempdir().unwrap();
        let new = tempfile::tempdir().unwrap();
        let picked = tempfile::tempdir().unwrap();
        let mut gate = AccessGate::new(files::canonical_root(old.path()).unwrap());
        let draft = write_typ(old.path(), "untitled.typ", "= x\n");
        let loose = write_typ(picked.path(), "lecture.typ", "= keep\n");
        // Restore puts every draft on the allow list, as a picked file is.
        let old_key = gate.allow_file(&draft).unwrap();
        let loose_key = gate.allow_file(&loose).unwrap();
        std::fs::rename(&draft, new.path().join("untitled.typ")).unwrap();
        gate.moved_drafts(
            files::canonical_root(new.path()).unwrap(),
            std::slice::from_ref(&old_key),
        );
        assert!(gate.resolve(&old_key).is_err());
        assert!(!draft.exists(), "nothing is made in the old folder");
        // A file that later shows up at the old path is not writable either.
        std::fs::write(&draft, "= someone else\n").unwrap();
        let err = gate.resolve(&old_key).unwrap_err();
        assert!(matches!(err, AppError::NotAllowed(_)), "{err}");
        assert!(gate.resolve(&loose_key).is_ok(), "other picks stay");
    }

    #[test]
    fn discard_removes_a_created_draft_and_refuses_other_files() {
        let drafts = tempfile::tempdir().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        let placed = create_draft_file(drafts.path(), "en").unwrap();
        discard_draft_file(&gate, &placed.path).unwrap();
        assert!(!Path::new(&placed.path).exists());

        let note = write_typ(folder.path(), "note.typ", "= note\n");
        gate.set_workspace(Some(folder.path().to_path_buf()));
        let refused = discard_draft_file(&gate, "note.typ")
            .unwrap_err()
            .to_string();
        assert!(
            refused.contains("not open for editing"),
            "a workspace note stays: {refused}"
        );
        assert!(note.is_file());

        let secret = write_typ(outside.path(), "secret.typ", "= no\n");
        let never = discard_draft_file(&gate, &secret.to_string_lossy())
            .unwrap_err()
            .to_string();
        assert!(
            never.contains("not open for editing"),
            "a path that was never picked stays: {never}"
        );
        assert!(secret.is_file());
    }

    // covers: spec 0019 AC-1, AC-2, AC-3, duplicate_note_file numbers safely and preserves exact CRLF bytes
    #[test]
    fn duplicate_note_file_uses_locale_numbered_names_and_keeps_crlf_bytes() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let sub = ws.path().join("Analiza");
        let original = write_typ(&sub, "wyklad.typ", "= Wykład 1\r\nTreść\r\n");

        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(ws.path().to_path_buf()));
        let resolved = gate.resolve("Analiza/wyklad.typ").unwrap();

        let (copy1_path, copy1) = duplicate_note_file(&resolved, "pl").unwrap();
        assert_eq!(copy1.path, "Analiza/wyklad-kopia.typ");
        assert_eq!(
            std::fs::read(&copy1_path).unwrap(),
            b"= Wyk\xc5\x82ad 1\r\nTre\xc5\x9b\xc4\x87\r\n"
        );

        // Second duplicate increments to -kopia-2 without overwriting first.
        let (_, copy2) = duplicate_note_file(&resolved, "pl").unwrap();
        assert_eq!(copy2.path, "Analiza/wyklad-kopia-2.typ");

        // English locale uses -copy suffix.
        let (_, copy_en) = duplicate_note_file(&resolved, "en").unwrap();
        assert_eq!(copy_en.path, "Analiza/wyklad-copy.typ");

        // Original is untouched.
        assert_eq!(
            std::fs::read(&original).unwrap(),
            b"= Wyk\xc5\x82ad 1\r\nTre\xc5\x9b\xc4\x87\r\n"
        );

        // Skips case-insensitive clash and leftover .assets folder.
        write_typ(&sub, "WYKLAD-KOPIA-3.typ", "= Existing\n");
        std::fs::create_dir_all(sub.join("wyklad-kopia-4.assets")).unwrap();
        let (_, copy5) = duplicate_note_file(&resolved, "pl").unwrap();
        assert_eq!(copy5.path, "Analiza/wyklad-kopia-5.typ");

        // Refuses non-.typ files inside the workspace (spec 0019 AC-1).
        write_typ(&sub, "readme.txt", "plain text");
        let resolved_txt = gate.resolve("Analiza/readme.txt").unwrap();
        assert!(matches!(
            duplicate_note_file(&resolved_txt, "pl"),
            Err(AppError::NotAllowed(_))
        ));
    }

    // covers: spec 0019 AC-4, resolve_entry validates workspace root, subfolders, notes, drafts, and rejects traversal/outside
    #[test]
    fn resolve_entry_allows_workspace_entries_and_refuses_outside_or_non_typ() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let note = write_typ(&ws.path().join("Analiza"), "wyklad.typ", "= W\n");
        let txt = write_typ(ws.path(), "secret.txt", "plain");
        let outside_note = write_typ(outside.path(), "other.typ", "= O\n");

        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        assert!(matches!(gate.resolve_entry(""), Err(AppError::NoWorkspace)));

        gate.set_workspace(Some(ws.path().to_path_buf()));
        let root_resolved = gate.resolve_entry("").unwrap();
        assert_eq!(root_resolved, files::canonical_root(ws.path()).unwrap());

        let folder_resolved = gate.resolve_entry("Analiza").unwrap();
        assert_eq!(
            folder_resolved,
            files::canonical_root(&ws.path().join("Analiza")).unwrap()
        );

        let note_resolved = gate.resolve_entry("Analiza/wyklad.typ").unwrap();
        assert_eq!(note_resolved, files::canonical_root(&note).unwrap());

        // Refuses traversal, non-.typ files, missing paths, and unallowed outside files/dirs.
        assert!(gate.resolve_entry("../outside").is_err());
        assert!(gate.resolve_entry("secret.txt").is_err());
        assert!(txt.is_file());
        assert!(gate.resolve_entry("missing.typ").is_err());
        assert!(gate.resolve_entry(&outside_note.to_string_lossy()).is_err());
        assert!(
            gate.resolve_entry(&outside.path().to_string_lossy())
                .is_err()
        );

        // Allowed loose file resolves cleanly.
        gate.allow_file(&outside_note).unwrap();
        assert_eq!(
            gate.resolve_entry(&outside_note.to_string_lossy()).unwrap(),
            files::canonical_root(&outside_note).unwrap()
        );
    }

    // covers: spec 0021 AC-2, kind comes from disk, not from the name the page sends
    #[test]
    fn resolve_metadata_item_derives_kind_from_disk() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let note = write_typ(&ws.path().join("Analiza"), "a.typ", "= A\n");
        std::fs::create_dir_all(ws.path().join("Kurs.typ")).unwrap();
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(ws.path().to_path_buf()));

        let (folder, is_dir) = gate.resolve_metadata_item("Analiza").unwrap();
        assert!(is_dir);
        assert_eq!(
            folder,
            files::canonical_root(&ws.path().join("Analiza")).unwrap()
        );

        let (file, is_dir) = gate.resolve_metadata_item(" Analiza/a.typ ").unwrap();
        assert!(!is_dir);
        assert_eq!(file, files::canonical_root(&note).unwrap());

        // A folder whose name ends in `.typ` is still a folder.
        let (_, is_dir) = gate.resolve_metadata_item("Kurs.typ").unwrap();
        assert!(is_dir);
    }

    // covers: spec 0021 AC-2, AC-3, root, dot, templates, traversal, non notes, and missing paths are refused
    #[test]
    fn resolve_metadata_item_refuses_root_templates_and_non_notes() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        write_typ(&ws.path().join("Analiza"), "a.typ", "= A\n");
        std::fs::write(ws.path().join("notes.txt"), "plain").unwrap();
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(ws.path().to_path_buf()));

        for refused in [
            "",
            "   ",
            ".",
            "./",
            "Analiza/..",
            "../escape.typ",
            "template:lecture.typ",
            "notes.txt",
            "Analiza/missing.typ",
        ] {
            assert!(
                gate.resolve_metadata_item(refused).is_err(),
                "{refused:?} should be refused"
            );
        }
        let ws_abs = files::canonical_key(ws.path()).unwrap();
        assert!(
            gate.resolve_metadata_item(&ws_abs).is_err(),
            "absolute workspace root"
        );
    }

    // covers: spec 0021 AC-3, top level drafts and allowed loose files resolve; their folders never do
    #[test]
    fn resolve_metadata_item_allows_drafts_and_loose_files_but_not_loose_folders() {
        let drafts = tempfile::tempdir().unwrap();
        let loose_dir = tempfile::tempdir().unwrap();
        let draft = write_typ(drafts.path(), "szkic.typ", "= D\n");
        let nested = write_typ(&drafts.path().join("sub"), "n.typ", "= N\n");
        let loose = write_typ(loose_dir.path(), "luzny.typ", "= L\n");
        let mut gate = AccessGate::new(drafts.path().to_path_buf());

        let draft_key = files::canonical_key(&draft).unwrap();
        let (_, is_dir) = gate.resolve_metadata_item(&draft_key).unwrap();
        assert!(!is_dir);

        let nested_key = files::canonical_key(&nested).unwrap();
        let loose_key = files::canonical_key(&loose).unwrap();
        assert!(
            gate.resolve_metadata_item(&nested_key).is_err(),
            "nested draft is not a draft"
        );
        assert!(
            gate.resolve_metadata_item(&loose_key).is_err(),
            "never picked"
        );

        gate.allow_file(&loose).unwrap();
        assert!(gate.resolve_metadata_item(&loose_key).is_ok());

        for folder in [loose_dir.path(), drafts.path(), &drafts.path().join("sub")] {
            let key = files::canonical_key(folder).unwrap();
            assert!(
                gate.resolve_metadata_item(&key).is_err(),
                "loose folder {key}"
            );
        }
    }

    // covers: spec 0021 AC-2, a symlinked note inside the workspace is refused
    #[test]
    fn resolve_metadata_item_refuses_a_symlinked_note() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let target = write_typ(ws.path(), "real.typ", "= R\n");
        let link = ws.path().join("link.typ");
        #[cfg(windows)]
        let linked = std::os::windows::fs::symlink_file(&target, &link).is_ok();
        #[cfg(unix)]
        let linked = std::os::unix::fs::symlink(&target, &link).is_ok();
        if !linked {
            // Creating symlinks needs Developer Mode or admin rights on Windows.
            return;
        }
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(ws.path().to_path_buf()));
        assert!(gate.resolve_metadata_item("link.typ").is_err());
        assert!(gate.resolve_metadata_item("real.typ").is_ok());
    }

    // covers: AC-2, review finding: a link inside the folder is refused, not followed
    #[cfg(windows)]
    #[test]
    fn resolve_metadata_item_refuses_a_junction_to_a_folder_inside_the_workspace() {
        let drafts = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let real = ws.path().join("Analiza");
        std::fs::create_dir(&real).unwrap();
        write_typ(&real, "wyklad.typ", "= W\n");
        let link = ws.path().join("Skrot");
        // A junction needs no Developer Mode or admin rights, so this runs
        // on every Windows machine.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&real)
            .output()
            .unwrap();
        assert!(made.status.success(), "mklink /J failed: {made:?}");
        let mut gate = AccessGate::new(drafts.path().to_path_buf());
        gate.set_workspace(Some(ws.path().to_path_buf()));
        assert!(gate.resolve_metadata_item("Skrot").is_err());
        assert!(gate.resolve_metadata_item(&link.to_string_lossy()).is_err());
        assert!(gate.resolve_metadata_item("Analiza").is_ok());
    }
}
