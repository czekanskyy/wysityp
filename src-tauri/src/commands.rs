use crate::page_map::{MoveStep, PageCaret, PageHit, PageMove, PagePlace, PageRect, SourceRange};
use crate::page_pixels::{HeldPicture, PixelAnswer};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::access::{self, AccessGate, DraftEntry, PlacedNote, SessionRestore};
use crate::completions::{self, TypstCompletion};
use crate::dictionary::{self, UserDictionary};
use crate::drafts;
use crate::error::{AppError, AppResult};
use crate::files::{
    self, Note, PaletteSearchHit, SAMPLE_PATH, SAMPLE_TEXT, SearchHit, TreeNode, WorkspaceInfo,
};
use crate::metadata::{self, MetadataSnapshot};
use crate::packages;
use crate::refs::{self, NoteRefs, WorkspaceRefs};
use crate::settings::{self, PdfDefaults, Settings};
use crate::spellcheck::{self, SpellIssue};
use crate::symbols::{self, SymbolInfo};
use crate::templates;
use crate::typst_engine::{Engine, RenderResult, TypesetRequest};

fn root_or_err(state: &AppState) -> Result<PathBuf, String> {
    state
        .workspace_root
        .lock()
        .map_err(|_| "workspace lock was poisoned".to_string())?
        .clone()
        .ok_or_else(|| AppError::NoWorkspace.to_string())
}

fn baselines(state: &AppState) -> Result<std::sync::MutexGuard<'_, files::NoteBaselines>, String> {
    state
        .note_baselines
        .lock()
        .map_err(|_| "note baseline lock was poisoned".to_string())
}

fn template_baselines(
    state: &AppState,
) -> Result<std::sync::MutexGuard<'_, templates::TemplateBaselines>, String> {
    state
        .template_baselines
        .lock()
        .map_err(|_| "template baseline lock was poisoned".to_string())
}

/// A new note needs a settings file that can be read. This does not create one.
fn locale_for_create(state: &AppState) -> Result<String, String> {
    let path = settings_file(state)?;
    Ok(settings::load_settings_for_create(&path)
        .map_err(String::from)?
        .locale)
}

fn remember_note(state: &AppState, note: &Note) -> Result<(), String> {
    baselines(state)?.remember(&note.path, note.fingerprint.clone());
    Ok(())
}

fn settings_file(state: &AppState) -> Result<PathBuf, String> {
    state
        .settings_file
        .lock()
        .map_err(|_| "settings lock was poisoned".to_string())?
        .clone()
        .ok_or_else(|| AppError::SettingsNotReady.to_string())
}

fn user_dictionary_snapshot(state: &AppState) -> Result<UserDictionary, String> {
    state
        .user_dictionary
        .lock()
        .map_err(|_| "user dictionary lock was poisoned".to_string())
        .map(|guard| guard.clone())
}

fn replace_user_dictionary_slot(
    slot: &std::sync::Mutex<UserDictionary>,
    next: UserDictionary,
) -> Result<Vec<String>, String> {
    let words = next.words().to_vec();
    let mut guard = slot
        .lock()
        .map_err(|_| "user dictionary lock was poisoned".to_string())?;
    *guard = next;
    Ok(words)
}

#[cfg(test)]
fn replace_user_dictionary(state: &AppState, next: UserDictionary) -> Result<Vec<String>, String> {
    replace_user_dictionary_slot(&state.user_dictionary, next)
}

async fn run_dictionary_op<F>(state: &AppState, op: F) -> Result<Vec<String>, String>
where
    F: FnOnce(&Path) -> AppResult<UserDictionary> + Send + 'static,
{
    let path = settings_file(state)?;
    let io_lock = state.dictionary_io_lock.clone();
    let user_dictionary = state.user_dictionary.clone();
    tauri::async_runtime::spawn_blocking(move || {
        // Lock order is strictly `dictionary_io_lock` -> `user_dictionary`.
        // `check_spelling` and `suggest_spelling` only take `user_dictionary`
        // briefly to clone a snapshot and never wait on disk I/O.
        let _io_guard = io_lock
            .lock()
            .map_err(|_| "dictionary io lock was poisoned".to_string())?;
        let next = op(&path).map_err(String::from)?;
        replace_user_dictionary_slot(&user_dictionary, next)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

async fn list_dictionary_in(state: &AppState) -> Result<Vec<String>, String> {
    run_dictionary_op(state, dictionary::list).await
}

async fn add_dictionary_word_in(state: &AppState, word: String) -> Result<Vec<String>, String> {
    run_dictionary_op(state, move |path| dictionary::add_word(path, &word)).await
}

async fn remove_dictionary_word_in(state: &AppState, word: String) -> Result<Vec<String>, String> {
    run_dictionary_op(state, move |path| dictionary::remove_word(path, &word)).await
}

/// Recording a recent note is best effort. A broken or locked settings
/// file must never fail opening or creating the note itself.
fn access_gate(state: &AppState) -> Result<std::sync::MutexGuard<'_, AccessGate>, String> {
    state
        .access
        .lock()
        .map_err(|_| "access lock was poisoned".to_string())
}

fn metadata_lock(state: &AppState) -> Result<std::sync::MutexGuard<'_, ()>, String> {
    state
        .metadata_io_lock
        .lock()
        .map_err(|_| "metadata lock was poisoned".to_string())
}

fn resolve_note(state: &AppState, path: &str) -> Result<access::ResolvedNote, String> {
    access_gate(state)?.resolve(path).map_err(String::from)
}

fn remember_global_file(state: &AppState, file: &Path) {
    let Ok(path) = settings_file(state) else {
        return;
    };
    let _ = settings::record_global_recent(&path, file);
    if let Ok(mut gate) = state.access.lock() {
        let _ = gate.allow_file(file);
    }
}

fn remember_opened(state: &AppState, root: &Path, relative: &str) {
    let Ok(path) = settings_file(state) else {
        return;
    };
    let _ = settings::record_recent(&path, root, relative);
    if let Ok(file) = files::resolve_inside_root(root, relative) {
        let _ = settings::record_global_recent(&path, &file);
        if let Ok(mut gate) = state.access.lock() {
            let _ = gate.allow_file(&file);
        }
    }
}

fn remember_resolved(state: &AppState, resolved: &access::ResolvedNote) {
    if resolved.draft {
        return;
    }
    if resolved.in_workspace {
        remember_opened(state, &resolved.root, &resolved.relative);
        return;
    }
    remember_global_file(state, &resolved.file);
}

/// One recently opened workspace folder returned by `list_recent_folders`
/// (spec 0018, AC-3). `path` is for display only; the page opens a folder by
/// `index` so it never sends a disk root back to Rust.
#[derive(Debug, Clone, Serialize, Type)]
pub struct RecentFolder {
    pub index: u32,
    pub name: String,
    pub path: String,
    pub active: bool,
}

fn folder_display_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

fn activate_workspace(state: &AppState, path: &Path) -> Result<WorkspaceInfo, String> {
    let root = files::canonical_root(path).map_err(String::from)?;
    if !root.is_dir() {
        return Err(AppError::io(
            path,
            std::io::Error::new(std::io::ErrorKind::NotFound, "folder not found"),
        )
        .to_string());
    }
    let notes = files::list_notes(&root).map_err(String::from)?;
    let root_name = folder_display_name(&root);
    let previous = {
        let mut slot = state
            .workspace_root
            .lock()
            .map_err(|_| "workspace lock was poisoned".to_string())?;
        slot.replace(root.clone())
    };
    // The root has changed: a broken lock must not keep the old page.
    let forgot = baselines(state).map(|mut baselines| baselines.forget_relative());
    if let Ok(mut gate) = state.access.lock() {
        gate.set_workspace(Some(root.clone()));
    }
    // After the gate: a typeset with a newer ticket checks its path against
    // the new gate.
    if let Some(previous) = previous.filter(|previous| *previous != root) {
        state.engine.close_folder(&previous);
    }
    forgot?;
    if let Ok(settings_path) = settings_file(state) {
        let _ = settings::record_recent_folder(&settings_path, &root);
    }
    Ok(WorkspaceInfo { root_name, notes })
}

#[tauri::command]
#[specta::specta]
pub fn open_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<WorkspaceInfo>, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|err| AppError::Message(err.to_string()).to_string())?;
    activate_workspace(&state, &path).map(Some)
}

fn list_recent_folders_in(state: &AppState) -> Result<Vec<RecentFolder>, String> {
    let settings_path = settings_file(state)?;
    let folders = settings::list_recent_folders(&settings_path).map_err(String::from)?;
    let active_key = state.workspace_root.lock().ok().and_then(|slot| {
        slot.as_ref()
            .and_then(|root| files::canonical_key(root).ok())
    });
    Ok(folders
        .into_iter()
        .enumerate()
        .map(|(index, path)| {
            let active = active_key
                .as_deref()
                .is_some_and(|current| settings::same_folder_path(current, &path));
            let name = folder_display_name(Path::new(&path));
            RecentFolder {
                index: index as u32,
                name,
                path,
                active,
            }
        })
        .collect())
}

#[tauri::command]
#[specta::specta]
pub fn list_recent_folders(state: State<'_, AppState>) -> Result<Vec<RecentFolder>, String> {
    list_recent_folders_in(&state)
}

fn open_recent_folder_in(state: &AppState, index: u32) -> Result<WorkspaceInfo, String> {
    let settings_path = settings_file(state)?;
    let folders = settings::list_recent_folders(&settings_path).map_err(String::from)?;
    let Some(raw) = folders.get(index as usize) else {
        return Err("recent-folder-missing".to_string());
    };
    let candidate = Path::new(raw);
    if !candidate.is_dir() {
        let _ = settings::remove_recent_folder(&settings_path, raw);
        return Err("recent-folder-missing".to_string());
    }
    match activate_workspace(state, candidate) {
        Ok(info) => Ok(info),
        Err(err) => {
            if !candidate.is_dir() {
                let _ = settings::remove_recent_folder(&settings_path, raw);
                Err("recent-folder-missing".to_string())
            } else {
                Err(err)
            }
        }
    }
}

#[tauri::command]
#[specta::specta]
pub fn open_recent_folder(state: State<'_, AppState>, index: u32) -> Result<WorkspaceInfo, String> {
    open_recent_folder_in(&state, index)
}

/// Forget the open folder: no root, no relative baselines, and the gate
/// refuses every relative path. Loose files and drafts stay allowed. The
/// page releases its folder tabs to absolute keys first.
fn close_workspace_in(state: &AppState) -> Result<(), String> {
    let previous = {
        let mut slot = state
            .workspace_root
            .lock()
            .map_err(|_| "workspace lock was poisoned".to_string())?;
        slot.take()
    };
    // The root has changed: a broken lock must not keep the old page.
    let forgot = baselines(state).map(|mut baselines| baselines.forget_relative());
    let gated = access_gate(state).map(|mut gate| gate.set_workspace(None));
    // After the gate: a typeset with a newer ticket checks its path against
    // the new gate.
    if let Some(previous) = previous {
        state.engine.close_folder(&previous);
    }
    forgot.and(gated)
}

/// Zamknij folder (spec 0011, AC-40).
#[tauri::command]
#[specta::specta]
pub fn close_workspace(state: State<'_, AppState>) -> Result<(), String> {
    close_workspace_in(&state)
}

/// The real absolute path of a note key, for Kopiuj ścieżkę (spec 0011,
/// Assumption 23). The key goes through the gate like any other, so the page
/// gets a path only for a note it may open, and only one that exists.
fn note_full_path_in(state: &AppState, path: &str) -> Result<String, String> {
    let resolved = resolve_note(state, path)?;
    let full = files::canonical_root(&resolved.file).map_err(String::from)?;
    Ok(full.to_string_lossy().to_string())
}

#[tauri::command]
#[specta::specta]
pub fn note_full_path(state: State<'_, AppState>, path: String) -> Result<String, String> {
    note_full_path_in(&state, &path)
}

/// The drafts Szkice lists: top level `.typ` files of the drafts folder the
/// gate uses (spec 0011, AC-8). The page sends no folder.
#[tauri::command]
#[specta::specta]
pub fn list_drafts(state: State<'_, AppState>) -> Result<Vec<DraftEntry>, String> {
    let drafts = access_gate(&state)?.drafts_dir().to_path_buf();
    Ok(access::list_drafts_in(&drafts))
}

