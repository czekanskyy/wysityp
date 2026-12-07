//! Pictures and links the editor asks Rust to touch.
//!
//! The page never reads or writes a file itself. Image bytes are checked
//! against the open notes folder. A link opens only for http, https, or mailto.

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::error::AppError;
use crate::files::{self, NoteImageEntry};

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NoteImageBytes {
    pub bytes: Vec<u8>,
    pub mime: String,
}

#[tauri::command]
#[specta::specta]
pub fn read_note_image(
    state: State<'_, AppState>,
    path: String,
    image_path: String,
) -> Result<NoteImageBytes, String> {
    let (root, note_path) = {
        let gate = state
            .access
            .lock()
            .map_err(|_| "access lock was poisoned".to_string())?;
        let resolved = gate.resolve(&path).map_err(String::from)?;
        (resolved.root.clone(), resolved.relative)
    };
    let (bytes, mime) =
        files::read_note_image(&root, &note_path, &image_path).map_err(String::from)?;
    Ok(NoteImageBytes {
        bytes,
        mime: mime.to_string(),
    })
}

/// List raster images available to `path` (spec 0016, AC-6).
#[tauri::command]
#[specta::specta]
pub async fn list_note_images(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<NoteImageEntry>, String> {
    let (root, note_path, in_workspace) = {
        let gate = state
            .access
            .lock()
            .map_err(|_| "access lock was poisoned".to_string())?;
        let resolved = gate.resolve(&path).map_err(String::from)?;
        (
            resolved.root.clone(),
            resolved.relative,
            resolved.in_workspace,
        )
    };
    tauri::async_runtime::spawn_blocking(move || {
        files::list_note_images(&root, &note_path, in_workspace).map_err(String::from)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Open a native raster image picker and reuse or copy the chosen file into
/// `{stem}.assets/` (spec 0016, AC-7). Cancelling returns `Ok(None)`.
#[tauri::command]
#[specta::specta]
pub async fn pick_note_image(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Option<NoteImageEntry>, String> {
    let (root, note_path, in_workspace) = {
        let gate = state
            .access
            .lock()
            .map_err(|_| "access lock was poisoned".to_string())?;
        let resolved = gate.resolve(&path).map_err(String::from)?;
        (
            resolved.root.clone(),
            resolved.relative,
            resolved.in_workspace,
        )
    };
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp"])
            .blocking_pick_file();
        let Some(picked) = picked else {
            return Ok(None);
        };
        let picked_abs = picked
            .into_path()
            .map_err(|err| AppError::Message(err.to_string()).to_string())?;
        files::resolve_or_copy_picked_image(&root, &note_path, in_workspace, &picked_abs)
            .map(Some)
            .map_err(String::from)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// `http`, `https`, and `mailto` only. Anything else is refused before the opener.
pub fn allowed_link(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.len() > 2000 {
        return false;
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
}

#[tauri::command]
#[specta::specta]
pub fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !allowed_link(&url) {
        return Err("link-refused".to_string());
    }
    app.opener()
        .open_url(url.trim(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_allow_only_web_and_mail() {
        assert!(allowed_link("https://example.com/a"));
        assert!(allowed_link("HTTP://example.com"));
        assert!(allowed_link("mailto:a@b.c"));
        assert!(!allowed_link("javascript:alert(1)"));
        assert!(!allowed_link("file:///c:/note.typ"));
        assert!(!allowed_link("https://bad host"));
        assert!(!allowed_link("notes/a.typ"));
    }

    // covers: spec 0016 AC-6, AC-19
    #[test]
    fn access_gate_rejects_template_and_unallowed_paths_for_image_listing() {
        let drafts = tempfile::tempdir().unwrap();
        let gate = crate::access::AccessGate::new(drafts.path().to_path_buf());
        assert!(gate.resolve("").is_err());
        assert!(gate.resolve("template:lecture").is_err());
        assert!(gate.resolve("nonexistent.typ").is_err());
    }
}
