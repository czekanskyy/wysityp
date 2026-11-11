//! Where drafts live, and moving them to a folder the student picked.
//!
//! A change of the drafts folder moves every draft (`*.typ` directly in the
//! folder) and its `{stem}.assets` folder, or nothing. Names are checked
//! before anything moves. A move never overwrites a file. If one item fails,
//! every item already moved goes back, and the settings key is not written.
//! Bytes are never rewritten: a rename keeps the file as it is, and the copy
//! fallback (another drive) copies bytes exactly.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use specta::Type;

use crate::access;
use crate::error::{AppError, AppResult};
use crate::files;
use crate::settings::{self, Settings};

/// One open draft key that changed. The page retargets tabs from `from` to `to`.
#[derive(Debug, Clone, Serialize, Type)]
pub struct MovedDraft {
    pub from: String,
    pub to: String,
}

/// The saved settings after a drafts folder change, and the draft keys that moved.
#[derive(Debug, Clone, Serialize, Type)]
pub struct DraftsMove {
    pub settings: Settings,
    pub moved: Vec<MovedDraft>,
}

/// One thing to move: a draft file, or a draft's assets folder.
#[derive(Debug, Clone, PartialEq)]
pub struct MoveItem {
    pub from: PathBuf,
    pub to: PathBuf,
    /// True for the `.typ` file, false for its assets folder.
    pub note: bool,
}

/// A finished change: the folder now in use and the note files that moved.
#[derive(Debug)]
pub struct Changed {
    pub folder: PathBuf,
    /// Old and new canonical keys of each moved draft file.
    pub moved: Vec<(String, String)>,
    pub settings: Settings,
}

/// The folder drafts use this session. A stored `drafts_dir` that is an
/// absolute path to an existing folder wins. Anything else (missing, not
/// absolute, gone, a file, a drive root or the home folder, unreadable
/// settings) uses `{data_dir}/drafts`. The stored key is never changed here.
pub fn drafts_dir_at_start(settings_path: &Path, data_dir: &Path) -> PathBuf {
    drafts_dir_at_start_in(settings_path, data_dir, home_folder().as_deref())
}

fn drafts_dir_at_start_in(settings_path: &Path, data_dir: &Path, home: Option<&Path>) -> PathBuf {
    let stored = settings::load_settings(settings_path)
        .map(|loaded| loaded.drafts_dir)
        .unwrap_or_default();
    if !stored.is_empty() {
        let folder = Path::new(&stored);
        if folder.is_absolute()
            && folder.is_dir()
            && let Ok(canonical) = files::canonical_root(folder)
            && !too_wide(&canonical, home)
        {
            return canonical;
        }
    }
    let fallback = data_dir.join("drafts");
    let _ = std::fs::create_dir_all(&fallback);
    files::canonical_root(&fallback).unwrap_or(fallback)
}

/// The picked folder, canonical, when it may hold drafts. It must be an
/// existing folder, must not be a drive root or the home folder itself,
/// must not sit inside the current drafts folder or hold it, must not be
/// the open folder or sit inside it (a note there is a workspace note, not
/// a draft), and must not already hold a `.typ` file.
pub fn check_target(current: &Path, picked: &Path, workspace: Option<&Path>) -> AppResult<PathBuf> {
    check_target_in(current, picked, workspace, home_folder().as_deref())
}

/// The user's home folder, from the environment. None when it is not set.
fn home_folder() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
}

/// A canonical folder too wide to hold drafts: a drive root or the home
/// folder itself. Shared by the picker and the start-up read.
fn too_wide(target: &Path, home: Option<&Path>) -> bool {
    let is_home = home.is_some_and(|home| {
        let home = files::canonical_root(home).unwrap_or_else(|_| home.to_path_buf());
        same_path(target, &home)
    });
    target.parent().is_none() || is_home
}

fn check_target_in(
    current: &Path,
    picked: &Path,
    workspace: Option<&Path>,
    home: Option<&Path>,
) -> AppResult<PathBuf> {
    if !picked.is_dir() {
        return Err(AppError::DraftsDirRefused {
            reason: format!("not a folder: {}", picked.display()),
        });
    }
    let target = files::canonical_root(picked)?;
    if too_wide(&target, home) {
        return Err(AppError::DraftsDirTooWide {
            path: target.to_string_lossy().to_string(),
        });
    }
    let current = files::canonical_root(current).unwrap_or_else(|_| current.to_path_buf());
    if same_path(&target, &current) {
        return Ok(target);
    }
    if starts_with_path(&target, &current) {
        return Err(AppError::DraftsDirRefused {
            reason: format!("inside the drafts folder: {}", target.display()),
        });
    }
    if starts_with_path(&current, &target) {
        return Err(AppError::DraftsDirRefused {
            reason: format!("holds the drafts folder: {}", target.display()),
        });
    }
    if let Some(workspace) = workspace {
        let workspace =
            files::canonical_root(workspace).unwrap_or_else(|_| workspace.to_path_buf());
        if same_path(&target, &workspace) || starts_with_path(&target, &workspace) {
            return Err(AppError::DraftsDirRefused {
                reason: format!("inside the open folder: {}", target.display()),
            });
        }
    }
    if let Some(name) = first_typ_entry(&target)? {
        return Err(AppError::DraftsDirHasNotes { name });
    }
    Ok(target)
}