#[tauri::command]
#[specta::specta]
pub fn list_tree(state: State<'_, AppState>) -> Result<Vec<TreeNode>, String> {
    let root = root_or_err(&state)?;
    files::list_tree(&root).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn create_note(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> Result<Note, String> {
    let root = root_or_err(&state)?;
    let note = files::create_note(&root, &parent, &name).map_err(String::from)?;
    remember_note(&state, &note)?;
    remember_opened(&state, &root, &note.path);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn create_blank_note(state: State<'_, AppState>, parent: String) -> Result<Note, String> {
    let root = root_or_err(&state)?;
    let locale = locale_for_create(&state)?;
    let note = templates::create_blank_note(&root, &parent, &locale).map_err(String::from)?;
    remember_note(&state, &note)?;
    remember_opened(&state, &root, &note.path);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn create_titled_note(
    state: State<'_, AppState>,
    parent: String,
    title: String,
) -> Result<Note, String> {
    let root = root_or_err(&state)?;
    let note = files::create_titled_note(&root, &parent, &title).map_err(String::from)?;
    remember_note(&state, &note)?;
    remember_opened(&state, &root, &note.path);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn create_folder(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> Result<String, String> {
    let root = root_or_err(&state)?;
    files::create_folder(&root, &parent, &name).map_err(String::from)
}

fn rename_entry_in(state: &AppState, from: &str, to: &str) -> Result<String, String> {
    let root = root_or_err(state)?;
    let old_canon = files::resolve_inside_root(&root, from)
        .and_then(|p| files::canonical_key(&p))
        .ok();
    let next = files::rename_entry(&root, from, to).map_err(String::from)?;
    let mut baselines = baselines(state)?;
    baselines.retarget(from, &next);
    // A rewritten picture path changes the bytes, so the stored fingerprint follows.
    if let Ok(note) = files::read_note(&root, &next) {
        baselines.remember(&note.path, note.fingerprint);
    }
    drop(baselines);
    // Recent notes and metadata follow the rename best effort.
    if let Ok(path) = settings_file(state) {
        let _ = settings::retarget_recent(&path, &root, from, &next);
        if let (Ok(old_file), Ok(new_file)) = (
            files::resolve_inside_root(&root, from),
            files::resolve_inside_root(&root, &next),
        ) {
            let _ = settings::retarget_stored_paths(&path, &old_file, &new_file);
        }
        if let (Some(old_key), Ok(new_key)) = (
            old_canon,
            files::resolve_inside_root(&root, &next).and_then(|p| files::canonical_key(&p)),
        ) && let Ok(_meta_guard) = metadata_lock(state)
        {
            let _ = metadata::retarget_tree(&metadata::metadata_path(&path), &old_key, &new_key);
        }
    }
    Ok(next)
}

#[tauri::command]
#[specta::specta]
pub fn rename_entry(
    state: State<'_, AppState>,
    from: String,
    to: String,
) -> Result<String, String> {
    rename_entry_in(&state, &from, &to)
}

fn delete_entry_in(state: &AppState, path: &str) -> Result<(), String> {
    let root = root_or_err(state)?;
    let target_canon = files::resolve_inside_root(&root, path)
        .and_then(|p| files::canonical_key(&p))
        .ok();
    files::delete_entry(&root, path).map_err(String::from)?;
    baselines(state)?.forget(path);
    if let (Ok(settings_path), Some(target_key)) = (settings_file(state), target_canon)
        && let Ok(_meta_guard) = metadata_lock(state)
    {
        let _ = metadata::delete_tree(&metadata::metadata_path(&settings_path), &target_key);
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn delete_entry(state: State<'_, AppState>, path: String) -> Result<(), String> {
    delete_entry_in(&state, &path)
}

fn duplicate_note_in(state: &AppState, path: &str) -> Result<Note, String> {
    let resolved = resolve_note(state, path)?;
    let src_canon = files::canonical_key(&resolved.file).ok();
    let locale = locale_for_create(state).unwrap_or_else(|_| "pl".to_string());
    let (canon, note) = access::duplicate_note_file(&resolved, &locale).map_err(String::from)?;
    let dst_canon = files::canonical_key(&canon).ok();
    if !resolved.in_workspace {
        access_gate(state)?
            .allow_file(&canon)
            .map_err(String::from)?;
    }
    remember_note(state, &note)?;
    if let (Ok(settings_path), Some(src), Some(dst)) = (settings_file(state), src_canon, dst_canon)
        && let Ok(_meta_guard) = metadata_lock(state)
    {
        let _ = metadata::clone_item(&metadata::metadata_path(&settings_path), &src, &dst);
    }
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn duplicate_note(state: State<'_, AppState>, path: String) -> Result<Note, String> {
    duplicate_note_in(&state, &path)
}

fn resolve_reveal_target(state: &AppState, path: &str) -> Result<PathBuf, String> {
    let gate = access_gate(state)?;
    gate.resolve_entry(path).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub async fn reveal_in_explorer(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let target = resolve_reveal_target(&state, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let result = if target.parent().is_some() {
            app.opener().reveal_item_in_dir(&target)
        } else {
            app.opener()
                .open_path(target.to_string_lossy().to_string(), None::<&str>)
        };
        result.map_err(|err| AppError::Message(err.to_string()).to_string())
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn search_notes(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<SearchHit>, String> {
    let root = root_or_err(&state)?;
    // The scan reads every note, so it runs off the page thread.
    tauri::async_runtime::spawn_blocking(move || {
        files::search_notes(&root, &query).map_err(String::from)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn search_notes_palette(
    state: State<'_, AppState>,
    query: String,
    max_per_note: u32,
    max_total: u32,
) -> Result<Vec<PaletteSearchHit>, String> {
    let root = root_or_err(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        files::search_notes_palette(&root, &query, max_per_note, max_total).map_err(String::from)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

#[tauri::command]
#[specta::specta]
pub fn list_notes(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let root = root_or_err(&state)?;
    files::list_notes(&root).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn list_recent_notes(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let root = root_or_err(&state)?;
    let path = settings_file(&state)?;
    settings::list_recent(&path, &root).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn open_note(state: State<'_, AppState>, path: String) -> Result<Note, String> {
    let resolved = resolve_note(&state, &path)?;
    let placed = access::placed_from_resolved(&resolved).map_err(String::from)?;
    let note = access::note_from_placed(&placed);
    remember_note(&state, &note)?;
    remember_resolved(&state, &resolved);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn create_from_template(
    state: State<'_, AppState>,
    parent: String,
    kind: String,
    name: String,
) -> Result<Note, String> {
    let root = root_or_err(&state)?;
    let locale = locale_for_create(&state)?;
    let settings_path = settings_file(&state)?;
    let templates_dir = templates::templates_dir(&settings_path);
    let note =
        templates::create_from_template(&root, &parent, &kind, &name, &locale, &templates_dir)
            .map_err(String::from)?;
    remember_note(&state, &note)?;
    remember_opened(&state, &root, &note.path);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn list_templates(state: State<'_, AppState>) -> Result<templates::TemplateList, String> {
    let settings_path = settings_file(&state)?;
    let locale = settings::load_settings(&settings_path)
        .map_err(String::from)?
        .locale;
    let dir = templates::templates_dir(&settings_path);
    Ok(templates::list_templates(&dir, &locale))
}

#[tauri::command]
#[specta::specta]
pub fn copy_shipped_template(
    state: State<'_, AppState>,
    name: String,
) -> Result<templates::TemplateDoc, String> {
    let settings_path = settings_file(&state)?;
    let locale = settings::load_settings(&settings_path)
        .map_err(String::from)?
        .locale;
    let dir = templates::templates_dir(&settings_path);
    let doc = templates::copy_shipped_template(&dir, &name, &locale).map_err(String::from)?;
    let path = dir.join(&doc.name);
    template_baselines(&state)?
        .remember(&path, doc.fingerprint.clone())
        .map_err(String::from)?;
    Ok(doc)
}

#[tauri::command]
#[specta::specta]
pub fn open_template(
    state: State<'_, AppState>,
    name: String,
) -> Result<templates::TemplateDoc, String> {
    let settings_path = settings_file(&state)?;
    let dir = templates::templates_dir(&settings_path);
    let doc = templates::open_template(&dir, &name).map_err(String::from)?;
    let path = dir.join(&doc.name);
    template_baselines(&state)?
        .remember(&path, doc.fingerprint.clone())
        .map_err(String::from)?;
    Ok(doc)
}

#[tauri::command]
#[specta::specta]
pub fn save_template(
    state: State<'_, AppState>,
    name: String,
    text: String,
    force: bool,
) -> Result<templates::TemplateDoc, String> {
    let settings_path = settings_file(&state)?;
    let dir = templates::templates_dir(&settings_path);
    let mut baselines = template_baselines(&state)?;
    templates::save_template(&mut baselines, &dir, &name, &text, force).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn template_changed_on_disk(state: State<'_, AppState>, name: String) -> Result<bool, String> {
    let settings_path = settings_file(&state)?;
    let dir = templates::templates_dir(&settings_path);
    let baselines = template_baselines(&state)?;
    templates::template_changed_on_disk(&baselines, &dir, &name).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn save_note_image(
    state: State<'_, AppState>,
    path: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let resolved = resolve_note(&state, &path)?;
    files::save_note_image(&resolved.root, &resolved.relative, &file_name, &bytes)
        .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn create_sample_note(state: State<'_, AppState>) -> Result<Note, String> {
    let root = root_or_err(&state)?;
    let target = files::resolve_inside_root(&root, SAMPLE_PATH).map_err(String::from)?;
    if !target.exists() {
        files::write_note(&root, SAMPLE_PATH, SAMPLE_TEXT).map_err(String::from)?;
    }
    let note = files::read_note(&root, SAMPLE_PATH).map_err(String::from)?;
    remember_note(&state, &note)?;
    remember_opened(&state, &root, &note.path);
    Ok(note)
}

#[tauri::command]
#[specta::specta]
pub fn save_note(
    state: State<'_, AppState>,
    path: String,
    text: String,
    force: bool,
) -> Result<files::NoteFingerprint, String> {
    save_note_in(&state, &path, &text, force)
}

fn save_note_in(
    state: &AppState,
    path: &str,
    text: &str,
    force: bool,
) -> Result<files::NoteFingerprint, String> {
    let resolved = resolve_note(state, path)?;
    let mut baselines = baselines(state)?;
    if resolved.in_workspace {
        baselines
            .save(&resolved.root, &resolved.relative, text, force)
            .map_err(String::from)
    } else {
        baselines
            .save_at(&resolved.key, &resolved.file, text, force)
            .map_err(String::from)
    }
}

/// Compare the open note with the bytes on disk. Does not change the baseline.
#[tauri::command]
#[specta::specta]
pub fn note_changed_on_disk(state: State<'_, AppState>, path: String) -> Result<bool, String> {
    let resolved = resolve_note(&state, &path)?;
    let baselines = baselines(&state)?;
    if resolved.in_workspace {
        baselines
            .changed_on_disk(&resolved.root, &resolved.relative)
            .map_err(String::from)
    } else {
        baselines
            .changed_at(&resolved.key, &resolved.file)
            .map_err(String::from)
    }
}

/// The root and root relative path a preview compiles. An empty path is the
/// buffer while a template is open. It is not a file, and includes still
/// resolve inside the open folder.
fn preview_target(state: &AppState, path: &str) -> Result<(PathBuf, String), String> {
    if path.trim().is_empty() {
        return Ok((root_or_err(state)?, String::new()));
    }
    let resolved = resolve_note(state, path)?;
    Ok((resolved.root, resolved.relative))
}

/// The rest of what `typeset_note` takes: a command has room for no more
/// arguments.
#[derive(Debug, Clone, Deserialize, Type)]
pub struct TypesetMode {
    /// Where the caret was last, or the click.
    pub near: Option<PagePlace>,
    /// False for a compile made during typing.
    pub settled: bool,
}

/// The ticket, root and path of a typeset.
fn typeset_target(state: &AppState, path: &str) -> Result<(u64, PathBuf, String), String> {
    ticketed(&state.engine, || preview_target(state, path))
}

/// The ticket is taken before `check` allows the path, so a folder that closes
/// from then on is newer than the ticket.
fn ticketed(
    engine: &Engine,
    check: impl FnOnce() -> Result<(PathBuf, String), String>,
) -> Result<(u64, PathBuf, String), String> {
    let ticket = engine.ticket();
    let (root, note_path) = check()?;
    Ok((ticket, root, note_path))
}

/// Typeset the note as the PDF export would write it (spec 0027). The answer
/// is a `TypesetResult` header with the changed pixels behind it.
#[tauri::command]
#[specta::specta]
#[expect(clippy::too_many_arguments, reason = "the page sends flat arguments")]
pub async fn typeset_note(
    state: State<'_, AppState>,
    path: String,
    source: String,
    revision: u32,
    caret: Option<u32>,
    held: Vec<HeldPicture>,
    first: u32,
    last: u32,
    density: f64,
    mode: TypesetMode,
) -> Result<PixelAnswer, String> {
    let (ticket, root, note_path) = typeset_target(&state, &path)?;
    let defaults = settings::pdf_defaults(&settings_file(&state)?).map_err(String::from)?;
    let engine = state.engine.clone();
    let request = TypesetRequest {
        source,
        revision,
        caret,
        held,
        first,
        last,
        density,
        near: mode.near,
        settled: mode.settled,
        ticket: Some(ticket),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let result = engine.typeset(&root, &note_path, &request, &defaults)?;
        pixel_answer(&result, &result.pixels)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
    .map_err(String::from)
}

fn pixel_answer(header: &impl Serialize, pixels: &[u8]) -> AppResult<PixelAnswer> {
    PixelAnswer::new(header, pixels).map_err(|err| AppError::Message(err.to_string()))
}

/// Whole pictures of shown pages, drawn without a compile. The answer is a
/// `PagePictures` header with the pixels behind it.
#[tauri::command]
#[specta::specta]
pub async fn page_pixels(
    state: State<'_, AppState>,
    revision: u32,
    pages: Vec<u32>,
    density: f64,
) -> Result<PixelAnswer, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let answer = engine.page_pixels(revision, &pages, density)?;
        pixel_answer(&answer, &answer.pixels)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
    .map_err(String::from)
}

/// Run a page lookup off the thread that serves the window: the first one of
/// a revision walks every page, and a lookup can wait for a lock.
async fn looked_up<T: Send + 'static>(
    lookup: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(lookup)
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())?
        .map_err(String::from)
}

/// What a click on the shown page leads to.
#[tauri::command]
#[specta::specta]
pub async fn page_hit(
    state: State<'_, AppState>,
    revision: u32,
    page: u32,
    x: f64,
    y: f64,
) -> Result<Option<PageHit>, String> {
    let engine = state.engine.clone();
    looked_up(move || engine.page_hit(revision, page, x, y)).await
}

/// Where a note offset is on the shown page.
#[tauri::command]
#[specta::specta]
pub async fn page_caret(
    state: State<'_, AppState>,
    revision: u32,
    offset: u32,
    near: Option<PagePlace>,
) -> Result<PageCaret, String> {
    let engine = state.engine.clone();
    looked_up(move || engine.page_caret(revision, offset, near.as_ref())).await
}

/// The caret after one step by the lines of the shown page.
#[tauri::command]
#[specta::specta]
pub async fn page_move(
    state: State<'_, AppState>,
    revision: u32,
    offset: u32,
    step: MoveStep,
    x: Option<f64>,
    near: Option<PagePlace>,
) -> Result<PageMove, String> {
    let engine = state.engine.clone();
    looked_up(move || engine.page_move(revision, offset, step, x, near.as_ref())).await
}

/// The selection rectangles of each range on the shown pages.
#[tauri::command]
#[specta::specta]
pub async fn page_rects(
    state: State<'_, AppState>,
    revision: u32,
    ranges: Vec<SourceRange>,
    first: u32,
    last: u32,
) -> Result<Vec<Vec<PageRect>>, String> {
    let engine = state.engine.clone();
    looked_up(move || engine.page_rects(revision, &ranges, first, last)).await
}

#[tauri::command]
#[specta::specta]
pub async fn render_note(
    state: State<'_, AppState>,
    path: String,
    source: String,
    revision: u32,
) -> Result<RenderResult, String> {
    let (root, note_path) = preview_target(&state, &path)?;
    let engine: Arc<crate::typst_engine::Engine> = state.engine.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        engine.render(&root, &note_path, &source, revision)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?;
    result.map_err(String::from)
}

/// The page sends the note path and the editor source.
/// Rust writes the PDF beside that note, inside the stored root, and returns
/// the path counted from the root. With `pdf_open` on, `open` gets the file
/// Rust just wrote. A failure to open it does not fail the export.
fn export_open_note(
    engine: &Engine,
    root: &Path,
    path: &str,
    source: &str,
    defaults: &PdfDefaults,
    open: impl FnOnce(&Path) -> Result<(), String>,
) -> AppResult<String> {
    // Only a real note may be exported: anything else could make the
    // derived PDF path overwrite an unrelated file beside it.
    let resolved = files::resolve_inside_root(root, path)?;
    if resolved
        .extension()
        .is_none_or(|ext| !ext.eq_ignore_ascii_case("typ"))
        || !resolved.is_file()
    {
        return Err(crate::error::AppError::InvalidName(path.to_string()));
    }
    let bytes = engine.export_pdf(root, path, source, defaults)?;
    let written = files::write_pdf_export(root, path, &bytes)?;
    if defaults.open
        && let Ok(file) = files::resolve_inside_root(root, &written)
        && let Err(err) = open(&file)
    {
        eprintln!("could not open the exported PDF: {err}");
    }
    Ok(written)
}

#[tauri::command]
#[specta::specta]
pub async fn export_pdf(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    source: String,
) -> Result<String, String> {
    let resolved = resolve_note(&state, &path)?;
    let defaults = settings::pdf_defaults(&settings_file(&state)?).map_err(String::from)?;
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let open = |file: &Path| {
            app.opener()
                .open_path(file.to_string_lossy(), None::<&str>)
                .map_err(|err| err.to_string())
        };
        export_open_note(
            &engine,
            &resolved.root,
            &resolved.relative,
            &source,
            &defaults,
            open,
        )
        .map_err(String::from)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

fn dialog_path(picked: tauri_plugin_dialog::FilePath) -> Result<PathBuf, String> {
    picked
        .into_path()
        .map_err(|err| AppError::Message(err.to_string()).to_string())
}

fn file_identity(file: &access::SessionFile) -> String {
    if file.template {
        format!("template:{}", file.path)
    } else {
        file.path.clone()
    }
}

fn create_draft_in(state: &AppState) -> Result<PlacedNote, String> {
    let drafts = access_gate(state)?.drafts_dir().to_path_buf();
    let locale = locale_for_create(state)?;
    let placed = access::create_draft_file(&drafts, &locale).map_err(String::from)?;
    baselines(state)?.remember(&placed.path, placed.fingerprint.clone());
    // Clear any stale metadata left at a reused draft path (spec 0021, AC-4).
    if let Ok(settings_path) = settings_file(state)
        && let Ok(_meta_guard) = metadata_lock(state)
    {
        let _ = metadata::delete_item(&metadata::metadata_path(&settings_path), &placed.path);
    }
    Ok(placed)
}

/// A draft in the app data `drafts` folder. The tab title stays "Untitled"
/// until Save As moves the file.
#[tauri::command]
#[specta::specta]
pub fn create_draft(state: State<'_, AppState>) -> Result<PlacedNote, String> {
    create_draft_in(&state)
}

/// Native file dialog for one `.typ` file, with or without a folder open.
#[tauri::command]
#[specta::specta]
pub fn open_loose_file(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<PlacedNote>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Typst", &["typ"])
        .blocking_pick_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = dialog_path(picked)?;
    let key = access_gate(&state)?
        .allow_file(&path)
        .map_err(String::from)?;
    let resolved = resolve_note(&state, &key)?;
    let placed = access::placed_from_resolved(&resolved).map_err(String::from)?;
    baselines(&state)?.remember(&placed.path, placed.fingerprint.clone());
    remember_resolved(&state, &resolved);
    Ok(Some(placed))
}

/// Native Save As. Moves the draft and keeps the bytes. Cancel returns none.
#[tauri::command]
#[specta::specta]
pub fn save_draft_as(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Option<PlacedNote>, String> {
    let resolved = resolve_note(&state, &path)?;
    if !resolved.draft {
        return Err(AppError::NotAllowed(path).to_string());
    }
    let suggested = resolved
        .file
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("untitled.typ")
        .to_string();
    let picked = app
        .dialog()
        .file()
        .add_filter("Typst", &["typ"])
        .set_file_name(suggested)
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let dest = dialog_path(picked)?;
    let old_canon = files::canonical_key(&resolved.file)
        .ok()
        .unwrap_or_else(|| resolved.key.clone());
    let moved = access::move_draft_file(&resolved.file, &dest).map_err(String::from)?;
    let new_canon = files::canonical_key(&moved).ok();
    let key = access_gate(&state)?
        .allow_file(&moved)
        .map_err(String::from)?;
    baselines(&state)?.retarget(&resolved.key, &key);
    let resolved = resolve_note(&state, &key)?;
    let placed = access::placed_from_resolved(&resolved).map_err(String::from)?;
    baselines(&state)?.remember(&placed.path, placed.fingerprint.clone());
    remember_resolved(&state, &resolved);
    if let (Ok(settings_path), Some(new_key)) = (settings_file(&state), new_canon)
        && let Ok(_meta_guard) = metadata_lock(&state)
    {
        let _ = metadata::retarget_tree(
            &metadata::metadata_path(&settings_path),
            &old_canon,
            &new_key,
        );
    }
    Ok(Some(placed))
}

fn discard_draft_in(state: &AppState, path: &str) -> Result<(), String> {
    let gate = access_gate(state)?;
    let resolved = gate.resolve(path).map_err(String::from)?;
    let key = resolved.key.clone();
    let old_canon = files::canonical_key(&resolved.file)
        .ok()
        .unwrap_or_else(|| key.clone());
    access::discard_draft_file(&gate, path).map_err(String::from)?;
    drop(gate);
    baselines(state)?.forget(&key);
    if let Ok(settings_path) = settings_file(state)
        && let Ok(_meta_guard) = metadata_lock(state)
    {
        let _ = metadata::delete_item(&metadata::metadata_path(&settings_path), &old_canon);
    }
    Ok(())
}

/// Delete an untouched empty draft. Anything that is not a draft is refused.
#[tauri::command]
#[specta::specta]
pub fn discard_draft(state: State<'_, AppState>, path: String) -> Result<(), String> {
    discard_draft_in(&state, &path)
}

#[tauri::command]
#[specta::specta]
pub fn list_global_recents(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let path = settings_file(&state)?;
    let listed = settings::list_global_recent(&path).map_err(String::from)?;
    if let Ok(mut gate) = state.access.lock() {
        gate.seed_allowed(&listed);
    }
    Ok(listed)
}

fn push_restored_note(
    state: &AppState,
    path: &str,
    files: &mut Vec<access::SessionFile>,
    seen: &mut std::collections::HashSet<String>,
) {
    let Ok(resolved) = resolve_note(state, path) else {
        return;
    };
    let Ok(placed) = access::placed_from_resolved(&resolved) else {
        return;
    };
    if !seen.insert(placed.path.to_lowercase()) {
        return;
    }
    if let Ok(mut baselines) = baselines(state) {
        baselines.remember(&placed.path, placed.fingerprint.clone());
    }
    files.push(access::SessionFile {
        path: placed.path,
        text: placed.text,
        fingerprint: placed.fingerprint,
        draft: placed.draft,
        template: false,
    });
}

fn push_restored_template(
    state: &AppState,
    name: &str,
    files: &mut Vec<access::SessionFile>,
    seen: &mut std::collections::HashSet<String>,
) {
    if name.is_empty() || name.contains('/') || name.contains('\\') {
        return;
    }
    let Ok(settings_path) = settings_file(state) else {
        return;
    };
    let dir = templates::templates_dir(&settings_path);
    let Ok(doc) = templates::open_template(&dir, name) else {
        return;
    };
    let id = format!("template:{}", doc.name.to_lowercase());
    if !seen.insert(id) {
        return;
    }
    let path = dir.join(&doc.name);
    if let Ok(mut baselines) = template_baselines(state) {
        let _ = baselines.remember(&path, doc.fingerprint.clone());
    }
    files.push(access::SessionFile {
        path: doc.name,
        text: doc.text,
        fingerprint: doc.fingerprint,
        draft: false,
        template: true,
    });
}

/// Open tabs Rust stored, plus any draft file still in the drafts folder.
/// A missing file is skipped.
#[tauri::command]
#[specta::specta]
pub fn restore_session(state: State<'_, AppState>) -> Result<SessionRestore, String> {
    let settings_path = settings_file(&state)?;
    let (tabs, active) = settings::read_session(&settings_path);
    let drafts = access_gate(&state)?.drafts_dir().to_path_buf();
    let mut files = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for tab in tabs {
        if let Some(name) = tab.strip_prefix("template:") {
            push_restored_template(&state, name, &mut files, &mut seen);
            continue;
        }
        if access_gate(&state)?.allow_file(Path::new(&tab)).is_err() {
            continue;
        }
        push_restored_note(&state, &tab, &mut files, &mut seen);
    }
    push_restored_drafts(&state, &drafts, &mut files, &mut seen)?;
    let active = files
        .iter()
        .map(file_identity)
        .find(|id| id.eq_ignore_ascii_case(&active))
        .or_else(|| files.first().map(file_identity))
        .unwrap_or_default();
    Ok(SessionRestore { files, active })
}

/// Every draft file in the drafts folder that is not in `seen` yet.
fn push_restored_drafts(
    state: &AppState,
    drafts: &Path,
    files: &mut Vec<access::SessionFile>,
    seen: &mut std::collections::HashSet<String>,
) -> Result<(), String> {
    for draft in access::list_draft_files(drafts) {
        let Ok(key) = files::canonical_key(&draft) else {
            continue;
        };
        if seen.contains(&key.to_lowercase()) {
            continue;
        }
        if access_gate(state)?.allow_file(&draft).is_err() {
            continue;
        }
        push_restored_note(state, &key, files, seen);
    }
    Ok(())
}

/// The draft files in the drafts folder, without reading the stored
/// session. With `restore_tabs` off the page opens the drafts that hold
/// text, because no other place in the app lists them.
#[tauri::command]
#[specta::specta]
pub fn restore_drafts(state: State<'_, AppState>) -> Result<SessionRestore, String> {
    let drafts = access_gate(&state)?.drafts_dir().to_path_buf();
    let mut files = Vec::new();
    let mut seen = std::collections::HashSet::new();
    push_restored_drafts(&state, &drafts, &mut files, &mut seen)?;
    let active = files.first().map(file_identity).unwrap_or_default();
    Ok(SessionRestore { files, active })
}

/// Store canonical paths for tabs the gate already allows. Anything else is dropped.
#[tauri::command]
#[specta::specta]
pub fn save_session(
    state: State<'_, AppState>,
    tabs: Vec<String>,
    active: String,
) -> Result<(), String> {
    let mut stored = Vec::new();
    for tab in &tabs {
        if let Some(name) = tab.strip_prefix("template:") {
            if !name.is_empty() && !name.contains('/') && !name.contains('\\') {
                stored.push(format!("template:{name}"));
            }
            continue;
        }
        let Ok(resolved) = resolve_note(&state, tab) else {
            continue;
        };
        let Ok(key) = files::canonical_key(&resolved.file) else {
            continue;
        };
        if stored
            .iter()
            .any(|item: &String| item.eq_ignore_ascii_case(&key))
        {
            continue;
        }
        stored.push(key);
    }
    let active_stored = if let Some(name) = active.strip_prefix("template:") {
        let id = format!("template:{name}");
        if stored.iter().any(|item| item == &id) {
            id
        } else {
            String::new()
        }
    } else if let Ok(resolved) = resolve_note(&state, &active) {
        files::canonical_key(&resolved.file).unwrap_or_default()
    } else {
        String::new()
    };
    let active_stored = if stored
        .iter()
        .any(|item| item.eq_ignore_ascii_case(&active_stored))
    {
        active_stored
    } else {
        stored.first().cloned().unwrap_or_default()
    };
    let path = settings_file(&state)?;
    settings::write_session(&path, &stored, &active_stored).map_err(String::from)
}

fn map_open_paths(
    state: &AppState,
    paths: Vec<String>,
    to_absolute: bool,
) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for path in paths {
        if path.starts_with("template:") {
            out.push(path);
            continue;
        }
        let Ok(resolved) = resolve_note(state, &path) else {
            out.push(path);
            continue;
        };
        let key = if to_absolute {
            files::canonical_key(&resolved.file).unwrap_or_else(|_| resolved.key.clone())
        } else {
            resolved.key.clone()
        };
        if key != path {
            baselines(state)?.retarget(&path, &key);
        }
        if to_absolute {
            let _ = access_gate(state)?.allow_file(&resolved.file);
        }
        out.push(key);
    }
    Ok(out)
}

/// Turn workspace-relative tab keys into absolute paths before the folder changes.
#[tauri::command]
#[specta::specta]
pub fn release_workspace_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<String>, String> {
    map_open_paths(&state, paths, true)
}

/// Turn absolute keys that sit in the open folder back into relative paths.
#[tauri::command]
#[specta::specta]
pub fn adopt_open_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<String>, String> {
    map_open_paths(&state, paths, false)
}

/// The page keeps the window open on purpose (a save failed): stop the
/// close timer. The next close request starts a new one.
#[tauri::command]
#[specta::specta]
pub fn hold_close(state: State<'_, AppState>) {
    state.close_guard.hold();
}

/// The settings the page may see, with the drafts folder the access gate
/// really uses this session filled in.
fn settings_for_page(state: &AppState, mut settings: Settings) -> Result<Settings, String> {
    settings.drafts_dir_in_use = access_gate(state)?
        .drafts_dir()
        .to_string_lossy()
        .to_string();
    Ok(settings)
}

#[tauri::command]
#[specta::specta]
pub fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let loaded = settings::load_settings(&path).map_err(String::from)?;
    settings_for_page(&state, loaded)
}

#[tauri::command]
#[specta::specta]
pub fn set_locale(state: State<'_, AppState>, locale: String) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_locale(&path, &locale).map_err(String::from)?;
    settings_for_page(&state, saved)
}

#[tauri::command]
#[specta::specta]
pub fn set_theme(state: State<'_, AppState>, theme: String) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_theme(&path, &theme).map_err(String::from)?;
    settings_for_page(&state, saved)
}

#[tauri::command]
#[specta::specta]
pub fn set_page_color(state: State<'_, AppState>, page_color: String) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_page_color(&path, &page_color).map_err(String::from)?;
    settings_for_page(&state, saved)
}

/// Write the editor families. The note file is not changed.
#[tauri::command]
#[specta::specta]
pub fn set_fonts(
    state: State<'_, AppState>,
    source_font: String,
    render_font: String,
) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_fonts(&path, &source_font, &render_font).map_err(String::from)?;
    settings_for_page(&state, saved)
}

/// Write one simple settings key. An illegal value is refused and the
/// file stays as it was.
#[tauri::command]
#[specta::specta]
pub fn set_setting(
    state: State<'_, AppState>,
    change: settings::SettingChange,
) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_setting(&path, &change).map_err(String::from)?;
    state
        .packages_online
        .store(saved.packages_online, Ordering::SeqCst);
    settings_for_page(&state, saved)
}

/// The packages in the Typst download cache. Rust picks the folder.
#[tauri::command]
#[specta::specta]
pub async fn list_packages() -> Result<Vec<packages::PackageInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| packages::list().map_err(String::from))
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

/// Every Typst symbol the bundled engine knows, for the symbol picker
/// (spec 0013, AC-11). The list is built once per app run.
#[tauri::command]
#[specta::specta]
pub async fn list_symbols() -> Result<Vec<SymbolInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| symbols::list().to_vec())
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())
}

/// Every non-deprecated Typst function, type, module, constant, math operator,
/// math spacing, and keyword from the bundled engine (spec 0014, AC-6).
#[tauri::command]
#[specta::specta]
pub async fn list_typst_completions() -> Result<Vec<TypstCompletion>, String> {
    tauri::async_runtime::spawn_blocking(|| completions::list().to_vec())
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())
}

fn index_note_refs_in(state: &AppState, path: &str, source: &str) -> Result<NoteRefs, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.starts_with("template:") {
        return Ok(refs::index_note(trimmed, source, None, None));
    }
    let resolved = resolve_note(state, trimmed)?;
    if resolved.in_workspace {
        Ok(refs::index_note(
            &resolved.relative,
            source,
            Some(&resolved.root),
            Some(&resolved.relative),
        ))
    } else {
        Ok(refs::index_note(&resolved.key, source, None, None))
    }
}

/// Index labels, headings, markup figures, and workspace `#include`/`#import`
/// links from the active live buffer in memory (spec 0014, AC-8, AC-9).
#[tauri::command]
#[specta::specta]
pub fn index_note_refs(
    state: State<'_, AppState>,
    path: String,
    source: String,
) -> Result<NoteRefs, String> {
    index_note_refs_in(&state, &path, &source)
}

/// Index existing `<label>` targets across `.typ` files in the open workspace
/// folder (spec 0014, AC-8, AC-9). Returns empty when no folder is open.
#[tauri::command]
#[specta::specta]
pub async fn index_workspace_refs(state: State<'_, AppState>) -> Result<WorkspaceRefs, String> {
    let root = {
        state
            .workspace_root
            .lock()
            .map_err(|_| "workspace lock was poisoned".to_string())?
            .clone()
    };
    let Some(root) = root else {
        return Ok(WorkspaceRefs { files: Vec::new() });
    };
    tauri::async_runtime::spawn_blocking(move || refs::index_workspace(&root))
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())
}

/// Recent symbols, newest first (spec 0013, AC-13). Names the bundled
/// engine does not know are skipped. Never writes the settings file.
#[tauri::command]
#[specta::specta]
pub fn list_recent_symbols(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let path = settings_file(&state)?;
    settings::list_recent_symbols(&path).map_err(String::from)
}

/// Put one inserted symbol first in the recent list and return the list.
/// A name the bundled engine does not know is refused and the file stays
/// as it was.
#[tauri::command]
#[specta::specta]
pub fn record_recent_symbol(
    state: State<'_, AppState>,
    name: String,
) -> Result<Vec<String>, String> {
    let path = settings_file(&state)?;
    settings::record_recent_symbol(&path, &name).map_err(String::from)
}

fn get_metadata_in(state: &AppState) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::get_metadata(&metadata::metadata_path(&settings_path), &gate).map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn get_metadata(state: State<'_, AppState>) -> Result<MetadataSnapshot, String> {
    get_metadata_in(&state)
}

fn set_item_deco_in(
    state: &AppState,
    path: &str,
    icon: Option<String>,
    color: Option<String>,
) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::set_item_deco(
        &metadata::metadata_path(&settings_path),
        &gate,
        path,
        icon,
        color,
    )
    .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn set_item_deco(
    state: State<'_, AppState>,
    path: String,
    icon: Option<String>,
    color: Option<String>,
) -> Result<MetadataSnapshot, String> {
    set_item_deco_in(&state, &path, icon, color)
}

fn set_note_tags_in(
    state: &AppState,
    path: &str,
    tags: Vec<String>,
) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::set_note_tags(&metadata::metadata_path(&settings_path), &gate, path, tags)
        .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn set_note_tags(
    state: State<'_, AppState>,
    path: String,
    tags: Vec<String>,
) -> Result<MetadataSnapshot, String> {
    set_note_tags_in(&state, &path, tags)
}

fn upsert_tag_def_in(
    state: &AppState,
    name: &str,
    color: &str,
) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::upsert_tag_def(&metadata::metadata_path(&settings_path), &gate, name, color)
        .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn upsert_tag_def(
    state: State<'_, AppState>,
    name: String,
    color: String,
) -> Result<MetadataSnapshot, String> {
    upsert_tag_def_in(&state, &name, &color)
}

fn create_and_assign_tag_in(
    state: &AppState,
    path: &str,
    name: &str,
    color: &str,
) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::create_and_assign_tag(
        &metadata::metadata_path(&settings_path),
        &gate,
        path,
        name,
        color,
    )
    .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn create_and_assign_tag(
    state: State<'_, AppState>,
    path: String,
    name: String,
    color: String,
) -> Result<MetadataSnapshot, String> {
    create_and_assign_tag_in(&state, &path, &name, &color)
}

fn delete_tag_def_in(state: &AppState, name: &str) -> Result<MetadataSnapshot, String> {
    let settings_path = settings_file(state)?;
    let gate = access_gate(state)?;
    let _meta_guard = metadata_lock(state)?;
    metadata::delete_tag_def(&metadata::metadata_path(&settings_path), &gate, name)
        .map_err(String::from)
}

#[tauri::command]
#[specta::specta]
pub fn delete_tag_def(
    state: State<'_, AppState>,
    name: String,
) -> Result<MetadataSnapshot, String> {
    delete_tag_def_in(&state, &name)
}

/// Delete the Typst download cache, never the `@local` packages.
#[tauri::command]
#[specta::specta]
pub async fn clear_package_cache() -> Result<packages::CacheCleared, String> {
    tauri::async_runtime::spawn_blocking(|| packages::clear().map_err(String::from))
        .await
        .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

/// Write the full shortcut override map. One bad entry refuses the map.
#[tauri::command]
#[specta::specta]
pub fn set_keys(
    state: State<'_, AppState>,
    keys: std::collections::BTreeMap<String, String>,
) -> Result<Settings, String> {
    let path = settings_file(&state)?;
    let saved = settings::set_keys(&path, &keys).map_err(String::from)?;
    settings_for_page(&state, saved)
}

/// Pick a new drafts folder in a native dialog and move every draft and its
/// assets folder there. Cancel returns none. The page saves open draft tabs
/// before it calls this. A clash or a failed move changes nothing.
#[tauri::command]
#[specta::specta]
pub fn choose_drafts_dir(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<drafts::DraftsMove>, String> {
    let settings_path = settings_file(&state)?;
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let picked = dialog_path(picked)?;
    let changed = {
        // Held through the move, so no save or create reaches the drafts
        // folder while its files are on the way.
        let mut gate = access_gate(&state)?;
        let current = gate.drafts_dir().to_path_buf();
        let workspace = gate.workspace().map(Path::to_path_buf);
        let changed = drafts::change_drafts_dir(
            &settings_path,
            &current,
            &picked,
            workspace.as_deref(),
            &mut drafts::move_entry,
        )
        .map_err(String::from)?;
        let old_keys: Vec<String> = changed.moved.iter().map(|(from, _)| from.clone()).collect();
        gate.moved_drafts(changed.folder.clone(), &old_keys);
        changed
    };
    let mut moved = Vec::new();
    let meta_pairs: Vec<(String, String)> = changed.moved.clone();
    for (from, to) in changed.moved {
        baselines(&state)?.retarget(&from, &to);
        // The stored session follows even when the page does not write it.
        let _ = settings::retarget_stored_paths(&settings_path, Path::new(&from), Path::new(&to));
        moved.push(drafts::MovedDraft { from, to });
    }
    if !meta_pairs.is_empty()
        && let Ok(_meta_guard) = metadata_lock(&state)
    {
        let _ = metadata::retarget_batch(&metadata::metadata_path(&settings_path), &meta_pairs);
    }
    let saved = settings::load_settings(&settings_path).unwrap_or(changed.settings);
    Ok(Some(drafts::DraftsMove {
        settings: settings_for_page(&state, saved)?,
        moved,
    }))
}

/// The settings file text for the read only viewer, with the path Rust uses.
/// Only this app's settings file is read, and nothing is written.
#[tauri::command]
#[specta::specta]
pub fn read_settings_file(state: State<'_, AppState>) -> Result<SettingsFileText, String> {
    let path = settings_file(&state)?;
    let text = settings::read_raw(&path).map_err(String::from)?;
    Ok(SettingsFileText {
        path: path.to_string_lossy().to_string(),
        exists: text.is_some(),
        text: text.unwrap_or_default(),
    })
}

/// Check prose spelling in Polish and English (plus `dictionary.txt`) in
/// memory without touching disk (spec 0015, AC-1 to AC-4).
#[tauri::command]
#[specta::specta]
pub async fn check_spelling(
    state: State<'_, AppState>,
    source: String,
) -> Result<Vec<SpellIssue>, String> {
    let dict = user_dictionary_snapshot(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        spellcheck::check_source(&source, &dict).map_err(String::from)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

/// Return up to 6 ranked spelling suggestions for one word (spec 0015, AC-5).
#[tauri::command]
#[specta::specta]
pub async fn suggest_spelling(
    state: State<'_, AppState>,
    word: String,
    locale: String,
) -> Result<Vec<String>, String> {
    let dict = user_dictionary_snapshot(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        spellcheck::suggest_word(&word, &locale, &dict).map_err(String::from)
    })
    .await
    .map_err(|err| AppError::Message(err.to_string()).to_string())?
}

/// List saved personal dictionary words from `<config_dir>/dictionary.txt`
/// and refresh `AppState.user_dictionary` (spec 0015, AC-6).
#[tauri::command]
#[specta::specta]
pub async fn list_dictionary(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    list_dictionary_in(&state).await
}

/// Validate and add a word to `<config_dir>/dictionary.txt` (spec 0015, AC-6).
#[tauri::command]
#[specta::specta]
pub async fn add_dictionary_word(
    state: State<'_, AppState>,
    word: String,
) -> Result<Vec<String>, String> {
    add_dictionary_word_in(&state, word).await
}

/// Remove a word (case-insensitively) from `<config_dir>/dictionary.txt`
/// (spec 0015, AC-6).
#[tauri::command]
#[specta::specta]
pub async fn remove_dictionary_word(
    state: State<'_, AppState>,
    word: String,
) -> Result<Vec<String>, String> {
    remove_dictionary_word_in(&state, word).await
}

/// The settings file for the viewer. `exists` is false before the first
/// settings change, and `text` is then empty.
#[derive(Debug, Clone, serde::Serialize, specta::Type)]
pub struct SettingsFileText {
    pub path: String,
    pub exists: bool,
    pub text: String,
}

#[cfg(test)]
mod tests {
    use super::{
        activate_workspace, close_workspace_in, export_open_note, index_note_refs_in,
        map_open_paths, note_full_path_in, preview_target, remember_opened, save_note_in, ticketed,
        typeset_target,
    };
    use crate::AppState;
    use crate::error::AppError;
    use crate::page_map::MoveStep;
    use crate::typst_engine::TypesetRequest;

    // covers: spec 0011 Assumption 23, Kopiuj ścieżkę copies the real path
    // of a folder note, only inside the open folder and only when it exists
    #[test]
    fn note_full_path_gives_the_real_path_inside_the_open_folder() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "notatki/a.typ", "= A\n").unwrap();
        crate::files::write_note(other.path(), "notatki/a.typ", "= B\n").unwrap();
        let (state, canonical) = open_state(root.path(), drafts.path());

        let full = note_full_path_in(&state, "notatki/a.typ").unwrap();
        assert_eq!(
            PathBuf::from(&full),
            canonical.join("notatki").join("a.typ")
        );
        assert!(Path::new(&full).is_absolute());
        assert!(!full.starts_with(r"\\?\"));

        // Nothing that does not exist, climbs out, or sits in another folder.
        assert!(note_full_path_in(&state, "notatki/brak.typ").is_err());
        assert!(note_full_path_in(&state, "../x.typ").is_err());
        let foreign = other.path().join("notatki").join("a.typ");
        assert!(note_full_path_in(&state, &foreign.to_string_lossy()).is_err());

        // After close folder the relative key names nothing.
        close_workspace_in(&state).unwrap();
        assert!(note_full_path_in(&state, "notatki/a.typ").is_err());
    }

    /// Typeset a note of the state as `typeset_note` does.
    fn typeset_in(state: &AppState, path: &str, revision: u32, ticket: Option<u64>) {
        let (now, root, note_path) = typeset_target(state, path).unwrap();
        let request = TypesetRequest {
            source: "Ala\n".to_string(),
            revision,
            ticket: ticket.or(Some(now)),
            ..TypesetRequest::default()
        };
        let result = state
            .engine
            .typeset(&root, &note_path, &request, &PdfDefaults::default())
            .unwrap();
        assert_eq!(result.pages.len(), 1);
    }

    /// The five lookups, each as the words its command would send.
    fn lookups(state: &AppState, revision: u32) -> Vec<Option<String>> {
        let engine = &state.engine;
        let said = |error: AppError| String::from(error);
        vec![
            engine.page_pixels(revision, &[0], 1.0).err().map(said),
            engine.page_hit(revision, 0, 80.0, 75.0).err().map(said),
            engine.page_caret(revision, 0, None).err().map(said),
            engine
                .page_move(revision, 0, MoveStep::Down, None, None)
                .err()
                .map(said),
            engine.page_rects(revision, &[], 0, 0).err().map(said),
        ]
    }

    #[track_caller]
    fn assert_stale(state: &AppState, revision: u32) {
        for said in lookups(state, revision) {
            let said = said.expect("refused");
            assert!(said.starts_with("stale-revision:"), "{said}");
        }
    }

    #[track_caller]
    fn assert_shown(state: &AppState, revision: u32) {
        assert_eq!(lookups(state, revision), [None, None, None, None, None]);
    }

    // covers: spec 0027 criterion 44, a revision that is not shown
    #[test]
    fn the_page_lookups_refuse_a_revision_that_is_not_shown() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        assert_stale(&state, 1);
        typeset_in(&state, "a.typ", 1, None);
        assert_shown(&state, 1);
        assert_stale(&state, 2);
    }

    // covers: spec 0027 criterion 44, a closed folder
    #[test]
    fn closing_the_folder_makes_its_page_stale() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        typeset_in(&state, "a.typ", 1, None);
        close_workspace_in(&state).unwrap();
        assert_stale(&state, 1);
    }

    // covers: spec 0027 criterion 44, a switched folder
    #[test]
    fn switching_the_folder_makes_its_page_stale_and_reopening_it_does_not() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        typeset_in(&state, "a.typ", 1, None);
        activate_workspace(&state, root.path()).unwrap();
        assert_shown(&state, 1);
        activate_workspace(&state, other.path()).unwrap();
        assert_stale(&state, 1);
    }

    // covers: spec 0027 criterion 44, a loose note is in no folder
    #[test]
    fn closing_the_folder_keeps_the_page_of_a_loose_note() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        crate::files::write_note(elsewhere.path(), "loose.typ", "= L\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        let loose = state
            .access
            .lock()
            .unwrap()
            .allow_file(&elsewhere.path().join("loose.typ"))
            .unwrap();
        typeset_in(&state, &loose, 1, None);
        close_workspace_in(&state).unwrap();
        assert_shown(&state, 1);
    }

    // covers: spec 0027, a compile past its path check when the folder closed
    #[test]
    fn a_typeset_past_its_path_check_does_not_bring_back_a_closed_page() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, canonical) = open_state(root.path(), drafts.path());
        let (ticket, checked, note_path) = typeset_target(&state, "a.typ").unwrap();
        assert_eq!(
            (checked.clone(), note_path),
            (canonical, "a.typ".to_string())
        );
        close_workspace_in(&state).unwrap();
        let request = TypesetRequest {
            source: "Ala\n".to_string(),
            revision: 1,
            ticket: Some(ticket),
            ..TypesetRequest::default()
        };
        let answer = state
            .engine
            .typeset(&checked, "a.typ", &request, &PdfDefaults::default());
        assert!(matches!(answer, Err(AppError::StaleRevision)));
        assert_stale(&state, 1);
    }

    // covers: spec 0027, a folder that closes while the path is checked
    #[test]
    fn a_folder_closed_right_after_the_path_check_stays_closed() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        let (ticket, checked, note_path) = ticketed(&state.engine, || {
            let target = preview_target(&state, "a.typ");
            close_workspace_in(&state).unwrap();
            target
        })
        .unwrap();
        let request = TypesetRequest {
            source: "Ala\n".to_string(),
            revision: 1,
            ticket: Some(ticket),
            ..TypesetRequest::default()
        };
        let answer = state
            .engine
            .typeset(&checked, &note_path, &request, &PdfDefaults::default());
        assert!(matches!(answer, Err(AppError::StaleRevision)));
        assert_stale(&state, 1);
    }

    // covers: spec 0027, a folder closed while another lock is broken
    #[test]
    fn a_poisoned_baseline_lock_does_not_keep_the_closed_page() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        typeset_in(&state, "a.typ", 1, None);
        std::thread::scope(|scope| {
            let broken = scope.spawn(|| {
                let _held = state.note_baselines.lock().unwrap();
                panic!("poison");
            });
            assert!(broken.join().is_err());
        });
        assert!(close_workspace_in(&state).is_err());
        assert_stale(&state, 1);
    }

    // covers: spec 0027, typeset_note checks its path as render_note does
    #[test]
    fn a_preview_refuses_a_path_outside_the_folder_drafts_and_allow_list() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        crate::files::write_note(other.path(), "b.typ", "= B\n").unwrap();
        let (state, canonical) = open_state(root.path(), drafts.path());

        assert_eq!(
            preview_target(&state, "a.typ").unwrap(),
            (canonical.clone(), "a.typ".to_string())
        );
        assert_eq!(
            preview_target(&state, "").unwrap(),
            (canonical, String::new())
        );
        let foreign = other.path().join("b.typ");
        assert!(preview_target(&state, &foreign.to_string_lossy()).is_err());
        assert!(preview_target(&state, "../b.typ").is_err());
        close_workspace_in(&state).unwrap();
        assert!(preview_target(&state, "").is_err());
    }

    // covers: spec 0011 AC-40, close folder refuses relative paths and keeps
    // released tabs and drafts open
    #[test]
    fn close_workspace_refuses_relative_paths_and_keeps_released_tabs() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "notes/a.typ", "= A\n").unwrap();
        std::fs::write(drafts.path().join("szkic.typ"), "= S\n").unwrap();
        let canonical = crate::files::canonical_root(root.path()).unwrap();

        let state = AppState::new();
        *state.workspace_root.lock().unwrap() = Some(canonical.clone());
        {
            let mut gate = state.access.lock().unwrap();
            gate.set_drafts(drafts.path().to_path_buf());
            gate.set_workspace(Some(canonical.clone()));
        }
        state
            .note_baselines
            .lock()
            .unwrap()
            .remember("notes/a.typ", crate::files::fingerprint_of(b"= A\n"));

        // The page releases its folder tabs first, then closes the folder.
        let released = map_open_paths(&state, vec!["notes/a.typ".to_string()], true).unwrap();
        assert!(std::path::Path::new(&released[0]).is_absolute());
        close_workspace_in(&state).unwrap();

        assert!(state.workspace_root.lock().unwrap().is_none());
        let gate = state.access.lock().unwrap();
        assert!(gate.workspace().is_none());
        assert!(
            gate.resolve("notes/a.typ").is_err(),
            "relative path must be refused"
        );
        let still = gate.resolve(&released[0]).unwrap();
        assert!(!still.in_workspace);
        let draft = crate::access::list_drafts_in(gate.drafts_dir());
        assert!(gate.resolve(&draft[0].path).unwrap().draft);
        drop(gate);
        assert!(super::root_or_err(&state).is_err());
    }

    // covers: spec 0011 AC-40, an unsaved edit survives close folder and its
    // later save lands in its own file, never in another one
    #[test]
    fn an_unsaved_edit_saves_to_its_own_file_after_close_folder() {
        let root = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        crate::files::write_note(root.path(), "b.typ", "= B\n").unwrap();
        let canonical = crate::files::canonical_root(root.path()).unwrap();

        let state = AppState::new();
        *state.workspace_root.lock().unwrap() = Some(canonical.clone());
        state
            .access
            .lock()
            .unwrap()
            .set_workspace(Some(canonical.clone()));
        for (path, text) in [("a.typ", "= A\n"), ("b.typ", "= B\n")] {
            state
                .note_baselines
                .lock()
                .unwrap()
                .remember(path, crate::files::fingerprint_of(text.as_bytes()));
        }

        // The tab of a.typ holds an edit that was never written.
        let released = map_open_paths(&state, vec!["a.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();

        // A save still aimed at the old relative key is refused, not written.
        assert!(save_note_in(&state, "a.typ", "= A edited\n", false).is_err());
        assert_eq!(
            std::fs::read_to_string(root.path().join("a.typ")).unwrap(),
            "= A\n"
        );

        // The save under the released key lands in a.typ without a force,
        // because the baseline moved with the key.
        save_note_in(&state, &released[0], "= A edited\n", false).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.path().join("a.typ")).unwrap(),
            "= A edited\n"
        );
        assert_eq!(
            std::fs::read_to_string(root.path().join("b.typ")).unwrap(),
            "= B\n"
        );
    }

    /// A state with `root` open as the folder and `drafts` as the drafts folder.
    fn open_state(root: &Path, drafts: &Path) -> (AppState, PathBuf) {
        let canonical = crate::files::canonical_root(root).unwrap();
        let state = AppState::new();
        *state.workspace_root.lock().unwrap() = Some(canonical.clone());
        {
            let mut gate = state.access.lock().unwrap();
            gate.set_drafts(drafts.to_path_buf());
            gate.set_workspace(Some(canonical.clone()));
        }
        (state, canonical)
    }

    fn remember(state: &AppState, path: &str, text: &str) {
        state
            .note_baselines
            .lock()
            .unwrap()
            .remember(path, crate::files::fingerprint_of(text.as_bytes()));
    }

    // covers: spec 0011 AC-40, an absolute path of the closed folder is
    // allowed only when it was released or picked, never just by location
    #[test]
    fn close_workspace_refuses_a_folder_file_that_was_never_released() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        crate::files::write_note(root.path(), "b.typ", "= B\n").unwrap();
        let (state, canonical) = open_state(root.path(), drafts.path());
        remember(&state, "a.typ", "= A\n");
        remember(&state, "b.typ", "= B\n");

        let released = map_open_paths(&state, vec!["a.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();

        let gate = state.access.lock().unwrap();
        assert!(gate.resolve(&released[0]).is_ok());
        let unreleased = crate::files::canonical_key(&canonical.join("b.typ")).unwrap();
        assert!(
            gate.resolve(&unreleased).is_err(),
            "b.typ was not released and is no longer inside a folder"
        );
        assert!(gate.resolve("b.typ").is_err());
        assert!(gate.resolve("../b.typ").is_err());
        drop(gate);
        assert!(save_note_in(&state, &unreleased, "= B edited\n", true).is_err());
        assert_eq!(
            std::fs::read_to_string(root.path().join("b.typ")).unwrap(),
            "= B\n"
        );
    }

    // covers: spec 0011 AC-40, closing twice or with no folder is harmless
    #[test]
    fn close_workspace_is_safe_with_no_folder_and_twice() {
        let state = AppState::new();
        close_workspace_in(&state).unwrap();
        close_workspace_in(&state).unwrap();
        assert!(state.workspace_root.lock().unwrap().is_none());
        assert!(state.access.lock().unwrap().workspace().is_none());

        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        close_workspace_in(&state).unwrap();
        close_workspace_in(&state).unwrap();
        assert!(state.workspace_root.lock().unwrap().is_none());
    }

    // covers: spec 0011 AC-40, a CRLF note keeps its line breaks when its
    // saved under the released key after the folder closed
    #[test]
    fn a_crlf_note_stays_crlf_when_saved_after_close_folder() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        let original = "= Wykład\r\nPierwszy wiersz\r\nDrugi wiersz\r\n";
        crate::files::write_note(root.path(), "a.typ", original).unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        remember(&state, "a.typ", original);

        let released = map_open_paths(&state, vec!["a.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();

        // The editor hands back LF only.
        save_note_in(
            &state,
            &released[0],
            "= Wykład\nPierwszy wiersz\nDrugi wiersz\nTrzeci\n",
            false,
        )
        .unwrap();
        let bytes = std::fs::read(root.path().join("a.typ")).unwrap();
        assert_eq!(
            String::from_utf8(bytes).unwrap(),
            "= Wykład\r\nPierwszy wiersz\r\nDrugi wiersz\r\nTrzeci\r\n"
        );
    }

    // covers: spec 0011 AC-40, a note changed by another program stays a
    // conflict after close folder, and the other program's text is not lost
    #[test]
    fn a_disk_change_is_still_a_conflict_after_close_folder() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        remember(&state, "a.typ", "= A\n");

        let released = map_open_paths(&state, vec!["a.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();
        std::fs::write(root.path().join("a.typ"), "= changed elsewhere\n").unwrap();

        assert!(save_note_in(&state, &released[0], "= mine\n", false).is_err());
        assert_eq!(
            std::fs::read_to_string(root.path().join("a.typ")).unwrap(),
            "= changed elsewhere\n"
        );
    }

    // covers: spec 0011 AC-40, close folder forgets the relative baselines it
    // did not release, and keeps the loose and released ones
    #[test]
    fn close_workspace_forgets_unreleased_relative_baselines() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "a.typ", "= A\n").unwrap();
        crate::files::write_note(root.path(), "b.typ", "= B\n").unwrap();
        let (state, canonical) = open_state(root.path(), drafts.path());
        remember(&state, "a.typ", "= A\n");
        remember(&state, "b.typ", "= B\n");
        let released = map_open_paths(&state, vec!["a.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();

        // The same folder opens again. b.typ has no baseline any more, so a
        // save that was not forced is refused instead of trusting old state.
        {
            let mut gate = state.access.lock().unwrap();
            gate.set_workspace(Some(canonical));
        }
        assert!(save_note_in(&state, "b.typ", "= B edited\n", false).is_err());
        assert_eq!(
            std::fs::read_to_string(root.path().join("b.typ")).unwrap(),
            "= B\n"
        );
        // The released note kept its baseline under its absolute key, and the
        // page adopts it back to a relative key when the folder is open again.
        let adopted = map_open_paths(&state, released, false).unwrap();
        assert_eq!(adopted, ["a.typ"]);
        save_note_in(&state, &adopted[0], "= A edited\n", false).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.path().join("a.typ")).unwrap(),
            "= A edited\n"
        );
    }

    // covers: spec 0011 AC-40, picked loose files stay allowed and drafts
    // stay drafts after close folder
    #[test]
    fn close_workspace_keeps_loose_files_and_drafts() {
        let root = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        crate::files::write_note(elsewhere.path(), "loose.typ", "= L\n").unwrap();
        std::fs::write(drafts.path().join("szkic.typ"), "= S\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());
        let loose_key = state
            .access
            .lock()
            .unwrap()
            .allow_file(&elsewhere.path().join("loose.typ"))
            .unwrap();

        close_workspace_in(&state).unwrap();

        let gate = state.access.lock().unwrap();
        assert!(!gate.resolve(&loose_key).unwrap().in_workspace);
        let listed = crate::access::list_drafts_in(gate.drafts_dir());
        assert_eq!(listed.len(), 1);
        assert!(gate.resolve(&listed[0].path).unwrap().draft);
    }

    // covers: spec 0011 AC-8, sorted without case, Polish letters, spaces
    #[test]
    fn drafts_are_sorted_without_case_and_keep_their_names() {
        let drafts = tempfile::tempdir().unwrap();
        for name in ["Zebra.typ", "apple.typ", "Łódź notatki.typ", "Beta 2.typ"] {
            std::fs::write(drafts.path().join(name), "= x\n").unwrap();
        }
        let listed = crate::access::list_drafts_in(drafts.path());
        let names: Vec<&str> = listed.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(
            names,
            ["apple.typ", "Beta 2.typ", "Zebra.typ", "Łódź notatki.typ"]
        );
        let gate = crate::access::AccessGate::new(drafts.path().to_path_buf());
        for entry in &listed {
            assert!(gate.resolve(&entry.path).unwrap().draft, "{}", entry.path);
        }
    }

    // covers: spec 0011 AC-8, a path that is not a folder lists nothing, and the
    // list follows the drafts folder the gate uses after a move
    #[test]
    fn the_draft_list_follows_the_gate_drafts_folder() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        std::fs::write(first.path().join("one.typ"), "= 1\n").unwrap();
        std::fs::write(second.path().join("two.typ"), "= 2\n").unwrap();
        let file = first.path().join("one.typ");
        assert!(crate::access::list_drafts_in(&file).is_empty());

        let mut gate = crate::access::AccessGate::new(first.path().to_path_buf());
        assert_eq!(
            crate::access::list_drafts_in(gate.drafts_dir())[0].name,
            "one.typ"
        );
        gate.set_drafts(second.path().to_path_buf());
        let after = crate::access::list_drafts_in(gate.drafts_dir());
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].name, "two.typ");
    }

    // covers: spec 0011 AC-8, a note in a draft subfolder is not a draft, so
    // the gate refuses it unless it was picked
    #[test]
    fn a_note_in_a_drafts_subfolder_is_not_a_draft() {
        let drafts = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(drafts.path().join("sub")).unwrap();
        std::fs::write(drafts.path().join("sub").join("deep.typ"), "= d\n").unwrap();
        let gate = crate::access::AccessGate::new(drafts.path().to_path_buf());
        let key = crate::files::canonical_key(&drafts.path().join("sub").join("deep.typ")).unwrap();
        assert!(gate.resolve(&key).is_err());
        assert!(crate::access::list_drafts_in(drafts.path()).is_empty());
    }

    // covers: features 9 and 10 together, a broken settings file cannot block a note
    #[test]
    fn recording_a_recent_note_is_best_effort() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let settings_path = settings_dir.path().join("settings.json");
        std::fs::write(&settings_path, "{ broken").unwrap();
        crate::files::write_note(root.path(), "a.typ", "= Hi\n").unwrap();

        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path);
        // Must not panic or fail the caller: it returns nothing.
        remember_opened(&state, root.path(), "a.typ");
    }
    use crate::files::SAMPLE_TEXT;
    use crate::settings::PdfDefaults;
    use crate::typst_engine::Engine;
    use std::cell::RefCell;
    use std::path::{Path, PathBuf};

    /// Export with the default PDF settings, which never open the file.
    fn export(
        engine: &Engine,
        root: &Path,
        path: &str,
        source: &str,
    ) -> crate::error::AppResult<String> {
        export_open_note(engine, root, path, source, &PdfDefaults::default(), |_| {
            panic!("pdf_open is off by default")
        })
    }

    fn opening() -> PdfDefaults {
        PdfDefaults {
            open: true,
            ..PdfDefaults::default()
        }
    }

    // covers: spec 0010 AC-29, the opener gets the file Rust just wrote
    #[test]
    fn opens_the_written_pdf_when_pdf_open_is_on() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "notes/lecture.typ", "= Dobrze\n").unwrap();
        let opened = RefCell::new(Vec::<PathBuf>::new());
        let relative = export_open_note(
            &engine,
            dir.path(),
            "notes/lecture.typ",
            "= Dobrze\n",
            &opening(),
            |file| {
                opened.borrow_mut().push(file.to_path_buf());
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(relative, "notes/lecture.pdf");
        let opened = opened.into_inner();
        assert_eq!(opened.len(), 1);
        assert_eq!(
            std::fs::canonicalize(&opened[0]).unwrap(),
            std::fs::canonicalize(dir.path().join("notes").join("lecture.pdf")).unwrap()
        );
    }

    // covers: spec 0010 AC-29, a failure to open does not fail the export
    #[test]
    fn a_failed_open_still_returns_the_written_pdf() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "a.typ", "= Dobrze\n").unwrap();
        let relative = export_open_note(
            &engine,
            dir.path(),
            "a.typ",
            "= Dobrze\n",
            &opening(),
            |_| Err("no PDF viewer".to_string()),
        )
        .unwrap();
        assert_eq!(relative, "a.pdf");
        assert!(dir.path().join("a.pdf").is_file());
    }

    // covers: spec 0010 AC-29, a failed export opens nothing
    #[test]
    fn a_failed_export_opens_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "a.typ", "= Dobrze\n").unwrap();
        assert!(
            export_open_note(
                &engine,
                dir.path(),
                "a.typ",
                "#brak()\n",
                &opening(),
                |_| { panic!("nothing to open") }
            )
            .is_err()
        );
    }

    // covers: spec 0010, the note on disk stays byte for byte the same
    #[test]
    fn export_with_defaults_leaves_the_note_bytes_alone() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let text = "= Wykład\r\n\r\nTekst.\r\n";
        crate::files::write_note(dir.path(), "a.typ", text).unwrap();
        let before = std::fs::read(dir.path().join("a.typ")).unwrap();
        let defaults = PdfDefaults {
            paper: "A5".to_string(),
            margin_cm: 1.0,
            numbers: false,
            open: false,
        };
        export_open_note(&engine, dir.path(), "a.typ", text, &defaults, |_| Ok(())).unwrap();
        assert_eq!(std::fs::read(dir.path().join("a.typ")).unwrap(), before);
        let mut names: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names, ["a.pdf", "a.typ"]);
    }

    #[test]
    fn writes_a_pdf_beside_the_note() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "notes/lecture.typ", SAMPLE_TEXT).unwrap();
        let relative = export(&engine, dir.path(), "notes/lecture.typ", SAMPLE_TEXT).unwrap();
        assert_eq!(relative, "notes/lecture.pdf");
        let pdf = dir.path().join("notes").join("lecture.pdf");
        let bytes = std::fs::read(&pdf).unwrap();
        assert!(!bytes.is_empty());
        assert!(bytes.starts_with(b"%PDF"));
        // Export must not change the note on disk.
        let note = crate::files::read_note(dir.path(), "notes/lecture.typ").unwrap();
        assert_eq!(note.text, SAMPLE_TEXT);
    }

    // covers: feature 12, only a real Typst note may be exported
    #[test]
    fn refuses_to_export_a_missing_or_non_note_path() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        assert!(export(&engine, dir.path(), "notes/missing.typ", "= Hi\n").is_err());
        std::fs::write(dir.path().join("data.json"), "{}").unwrap();
        assert!(export(&engine, dir.path(), "data.json", "= Hi\n").is_err());
        assert!(!dir.path().join("data.pdf").exists());
    }

    #[test]
    fn a_broken_note_does_not_write_a_pdf() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "notes/lecture.typ", "= Dobrze\n").unwrap();
        let source = "= Łódź ąę\n\n#brak()\n";
        let expected = source.find("brak").unwrap().to_string();
        let message = export(&engine, dir.path(), "notes/lecture.typ", source)
            .unwrap_err()
            .to_string();
        assert!(message.contains(&expected), "{message}");
        assert!(message.contains("brak"), "{message}");
        assert!(!dir.path().join("notes").join("lecture.pdf").exists());
    }

    #[test]
    fn a_failed_export_leaves_an_existing_pdf_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        crate::files::write_note(dir.path(), "notes/lecture.typ", "= Dobrze\n").unwrap();
        export(&engine, dir.path(), "notes/lecture.typ", "= Dobrze\n").unwrap();
        let pdf = dir.path().join("notes").join("lecture.pdf");
        let before = std::fs::read(&pdf).unwrap();
        assert!(export(&engine, dir.path(), "notes/lecture.typ", "#brak()\n").is_err());
        assert_eq!(std::fs::read(&pdf).unwrap(), before);
    }

    #[test]
    fn a_path_outside_the_folder_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        assert!(export(&engine, dir.path(), "../lecture.typ", "= Hi\n").is_err());
    }

    // covers: spec 0014 AC-8, AC-9, index_note_refs gate checks
    #[test]
    fn index_note_refs_checks_access_gate_and_resolves_workspace_links() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let drafts = tempfile::tempdir().unwrap();
        crate::files::write_note(root.path(), "common.typ", "= Common <c>\n").unwrap();
        crate::files::write_note(root.path(), "notes/a.typ", "= A\n").unwrap();
        let outside = other.path().join("secret.typ");
        std::fs::write(&outside, "= Secret <s1>\n").unwrap();
        let (state, _) = open_state(root.path(), drafts.path());

        let src = "#include \"../common.typ\"\n= Heading\n";
        let ws_refs = index_note_refs_in(&state, "notes/a.typ", src).unwrap();
        assert_eq!(ws_refs.linked_files, vec!["common.typ"]);
        assert_eq!(ws_refs.targets.len(), 1);

        // Empty and template paths parse in memory with empty linked_files.
        let tpl_refs = index_note_refs_in(&state, "template:lecture.typ", src).unwrap();
        assert!(tpl_refs.linked_files.is_empty());
        assert_eq!(tpl_refs.targets.len(), 1);

        let empty_refs = index_note_refs_in(&state, "", src).unwrap();
        assert!(empty_refs.linked_files.is_empty());

        // Disallowed path outside workspace is refused.
        assert!(index_note_refs_in(&state, &outside.to_string_lossy(), src).is_err());

        // Allowed draft and loose notes parse in memory with empty linked_files.
        let draft = drafts.path().join("szkic.typ");
        std::fs::write(&draft, "= Draft\n").unwrap();
        let draft_refs = index_note_refs_in(&state, &draft.to_string_lossy(), src).unwrap();
        assert!(draft_refs.linked_files.is_empty());
        assert_eq!(draft_refs.targets.len(), 1);

        let loose_key = state.access.lock().unwrap().allow_file(&outside).unwrap();
        let loose_refs = index_note_refs_in(&state, &loose_key, src).unwrap();
        assert!(loose_refs.linked_files.is_empty());
        assert_eq!(loose_refs.targets.len(), 1);
    }

    // covers: spec 0015 AC-2, AC-6, personal dictionary updates affect spell checks via AppState
    #[test]
    fn user_dictionary_state_sync_updates_spellcheck_results() {
        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());

        let initial = super::user_dictionary_snapshot(&state).unwrap();
        let issues_before = crate::spellcheck::check_source("WYSITyp O'Wysityp", &initial).unwrap();
        assert_eq!(issues_before.len(), 2);

        let added = crate::dictionary::add_word(&settings_path, "WYSITyp").unwrap();
        let words = super::replace_user_dictionary(&state, added).unwrap();
        assert_eq!(words, vec!["WYSITyp"]);

        let added2 = crate::dictionary::add_word(&settings_path, "O\u{2019}Wysityp").unwrap();
        let words2 = super::replace_user_dictionary(&state, added2).unwrap();
        assert_eq!(words2, vec!["O'Wysityp", "WYSITyp"]);

        let synced = super::user_dictionary_snapshot(&state).unwrap();
        let issues_after = crate::spellcheck::check_source("WYSITyp O'Wysityp", &synced).unwrap();
        assert!(issues_after.is_empty());

        let removed = crate::dictionary::remove_word(&settings_path, "wysityp").unwrap();
        let words3 = super::replace_user_dictionary(&state, removed).unwrap();
        assert_eq!(words3, vec!["O'Wysityp"]);

        let after_remove = super::user_dictionary_snapshot(&state).unwrap();
        let issues_final =
            crate::spellcheck::check_source("WYSITyp O'Wysityp", &after_remove).unwrap();
        assert_eq!(issues_final.len(), 1);
        assert_eq!(issues_final[0].word, "WYSITyp");
    }

    // covers: spec 0015 AC-5, AC-6, AC-7
    #[test]
    fn list_dictionary_syncs_external_disk_edits_into_app_state_and_requires_ready_settings() {
        let unready = AppState::new();
        assert!(super::settings_file(&unready).is_err());

        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());

        // Simulate external edit to dictionary.txt (with BOM and CRLF).
        let dict_path = crate::dictionary::dictionary_path(&settings_path);
        std::fs::write(&dict_path, "\u{feff}Kwantyfikatorx\r\nO\u{2019}Connor\r\n").unwrap();

        let reloaded = crate::dictionary::list(&settings_path).unwrap();
        let words = super::replace_user_dictionary(&state, reloaded).unwrap();
        assert_eq!(words, vec!["Kwantyfikatorx", "O'Connor"]);

        let snap = super::user_dictionary_snapshot(&state).unwrap();
        assert!(
            crate::spellcheck::check_source("Kwantyfikatorx O'Connor", &snap)
                .unwrap()
                .is_empty()
        );
        let sugs = crate::spellcheck::suggest_word("Kwantyfikatory", "pl", &snap).unwrap();
        assert!(
            sugs.iter().any(|s| s == "Kwantyfikatorx"),
            "expected Kwantyfikatorx in {sugs:?}"
        );
    }

    // covers: spec 0015 AC-6, concurrent personal dictionary commands serialize disk I/O and cache
    #[test]
    fn concurrent_dictionary_commands_preserve_exact_disk_and_state_parity() {
        use std::sync::Arc;

        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let state = Arc::new(AppState::new());
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());

        tauri::async_runtime::block_on(async {
            for seed in ["KeepA", "KeepB", "DropA", "DropB", "DropC", "DropD"] {
                super::add_dictionary_word_in(&state, seed.to_string())
                    .await
                    .unwrap();
            }

            let mut handles = Vec::new();
            for added in [
                "AddedA", "AddedB", "AddedC", "AddedD", "AddedE", "AddedF", "AddedG", "AddedH",
            ] {
                let st = state.clone();
                let word = added.to_string();
                handles.push(tauri::async_runtime::spawn(async move {
                    super::add_dictionary_word_in(&st, word).await
                }));
            }
            for removed in ["DropA", "DropB", "DropC", "DropD"] {
                let st = state.clone();
                let word = removed.to_string();
                handles.push(tauri::async_runtime::spawn(async move {
                    super::remove_dictionary_word_in(&st, word).await
                }));
            }
            for _ in 0..8 {
                let st = state.clone();
                handles.push(tauri::async_runtime::spawn(async move {
                    super::list_dictionary_in(&st).await
                }));
            }
            // Concurrent read snapshots (as used by check_spelling/suggest_spelling) never block or fail.
            for _ in 0..8 {
                let st = state.clone();
                handles.push(tauri::async_runtime::spawn(async move {
                    super::user_dictionary_snapshot(&st).map(|d| d.words().to_vec())
                }));
            }

            for handle in handles {
                handle.await.unwrap().unwrap();
            }
        });

        let expected: Vec<String> = [
            "AddedA", "AddedB", "AddedC", "AddedD", "AddedE", "AddedF", "AddedG", "AddedH",
            "KeepA", "KeepB",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        let disk = crate::dictionary::list(&settings_path).unwrap();
        let cached = super::user_dictionary_snapshot(&state).unwrap();
        assert_eq!(disk.words(), expected.as_slice());
        assert_eq!(cached.words(), expected.as_slice());

        let leftovers: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|entry| {
                let name = entry.ok()?.file_name().to_string_lossy().into_owned();
                name.ends_with(".tmp").then_some(name)
            })
            .collect();
        assert!(leftovers.is_empty(), "leftover temp files: {leftovers:?}");
    }

    // covers: spec 0018 AC-3, AC-4, AC-5, open_recent_folder switches by index and drops missing folders cleanly
    #[test]
    fn recent_folders_lists_opens_by_index_and_drops_missing_entries() {
        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let ws_a = dir.path().join("Semestr 3");
        let ws_b = dir.path().join("Semestr 2");
        std::fs::create_dir_all(&ws_a).unwrap();
        std::fs::create_dir_all(&ws_b).unwrap();
        std::fs::write(ws_a.join("a.typ"), "= A\n").unwrap();
        std::fs::write(ws_b.join("b.typ"), "= B\n").unwrap();

        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());

        let info_a = super::activate_workspace(&state, &ws_a).unwrap();
        assert_eq!(info_a.root_name, "Semestr 3");
        let info_b = super::activate_workspace(&state, &ws_b).unwrap();
        assert_eq!(info_b.root_name, "Semestr 2");

        let listed = super::list_recent_folders_in(&state).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].index, 0);
        assert_eq!(listed[0].name, "Semestr 2");
        assert!(listed[0].active);
        assert_eq!(listed[1].index, 1);
        assert_eq!(listed[1].name, "Semestr 3");
        assert!(!listed[1].active);

        // Open Semestr 3 by index 1 -> becomes active and moves to index 0.
        let switched = super::open_recent_folder_in(&state, 1).unwrap();
        assert_eq!(switched.root_name, "Semestr 3");
        assert_eq!(switched.notes, vec!["a.typ".to_string()]);
        let after_switch = super::list_recent_folders_in(&state).unwrap();
        assert_eq!(after_switch[0].name, "Semestr 3");
        assert!(after_switch[0].active);
        assert_eq!(after_switch[1].name, "Semestr 2");
        assert!(!after_switch[1].active);

        // Delete Semestr 2 on disk, then try opening index 1 -> returns missing error, drops entry, keeps active ws.
        std::fs::remove_dir_all(&ws_b).unwrap();
        let err = super::open_recent_folder_in(&state, 1).unwrap_err();
        assert_eq!(err, "recent-folder-missing");
        let after_drop = super::list_recent_folders_in(&state).unwrap();
        assert_eq!(after_drop.len(), 1);
        assert_eq!(after_drop[0].name, "Semestr 3");
        assert!(after_drop[0].active);

        // Out-of-bounds index returns missing error cleanly.
        assert_eq!(
            super::open_recent_folder_in(&state, 99).unwrap_err(),
            "recent-folder-missing"
        );
    }

    // covers: spec 0019 AC-1 to AC-5, duplicate_note registers baseline and resolve_reveal_target enforces AccessGate
    #[test]
    fn duplicate_note_and_reveal_target_enforce_access_gate() {
        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let ws = dir.path().join("Notes");
        let sub = ws.join("Fizyka");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("lab1.typ"), "= Lab 1\r\n").unwrap();
        let outside = dir.path().join("outside.typ");
        std::fs::write(&outside, "= Secret\n").unwrap();

        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path);
        super::activate_workspace(&state, &ws).unwrap();

        let dup = super::duplicate_note_in(&state, "Fizyka/lab1.typ").unwrap();
        assert_eq!(dup.path, "Fizyka/lab1-kopia.typ");
        assert!(sub.join("lab1-kopia.typ").is_file());

        // Baseline is registered: saving the duplicated note immediately succeeds without force.
        let saved =
            super::save_note_in(&state, "Fizyka/lab1-kopia.typ", "= Lab 1 edited\r\n", false)
                .unwrap();
        assert_eq!(saved.byte_len, "= Lab 1 edited\r\n".len() as u32);

        // Refuses duplicating non-.typ files, unallowed outside paths, or traversal.
        std::fs::write(sub.join("notes.md"), "# md").unwrap();
        assert!(super::duplicate_note_in(&state, "Fizyka/notes.md").is_err());
        assert!(super::duplicate_note_in(&state, &outside.to_string_lossy()).is_err());
        assert!(super::duplicate_note_in(&state, "../outside.typ").is_err());

        // Reveal target resolves root, subfolder, and note, while refusing outside paths.
        assert_eq!(
            super::resolve_reveal_target(&state, "").unwrap(),
            crate::files::canonical_root(&ws).unwrap()
        );
        assert_eq!(
            super::resolve_reveal_target(&state, "Fizyka").unwrap(),
            crate::files::canonical_root(&sub).unwrap()
        );
        assert_eq!(
            super::resolve_reveal_target(&state, "Fizyka/lab1-kopia.typ").unwrap(),
            crate::files::canonical_root(&sub.join("lab1-kopia.typ")).unwrap()
        );
        assert!(super::resolve_reveal_target(&state, &outside.to_string_lossy()).is_err());
    }

    // covers: spec 0021 AC-4, lifecycle hooks keep metadata in sync across rename, duplicate, delete, and drafts
    #[test]
    fn lifecycle_commands_keep_metadata_in_sync_and_tolerate_corrupt_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("config");
        std::fs::create_dir_all(&config).unwrap();
        let settings_path = config.join("settings.json");
        std::fs::write(&settings_path, "{\n  \"locale\": \"pl\"\n}\n").unwrap();
        let drafts = dir.path().join("drafts");
        std::fs::create_dir_all(&drafts).unwrap();
        let ws = dir.path().join("Notes");
        let sub = ws.join("Analiza");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("w1.typ"), "= W1\n").unwrap();

        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());
        state.access.lock().unwrap().set_drafts(drafts.clone());
        super::activate_workspace(&state, &ws).unwrap();

        super::set_item_deco_in(&state, "Analiza", Some("sigma".into()), Some("blue".into()))
            .unwrap();
        super::create_and_assign_tag_in(&state, "Analiza/w1.typ", "Analiza", "blue").unwrap();

        // Duplicate clones metadata to the new file.
        let dup = super::duplicate_note_in(&state, "Analiza/w1.typ").unwrap();
        assert_eq!(dup.path, "Analiza/w1-kopia.typ");
        let snap = super::get_metadata_in(&state).unwrap();
        assert_eq!(snap.tags["Analiza/w1-kopia.typ"], vec!["Analiza"]);

        // Rename folder moves folder deco and both child notes' tags.
        super::rename_entry_in(&state, "Analiza", "Rachunek").unwrap();
        let snap = super::get_metadata_in(&state).unwrap();
        assert_eq!(snap.deco["Rachunek"].icon.as_deref(), Some("sigma"));
        assert_eq!(snap.tags["Rachunek/w1.typ"], vec!["Analiza"]);
        assert_eq!(snap.tags["Rachunek/w1-kopia.typ"], vec!["Analiza"]);

        // Delete removes folder and descendant metadata.
        super::delete_entry_in(&state, "Rachunek").unwrap();
        let snap = super::get_metadata_in(&state).unwrap();
        assert!(snap.deco.is_empty());
        assert!(snap.tags.is_empty());
        assert_eq!(snap.global_tag_counts["Analiza"], 0);

        // Draft create -> decorate -> discard clears metadata; recreating draft stays clean.
        let draft = super::create_draft_in(&state).unwrap();
        super::set_item_deco_in(
            &state,
            &draft.path,
            Some("star".into()),
            Some("amber".into()),
        )
        .unwrap();
        assert_eq!(
            super::get_metadata_in(&state).unwrap().deco[&draft.path]
                .icon
                .as_deref(),
            Some("star")
        );
        super::discard_draft_in(&state, &draft.path).unwrap();
        let draft2 = super::create_draft_in(&state).unwrap();
        assert!(
            !super::get_metadata_in(&state)
                .unwrap()
                .deco
                .contains_key(&draft2.path)
        );

        // Best-effort guarantee: a corrupt metadata.json never blocks a file rename or delete.
        let meta_file = config.join("metadata.json");
        std::fs::write(&meta_file, "{ corrupt").unwrap();
        std::fs::write(ws.join("ok.typ"), "= OK\n").unwrap();
        super::rename_entry_in(&state, "ok.typ", "ok2.typ").unwrap();
        assert!(ws.join("ok2.typ").is_file());
        super::delete_entry_in(&state, "ok2.typ").unwrap();
        assert!(!ws.join("ok2.typ").exists());
    }

    // covers: spec 0021 AC-3, AC-4, single note rename and delete, close and reopen, and a stale draft entry
    #[test]
    fn metadata_follows_note_rename_survives_close_and_reopen_and_clears_stale_drafts() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("config");
        std::fs::create_dir_all(&config).unwrap();
        let settings_path = config.join("settings.json");
        std::fs::write(&settings_path, "{\n  \"locale\": \"pl\"\n}\n").unwrap();
        let drafts = dir.path().join("drafts");
        std::fs::create_dir_all(&drafts).unwrap();
        let ws = dir.path().join("Notes");
        std::fs::create_dir_all(&ws).unwrap();
        std::fs::write(ws.join("a.typ"), "= A\n").unwrap();
        std::fs::write(ws.join("b.typ"), "= B\n").unwrap();

        let state = AppState::new();
        *state.settings_file.lock().unwrap() = Some(settings_path.clone());
        state.access.lock().unwrap().set_drafts(drafts.clone());
        super::activate_workspace(&state, &ws).unwrap();

        super::create_and_assign_tag_in(&state, "a.typ", "Egzamin", "red").unwrap();
        super::set_item_deco_in(&state, "b.typ", Some("star".into()), None).unwrap();

        // Renaming one note carries its tags; deleting another removes only its entry.
        super::rename_entry_in(&state, "a.typ", "c.typ").unwrap();
        super::delete_entry_in(&state, "b.typ").unwrap();
        let snap = super::get_metadata_in(&state).unwrap();
        assert_eq!(snap.tags["c.typ"], vec!["Egzamin"]);
        assert!(!snap.tags.contains_key("a.typ"));
        assert!(snap.deco.is_empty());

        // Close: the released tab shows under its canonical key; reopen restores the relative key.
        let released = map_open_paths(&state, vec!["c.typ".to_string()], true).unwrap();
        close_workspace_in(&state).unwrap();
        let snap = super::get_metadata_in(&state).unwrap();
        assert_eq!(snap.tags[&released[0]], vec!["Egzamin"]);
        assert!(!snap.tags.contains_key("c.typ"));
        super::activate_workspace(&state, &ws).unwrap();
        let snap = super::get_metadata_in(&state).unwrap();
        assert_eq!(snap.tags["c.typ"], vec!["Egzamin"]);

        // A draft file removed outside the app leaves an entry; a new draft at that path starts clean.
        let draft = super::create_draft_in(&state).unwrap();
        super::set_item_deco_in(&state, &draft.path, Some("bulb".into()), None).unwrap();
        std::fs::remove_file(&draft.path).unwrap();
        let again = super::create_draft_in(&state).unwrap();
        assert_eq!(again.path, draft.path, "the draft name is reused");
        assert!(
            !super::get_metadata_in(&state)
                .unwrap()
                .deco
                .contains_key(&again.path)
        );
    }
}