/// The name of a `.typ` file (or a link named like one) directly in `dir`.
fn first_typ_entry(dir: &Path) -> AppResult<Option<String>> {
    let mut found = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|err| AppError::io(dir, err))? {
        let entry = entry.map_err(|err| AppError::io(dir, err))?;
        let path = entry.path();
        let typ = path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("typ"));
        let real_dir = std::fs::symlink_metadata(&path)
            .map(|meta| meta.is_dir())
            .unwrap_or(false);
        if typ && !real_dir {
            found.push(entry.file_name().to_string_lossy().to_string());
        }
    }
    found.sort();
    Ok(found.into_iter().next())
}

/// The first folder link or junction at `path` or anywhere inside it.
/// A move would read such a link as a file and fail partway.
fn find_dir_link(path: &Path) -> AppResult<Option<PathBuf>> {
    let meta = std::fs::symlink_metadata(path).map_err(|err| AppError::io(path, err))?;
    if is_dir_link(path, &meta.file_type()) {
        return Ok(Some(path.to_path_buf()));
    }
    if !meta.is_dir() {
        return Ok(None);
    }
    for entry in std::fs::read_dir(path).map_err(|err| AppError::io(path, err))? {
        let entry = entry.map_err(|err| AppError::io(path, err))?;
        if let Some(link) = find_dir_link(&entry.path())? {
            return Ok(Some(link));
        }
    }
    Ok(None)
}

fn is_dir_link(path: &Path, kind: &std::fs::FileType) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        // A junction counts too: it is a directory reparse point.
        let _ = path;
        kind.is_symlink_dir()
    }
    #[cfg(not(windows))]
    {
        kind.is_symlink() && path.is_dir()
    }
}

/// Every draft and its assets folder, with the place each one goes. Refuses
/// the whole plan with `DraftNameTaken` when any name already exists in the
/// target, compared without regard to case. Nothing is touched.
pub fn plan(source: &Path, target: &Path) -> AppResult<Vec<MoveItem>> {
    let mut items = Vec::new();
    for draft in access::list_draft_files(source) {
        let Some(name) = draft.file_name() else {
            continue;
        };
        items.push(MoveItem {
            from: draft.clone(),
            to: target.join(name),
            note: true,
        });
        let Some(stem) = draft.file_stem() else {
            continue;
        };
        let mut assets_name = stem.to_os_string();
        assets_name.push(".assets");
        let assets = source.join(&assets_name);
        let Ok(meta) = std::fs::symlink_metadata(&assets) else {
            continue;
        };
        if let Some(link) = find_dir_link(&assets)? {
            return Err(AppError::DraftsLinkRefused {
                path: link.to_string_lossy().to_string(),
            });
        }
        if meta.is_dir() {
            items.push(MoveItem {
                from: assets,
                to: target.join(assets_name),
                note: false,
            });
        }
    }
    let names = files::entry_names(target)?;
    for item in &items {
        let name = item
            .to
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        if files::name_is_taken(&names, &name, false) {
            return Err(AppError::DraftNameTaken { name });
        }
    }
    Ok(items)
}

/// Move every item in order. On the first failure, move back what already
/// moved and return `DraftsMoveFailed`, or `DraftsMoveStranded` when an
/// item could not go back.
pub fn move_all<M>(items: &[MoveItem], mover: &mut M) -> AppResult<()>
where
    M: FnMut(&Path, &Path) -> AppResult<()>,
{
    for (index, item) in items.iter().enumerate() {
        if let Err(err) = mover(&item.from, &item.to) {
            undo(&items[..index], mover)?;
            return Err(AppError::DraftsMoveFailed {
                reason: err.to_string(),
            });
        }
    }
    Ok(())
}

/// Move finished items back, last first. Paths that could not go back are
/// named in `DraftsMoveStranded`, so the student can find them.
pub fn undo<M>(done: &[MoveItem], mover: &mut M) -> AppResult<()>
where
    M: FnMut(&Path, &Path) -> AppResult<()>,
{
    let mut stranded = Vec::new();
    for item in done.iter().rev() {
        if mover(&item.to, &item.from).is_err() {
            stranded.push(item.to.to_string_lossy().to_string());
        }
    }
    if stranded.is_empty() {
        Ok(())
    } else {
        Err(AppError::DraftsMoveStranded {
            paths: stranded.join("; "),
        })
    }
}

/// Change the drafts folder: check, plan, move, then write `drafts_dir`.
/// A failed write moves everything back. Picking the folder already in use
/// changes nothing and writes nothing.
pub fn change_drafts_dir<M>(
    settings_path: &Path,
    current: &Path,
    picked: &Path,
    workspace: Option<&Path>,
    mover: &mut M,
) -> AppResult<Changed>
where
    M: FnMut(&Path, &Path) -> AppResult<()>,
{
    // A broken settings file could not take the new key, so nothing moves.
    let loaded = settings::load_settings(settings_path)?;
    let target = check_target(current, picked, workspace)?;
    let source = files::canonical_root(current).unwrap_or_else(|_| current.to_path_buf());
    if same_path(&target, &source) {
        return Ok(Changed {
            folder: source,
            moved: Vec::new(),
            settings: loaded,
        });
    }
    let items = plan(&source, &target)?;
    let mut old_keys = Vec::new();
    for item in items.iter().filter(|item| item.note) {
        old_keys.push(files::canonical_key(&item.from)?);
    }
    move_all(&items, mover)?;
    let saved = match settings::set_drafts_dir(settings_path, &target) {
        Ok(saved) => saved,
        Err(err) => {
            undo(&items, mover)?;
            return Err(AppError::DraftsMoveFailed {
                reason: err.to_string(),
            });
        }
    };
    let mut moved = Vec::new();
    for (item, from) in items.iter().filter(|item| item.note).zip(old_keys) {
        let to = files::canonical_key(&item.to)
            .unwrap_or_else(|_| item.to.to_string_lossy().replace('\\', "/"));
        moved.push((from, to));
    }
    Ok(Changed {
        folder: target,
        moved,
        settings: saved,
    })
}

/// Move one file or folder. A rename keeps it in place on the same drive.
/// When the rename fails (another drive), the bytes are copied and then the
/// source is removed. Any failure leaves the source whole and the target
/// gone. An existing target is never touched.
pub fn move_entry(from: &Path, to: &Path) -> AppResult<()> {
    move_entry_with(from, to, rename_no_replace)
}

/// A rename that fails when `to` already exists, instead of replacing it.
#[cfg(windows)]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Storage::FileSystem::{MOVE_FILE_FLAGS, MoveFileExW};
    use windows::core::PCWSTR;
    let wide =
        |path: &Path| -> Vec<u16> { path.as_os_str().encode_wide().chain(Some(0)).collect() };
    let from_wide = wide(from);
    let to_wide = wide(to);
    // No MOVEFILE_REPLACE_EXISTING and no MOVEFILE_COPY_ALLOWED: an existing
    // target or another drive makes the call fail, and the copy path runs.
    // SAFETY: both buffers are NUL terminated and outlive the call.
    unsafe {
        MoveFileExW(
            PCWSTR(from_wide.as_ptr()),
            PCWSTR(to_wide.as_ptr()),
            MOVE_FILE_FLAGS(0),
        )
    }
    .map_err(|err| std::io::Error::from_raw_os_error(err.code().0 & 0xFFFF))
}

#[cfg(not(windows))]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(std::io::Error::from(std::io::ErrorKind::AlreadyExists));
    }
    std::fs::rename(from, to)
}

pub fn move_entry_with<R>(from: &Path, to: &Path, rename: R) -> AppResult<()>
where
    R: Fn(&Path, &Path) -> std::io::Result<()>,
{
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(AppError::AlreadyExists(to.to_string_lossy().to_string()));
    }
    let meta = std::fs::symlink_metadata(from).map_err(|err| AppError::io(from, err))?;
    if rename(from, to).is_ok() {
        return Ok(());
    }
    // Every path this move makes, in order. Cleanup removes only these, so
    // a file or folder that appeared from elsewhere is never deleted.
    let mut created = Vec::new();
    if let Err(err) = copy_new(from, to, meta.is_dir(), &mut created) {
        remove_created(&created);
        return Err(err);
    }
    if meta.is_dir() {
        if let Err(err) = remove_tree(from) {
            // Put back whatever the removal already took, then drop the copy.
            restore_missing(to, from).map_err(|_| AppError::DraftsMoveStranded {
                paths: to.to_string_lossy().to_string(),
            })?;
            remove_created(&created);
            return Err(err);
        }
    } else if let Err(err) = std::fs::remove_file(from) {
        remove_created(&created);
        return Err(AppError::io(from, err));
    }
    Ok(())
}

/// Remove what a move made, newest first. A folder that something else
/// wrote into is not empty, so it stays with what was put there.
fn remove_created(created: &[(PathBuf, bool)]) {
    for (path, dir) in created.iter().rev() {
        let _ = if *dir {
            std::fs::remove_dir(path)
        } else {
            std::fs::remove_file(path)
        };
    }
}

fn copy_new(
    from: &Path,
    to: &Path,
    dir: bool,
    created: &mut Vec<(PathBuf, bool)>,
) -> AppResult<()> {
    if !dir {
        return copy_file_new(from, to, created);
    }
    std::fs::create_dir(to).map_err(|err| AppError::io(to, err))?;
    created.push((to.to_path_buf(), true));
    for entry in std::fs::read_dir(from).map_err(|err| AppError::io(from, err))? {
        let entry = entry.map_err(|err| AppError::io(from, err))?;
        let kind = entry
            .file_type()
            .map_err(|err| AppError::io(entry.path(), err))?;
        copy_new(
            &entry.path(),
            &to.join(entry.file_name()),
            kind.is_dir(),
            created,
        )?;
    }
    Ok(())
}

/// Copy bytes into a file that must not exist yet, then check the length.
/// The new file is recorded in `created` as soon as it exists.
fn copy_file_new(from: &Path, to: &Path, created: &mut Vec<(PathBuf, bool)>) -> AppResult<()> {
    let mut source = std::fs::File::open(from).map_err(|err| AppError::io(from, err))?;
    let mut target = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(to)
        .map_err(|err| AppError::io(to, err))?;
    created.push((to.to_path_buf(), false));
    let copied = std::io::copy(&mut source, &mut target).map_err(|err| AppError::io(to, err))?;
    target.flush().map_err(|err| AppError::io(to, err))?;
    target.sync_all().map_err(|err| AppError::io(to, err))?;
    let expected = source
        .metadata()
        .map_err(|err| AppError::io(from, err))?
        .len();
    if copied != expected {
        return Err(AppError::Message(format!(
            "copy of {} is incomplete",
            from.display()
        )));
    }
    Ok(())
}

/// Remove a file or folder tree, files first, then folders, deepest first.
fn remove_tree(path: &Path) -> AppResult<()> {
    let meta = match std::fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(err) => return Err(AppError::io(path, err)),
    };
    if !meta.is_dir() {
        return std::fs::remove_file(path).map_err(|err| AppError::io(path, err));
    }
    for entry in std::fs::read_dir(path).map_err(|err| AppError::io(path, err))? {
        let entry = entry.map_err(|err| AppError::io(path, err))?;
        remove_tree(&entry.path())?;
    }
    std::fs::remove_dir(path).map_err(|err| AppError::io(path, err))
}

/// Copy back into `dest` every file of `copy` that `dest` no longer has.
/// Files `dest` still has are the originals and stay as they are.
fn restore_missing(copy: &Path, dest: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dest).map_err(|err| AppError::io(dest, err))?;
    for entry in std::fs::read_dir(copy).map_err(|err| AppError::io(copy, err))? {
        let entry = entry.map_err(|err| AppError::io(copy, err))?;
        let target = dest.join(entry.file_name());
        let kind = entry
            .file_type()
            .map_err(|err| AppError::io(entry.path(), err))?;
        if kind.is_dir() {
            restore_missing(&entry.path(), &target)?;
        } else if std::fs::symlink_metadata(&target).is_err() {
            copy_file_new(&entry.path(), &target, &mut Vec::new())?;
        }
    }
    Ok(())
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

/// Windows paths compare without regard to case.
fn same_path(left: &Path, right: &Path) -> bool {
    path_key(left) == path_key(right)
}

fn starts_with_path(path: &Path, base: &Path) -> bool {
    let path = path_key(path);
    let base = path_key(base);
    path.len() > base.len() && path.starts_with(&base) && path[base.len()..].starts_with('/')
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    struct Setup {
        _root: tempfile::TempDir,
        settings: PathBuf,
        source: PathBuf,
        target: PathBuf,
    }

    fn setup() -> Setup {
        let root = tempfile::tempdir().unwrap();
        let settings = root.path().join("config").join("settings.json");
        std::fs::create_dir_all(settings.parent().unwrap()).unwrap();
        std::fs::write(
            &settings,
            "{\n  \"locale\": \"pl\",\n  \"ai_model\": \"x\"\n}\n",
        )
        .unwrap();
        let source = root.path().join("drafts");
        let target = root.path().join("Szkice nowe");
        std::fs::create_dir_all(&source).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        Setup {
            settings,
            source: files::canonical_root(&source).unwrap(),
            target: files::canonical_root(&target).unwrap(),
            _root: root,
        }
    }

    /// Two drafts with CRLF and LF text, one with a picture folder.
    fn seed(source: &Path) {
        std::fs::write(
            source.join("untitled.typ"),
            b"= Wyk\xc5\x82ad\r\n\r\nTekst.\r\n",
        )
        .unwrap();
        std::fs::write(source.join("untitled-2.typ"), b"= Notatka\nlinia\n").unwrap();
        let assets = source.join("untitled.assets");
        std::fs::create_dir_all(assets.join("nested")).unwrap();
        std::fs::write(assets.join("slide.png"), b"\x89PNG\r\n\x1a\nbytes").unwrap();
        std::fs::write(assets.join("nested").join("b.bin"), [0u8, 13, 10, 255]).unwrap();
        std::fs::write(source.join("notes.txt"), "not a draft").unwrap();
    }

    fn snapshot(dir: &Path) -> Vec<(String, Vec<u8>)> {
        fn walk(base: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>) {
            for entry in std::fs::read_dir(dir).unwrap() {
                let entry = entry.unwrap();
                let path = entry.path();
                let name = path
                    .strip_prefix(base)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                if path.is_dir() {
                    out.push((format!("{name}/"), Vec::new()));
                    walk(base, &path, out);
                } else {
                    out.push((name, std::fs::read(&path).unwrap()));
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, dir, &mut out);
        out.sort();
        out
    }

    fn drafts_only(snap: &[(String, Vec<u8>)]) -> Vec<(String, Vec<u8>)> {
        snap.iter()
            .filter(|(name, _)| name != "notes.txt")
            .cloned()
            .collect()
    }

    // covers: spec 0010 AC-33, drafts and assets move with identical bytes
    #[test]
    fn a_clean_change_moves_every_draft_and_its_assets_and_saves_the_key() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        let changed =
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry).unwrap();
        assert_eq!(snapshot(&s.target), drafts_only(&before));
        assert_eq!(
            snapshot(&s.source),
            vec![("notes.txt".to_string(), b"not a draft".to_vec())],
            "only the drafts and their assets leave"
        );
        assert_eq!(changed.folder, s.target);
        assert_eq!(changed.settings.drafts_dir, s.target.to_string_lossy());
        assert_eq!(changed.moved.len(), 2);
        let source_key = files::canonical_key(&s.source).unwrap();
        let target_key = files::canonical_key(&s.target).unwrap();
        for (from, to) in &changed.moved {
            assert!(from.starts_with(&source_key), "{from}");
            assert!(to.starts_with(&target_key), "{to}");
            assert!(Path::new(to).is_file());
        }
        let text = std::fs::read_to_string(&s.settings).unwrap();
        assert!(
            text.contains("\"ai_model\": \"x\""),
            "unknown keys ride along"
        );
    }

    // covers: spec 0010 AC-34, one clashing name refuses the whole change
    #[test]
    fn a_clashing_name_refuses_the_change_and_moves_nothing() {
        let s = setup();
        seed(&s.source);
        // A folder with a draft's name. A `.typ` file is refused earlier.
        std::fs::create_dir_all(s.target.join("UNTITLED-2.TYP")).unwrap();
        let source_before = snapshot(&s.source);
        let target_before = snapshot(&s.target);
        let settings_before = std::fs::read(&s.settings).unwrap();
        let err = change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry)
            .unwrap_err();
        assert!(
            matches!(&err, AppError::DraftNameTaken { name } if name == "untitled-2.typ"),
            "{err}"
        );
        assert!(err.to_string().starts_with("draft-name-taken: "));
        assert_eq!(snapshot(&s.source), source_before);
        assert_eq!(snapshot(&s.target), target_before);
        assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
    }

    // covers: spec 0010 AC-33, a folder that already holds notes is refused
    #[test]
    fn a_folder_that_already_holds_a_typ_file_is_refused() {
        for name in ["lecture.typ", "UNTITLED-2.TYP"] {
            let s = setup();
            seed(&s.source);
            std::fs::write(s.target.join(name), "student file").unwrap();
            let source_before = snapshot(&s.source);
            let target_before = snapshot(&s.target);
            let settings_before = std::fs::read(&s.settings).unwrap();
            let err = change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry)
                .unwrap_err();
            assert!(
                matches!(&err, AppError::DraftsDirHasNotes { name: found } if found == name),
                "{err}"
            );
            assert!(err.to_string().starts_with("drafts-dir-has-notes: "));
            assert_eq!(snapshot(&s.source), source_before);
            assert_eq!(snapshot(&s.target), target_before);
            assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
        }
    }

    // covers: spec 0010 AC-33, notes in a subfolder do not block the change
    #[test]
    fn notes_in_a_subfolder_of_the_target_do_not_block_the_change() {
        let s = setup();
        seed(&s.source);
        let nested = s.target.join("week 1").join("lecture.typ");
        std::fs::create_dir_all(nested.parent().unwrap()).unwrap();
        std::fs::write(&nested, "= keep\n").unwrap();
        std::fs::write(s.target.join("readme.txt"), "x").unwrap();
        change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry).unwrap();
        assert_eq!(std::fs::read_to_string(&nested).unwrap(), "= keep\n");
        let gate = access::AccessGate::new(s.target.clone());
        let key = files::canonical_key(&nested).unwrap();
        assert!(gate.resolve(&key).is_err(), "a nested note is not a draft");
    }

    // covers: spec 0010 AC-33, a drive root or the home folder is refused
    #[test]
    fn a_drive_root_or_the_home_folder_is_refused() {
        let s = setup();
        let root = s.source.ancestors().last().unwrap().to_path_buf();
        let home = s.target.clone();
        for picked in [root, home.clone()] {
            let err = check_target_in(&s.source, &picked, None, Some(&home)).unwrap_err();
            assert!(
                err.to_string().starts_with("drafts-dir-too-wide: "),
                "{}: {err}",
                picked.display()
            );
        }
        // A folder inside the home folder is fine.
        let inside = home.join("Szkice");
        std::fs::create_dir_all(&inside).unwrap();
        assert!(check_target_in(&s.source, &inside, None, Some(&home)).is_ok());
    }

    // covers: spec 0010 AC-34, a folder link in an assets folder is refused up front
    #[cfg(windows)]
    #[test]
    fn a_junction_in_an_assets_folder_refuses_the_change_before_anything_moves() {
        let s = setup();
        seed(&s.source);
        let elsewhere = s.source.parent().unwrap().join("elsewhere");
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::write(elsewhere.join("big.bin"), "x").unwrap();
        let link = s.source.join("untitled.assets").join("linked");
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&elsewhere)
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");
        let settings_before = std::fs::read(&s.settings).unwrap();
        let err = change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry)
            .unwrap_err();
        assert!(
            err.to_string().starts_with("drafts-link-refused: "),
            "{err}"
        );
        assert!(err.to_string().contains("linked"), "{err}");
        assert!(s.source.join("untitled.typ").is_file());
        assert!(s.source.join("untitled-2.typ").is_file());
        assert!(std::fs::read_dir(&s.target).unwrap().next().is_none());
        assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
        assert!(elsewhere.join("big.bin").is_file());
        std::fs::remove_dir(&link).unwrap();
    }

    // covers: spec 0010 AC-34, the rename never replaces a file that is there
    #[test]
    fn the_rename_never_replaces_an_existing_file() {
        let s = setup();
        let from = s.source.join("a.typ");
        let to = s.target.join("a.typ");
        std::fs::write(&from, "draft").unwrap();
        std::fs::write(&to, "student").unwrap();
        assert!(rename_no_replace(&from, &to).is_err());
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "student");
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "draft");
        // With the place free it is a plain rename.
        let free = s.target.join("b.typ");
        rename_no_replace(&from, &free).unwrap();
        assert_eq!(std::fs::read_to_string(&free).unwrap(), "draft");
        assert!(!from.exists());
    }

    // covers: spec 0010 AC-34, a target that appears mid move is never removed
    #[test]
    fn a_target_that_appears_during_the_move_is_left_alone() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        // Another program writes the target between the check and the copy.
        let racing_rename = |_: &Path, to: &Path| -> std::io::Result<()> {
            if to.extension().is_some_and(|ext| ext == "assets") {
                std::fs::create_dir(to)?;
                std::fs::write(to.join("theirs.png"), "theirs")?;
            } else {
                std::fs::write(to, "theirs")?;
            }
            Err(std::io::Error::other("cross device"))
        };
        for name in ["untitled.typ", "untitled.assets"] {
            let from = s.source.join(name);
            let to = s.target.join(name);
            assert!(
                move_entry_with(&from, &to, racing_rename).is_err(),
                "{name}"
            );
        }
        assert_eq!(snapshot(&s.source), before);
        assert_eq!(
            std::fs::read_to_string(s.target.join("untitled.typ")).unwrap(),
            "theirs"
        );
        assert_eq!(
            std::fs::read_to_string(s.target.join("untitled.assets").join("theirs.png")).unwrap(),
            "theirs"
        );
    }

    // covers: spec 0010 AC-34, an assets folder name clashes too
    #[test]
    fn a_clashing_assets_folder_refuses_the_change() {
        let s = setup();
        seed(&s.source);
        std::fs::create_dir_all(s.target.join("untitled.assets")).unwrap();
        let before = snapshot(&s.source);
        let err = change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry)
            .unwrap_err();
        assert!(matches!(err, AppError::DraftNameTaken { .. }), "{err}");
        assert_eq!(snapshot(&s.source), before);
        assert!(
            std::fs::read_dir(s.target.join("untitled.assets"))
                .unwrap()
                .next()
                .is_none()
        );
    }

    // covers: spec 0010 AC-34, a failure partway moves everything back
    #[test]
    fn a_failure_partway_puts_every_moved_item_back() {
        for fail_at in 0..3 {
            let s = setup();
            seed(&s.source);
            let source_before = snapshot(&s.source);
            let settings_before = std::fs::read(&s.settings).unwrap();
            let calls = Cell::new(0);
            let mut mover = |from: &Path, to: &Path| {
                let call = calls.get();
                calls.set(call + 1);
                if call == fail_at {
                    return Err(AppError::Message("disk said no".to_string()));
                }
                move_entry(from, to)
            };
            let err =
                change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut mover).unwrap_err();
            assert!(
                err.to_string().starts_with("drafts-move-failed: "),
                "{fail_at}: {err}"
            );
            assert!(err.to_string().contains("disk said no"));
            assert_eq!(snapshot(&s.source), source_before, "fail at {fail_at}");
            assert!(snapshot(&s.target).is_empty(), "fail at {fail_at}");
            assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
        }
    }

    // covers: spec 0010 AC-34, an item that cannot go back is named
    #[test]
    fn an_item_that_cannot_go_back_is_named_and_kept() {
        let s = setup();
        seed(&s.source);
        let calls = Cell::new(0);
        let mut mover = |from: &Path, to: &Path| {
            let call = calls.get();
            calls.set(call + 1);
            // Item 0 moves, item 1 fails, and moving item 0 back fails too.
            if call == 1 || call == 2 {
                return Err(AppError::Message("locked".to_string()));
            }
            move_entry(from, to)
        };
        let err =
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut mover).unwrap_err();
        let text = err.to_string();
        assert!(text.starts_with("drafts-move-stranded: "), "{text}");
        assert!(text.contains("untitled-2.typ"), "{text}");
        assert!(s.target.join("untitled-2.typ").is_file(), "nothing is lost");
        assert_eq!(settings::load_settings(&s.settings).unwrap().drafts_dir, "");
    }

    // covers: spec 0010 AC-34, a failed key write moves everything back
    #[test]
    fn a_settings_write_failure_moves_everything_back() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        let calls = Cell::new(0);
        let settings = s.settings.clone();
        let mut mover = |from: &Path, to: &Path| {
            calls.set(calls.get() + 1);
            // After the last forward move, the settings file breaks.
            if calls.get() == 3 {
                std::fs::write(&settings, "{ broken").unwrap();
            }
            move_entry(from, to)
        };
        let err =
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut mover).unwrap_err();
        assert!(err.to_string().starts_with("drafts-move-failed: "), "{err}");
        assert_eq!(snapshot(&s.source), before);
        assert!(snapshot(&s.target).is_empty());
    }

    // covers: spec 0010 AC-33, another drive: copy then remove, bytes the same
    #[test]
    fn the_copy_fallback_keeps_bytes_and_removes_the_source() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        let no_rename = |_: &Path, _: &Path| -> std::io::Result<()> {
            Err(std::io::Error::other("cross device"))
        };
        let mut mover = |from: &Path, to: &Path| move_entry_with(from, to, no_rename);
        change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut mover).unwrap();
        assert_eq!(snapshot(&s.target), drafts_only(&before));
        assert!(!s.source.join("untitled.typ").exists());
        assert!(!s.source.join("untitled.assets").exists());
    }

    // covers: spec 0010 AC-34, the copy fallback never overwrites a target
    #[test]
    fn a_move_never_overwrites_an_existing_target() {
        let s = setup();
        let from = s.source.join("a.typ");
        let to = s.target.join("a.typ");
        std::fs::write(&from, "draft").unwrap();
        std::fs::write(&to, "student").unwrap();
        assert!(move_entry(&from, &to).is_err());
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "student");
        assert_eq!(std::fs::read_to_string(&from).unwrap(), "draft");
    }

    // covers: spec 0010 AC-34, a source that cannot be removed stays whole
    #[cfg(windows)]
    #[test]
    fn a_locked_picture_keeps_the_assets_folder_whole() {
        use std::os::windows::fs::OpenOptionsExt;
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        // Readable but not deletable while this handle is open.
        let _lock = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(s.source.join("untitled.assets").join("slide.png"))
            .unwrap();
        let no_rename = |_: &Path, _: &Path| -> std::io::Result<()> {
            Err(std::io::Error::other("cross device"))
        };
        let from = s.source.join("untitled.assets");
        let to = s.target.join("untitled.assets");
        assert!(move_entry_with(&from, &to, no_rename).is_err());
        assert_eq!(snapshot(&s.source), before);
        assert!(!to.exists());
    }

    // covers: spec 0010 AC-33, an empty drafts folder changes only the key
    #[test]
    fn an_empty_drafts_folder_changes_only_the_key() {
        let s = setup();
        let changed =
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry).unwrap();
        assert!(changed.moved.is_empty());
        assert_eq!(changed.settings.drafts_dir, s.target.to_string_lossy());
    }

    // covers: spec 0010 AC-33, nested folders are refused before anything moves
    #[test]
    fn a_folder_inside_or_around_the_drafts_folder_is_refused() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        let settings_before = std::fs::read(&s.settings).unwrap();
        let inside = s.source.join("inner");
        std::fs::create_dir_all(&inside).unwrap();
        let before = {
            let mut with_inner = before;
            with_inner.push(("inner/".to_string(), Vec::new()));
            with_inner.sort();
            with_inner
        };
        let parent = s.source.parent().unwrap().to_path_buf();
        for picked in [inside.clone(), parent] {
            let err = change_drafts_dir(&s.settings, &s.source, &picked, None, &mut move_entry)
                .unwrap_err();
            assert!(
                err.to_string().starts_with("drafts-dir-refused: "),
                "{}: {err}",
                picked.display()
            );
            assert_eq!(snapshot(&s.source), before);
            assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
        }
    }

    // covers: spec 0010 AC-33, the open folder cannot hold drafts
    #[test]
    fn the_open_folder_or_a_folder_inside_it_is_refused() {
        let s = setup();
        seed(&s.source);
        let inner = s.target.join("week 1");
        std::fs::create_dir_all(&inner).unwrap();
        for picked in [s.target.clone(), inner] {
            let err = change_drafts_dir(
                &s.settings,
                &s.source,
                &picked,
                Some(&s.target),
                &mut move_entry,
            )
            .unwrap_err();
            assert!(err.to_string().starts_with("drafts-dir-refused: "), "{err}");
        }
        assert!(s.source.join("untitled.typ").is_file());
    }

    // covers: spec 0010 AC-33, picking the folder in use changes nothing
    #[test]
    fn picking_the_folder_in_use_writes_nothing() {
        let s = setup();
        seed(&s.source);
        let before = snapshot(&s.source);
        let settings_before = std::fs::read(&s.settings).unwrap();
        let changed =
            change_drafts_dir(&s.settings, &s.source, &s.source, None, &mut move_entry).unwrap();
        assert!(changed.moved.is_empty());
        assert_eq!(snapshot(&s.source), before);
        assert_eq!(std::fs::read(&s.settings).unwrap(), settings_before);
    }

    // covers: spec 0010 AC-7, a broken settings file moves nothing
    #[test]
    fn a_broken_settings_file_moves_nothing() {
        let s = setup();
        seed(&s.source);
        std::fs::write(&s.settings, "{ broken").unwrap();
        let before = snapshot(&s.source);
        assert!(
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry).is_err()
        );
        assert_eq!(snapshot(&s.source), before);
        assert_eq!(std::fs::read_to_string(&s.settings).unwrap(), "{ broken");
    }

    // covers: spec 0010 AC-35, an unusable stored folder falls back and stays on disk
    #[test]
    fn start_up_uses_a_usable_stored_folder_and_falls_back_otherwise() {
        let s = setup();
        let data = s.settings.parent().unwrap().parent().unwrap().join("data");
        let default = data.join("drafts");
        let file = s.target.join("file.txt");
        std::fs::write(&file, "x").unwrap();
        let missing = s.target.join("gone");
        let cases = [
            serde_json::json!("relative\\drafts"),
            serde_json::json!(""),
            serde_json::json!(42),
            serde_json::json!(missing.to_string_lossy()),
            serde_json::json!(file.to_string_lossy()),
        ];
        for stored in cases {
            let body = serde_json::json!({ "locale": "pl", "drafts_dir": stored });
            let text = serde_json::to_string(&body).unwrap();
            std::fs::write(&s.settings, &text).unwrap();
            let used = drafts_dir_at_start(&s.settings, &data);
            assert_eq!(used, files::canonical_root(&default).unwrap(), "{stored}");
            assert_eq!(std::fs::read_to_string(&s.settings).unwrap(), text);
        }
        assert!(!missing.exists(), "a missing folder is not created");
        let body = serde_json::json!({ "locale": "pl", "drafts_dir": s.target.to_string_lossy() });
        std::fs::write(&s.settings, serde_json::to_string(&body).unwrap()).unwrap();
        assert_eq!(drafts_dir_at_start(&s.settings, &data), s.target);
    }

    // covers: spec 0010 AC-35, a stored drive root or home folder is too wide
    #[test]
    fn start_up_falls_back_from_a_stored_drive_root_or_home_folder() {
        let s = setup();
        let data = s.settings.parent().unwrap().parent().unwrap().join("data");
        let default = data.join("drafts");
        let root = s.source.ancestors().last().unwrap().to_path_buf();
        let home = s.target.clone();
        for stored in [&root, &home] {
            let body =
                serde_json::json!({ "locale": "pl", "drafts_dir": stored.to_string_lossy() });
            let text = serde_json::to_string(&body).unwrap();
            std::fs::write(&s.settings, &text).unwrap();
            let used = drafts_dir_at_start_in(&s.settings, &data, Some(&home));
            assert_eq!(
                used,
                files::canonical_root(&default).unwrap(),
                "{}",
                stored.display()
            );
            assert_eq!(std::fs::read_to_string(&s.settings).unwrap(), text);
        }
        // A folder inside the home folder is still used.
        let inside = home.join("Szkice");
        std::fs::create_dir_all(&inside).unwrap();
        let body = serde_json::json!({ "locale": "pl", "drafts_dir": inside.to_string_lossy() });
        std::fs::write(&s.settings, serde_json::to_string(&body).unwrap()).unwrap();
        let used = drafts_dir_at_start_in(&s.settings, &data, Some(&home));
        assert_eq!(used, files::canonical_root(&inside).unwrap());
    }

    // covers: spec 0010 AC-33, the new folder is a drafts folder for the gate
    #[test]
    fn the_gate_allows_moved_drafts_in_the_new_folder_only() {
        let s = setup();
        seed(&s.source);
        let mut gate = access::AccessGate::new(s.source.clone());
        let old_key = files::canonical_key(&s.source.join("untitled.typ")).unwrap();
        assert!(gate.resolve(&old_key).unwrap().draft);
        let changed =
            change_drafts_dir(&s.settings, &s.source, &s.target, None, &mut move_entry).unwrap();
        gate.set_drafts(changed.folder.clone());
        let (_, new_key) = changed
            .moved
            .iter()
            .find(|(from, _)| from == &old_key)
            .unwrap();
        let resolved = gate.resolve(new_key).unwrap();
        assert!(resolved.draft);
        // A file put back into the old folder is no longer a draft.
        std::fs::write(s.source.join("late.typ"), "= x\n").unwrap();
        let late = files::canonical_key(&s.source.join("late.typ")).unwrap();
        assert!(gate.resolve(&late).is_err());
    }
}
