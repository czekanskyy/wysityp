use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Map, Value};
use specta::Type;

use crate::error::{AppError, AppResult};
use crate::files;
use crate::symbols;

mod keys;

pub use keys::SettingChange;
use keys::{
    ACCENTS, ALIGNS, AUTOSAVE_DELAYS, DEFAULT_ACCENT, DEFAULT_ALIGN, DEFAULT_AUTOSAVE_DELAY,
    DEFAULT_LINE_HEIGHT, DEFAULT_PDF_MARGIN, DEFAULT_PDF_PAPER, DEFAULT_RENDER_SIZE,
    DEFAULT_SOURCE_SIZE, DEFAULT_TOOLBAR, DEFAULT_UI_SIZE, DEFAULT_UI_STYLE, DEFAULT_VIEW,
    LINE_HEIGHT, PDF_MARGIN, PDF_PAPERS, RENDER_SIZE, SOURCE_SIZE, TOOLBARS, UI_SIZES, UI_STYLES,
    VIEWS, is_valid_binding, resolved_bool, resolved_choice_number, resolved_grid,
};

pub const DEFAULT_LOCALE: &str = "pl";
pub const LOCALES: [&str; 2] = ["pl", "en"];
pub const DEFAULT_THEME: &str = "system";
pub const THEMES: [&str; 3] = ["system", "light", "dark"];
pub const DEFAULT_PAGE_COLOR: &str = "white";
pub const PAGE_COLORS: [&str; 4] = ["white", "beige", "graphite", "oled"];
pub const DEFAULT_SOURCE_FONT: &str = "JetBrains Mono";
pub const DEFAULT_RENDER_FONT: &str = "Inter";
pub const RECENT_LIMIT: usize = 10;
const MAX_FONT_CHARS: usize = 200;

/// What the page is allowed to see. Recent notes stay on their own
/// command so the workspace identity never travels to the page.
/// `source_font` and `render_font` are editor families only. Every field
/// is the resolved value of one key in the settings file: a missing or
/// illegal stored value is read as the shipped default and left on disk.
///
/// `drafts_dir` is the stored folder when it is a non empty absolute path,
/// else an empty string (the app data default). `drafts_dir_in_use` is the folder
/// the access gate really uses this session. Rust commands fill it in;
/// the settings reader leaves it empty. `keys` holds only the valid
/// shortcut entries, an empty string meaning the shortcut was removed.
#[derive(Debug, Clone, Serialize, Type)]
pub struct Settings {
    pub locale: String,
    pub theme: String,
    pub page_color: String,
    pub page_follow: bool,
    pub accent: String,
    pub ui_size: String,
    pub source_font: String,
    pub render_font: String,
    #[specta(type = u32)]
    pub source_size: f64,
    pub ligatures: bool,
    #[specta(type = u32)]
    pub render_size: f64,
    #[specta(type = u32)]
    pub line_height: f64,
    pub align: String,
    pub view: String,
    pub line_numbers: bool,
    pub wrap: bool,
    pub autopair: bool,
    pub list_continue: bool,
    pub autocomplete: bool,
    pub autosave: bool,
    #[specta(type = u32)]
    pub autosave_delay: f64,
    pub restore_tabs: bool,
    pub pdf_paper: String,
    #[specta(type = u32)]
    pub pdf_margin: f64,
    pub pdf_numbers: bool,
    pub pdf_open: bool,
    pub packages_online: bool,
    pub drafts_dir: String,
    pub drafts_dir_in_use: String,
    pub keys: BTreeMap<String, String>,
    pub preview_tabs: bool,
    pub confirm_delete: bool,
    pub spellcheck: bool,
    pub toolbar: String,
    pub status_bar: bool,
    pub ui_style: String,
    pub top_autohide: bool,
    pub sb_autohide: bool,
    pub status_autohide: bool,
    pub vtb_autohide: bool,
    /// The Typst engine version, fixed at build time from `Cargo.lock`.
    pub typst_version: String,
}

impl Default for Settings {
    fn default() -> Self {
        settings_view(&SettingsFile::new_default())
    }
}

/// One folder's recent notes. `stored_key` is the map key as it sits in
/// the file. `key` is that string normalized for lookup. `paths` is the
/// normalized list. `raw_list` is the array as stored, so a write that
/// touches a different folder can put this one back unchanged.
#[derive(Debug, Clone)]
struct FolderRecent {
    stored_key: String,
    key: String,
    paths: Vec<String>,
    raw_list: Vec<Value>,
    changed: bool,
}

impl FolderRecent {
    fn mark_changed(&mut self) {
        // A list we rewrite is stored under the normalized key.
        self.stored_key = self.key.clone();
        self.changed = true;
    }
}

/// Recents loaded from the settings file.
///
/// Accepted shapes are the `workspaces` map and the old single list
/// (`workspace` + `paths`). A missing field is an empty map.
/// `bad_shape` is set for every other value. The list read is the only
/// caller that reports it. Writers that own a different field leave the
/// original JSON in [`SettingsFile::object`].
#[derive(Debug, Clone)]
struct RecentNotes {
    bad_shape: bool,
    folders: Vec<FolderRecent>,
}

impl RecentNotes {
    fn valid_empty() -> Self {
        Self {
            bad_shape: false,
            folders: Vec::new(),
        }
    }

    fn bad() -> Self {
        Self {
            bad_shape: true,
            folders: Vec::new(),
        }
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        self.folders.iter().position(|folder| folder.key == key)
    }

    /// The on-disk `recent_notes` object. Untouched folders keep the
    /// array they were loaded with, including entries this folder's
    /// writer is not allowed to clean.
    fn to_value(&self) -> Value {
        let mut workspaces = Map::new();
        for folder in &self.folders {
            let list = if folder.changed {
                Value::Array(folder.paths.iter().cloned().map(Value::String).collect())
            } else {
                Value::Array(folder.raw_list.clone())
            };
            let _ = workspaces.insert(folder.stored_key.clone(), list);
        }
        let mut recent = Map::new();
        let _ = recent.insert("workspaces".to_string(), Value::Object(workspaces));
        Value::Object(recent)
    }
}

/// The settings file as one JSON object.
///
/// Every writer loads this, changes only the fields it owns, and writes
/// the object back through [`files::write_atomically`]. `locale`,
/// `theme`, `page_color`, and `recent_notes` are the fields this module
/// understands. `source_font` and `render_font` are written only by
/// [`set_fonts`]. Anything else stays in `object` and rides along.
#[derive(Debug, Clone)]
struct SettingsFile {
    locale: String,
    object: Map<String, Value>,
    recent: RecentNotes,
}

impl SettingsFile {
    fn new_default() -> Self {
        let mut object = Map::new();
        let _ = object.insert(
            "locale".to_string(),
            Value::String(DEFAULT_LOCALE.to_string()),
        );
        Self {
            locale: DEFAULT_LOCALE.to_string(),
            object,
            recent: RecentNotes::valid_empty(),
        }
    }
}

pub fn settings_path(config_dir: &Path) -> PathBuf {
    config_dir.join("settings.json")
}

pub fn load_settings(path: &Path) -> AppResult<Settings> {
    Ok(settings_view(&load_file(path)?))
}

/// Read `locale` for a new note. A missing or unreadable file is an error
/// and this function does not create or rewrite the settings file.
pub fn load_settings_for_create(path: &Path) -> AppResult<Settings> {
    let text = std::fs::read_to_string(path).map_err(|err| AppError::io(path, err))?;
    Ok(settings_view(&parse_settings(&text)?))
}

pub fn set_locale(path: &Path, locale: &str) -> AppResult<Settings> {
    if !LOCALES.contains(&locale) {
        return Err(AppError::BadLocale(locale.to_string()));
    }
    let mut file = load_file(path)?;
    file.locale = locale.to_string();
    let _ = file
        .object
        .insert("locale".to_string(), Value::String(file.locale.clone()));
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// Write only `theme`. A value outside `system`, `light`, and `dark`
/// leaves the file untouched.
pub fn set_theme(path: &Path, theme: &str) -> AppResult<Settings> {
    if !THEMES.contains(&theme) {
        return Err(AppError::BadTheme(theme.to_string()));
    }
    let mut file = load_file(path)?;
    let _ = file
        .object
        .insert("theme".to_string(), Value::String(theme.to_string()));
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// Write only `page_color`. A value outside the four page colours
/// leaves the file untouched.
pub fn set_page_color(path: &Path, page_color: &str) -> AppResult<Settings> {
    if !PAGE_COLORS.contains(&page_color) {
        return Err(AppError::BadPageColor(page_color.to_string()));
    }
    let mut file = load_file(path)?;
    let _ = file.object.insert(
        "page_color".to_string(),
        Value::String(page_color.to_string()),
    );
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// Write only the two editor font names. An empty, too long, or illegal
/// name (quote, apostrophe, comma, or a control character) leaves the
/// file untouched. The names are trimmed before they are stored.
pub fn set_fonts(path: &Path, source_font: &str, render_font: &str) -> AppResult<Settings> {
    let source_font = checked_font_name(source_font)?;
    let render_font = checked_font_name(render_font)?;
    let mut file = load_file(path)?;
    let _ = file
        .object
        .insert("source_font".to_string(), Value::String(source_font));
    let _ = file
        .object
        .insert("render_font".to_string(), Value::String(render_font));
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

fn checked_font_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    let illegal = trimmed.is_empty()
        || trimmed.chars().count() > MAX_FONT_CHARS
        || trimmed
            .chars()
            .any(|ch| ch == '"' || ch == '\'' || ch == ',' || ch.is_control());
    if illegal {
        return Err(AppError::BadFont(name.to_string()));
    }
    Ok(trimmed.to_string())
}

/// Write one simple key. A value a reader would not accept (wrong enum
/// word, out of range, off its grid) is refused with `BadSetting` and
/// leaves the file untouched. Only that key changes. Unknown keys and
/// every other key ride along unchanged.
///
/// Writers read, change, and write the file with no lock. They rely on
/// the sync Tauri commands that call them running one at a time on the
/// main thread, so keep those commands sync.
pub fn set_setting(path: &Path, change: &SettingChange) -> AppResult<Settings> {
    let (key, value) = change.checked()?;
    let mut file = load_file(path)?;
    let _ = file.object.insert(key.to_string(), value);
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// Write only `drafts_dir`. A path that is empty or not absolute is refused
/// with `BadSetting` and the file is untouched. Moving the drafts is the
/// caller's job; this only stores the folder.
pub fn set_drafts_dir(path: &Path, folder: &Path) -> AppResult<Settings> {
    let text = folder.to_string_lossy().to_string();
    if text.is_empty() || !folder.is_absolute() {
        return Err(AppError::BadSetting {
            key: "drafts_dir".to_string(),
        });
    }
    let mut file = load_file(path)?;
    let _ = file
        .object
        .insert("drafts_dir".to_string(), Value::String(text));
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// The settings file exactly as it is on disk, for the read only viewer.
/// A missing file is `None`, and nothing is created or written.
pub fn read_raw(path: &Path) -> AppResult<Option<String>> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(AppError::io(path, err)),
    }
}

/// Write only `keys`, the full shortcut override map the page wants.
///
/// Every entry must be a valid binding or the whole map is refused with
/// `BadShortcut` and the file is untouched. The reader hands the page only
/// valid entries, so an entry already in the file that the reader would
/// ignore (a bad action id or a bad combination) is one the page never
/// saw. Those stay in the file beside the new map. A sent entry replaces
/// a stored one with the same id.
pub fn set_keys(path: &Path, keys: &BTreeMap<String, String>) -> AppResult<Settings> {
    if let Some(id) = keys
        .iter()
        .find(|(id, combo)| !is_valid_binding(id, combo))
        .map(|(id, _)| id)
    {
        return Err(AppError::BadShortcut { id: id.clone() });
    }
    let mut file = load_file(path)?;
    let mut next = Map::new();
    if let Some(Value::Object(stored)) = file.object.get("keys") {
        for (id, value) in stored {
            let readable = matches!(value, Value::String(combo) if is_valid_binding(id, combo));
            if !readable {
                let _ = next.insert(id.clone(), value.clone());
            }
        }
    }
    for (id, combo) in keys {
        let _ = next.insert(id.clone(), Value::String(combo.clone()));
    }
    let _ = file.object.insert("keys".to_string(), Value::Object(next));
    save_file(path, &file)?;
    Ok(settings_view(&file))
}

/// The PDF page defaults and the open switch, resolved. A PDF export reads
/// these and nothing else from the settings file.
#[derive(Debug, Clone, PartialEq)]
pub struct PdfDefaults {
    /// `A4`, `A5`, or `Letter`.
    pub paper: String,
    pub margin_cm: f64,
    pub numbers: bool,
    pub open: bool,
}

impl Default for PdfDefaults {
    fn default() -> Self {
        pdf_view(&Map::new())
    }
}

/// Read only the four PDF keys. A missing file reads as the defaults and is
/// not created. A broken file is an error, as for every other reader.
pub fn pdf_defaults(path: &Path) -> AppResult<PdfDefaults> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(pdf_view(&parse_settings(&text)?.object)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(PdfDefaults::default()),
        Err(err) => Err(AppError::io(path, err)),
    }
}

fn pdf_view(object: &Map<String, Value>) -> PdfDefaults {
    PdfDefaults {
        paper: resolved_setting(
            object,
            "pdf_paper",
            PDF_PAPERS.as_slice(),
            DEFAULT_PDF_PAPER,
        ),
        margin_cm: resolved_grid(object, "pdf_margin", &PDF_MARGIN, DEFAULT_PDF_MARGIN),
        numbers: resolved_bool(object, "pdf_numbers", true),
        open: resolved_bool(object, "pdf_open", false),
    }
}

fn settings_view(file: &SettingsFile) -> Settings {
    let object = &file.object;
    let pdf = pdf_view(object);
    Settings {
        locale: file.locale.clone(),
        theme: resolved_setting(object, "theme", THEMES.as_slice(), DEFAULT_THEME),
        page_color: resolved_setting(
            object,
            "page_color",
            PAGE_COLORS.as_slice(),
            DEFAULT_PAGE_COLOR,
        ),
        page_follow: resolved_bool(object, "page_follow", false),
        accent: resolved_setting(object, "accent", ACCENTS.as_slice(), DEFAULT_ACCENT),
        ui_size: resolved_setting(object, "ui_size", UI_SIZES.as_slice(), DEFAULT_UI_SIZE),
        source_font: resolved_font(object, "source_font", DEFAULT_SOURCE_FONT),
        render_font: resolved_font(object, "render_font", DEFAULT_RENDER_FONT),
        source_size: resolved_grid(object, "source_size", &SOURCE_SIZE, DEFAULT_SOURCE_SIZE),
        ligatures: resolved_bool(object, "ligatures", false),
        render_size: resolved_grid(object, "render_size", &RENDER_SIZE, DEFAULT_RENDER_SIZE),
        line_height: resolved_grid(object, "line_height", &LINE_HEIGHT, DEFAULT_LINE_HEIGHT),
        align: resolved_setting(object, "align", ALIGNS.as_slice(), DEFAULT_ALIGN),
        view: resolved_setting(object, "view", VIEWS.as_slice(), DEFAULT_VIEW),
        line_numbers: resolved_bool(object, "line_numbers", true),
        wrap: resolved_bool(object, "wrap", true),
        autopair: resolved_bool(object, "autopair", true),
        list_continue: resolved_bool(object, "list_continue", true),
        autocomplete: resolved_bool(object, "autocomplete", true),
        autosave: resolved_bool(object, "autosave", true),
        autosave_delay: resolved_choice_number(
            object,
            "autosave_delay",
            AUTOSAVE_DELAYS.as_slice(),
            DEFAULT_AUTOSAVE_DELAY,
        ),
        restore_tabs: resolved_bool(object, "restore_tabs", true),
        pdf_paper: pdf.paper,
        pdf_margin: pdf.margin_cm,
        pdf_numbers: pdf.numbers,
        pdf_open: pdf.open,
        packages_online: resolved_bool(object, "packages_online", true),
        drafts_dir: resolved_drafts_dir(object),
        drafts_dir_in_use: String::new(),
        keys: resolved_keys(object),
        preview_tabs: resolved_bool(object, "preview_tabs", true),
        confirm_delete: resolved_bool(object, "confirm_delete", true),
        spellcheck: resolved_bool(object, "spellcheck", true),
        toolbar: resolved_setting(object, "toolbar", TOOLBARS.as_slice(), DEFAULT_TOOLBAR),
        status_bar: resolved_bool(object, "status_bar", true),
        ui_style: resolved_setting(object, "ui_style", UI_STYLES.as_slice(), DEFAULT_UI_STYLE),
        top_autohide: resolved_bool(object, "top_autohide", false),
        sb_autohide: resolved_bool(object, "sb_autohide", false),
        status_autohide: resolved_bool(object, "status_autohide", false),
        vtb_autohide: resolved_bool(object, "vtb_autohide", true),
        typst_version: env!("TYPST_VERSION").to_string(),
    }
}

/// The stored drafts folder when it is a non empty absolute path. Anything
/// else reads as an empty string, which means the app data default. This does not
/// check the disk; the start up code decides if the folder is usable.
fn resolved_drafts_dir(object: &Map<String, Value>) -> String {
    match object.get("drafts_dir") {
        Some(Value::String(value)) if !value.is_empty() && Path::new(value).is_absolute() => {
            value.clone()
        }
        _ => String::new(),
    }
}

/// Only the valid shortcut entries. A `keys` value that is not an object
/// reads as empty. A bad entry is ignored on its own and stays on disk.
fn resolved_keys(object: &Map<String, Value>) -> BTreeMap<String, String> {
    let Some(Value::Object(stored)) = object.get("keys") else {
        return BTreeMap::new();
    };
    stored
        .iter()
        .filter_map(|(id, value)| match value {
            Value::String(combo) if is_valid_binding(id, combo) => {
                Some((id.clone(), combo.clone()))
            }
            _ => None,
        })
        .collect()
}

/// A missing key, a value that is not a string, or an illegal family
/// reads as `fallback`. This does not write the object.
fn resolved_font(object: &Map<String, Value>, key: &str, fallback: &str) -> String {
    match object.get(key) {
        Some(Value::String(value)) => {
            checked_font_name(value).unwrap_or_else(|_| fallback.to_string())
        }
        _ => fallback.to_string(),
    }
}

/// A missing key, a value that is not a string, or a string outside
/// `allowed` reads as `fallback`. This does not write the object.
fn resolved_setting(
    object: &Map<String, Value>,
    key: &str,
    allowed: &[&str],
    fallback: &str,
) -> String {
    match object.get(key) {
        Some(Value::String(value)) if allowed.contains(&value.as_str()) => value.clone(),
        _ => fallback.to_string(),
    }
}

/// Remember a note the student just opened. Newest first, duplicates
/// collapsed, capped at [`RECENT_LIMIT`]. Only the open folder's list
/// changes. An unknown recents shape counts as an empty map, so this
/// write still records the note.
pub fn record_recent(settings_path: &Path, root: &Path, relative: &str) -> AppResult<Vec<String>> {
    let relative = normalize_note(relative)?;
    let resolved = files::resolve_inside_root(root, &relative)?;
    if !is_typ_file(&resolved) {
        return Err(AppError::InvalidName(relative));
    }
    let mut file = load_file(settings_path)?;
    if file.recent.bad_shape {
        file.recent = RecentNotes::valid_empty();
    }
    let key = workspace_key(root)?;
    let listed = {
        let index = folder_index(&mut file.recent, &key);
        let folder = &mut file.recent.folders[index];
        folder.paths.retain(|path| !same_note(path, &relative));
        folder.paths.insert(0, relative);
        folder.paths.truncate(RECENT_LIMIT);
        folder.mark_changed();
        folder.paths.clone()
    };
    store_recent(&mut file);
    save_file(settings_path, &file)?;
    Ok(listed)
}

/// Recent notes for the open folder, newest first.
///
/// A path that is missing, escapes the folder, or is not a `.typ` file
/// is dropped from that folder's list. Other folders stay as stored.
/// An unknown recents shape is an error from this function only.
pub fn list_recent(settings_path: &Path, root: &Path) -> AppResult<Vec<String>> {
    let mut file = load_file(settings_path)?;
    if file.recent.bad_shape {
        return Err(AppError::Message(
            "recent notes are not in a known shape".to_string(),
        ));
    }
    let key = workspace_key(root)?;
    let Some(index) = file.recent.index_of(&key) else {
        return Ok(Vec::new());
    };
    let cleaned = clean_existing(root, &file.recent.folders[index].paths);
    if !raw_matches(&file.recent.folders[index].raw_list, &cleaned) {
        file.recent.folders[index].paths = cleaned.clone();
        file.recent.folders[index].mark_changed();
        store_recent(&mut file);
        // AC-3: the cleaned paths are already decided here. Writing them
        // back is a separate step. If that write fails, the cleaned paths
        // are still returned. `list_recent_notes` returns `Vec<String>`,
        // so the page cannot also show `recent_failed` for this write.
        // `recent_failed` stays the message for a list read that fails:
        // broken settings JSON, or a recents value that is not one of the
        // two accepted shapes.
        let _ = save_file(settings_path, &file);
    }
    Ok(cleaned)
}

/// Follow a rename or move inside the open folder. Entries in every
/// other folder stay as stored. An unknown recents shape is left
/// untouched so the list read can still report it.
pub fn retarget_recent(settings_path: &Path, root: &Path, from: &str, to: &str) -> AppResult<()> {
    let from = normalize_note(from)?;
    let to = normalize_note(to)?;
    let mut file = load_file(settings_path)?;
    if file.recent.bad_shape {
        return Ok(());
    }
    let key = workspace_key(root)?;
    let Some(index) = file.recent.index_of(&key) else {
        return Ok(());
    };
    if !retarget_list(&mut file.recent.folders[index].paths, &from, &to) {
        return Ok(());
    }
    file.recent.folders[index].mark_changed();
    store_recent(&mut file);
    save_file(settings_path, &file)
}

/// The one loader for language, appearance, recents, and later font writes.
fn load_file(path: &Path) -> AppResult<SettingsFile> {
    match std::fs::read_to_string(path) {
        Ok(text) => parse_settings(&text),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            let file = SettingsFile::new_default();
            save_file(path, &file)?;
            Ok(file)
        }
        Err(err) => Err(AppError::io(path, err)),
    }
}

fn parse_settings(text: &str) -> AppResult<SettingsFile> {
    let value: Value = serde_json::from_str(text)
        .map_err(|err| AppError::Message(format!("settings file is broken: {err}")))?;
    let mut object = match value {
        Value::Object(object) => object,
        _ => {
            return Err(AppError::Message(
                "settings file is broken: expected an object".to_string(),
            ));
        }
    };
    let mut locale = match object.get("locale") {
        Some(Value::String(locale)) => locale.clone(),
        Some(_) => {
            return Err(AppError::Message(
                "settings file is broken: locale is not a string".to_string(),
            ));
        }
        None => {
            return Err(AppError::Message(
                "settings file is broken: missing field `locale`".to_string(),
            ));
        }
    };
    if !LOCALES.contains(&locale.as_str()) {
        locale = DEFAULT_LOCALE.to_string();
        let _ = object.insert("locale".to_string(), Value::String(locale.clone()));
    }
    let recent = match object.get("recent_notes") {
        None => RecentNotes::valid_empty(),
        Some(recent) => parse_recent(recent),
    };
    Ok(SettingsFile {
        locale,
        object,
        recent,
    })
}

fn parse_recent(value: &Value) -> RecentNotes {
    let Some(object) = value.as_object() else {
        return RecentNotes::bad();
    };
    // When `workspaces` is present it is the whole map. Old fields beside
    // it are ignored, not merged in.
    if object.contains_key("workspaces") {
        return parse_workspaces(object);
    }
    parse_legacy(object)
}

fn parse_workspaces(object: &Map<String, Value>) -> RecentNotes {
    let Some(map) = object.get("workspaces").and_then(Value::as_object) else {
        return RecentNotes::bad();
    };
    let mut folders = Vec::new();
    for (stored_key, list) in map {
        let Some(entries) = list.as_array() else {
            return RecentNotes::bad();
        };
        let key = folder_key_from_stored(stored_key);
        if key.is_empty() {
            continue;
        }
        folders.push(FolderRecent {
            stored_key: stored_key.clone(),
            key,
            paths: normalize_list(entries),
            raw_list: entries.clone(),
            changed: false,
        });
    }
    RecentNotes {
        bad_shape: false,
        folders,
    }
}

fn parse_legacy(object: &Map<String, Value>) -> RecentNotes {
    let workspace = match object.get("workspace") {
        None => "",
        Some(Value::String(workspace)) => workspace.as_str(),
        Some(_) => return RecentNotes::bad(),
    };
    // An empty or missing folder value is an empty map. Paths are not
    // read, so a bad `paths` value here is not a broken shape.
    let key = folder_key_from_stored(workspace);
    if key.is_empty() {
        return RecentNotes::valid_empty();
    }
    let entries = match object.get("paths") {
        None => Vec::new(),
        Some(Value::Array(entries)) => entries.clone(),
        Some(_) => return RecentNotes::bad(),
    };
    RecentNotes {
        bad_shape: false,
        folders: vec![FolderRecent {
            stored_key: key.clone(),
            key,
            paths: normalize_list(&entries),
            raw_list: entries,
            changed: false,
        }],
    }
}

fn store_recent(file: &mut SettingsFile) {
    let _ = file
        .object
        .insert("recent_notes".to_string(), file.recent.to_value());
}

fn save_file(path: &Path, file: &SettingsFile) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| AppError::io(parent, err))?;
    }
    let text = serde_json::to_string_pretty(&file.object)
        .map_err(|err| AppError::Message(err.to_string()))?;
    files::write_atomically(path, format!("{text}\n").as_bytes())
}

fn folder_index(recent: &mut RecentNotes, key: &str) -> usize {
    if let Some(index) = recent.index_of(key) {
        return index;
    }
    recent.folders.push(FolderRecent {
        stored_key: key.to_string(),
        key: key.to_string(),
        paths: Vec::new(),
        raw_list: Vec::new(),
        changed: false,
    });
    recent.folders.len() - 1
}

/// Live folder identity. Canonicalize first so the key is absolute,
/// then apply the same string rule as a stored key.
fn workspace_key(root: &Path) -> AppResult<String> {
    let canonical = files::canonical_root(root)?;
    Ok(folder_key_from_stored(&canonical.to_string_lossy()))
}

/// Folder identity from a path string, with no disk access.
///
/// Slashes are made forward, a trailing slash is removed, a `\\?\`
/// prefix is removed, and ASCII letters are lowercased. This does not
/// turn a relative string into an absolute path and does not resolve
/// `.` or `..`, so a folder that is gone can still be keyed from the
/// text the file stored. A live folder is canonicalized first
/// ([`workspace_key`]).
fn folder_key_from_stored(raw: &str) -> String {
    let forward = raw.trim().replace('\\', "/");
    let without_prefix = strip_verbatim_prefix(&forward);
    let mut text = without_prefix;
    while text.len() > 1 && text.ends_with('/') {
        text.pop();
    }
    text.to_ascii_lowercase()
}

fn strip_verbatim_prefix(forward: &str) -> String {
    let unc = "//?/unc/";
    let verbatim = "//?/";
    if forward.len() >= unc.len() && forward[..unc.len()].eq_ignore_ascii_case(unc) {
        return format!("//{}", &forward[unc.len()..]);
    }
    if forward.len() >= verbatim.len() && forward[..verbatim.len()].eq_ignore_ascii_case(verbatim) {
        return forward[verbatim.len()..].to_string();
    }
    forward.to_string()
}

fn normalize_list(entries: &[Value]) -> Vec<String> {
    let mut kept = Vec::new();
    for entry in entries {
        let Some(text) = entry.as_str() else {
            continue;
        };
        let Ok(normalized) = normalize_note(text) else {
            continue;
        };
        if kept
            .iter()
            .any(|item: &String| same_note(item, &normalized))
        {
            continue;
        }
        kept.push(normalized);
        if kept.len() == RECENT_LIMIT {
            break;
        }
    }
    kept
}

fn raw_matches(raw_list: &[Value], cleaned: &[String]) -> bool {
    raw_list.len() == cleaned.len()
        && raw_list
            .iter()
            .zip(cleaned)
            .all(|(value, path)| value.as_str() == Some(path.as_str()))
}

fn clean_existing(root: &Path, paths: &[String]) -> Vec<String> {
    let mut kept = Vec::new();
    for path in paths {
        let Ok(normalized) = normalize_note(path) else {
            continue;
        };
        let Ok(resolved) = files::resolve_inside_root(root, &normalized) else {
            continue;
        };
        if !is_typ_file(&resolved) {
            continue;
        }
        if kept
            .iter()
            .any(|item: &String| same_note(item, &normalized))
        {
            continue;
        }
        kept.push(normalized);
        if kept.len() == RECENT_LIMIT {
            break;
        }
    }
    kept
}

fn retarget_list(paths: &mut Vec<String>, from: &str, to: &str) -> bool {
    let prefix = format!("{from}/");
    let mut changed = false;
    for path in paths.iter_mut() {
        if same_note(path, from) {
            if *path != to {
                *path = to.to_string();
                changed = true;
            }
            continue;
        }
        let Some(rest) = strip_prefix_ignore_ascii_case(path, &prefix) else {
            continue;
        };
        let next = format!("{to}/{rest}");
        if *path != next {
            *path = next;
            changed = true;
        }
    }
    let deduped = dedupe_capped(paths);
    if deduped != *paths {
        *paths = deduped;
        changed = true;
    }
    changed
}

fn dedupe_capped(paths: &[String]) -> Vec<String> {
    let mut kept = Vec::new();
    for path in paths {
        if kept.iter().any(|item: &String| same_note(item, path)) {
            continue;
        }
        kept.push(path.clone());
        if kept.len() == RECENT_LIMIT {
            break;
        }
    }
    kept
}

fn strip_prefix_ignore_ascii_case<'a>(path: &'a str, prefix: &str) -> Option<&'a str> {
    let head = path.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        Some(&path[prefix.len()..])
    } else {
        None
    }
}

fn normalize_note(relative: &str) -> AppResult<String> {
    let text = relative.trim().replace('\\', "/");
    let text = text.trim_matches('/').to_string();
    if text.is_empty()
        || text
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(AppError::OutsideRoot(relative.to_string()));
    }
    Ok(text)
}

fn same_note(left: &str, right: &str) -> bool {
    // Windows treats these spellings as one file.
    left.eq_ignore_ascii_case(right)
}

fn is_typ_file(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("typ"))
}

const GLOBAL_RECENT_KEY: &str = "recent_files";
const SESSION_KEY: &str = "session";

fn string_list(value: Option<&Value>) -> Vec<String> {
    let Some(Value::Array(entries)) = value else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|entry| entry.as_str().map(str::to_string))
        .collect()
}

fn strings_value(paths: &[String]) -> Value {
    Value::Array(paths.iter().cloned().map(Value::String).collect())
}

fn same_stored_path(left: &str, right: &str) -> bool {
    left.eq_ignore_ascii_case(right)
}

/// Remember one loose or workspace note in the global list. Newest first,
/// capped at [`RECENT_LIMIT`]. Only `recent_files` changes.
pub fn record_global_recent(settings_path: &Path, file: &Path) -> AppResult<()> {
    if !file.is_file() {
        return Err(AppError::InvalidName(file.to_string_lossy().to_string()));
    }
    let key = files::canonical_key(file)?;
    let mut stored = load_file(settings_path)?;
    let mut paths = string_list(stored.object.get(GLOBAL_RECENT_KEY));
    paths.retain(|path| !same_stored_path(path, &key));
    paths.insert(0, key);
    paths.truncate(RECENT_LIMIT);
    let _ = stored
        .object
        .insert(GLOBAL_RECENT_KEY.to_string(), strings_value(&paths));
    save_file(settings_path, &stored)
}

/// Global recent notes, newest first. Missing files are dropped.
/// A value that is not a list is left on disk and reads as empty.
pub fn list_global_recent(settings_path: &Path) -> AppResult<Vec<String>> {
    let mut stored = load_file(settings_path)?;
    let Some(value) = stored.object.get(GLOBAL_RECENT_KEY) else {
        return Ok(Vec::new());
    };
    if !value.is_array() {
        return Ok(Vec::new());
    }
    let mut kept = Vec::new();
    for path in string_list(Some(value)) {
        let file = PathBuf::from(&path);
        if !is_typ_file(&file) {
            continue;
        }
        let Ok(key) = files::canonical_key(&file) else {
            continue;
        };
        if kept
            .iter()
            .any(|item: &String| same_stored_path(item, &key))
        {
            continue;
        }
        kept.push(key);
        if kept.len() == RECENT_LIMIT {
            break;
        }
    }
    let original = string_list(stored.object.get(GLOBAL_RECENT_KEY));
    if original != kept {
        let _ = stored
            .object
            .insert(GLOBAL_RECENT_KEY.to_string(), strings_value(&kept));
        let _ = save_file(settings_path, &stored);
    }
    Ok(kept)
}

const RECENT_SYMBOLS_KEY: &str = "recent_symbols";
/// At most this many recent symbols, newest first (spec 0013, D9).
pub const RECENT_SYMBOLS_LIMIT: usize = 14;

/// Recent symbols as every reader sees them (spec 0013, AC-13). A value that
/// is not a list, or a list holding anything but strings, reads as empty.
/// Names the bundled engine does not know (a Typst upgrade can retire one)
/// are skipped, later copies of a name are dropped, and the list is cut to
/// [`RECENT_SYMBOLS_LIMIT`].
fn recent_symbols_from(value: Option<&Value>) -> Vec<String> {
    let Some(Value::Array(entries)) = value else {
        return Vec::new();
    };
    if !entries.iter().all(Value::is_string) {
        return Vec::new();
    }
    let mut kept: Vec<String> = Vec::new();
    for name in entries.iter().filter_map(Value::as_str) {
        if !symbols::is_known(name) || kept.iter().any(|item| item == name) {
            continue;
        }
        kept.push(name.to_string());
        if kept.len() == RECENT_SYMBOLS_LIMIT {
            break;
        }
    }
    kept
}

/// Put one inserted symbol first in `recent_symbols` and return the new
/// list. A name the bundled engine does not know is refused before the file
/// is read, so the file stays byte for byte as it was. The list written is
/// built from what a reader sees, and every other key is kept.
pub fn record_recent_symbol(settings_path: &Path, name: &str) -> AppResult<Vec<String>> {
    if !symbols::is_known(name) {
        return Err(AppError::BadSetting {
            key: RECENT_SYMBOLS_KEY.to_string(),
        });
    }
    let mut stored = load_file(settings_path)?;
    let mut names = recent_symbols_from(stored.object.get(RECENT_SYMBOLS_KEY));
    names.retain(|item| item != name);
    names.insert(0, name.to_string());
    names.truncate(RECENT_SYMBOLS_LIMIT);
    let next = strings_value(&names);
    if stored.object.get(RECENT_SYMBOLS_KEY) == Some(&next) {
        return Ok(names);
    }
    let _ = stored.object.insert(RECENT_SYMBOLS_KEY.to_string(), next);
    save_file(settings_path, &stored)?;
    Ok(names)
}

/// Recent symbols, newest first. Reading never writes: a missing file reads
/// as empty and is not created, and a bad value stays on disk.
pub fn list_recent_symbols(settings_path: &Path) -> AppResult<Vec<String>> {
    let text = match std::fs::read_to_string(settings_path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(AppError::io(settings_path, err)),
    };
    let stored = parse_settings(&text)?;
    Ok(recent_symbols_from(stored.object.get(RECENT_SYMBOLS_KEY)))
}

const RECENT_FOLDERS_KEY: &str = "recent_folders";
/// At most this many recently opened workspace folders, newest first (spec 0018, AC-1).
pub const RECENT_FOLDERS_LIMIT: usize = 8;

/// Compare two stored or live folder paths using the workspace key rule.
pub fn same_folder_path(left: &str, right: &str) -> bool {
    folder_key_from_stored(left) == folder_key_from_stored(right)
}

/// Recent folders as every reader sees them (spec 0018, AC-1, AC-2).
/// A non-array reads as empty. Non-string, blank, or relative entries are
/// skipped, duplicates are collapsed via [`same_folder_path`], and the list is
/// capped at [`RECENT_FOLDERS_LIMIT`].
fn recent_folders_from(value: Option<&Value>) -> Vec<String> {
    let Some(Value::Array(entries)) = value else {
        return Vec::new();
    };
    let mut kept: Vec<String> = Vec::new();
    for raw in entries.iter().filter_map(Value::as_str) {
        let trimmed = raw.trim();
        if trimmed.is_empty() || !Path::new(trimmed).is_absolute() {
            continue;
        }
        if kept.iter().any(|item| same_folder_path(item, trimmed)) {
            continue;
        }
        kept.push(trimmed.to_string());
        if kept.len() == RECENT_FOLDERS_LIMIT {
            break;
        }
    }
    kept
}

/// Recent folders, newest first. Reading never writes: a missing file reads as
/// empty without creating it, and an illegal value stays untouched on disk.
pub fn list_recent_folders(settings_path: &Path) -> AppResult<Vec<String>> {
    let text = match std::fs::read_to_string(settings_path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(AppError::io(settings_path, err)),
    };
    let stored = parse_settings(&text)?;
    Ok(recent_folders_from(stored.object.get(RECENT_FOLDERS_KEY)))
}

/// Put one opened workspace folder first in `recent_folders`, collapsing
/// duplicates and capping at [`RECENT_FOLDERS_LIMIT`]. Preserves all other keys.
pub fn record_recent_folder(settings_path: &Path, root: &Path) -> AppResult<Vec<String>> {
    let canonical = files::canonical_key(root)?;
    let mut stored = load_file(settings_path)?;
    let mut folders = recent_folders_from(stored.object.get(RECENT_FOLDERS_KEY));
    folders.retain(|item| !same_folder_path(item, &canonical));
    folders.insert(0, canonical);
    folders.truncate(RECENT_FOLDERS_LIMIT);
    let next = strings_value(&folders);
    if stored.object.get(RECENT_FOLDERS_KEY) == Some(&next) {
        return Ok(folders);
    }
    let _ = stored.object.insert(RECENT_FOLDERS_KEY.to_string(), next);
    save_file(settings_path, &stored)?;
    Ok(folders)
}

/// Drop one missing folder entry from `recent_folders` (spec 0018, AC-4).
/// Writes atomically only when an entry was actually removed.
pub fn remove_recent_folder(settings_path: &Path, target: &str) -> AppResult<Vec<String>> {
    let mut stored = load_file(settings_path)?;
    let mut folders = recent_folders_from(stored.object.get(RECENT_FOLDERS_KEY));
    let before = folders.len();
    folders.retain(|item| !same_folder_path(item, target));
    if folders.len() == before {
        return Ok(folders);
    }
    let next = strings_value(&folders);
    let _ = stored.object.insert(RECENT_FOLDERS_KEY.to_string(), next);
    save_file(settings_path, &stored)?;
    Ok(folders)
}

/// Paths Rust stored, used to seed the allow list. A broken file yields nothing.
pub fn stored_loose_paths(settings_path: &Path) -> Vec<String> {
    let Ok(stored) = load_file(settings_path) else {
        return Vec::new();
    };
    let mut paths = string_list(stored.object.get(GLOBAL_RECENT_KEY));
    if let Some(session) = stored.object.get(SESSION_KEY).and_then(Value::as_object) {
        paths.extend(string_list(session.get("tabs")));
    }
    paths
}

pub fn read_session(settings_path: &Path) -> (Vec<String>, String) {
    let Ok(stored) = load_file(settings_path) else {
        return (Vec::new(), String::new());
    };
    let Some(session) = stored.object.get(SESSION_KEY).and_then(Value::as_object) else {
        return (Vec::new(), String::new());
    };
    let tabs = string_list(session.get("tabs"));
    let active = session
        .get("active")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    (tabs, active)
}

/// Write `session` only. Other settings stay as they were.
pub fn write_session(settings_path: &Path, tabs: &[String], active: &str) -> AppResult<()> {
    let mut stored = load_file(settings_path)?;
    let mut session = Map::new();
    let _ = session.insert("tabs".to_string(), strings_value(tabs));
    let _ = session.insert("active".to_string(), Value::String(active.to_string()));
    let _ = stored
        .object
        .insert(SESSION_KEY.to_string(), Value::Object(session));
    save_file(settings_path, &stored)
}

/// Follow a rename in the global list and in the stored tabs.
pub fn retarget_stored_paths(settings_path: &Path, from: &Path, to: &Path) -> AppResult<()> {
    let from_key = match files::canonical_key(from) {
        Ok(key) => key,
        Err(_) => from.to_string_lossy().replace('\\', "/"),
    };
    let to_key = match files::canonical_key(to) {
        Ok(key) => key,
        Err(_) => to.to_string_lossy().replace('\\', "/"),
    };
    let mut stored = load_file(settings_path)?;
    let mut changed = false;
    if let Some(paths) = retarget_path_list(
        &string_list(stored.object.get(GLOBAL_RECENT_KEY)),
        &from_key,
        &to_key,
    ) {
        let _ = stored
            .object
            .insert(GLOBAL_RECENT_KEY.to_string(), strings_value(&paths));
        changed = true;
    }
    if let Some(session) = stored.object.get(SESSION_KEY).cloned()
        && let Some(object) = session.as_object()
    {
        let tabs = string_list(object.get("tabs"));
        let active = object
            .get("active")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let next_tabs = retarget_path_list(&tabs, &from_key, &to_key);
        let next_active = retarget_one(&active, &from_key, &to_key);
        if next_tabs.is_some() || next_active.is_some() {
            let mut session = object.clone();
            if let Some(tabs) = next_tabs {
                let _ = session.insert("tabs".to_string(), strings_value(&tabs));
            }
            if let Some(active) = next_active {
                let _ = session.insert("active".to_string(), Value::String(active));
            }
            let _ = stored
                .object
                .insert(SESSION_KEY.to_string(), Value::Object(session));
            changed = true;
        }
    }
    if changed {
        save_file(settings_path, &stored)?;
    }
    Ok(())
}

fn retarget_one(path: &str, from: &str, to: &str) -> Option<String> {
    if path.eq_ignore_ascii_case(from) {
        return Some(to.to_string());
    }
    let rest = strip_prefix_ignore_ascii_case(path, from)?;
    if rest.starts_with('/') || rest.starts_with('\\') {
        return Some(format!("{to}{rest}"));
    }
    None
}

fn retarget_path_list(paths: &[String], from: &str, to: &str) -> Option<Vec<String>> {
    let mut changed = false;
    let next = paths
        .iter()
        .map(|path| {
            if let Some(updated) = retarget_one(path, from, to) {
                changed = true;
                updated
            } else {
                path.clone()
            }
        })
        .collect();
    if changed { Some(next) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_typst_version_comes_from_the_lock_file() {
        let version = Settings::default().typst_version;
        let lines: Vec<&str> = include_str!("../Cargo.lock").lines().collect();
        let listed = lines.windows(2).any(|pair| {
            pair[0].trim() == "name = \"typst\""
                && pair[1].trim() == format!("version = \"{version}\"")
        });
        assert!(listed, "{version} is not the typst version in Cargo.lock");
        assert!(version.starts_with("0."));
    }

    #[test]
    fn default_locale_is_polish() {
        assert_eq!(Settings::default().locale, "pl");
    }

    #[test]
    fn bad_locale_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert!(set_locale(&path, "de").is_err());
    }

    #[test]
    fn locale_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        set_locale(&path, "en").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "en");
    }

    #[test]
    fn a_create_does_not_write_settings_when_the_file_cannot_be_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert!(load_settings_for_create(&path).is_err());
        assert!(!path.exists());
        std::fs::write(&path, "{").unwrap();
        assert!(load_settings_for_create(&path).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"{");
    }

    // covers: the language lives in one plain file a student can inspect
    #[test]
    fn a_missing_settings_file_is_written_with_polish() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.locale, "pl");
        let on_disk = std::fs::read_to_string(&path).unwrap();
        assert!(on_disk.contains("\"pl\""), "file was: {on_disk}");
    }

    // covers: AC-10, broken settings JSON is still an error for every reader
    #[test]
    fn a_broken_settings_file_is_an_error_not_a_silent_guess() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let root = tempfile::tempdir().unwrap();
        let broken = "{ broken";
        std::fs::write(&path, broken).unwrap();
        write_note(root.path(), "a.typ");
        assert!(load_settings(&path).is_err());
        assert!(list_recent(&path, root.path()).is_err());
        assert!(set_locale(&path, "en").is_err());
        assert!(set_theme(&path, "dark").is_err());
        assert!(set_page_color(&path, "beige").is_err());
        assert!(record_recent(&path, root.path(), "a.typ").is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), broken);
    }

    #[test]
    fn an_unknown_language_in_the_file_falls_back_to_polish() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{\"locale\":\"de\"}\n").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "pl");
    }

    // covers: AC-8, AC-10, a settings file with no recent_notes field still loads
    #[test]
    fn an_old_settings_file_still_loads() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"en\"}\n";
        std::fs::write(&path, original).unwrap();
        let root = tempfile::tempdir().unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert!(list_recent(&path, root.path()).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        set_locale(&path, "pl").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "pl");
    }

    fn write_note(root: &Path, relative: &str) {
        files::write_note(root, relative, "= Hi\n").unwrap();
    }

    fn read_settings(path: &Path) -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    // covers: AC-8, a stored folder string is keyed without touching disk
    #[test]
    fn a_stored_folder_string_normalizes_without_canonicalizing() {
        assert_eq!(
            folder_key_from_stored("\\\\?\\C:\\Users\\DOMINIK\\Notes\\"),
            "c:/users/dominik/notes"
        );
        assert_eq!(
            folder_key_from_stored("C:/Users/Dominik/Notes/"),
            "c:/users/dominik/notes"
        );
        assert_eq!(
            folder_key_from_stored("//?/C:/Users/Dominik/Notes/"),
            "c:/users/dominik/notes"
        );
        assert_eq!(
            folder_key_from_stored("\\\\?\\UNC\\Server\\Share\\Notes\\"),
            "//server/share/notes"
        );
        assert_eq!(folder_key_from_stored("   "), "");
        assert_eq!(folder_key_from_stored(""), "");
    }

    // covers: AC-1, recording order, dedup, newest spelling, and the cap of 10
    #[test]
    fn recent_notes_are_newest_first_deduped_and_capped() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        std::fs::write(&path, "{\"locale\":\"pl\"}\n").unwrap();
        write_note(root.path(), "a.typ");
        write_note(root.path(), "b.typ");
        write_note(root.path(), "c.typ");

        record_recent(&path, root.path(), "a.typ").unwrap();
        record_recent(&path, root.path(), "b.typ").unwrap();
        let listed = record_recent(&path, root.path(), "c.typ").unwrap();
        assert_eq!(listed, vec!["c.typ", "b.typ", "a.typ"]);

        let again = record_recent(&path, root.path(), "a.typ").unwrap();
        assert_eq!(again, vec!["a.typ", "c.typ", "b.typ"]);

        write_note(root.path(), "Dir/Note.typ");
        let slashed = record_recent(&path, root.path(), "Dir\\Note.typ").unwrap();
        assert_eq!(slashed[0], "Dir/Note.typ");
        let folded = record_recent(&path, root.path(), "dir/note.typ").unwrap();
        assert_eq!(folded[0], "dir/note.typ");
        assert_eq!(
            folded
                .iter()
                .filter(|item| same_note(item, "dir/note.typ"))
                .count(),
            1
        );

        let key = workspace_key(root.path()).unwrap();
        let mut value = read_settings(&path);
        value["recent_notes"]["workspaces"][&key] = serde_json::json!(["A.typ", "a.typ", "b.typ"]);
        std::fs::write(&path, format!("{value}\n")).unwrap();
        let deduped = list_recent(&path, root.path()).unwrap();
        assert_eq!(deduped, vec!["A.typ", "b.typ"]);

        for index in 1..=12 {
            let name = format!("n{index:02}.typ");
            write_note(root.path(), &name);
            record_recent(&path, root.path(), &name).unwrap();
        }
        let capped = list_recent(&path, root.path()).unwrap();
        assert_eq!(capped.len(), RECENT_LIMIT);
        assert_eq!(capped[0], "n12.typ");
        assert_eq!(capped[9], "n03.typ");
        assert!(
            !capped
                .iter()
                .any(|item| item == "n01.typ" || item == "n02.typ")
        );
        assert_eq!(load_settings(&path).unwrap().locale, "pl");
    }

    // covers: AC-1, each folder is capped at 10 on its own
    #[test]
    fn each_folder_list_is_capped_at_ten() {
        let folder_a = tempfile::tempdir().unwrap();
        let folder_b = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        std::fs::write(&path, "{\"locale\":\"pl\"}\n").unwrap();
        for index in 1..=12 {
            let name = format!("a{index:02}.typ");
            write_note(folder_a.path(), &name);
            record_recent(&path, folder_a.path(), &name).unwrap();
        }
        let mut names_b = Vec::new();
        for index in 1..=15 {
            let name = format!("b{index:02}.typ");
            write_note(folder_b.path(), &name);
            names_b.push(Value::String(name));
        }
        names_b.reverse();
        let mut value = read_settings(&path);
        let key_b = workspace_key(folder_b.path()).unwrap();
        value["recent_notes"]["workspaces"][&key_b] = Value::Array(names_b);
        std::fs::write(&path, format!("{value}\n")).unwrap();

        let listed_b = list_recent(&path, folder_b.path()).unwrap();
        assert_eq!(listed_b.len(), RECENT_LIMIT);
        assert_eq!(listed_b[0], "b15.typ");
        assert_eq!(listed_b[9], "b06.typ");

        let listed_a = list_recent(&path, folder_a.path()).unwrap();
        assert_eq!(listed_a.len(), RECENT_LIMIT);
        assert_eq!(listed_a[0], "a12.typ");
        assert_eq!(listed_a[9], "a03.typ");
    }

    // covers: AC-3, a missing note, a non-note, and a path that climbs out are dropped
    #[test]
    fn stale_and_escaping_recent_entries_are_dropped() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "keep.typ");
        write_note(root.path(), "gone.typ");
        std::fs::write(root.path().join("notes.txt"), "x").unwrap();
        record_recent(&path, root.path(), "keep.typ").unwrap();
        record_recent(&path, root.path(), "gone.typ").unwrap();
        std::fs::remove_file(root.path().join("gone.typ")).unwrap();

        let key = workspace_key(root.path()).unwrap();
        let mut value = read_settings(&path);
        let list = value["recent_notes"]["workspaces"][&key]
            .as_array_mut()
            .unwrap();
        list.insert(0, serde_json::json!("../secret.typ"));
        list.insert(1, serde_json::json!(12));
        list.push(serde_json::json!("notes.txt"));
        value["recent_notes"]["workspaces"]["C:\\Other\\Subject\\"] =
            serde_json::json!(["gone.typ", "Gone.typ"]);
        std::fs::write(&path, format!("{value}\n")).unwrap();

        let listed = list_recent(&path, root.path()).unwrap();
        assert_eq!(listed, vec!["keep.typ"]);
        let cleaned = read_settings(&path);
        let open = &cleaned["recent_notes"]["workspaces"][&key];
        assert_eq!(open, &serde_json::json!(["keep.typ"]));
        assert_eq!(
            cleaned["recent_notes"]["workspaces"]["C:\\Other\\Subject\\"],
            serde_json::json!(["gone.typ", "Gone.typ"])
        );
        assert!(!root.path().parent().unwrap().join("secret.typ").exists());
    }

    // covers: AC-3, a failed write back still returns the cleaned paths
    #[test]
    fn listing_returns_cleaned_paths_when_the_write_back_fails() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "keep.typ");
        write_note(root.path(), "gone.typ");
        record_recent(&path, root.path(), "keep.typ").unwrap();
        record_recent(&path, root.path(), "gone.typ").unwrap();
        std::fs::remove_file(root.path().join("gone.typ")).unwrap();

        let mut value = read_settings(&path);
        value["source_font"] = serde_json::json!("Kept Font");
        value["recent_notes"]["workspaces"]["D:\\Other\\Subject\\"] =
            serde_json::json!(["stay.typ"]);
        std::fs::write(&path, format!("{value}\n")).unwrap();
        let before = std::fs::read(&path).unwrap();

        let mut perms = std::fs::metadata(&path).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&path, perms).unwrap();
        let _clear = ClearReadonly(path.clone());

        if !replace_is_refused(&path) {
            eprintln!("skip: this platform did not refuse a write over a read only settings file");
            return;
        }

        let listed = list_recent(&path, root.path()).unwrap();
        assert_eq!(listed, vec!["keep.typ"]);
        assert_eq!(
            std::fs::read(&path).unwrap(),
            before,
            "a failed write back must leave the settings file unchanged"
        );
    }

    // covers: AC-1, AC-2, AC-10, recording in one folder must not wipe the other
    #[test]
    fn each_folder_keeps_its_own_recent_list() {
        let folder_a = tempfile::tempdir().unwrap();
        let folder_b = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"pl\",\"source_font\":\"Kept Font\",\"render_font\":\"Inter\"}\n",
        )
        .unwrap();
        write_note(folder_a.path(), "a1.typ");
        write_note(folder_a.path(), "a2.typ");
        write_note(folder_b.path(), "b1.typ");
        write_note(folder_b.path(), "b2.typ");

        record_recent(&path, folder_a.path(), "a1.typ").unwrap();
        let before = std::fs::read_to_string(&path).unwrap();
        assert!(list_recent(&path, folder_b.path()).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
        assert_eq!(list_recent(&path, folder_a.path()).unwrap(), vec!["a1.typ"]);

        record_recent(&path, folder_b.path(), "b1.typ").unwrap();
        record_recent(&path, folder_a.path(), "a2.typ").unwrap();
        assert_eq!(
            list_recent(&path, folder_a.path()).unwrap(),
            vec!["a2.typ", "a1.typ"]
        );
        assert_eq!(list_recent(&path, folder_b.path()).unwrap(), vec!["b1.typ"]);

        record_recent(&path, folder_b.path(), "b2.typ").unwrap();
        assert_eq!(
            list_recent(&path, folder_a.path()).unwrap(),
            vec!["a2.typ", "a1.typ"]
        );
        assert_eq!(
            list_recent(&path, folder_b.path()).unwrap(),
            vec!["b2.typ", "b1.typ"]
        );

        let value = read_settings(&path);
        assert_eq!(value["locale"], "pl");
        assert_eq!(value["source_font"], "Kept Font");
        assert_eq!(value["render_font"], "Inter");
        assert!(value["recent_notes"].get("paths").is_none());
        assert!(value["recent_notes"].get("workspace").is_none());
        let key_a = workspace_key(folder_a.path()).unwrap();
        let key_b = workspace_key(folder_b.path()).unwrap();
        assert_ne!(key_a, key_b);
        assert_eq!(
            value["recent_notes"]["workspaces"][&key_a],
            serde_json::json!(["a2.typ", "a1.typ"])
        );
        assert_eq!(
            value["recent_notes"]["workspaces"][&key_b],
            serde_json::json!(["b2.typ", "b1.typ"])
        );

        set_locale(&path, "en").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert_eq!(
            list_recent(&path, folder_a.path()).unwrap(),
            vec!["a2.typ", "a1.typ"]
        );
        assert_eq!(
            list_recent(&path, folder_b.path()).unwrap(),
            vec!["b2.typ", "b1.typ"]
        );
        let value = read_settings(&path);
        assert_eq!(value["source_font"], "Kept Font");
        assert_eq!(value["render_font"], "Inter");
    }

    // covers: AC-8, AC-10, the old single list migrates under its folder
    #[test]
    fn an_old_single_list_migrates_under_its_folder() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "Sub/A.typ");
        write_note(root.path(), "b.typ");

        let canonical = files::canonical_root(root.path()).unwrap();
        let native = canonical.to_string_lossy().replace('/', "\\");
        let stored_workspace = format!("\\\\?\\{}\\", native.to_ascii_uppercase());
        assert_eq!(
            folder_key_from_stored(&stored_workspace),
            workspace_key(root.path()).unwrap()
        );
        let body = serde_json::json!({
            "locale": "en",
            "source_font": "Kept Font",
            "render_font": "Inter",
            "recent_notes": {
                "workspace": stored_workspace,
                "paths": ["Sub\\A.typ", "sub/a.typ", 4, "", "../nope.typ", "b.typ", "missing.typ"]
            }
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();

        assert_eq!(load_settings(&path).unwrap().locale, "en");
        let before = std::fs::read_to_string(&path).unwrap();
        assert!(list_recent(&path, other.path()).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);

        let listed = list_recent(&path, root.path()).unwrap();
        assert_eq!(listed, vec!["Sub/A.typ", "b.typ"]);
        let saved = read_settings(&path);
        assert_eq!(saved["locale"], "en");
        assert_eq!(saved["source_font"], "Kept Font");
        assert_eq!(saved["render_font"], "Inter");
        let key = workspace_key(root.path()).unwrap();
        assert_eq!(
            saved["recent_notes"]["workspaces"][&key],
            serde_json::json!(["Sub/A.typ", "b.typ"])
        );
        assert!(saved["recent_notes"].get("paths").is_none());
        assert!(saved["recent_notes"].get("workspace").is_none());

        set_locale(&path, "pl").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "pl");
        assert_eq!(
            list_recent(&path, root.path()).unwrap(),
            vec!["Sub/A.typ", "b.typ"]
        );
        let saved = read_settings(&path);
        assert_eq!(saved["source_font"], "Kept Font");
        assert_eq!(saved["render_font"], "Inter");
    }

    // covers: AC-8, an old list with no folder value is an empty map
    #[test]
    fn an_old_shape_without_a_folder_is_an_empty_map() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        let original = "{\"locale\":\"en\",\"source_font\":\"Kept\",\"recent_notes\":{\"paths\":[\"a.typ\"]}}\n";
        std::fs::write(&path, original).unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert!(list_recent(&path, root.path()).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);

        let blank = "{\"locale\":\"en\",\"recent_notes\":{\"workspace\":\"\",\"paths\":{\"not\":\"a list\"}}}\n";
        std::fs::write(&path, blank).unwrap();
        assert!(list_recent(&path, root.path()).unwrap().is_empty());
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), blank);
    }

    // covers: AC-8, AC-2, a stored map key matches after the string rule
    #[test]
    fn a_stored_folder_key_matches_after_the_string_rule() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "a.typ");
        write_note(root.path(), "next.typ");
        let key = workspace_key(root.path()).unwrap();
        let weird = format!("{}\\", key.replace('/', "\\").to_ascii_uppercase());
        let body = serde_json::json!({
            "locale": "pl",
            "source_font": "Kept Font",
            "recent_notes": {
                "workspaces": { weird.clone(): ["a.typ"] }
            }
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();

        assert_eq!(list_recent(&path, root.path()).unwrap(), vec!["a.typ"]);
        let saved = read_settings(&path);
        assert!(saved["recent_notes"]["workspaces"].get(&weird).is_some());

        record_recent(&path, root.path(), "next.typ").unwrap();
        let saved = read_settings(&path);
        assert!(saved["recent_notes"]["workspaces"].get(&weird).is_none());
        assert_eq!(
            saved["recent_notes"]["workspaces"][&key],
            serde_json::json!(["next.typ", "a.typ"])
        );
        assert_eq!(saved["source_font"], "Kept Font");
    }

    // covers: AC-10, workspaces is the whole map and is not merged with old fields
    #[test]
    fn a_workspaces_map_is_not_merged_with_old_fields() {
        let folder_a = tempfile::tempdir().unwrap();
        let folder_b = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(folder_a.path(), "a.typ");
        write_note(folder_b.path(), "b.typ");
        let key_a = workspace_key(folder_a.path()).unwrap();
        let key_b = workspace_key(folder_b.path()).unwrap();
        let body = serde_json::json!({
            "locale": "pl",
            "recent_notes": {
                "workspaces": { key_a: ["a.typ"] },
                "workspace": key_b,
                "paths": ["b.typ"]
            }
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        assert_eq!(list_recent(&path, folder_a.path()).unwrap(), vec!["a.typ"]);
        assert!(list_recent(&path, folder_b.path()).unwrap().is_empty());
    }

    // covers: AC-10, a recents value other than the two shapes
    #[test]
    fn a_third_recent_shape_is_reported_only_by_the_list_read() {
        let shapes = [
            serde_json::json!("nope"),
            serde_json::json!(["a.typ"]),
            serde_json::json!(1),
            serde_json::json!(null),
            serde_json::json!({"workspaces": ["a.typ"]}),
            serde_json::json!({"workspaces": {"c:/temp": "a.typ"}}),
            serde_json::json!({"workspace": "C:/Notes", "paths": "a.typ"}),
            serde_json::json!({"workspace": 4, "paths": ["a.typ"]}),
        ];
        for recent in shapes {
            let root = tempfile::tempdir().unwrap();
            let settings_dir = tempfile::tempdir().unwrap();
            let path = settings_dir.path().join("settings.json");
            let body = serde_json::json!({
                "locale": "en",
                "source_font": "Kept Font",
                "render_font": "Inter",
                "future_field": {"kept": true},
                "recent_notes": recent.clone(),
            });
            let original = format!("{body}\n");
            std::fs::write(&path, &original).unwrap();
            assert_eq!(load_settings(&path).unwrap().locale, "en", "{recent}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
            assert!(list_recent(&path, root.path()).is_err(), "{recent}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
            set_locale(&path, "pl").unwrap();
            let saved = read_settings(&path);
            assert_eq!(saved["locale"], "pl", "{recent}");
            assert_eq!(saved["source_font"], "Kept Font", "{recent}");
            assert_eq!(saved["render_font"], "Inter", "{recent}");
            assert_eq!(saved["future_field"]["kept"], true, "{recent}");
            assert_eq!(saved["recent_notes"], recent, "{recent}");
            assert!(list_recent(&path, root.path()).is_err(), "{recent}");
        }

        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "a.typ");
        let body = serde_json::json!({
            "locale": "en",
            "source_font": "Kept Font",
            "render_font": "Inter",
            "recent_notes": ["nope"],
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        assert_eq!(
            record_recent(&path, root.path(), "a.typ").unwrap(),
            vec!["a.typ"]
        );
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert_eq!(list_recent(&path, root.path()).unwrap(), vec!["a.typ"]);
        let saved = read_settings(&path);
        assert_eq!(saved["source_font"], "Kept Font");
        assert_eq!(saved["render_font"], "Inter");
        let key = workspace_key(root.path()).unwrap();
        assert_eq!(
            saved["recent_notes"]["workspaces"][&key],
            serde_json::json!(["a.typ"])
        );
    }

    // covers: feature 9, a settings write replaces the whole file and leaves no temp file
    #[test]
    fn a_settings_write_leaves_no_temp_file() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "a.typ");
        record_recent(&path, root.path(), "a.typ").unwrap();
        assert!(!settings_dir.path().join("settings.json.tmp").exists());
        assert_eq!(load_settings(&path).unwrap().locale, "pl");
    }

    // covers: AC-4, a rename retargets only the open folder
    #[test]
    fn recent_notes_follow_a_rename() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "old.typ");
        write_note(root.path(), "keep.typ");
        write_note(root.path(), "Dir/Child.typ");
        write_note(other.path(), "stay.typ");
        record_recent(&path, root.path(), "old.typ").unwrap();
        record_recent(&path, root.path(), "keep.typ").unwrap();
        record_recent(&path, root.path(), "Dir/Child.typ").unwrap();
        record_recent(&path, other.path(), "stay.typ").unwrap();

        let weird = "D:\\Courses\\OLD\\";
        let mut value = read_settings(&path);
        value["recent_notes"]["workspaces"][weird] =
            serde_json::json!(["stay-raw.typ", "stay-raw.typ"]);
        std::fs::write(&path, format!("{value}\n")).unwrap();

        retarget_recent(&path, other.path(), "keep.typ", "moved.typ").unwrap();
        assert_eq!(
            list_recent(&path, root.path()).unwrap(),
            vec!["Dir/Child.typ", "keep.typ", "old.typ"]
        );
        assert_eq!(list_recent(&path, other.path()).unwrap(), vec!["stay.typ"]);

        retarget_recent(&path, root.path(), "old.typ", "nested/new.typ").unwrap();
        retarget_recent(&path, root.path(), "dir", "renamed").unwrap();
        write_note(root.path(), "nested/new.typ");
        write_note(root.path(), "renamed/Child.typ");
        assert_eq!(
            list_recent(&path, root.path()).unwrap(),
            vec![
                "renamed/Child.typ".to_string(),
                "keep.typ".to_string(),
                "nested/new.typ".to_string()
            ]
        );
        assert_eq!(list_recent(&path, other.path()).unwrap(), vec!["stay.typ"]);
        let saved = read_settings(&path);
        assert_eq!(
            saved["recent_notes"]["workspaces"][weird],
            serde_json::json!(["stay-raw.typ", "stay-raw.typ"])
        );
    }

    // covers: AC-10, changing the language keeps recent notes
    #[test]
    fn changing_the_language_keeps_recent_notes() {
        let root = tempfile::tempdir().unwrap();
        let settings_dir = tempfile::tempdir().unwrap();
        let path = settings_dir.path().join("settings.json");
        write_note(root.path(), "a.typ");
        record_recent(&path, root.path(), "a.typ").unwrap();
        set_locale(&path, "en").unwrap();
        assert_eq!(load_settings(&path).unwrap().locale, "en");
        assert_eq!(
            list_recent(&path, root.path()).unwrap(),
            vec!["a.typ".to_string()]
        );
    }

    /// Clears the read only bit on drop so the temp directory can be removed.
    struct ClearReadonly(PathBuf);

    impl Drop for ClearReadonly {
        fn drop(&mut self) {
            let Ok(meta) = std::fs::metadata(&self.0) else {
                return;
            };
            let mut perms = meta.permissions();
            // Windows uses this bit as the read only attribute. Clearing it
            // lets the temp directory remove the file. Clippy's warning is
            // about Unix mode bits, which this app does not run on.
            #[allow(clippy::permissions_set_readonly_false)]
            {
                perms.set_readonly(false);
            }
            let _ = std::fs::set_permissions(&self.0, perms);
        }
    }

    /// True when replacing `path` is refused. A platform that allows the
    /// replace cannot force the write back failure this test needs.
    fn replace_is_refused(path: &Path) -> bool {
        let mut temp_name = path.as_os_str().to_owned();
        temp_name.push(format!(".probe-{}.tmp", std::process::id()));
        let probe = PathBuf::from(temp_name);
        if std::fs::write(&probe, b"probe").is_err() {
            return false;
        }
        let refused = std::fs::rename(&probe, path).is_err();
        let _ = std::fs::remove_file(&probe);
        refused
    }

    // covers: AC-19, locale and recent notes keep a hand written display name
    #[test]
    fn saving_locale_or_recent_notes_keeps_display_name() {
        let root = tempfile::tempdir().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        write_note(root.path(), "a.typ");
        std::fs::write(
            &path,
            "{\"locale\":\"pl\",\"display_name\":\"Ada Lovelace\",\"source_font\":\"Kept Font\"}\n",
        )
        .unwrap();
        set_locale(&path, "en").unwrap();
        let saved = read_settings(&path);
        assert_eq!(saved["locale"], "en");
        assert_eq!(saved["display_name"], "Ada Lovelace");
        assert_eq!(saved["source_font"], "Kept Font");

        record_recent(&path, root.path(), "a.typ").unwrap();
        let saved = read_settings(&path);
        assert_eq!(saved["display_name"], "Ada Lovelace");
        assert_eq!(saved["source_font"], "Kept Font");
        assert_eq!(saved["locale"], "en");
    }

    #[test]
    fn saving_locale_keeps_a_display_name_that_is_not_a_string() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"pl\",\"display_name\":12,\"render_font\":\"Inter\"}\n",
        )
        .unwrap();
        set_locale(&path, "en").unwrap();
        let saved = read_settings(&path);
        assert_eq!(saved["locale"], "en");
        assert_eq!(saved["display_name"], 12);
        assert_eq!(saved["render_font"], "Inter");
    }

    #[test]
    fn default_appearance_follows_windows_and_a_white_page() {
        let settings = Settings::default();
        assert_eq!(settings.theme, "system");
        assert_eq!(settings.page_color, "white");
    }

    #[test]
    fn a_new_settings_file_does_not_store_appearance_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.theme, "system");
        assert_eq!(loaded.page_color, "white");
        let saved = read_settings(&path);
        assert!(saved.get("theme").is_none());
        assert!(saved.get("page_color").is_none());
    }

    #[test]
    fn a_missing_or_illegal_appearance_is_resolved_and_not_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original =
            "{\"locale\":\"en\",\"theme\":true,\"page_color\":\"navy\",\"display_name\":\"Ada\"}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.locale, "en");
        assert_eq!(loaded.theme, "system");
        assert_eq!(loaded.page_color, "white");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);

        let missing = "{\"locale\":\"pl\"}\n";
        std::fs::write(&path, missing).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.theme, "system");
        assert_eq!(loaded.page_color, "white");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), missing);
    }

    #[test]
    fn theme_and_page_colour_round_trip_without_writing_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"pl\",\"display_name\":\"Ada Lovelace\",\"source_font\":\"Kept Font\"}\n",
        )
        .unwrap();
        let themed = set_theme(&path, "dark").unwrap();
        assert_eq!(themed.theme, "dark");
        assert_eq!(themed.page_color, "white");
        assert_eq!(themed.locale, "pl");
        let paged = set_page_color(&path, "graphite").unwrap();
        assert_eq!(paged.page_color, "graphite");
        assert_eq!(paged.theme, "dark");
        let saved = read_settings(&path);
        assert_eq!(saved["theme"], "dark");
        assert_eq!(saved["page_color"], "graphite");
        assert_eq!(saved["locale"], "pl");
        assert_eq!(saved["display_name"], "Ada Lovelace");
        assert_eq!(saved["source_font"], "Kept Font");
        set_theme(&path, "system").unwrap();
        let saved = read_settings(&path);
        assert_eq!(saved["theme"], "system");
        assert_eq!(saved["page_color"], "graphite");
        assert_eq!(load_settings(&path).unwrap().page_color, "graphite");
    }

    #[test]
    fn an_unknown_theme_or_page_colour_is_refused_and_the_file_stays() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(
            set_theme(&path, "blue").unwrap_err().to_string(),
            "unknown theme: blue"
        );
        assert!(!path.exists());
        let original = "{\"locale\":\"en\",\"theme\":\"light\",\"page_color\":\"beige\",\"render_font\":\"Inter\"}\n";
        std::fs::write(&path, original).unwrap();
        assert_eq!(
            set_page_color(&path, "navy").unwrap_err().to_string(),
            "unknown page colour: navy"
        );
        assert_eq!(
            set_theme(&path, "blue").unwrap_err().to_string(),
            "unknown theme: blue"
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.theme, "light");
        assert_eq!(loaded.page_color, "beige");
        assert_eq!(loaded.locale, "en");
    }

    /// The text of one top level item, from `marker` to the closing brace
    /// at the start of a line. Works with LF and CRLF checkouts.
    fn item_body<'a>(file: &'a str, marker: &str) -> &'a str {
        let start = file.find(marker).unwrap_or_else(|| panic!("{marker}"));
        let rest = &file[start..];
        let end = rest.find("\n}").map(|end| end + 2).unwrap_or(rest.len());
        &rest[..end]
    }

    /// Keys a PDF export must never read (spec 0010, AC-30).
    const NOT_FOR_PDF: [&str; 9] = [
        "page_color",
        "page_follow",
        "source_font",
        "render_font",
        "source_size",
        "render_size",
        "line_height",
        "\"align\"",
        "ligatures",
    ];

    // covers: spec 0010 AC-30, export reads only the PDF keys
    #[test]
    fn export_pdf_reads_only_the_pdf_keys() {
        let engine = include_str!("typst_engine.rs");
        for key in NOT_FOR_PDF {
            assert!(!engine.contains(key), "the engine must not read {key}");
        }
        assert!(engine.contains("PdfOptions::default()"));
        let commands = include_str!("commands.rs");
        for marker in ["pub async fn export_pdf", "fn export_open_note"] {
            let body = item_body(commands, marker);
            for key in NOT_FOR_PDF {
                assert!(!body.contains(key), "{marker} must not read {key}");
            }
            assert!(!body.contains("load_settings"), "{marker}");
            assert!(!body.contains("set_page_color"), "{marker}");
        }
        assert!(item_body(commands, "pub async fn export_pdf").contains("pdf_defaults"));
        let settings = include_str!("settings.rs");
        for marker in ["pub fn pdf_defaults", "fn pdf_view"] {
            let body = item_body(settings, marker);
            for key in NOT_FOR_PDF {
                assert!(!body.contains(key), "{marker} must not read {key}");
            }
            assert!(!body.contains("settings_view"), "{marker}");
        }
        assert!(item_body(settings, "fn pdf_view").contains("\"pdf_paper\""));
        assert!(item_body(commands, "fn export_open_note").contains("defaults.open"));
    }

    // covers: spec 0010 AC-28, AC-30, the PDF reader ignores every other key
    #[test]
    fn pdf_defaults_read_only_the_pdf_keys_and_never_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(pdf_defaults(&path).unwrap(), PdfDefaults::default());
        assert!(!path.exists(), "reading must not create the file");
        assert_eq!(
            PdfDefaults::default(),
            PdfDefaults {
                paper: "A4".to_string(),
                margin_cm: 2.5,
                numbers: true,
                open: false,
            }
        );
        let original = r#"{"locale":"pl","page_color":"oled","page_follow":true,"render_font":"Comic Sans MS","pdf_paper":"A5","pdf_margin":1.5,"pdf_numbers":false,"pdf_open":true}"#;
        std::fs::write(&path, original).unwrap();
        assert_eq!(
            pdf_defaults(&path).unwrap(),
            PdfDefaults {
                paper: "A5".to_string(),
                margin_cm: 1.5,
                numbers: false,
                open: true,
            }
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        let bad =
            r#"{"locale":"en","pdf_paper":"A3","pdf_margin":2.3,"pdf_numbers":"no","pdf_open":1}"#;
        std::fs::write(&path, bad).unwrap();
        assert_eq!(pdf_defaults(&path).unwrap(), PdfDefaults::default());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), bad);
        std::fs::write(&path, "{ broken").unwrap();
        assert!(pdf_defaults(&path).is_err());
    }

    // covers: AC-8, AC-9, AC-12, an empty word or the wrong case is refused
    #[test]
    fn an_empty_or_wrong_case_appearance_is_refused_and_the_file_stays() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(
            set_theme(&path, "").unwrap_err().to_string(),
            "unknown theme: "
        );
        assert_eq!(
            set_page_color(&path, "").unwrap_err().to_string(),
            "unknown page colour: "
        );
        assert_eq!(
            set_page_color(&path, "navy").unwrap_err().to_string(),
            "unknown page colour: navy"
        );
        assert!(!path.exists());

        let original = "{\"locale\":\"pl\",\"theme\":\"dark\",\"page_color\":\"graphite\"}\n";
        std::fs::write(&path, original).unwrap();
        assert_eq!(
            set_theme(&path, "Dark").unwrap_err().to_string(),
            "unknown theme: Dark"
        );
        assert_eq!(
            set_page_color(&path, "OLED").unwrap_err().to_string(),
            "unknown page colour: OLED"
        );
        assert_eq!(
            set_theme(&path, " dark").unwrap_err().to_string(),
            "unknown theme:  dark"
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.page_color, "graphite");
        assert_eq!(loaded.locale, "pl");
    }

    // covers: AC-8, AC-9, AC-11, each legal word writes only its own key
    #[test]
    fn each_legal_theme_and_page_colour_writes_only_its_own_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"en\",\"recent_notes\":{\"workspaces\":{}}}\n",
        )
        .unwrap();
        for theme in ["system", "light", "dark"] {
            let saved = set_theme(&path, theme).unwrap();
            assert_eq!(saved.theme, theme);
            assert_eq!(saved.page_color, "white");
            assert_eq!(saved.locale, "en");
            let file = read_settings(&path);
            assert_eq!(file["theme"], theme);
            assert!(file.get("page_color").is_none());
            assert_eq!(file["locale"], "en");
            assert!(file["recent_notes"].is_object());
        }
        set_theme(&path, "light").unwrap();
        for page_color in ["white", "beige", "graphite", "oled"] {
            let saved = set_page_color(&path, page_color).unwrap();
            assert_eq!(saved.page_color, page_color);
            assert_eq!(saved.theme, "light");
            assert_eq!(saved.locale, "en");
            let file = read_settings(&path);
            assert_eq!(file["page_color"], page_color);
            assert_eq!(file["theme"], "light");
            assert_eq!(file["locale"], "en");
            assert!(file["recent_notes"].is_object());
        }
    }

    // covers: AC-8, AC-9, AC-12, an empty or non string value is not repaired
    #[test]
    fn an_empty_appearance_string_on_disk_resolves_and_is_not_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\",\"theme\":\"\",\"page_color\":12}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.theme, "system");
        assert_eq!(loaded.page_color, "white");
        assert_eq!(loaded.locale, "pl");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
    }

    #[test]
    fn global_recents_and_session_keep_other_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let note = dir.path().join("lecture.typ");
        std::fs::write(&note, "= lecture\n").unwrap();
        std::fs::write(&path, "{\"locale\":\"en\",\"display_name\":\"Ada\"}\n").unwrap();
        record_global_recent(&path, &note).unwrap();
        let listed = list_global_recent(&path).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].ends_with("lecture.typ"));
        write_session(&path, &listed, &listed[0]).unwrap();
        let file = read_settings(&path);
        assert_eq!(file["locale"], "en");
        assert_eq!(file["display_name"], "Ada");
        assert!(file["recent_files"].is_array());
        assert_eq!(file["session"]["active"], listed[0]);
        let (tabs, active) = read_session(&path);
        assert_eq!(tabs, listed);
        assert_eq!(active, listed[0]);
        let missing = dir.path().join("gone.typ");
        let mut paths = listed.clone();
        paths.push(missing.to_string_lossy().replace('\\', "/"));
        let _ = file;
        // A missing path is dropped. The display name stays.
        std::fs::write(
            &path,
            format!(
                "{{\"locale\":\"en\",\"display_name\":\"Ada\",\"recent_files\":{}}}\n",
                serde_json::to_string(&paths).unwrap()
            ),
        )
        .unwrap();
        let cleaned = list_global_recent(&path).unwrap();
        assert_eq!(cleaned, listed);
        assert_eq!(read_settings(&path)["display_name"], "Ada");
    }

    // covers: spec 0002 AC-12, a missing font name reads as the shipped default
    #[test]
    fn a_missing_or_illegal_font_reads_as_the_default_and_is_not_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original =
            "{\"locale\":\"en\",\"source_font\":\"\",\"render_font\":null,\"theme\":\"dark\"}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.source_font, DEFAULT_SOURCE_FONT);
        assert_eq!(loaded.render_font, DEFAULT_RENDER_FONT);
        assert_eq!(loaded.theme, "dark");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);

        let quoted =
            "{\"locale\":\"pl\",\"source_font\":\"\\\"Bad\\\"\",\"render_font\":\"Has,comma\"}\n";
        std::fs::write(&path, quoted).unwrap();
        let illegal = load_settings(&path).unwrap();
        assert_eq!(illegal.source_font, DEFAULT_SOURCE_FONT);
        assert_eq!(illegal.render_font, DEFAULT_RENDER_FONT);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), quoted);
    }

    // covers: spec 0002 AC-12
    #[test]
    fn set_fonts_stores_trimmed_names_and_keeps_the_other_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"en\",\"theme\":\"dark\",\"page_color\":\"beige\",\"display_name\":\"Ada\",\"recent_notes\":{\"paths\":[\"a.typ\"]}}\n",
        )
        .unwrap();
        let saved = set_fonts(&path, "  Consolas  ", " Segoe UI ").unwrap();
        assert_eq!(saved.source_font, "Consolas");
        assert_eq!(saved.render_font, "Segoe UI");
        assert_eq!(saved.locale, "en");
        assert_eq!(saved.theme, "dark");
        assert_eq!(saved.page_color, "beige");
        let file = read_settings(&path);
        assert_eq!(file["source_font"], "Consolas");
        assert_eq!(file["render_font"], "Segoe UI");
        assert_eq!(file["locale"], "en");
        assert_eq!(file["theme"], "dark");
        assert_eq!(file["page_color"], "beige");
        assert_eq!(file["display_name"], "Ada");
        assert!(file["recent_notes"].is_object());
    }

    // covers: spec 0002 AC-12, a refused name does not create or change the file
    #[test]
    fn a_refused_font_name_leaves_the_file_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original =
            "{\"locale\":\"pl\",\"source_font\":\"Kept Font\",\"render_font\":\"Inter\"}\n";
        std::fs::write(&path, original).unwrap();
        let too_long = "n".repeat(201);
        for (source_font, render_font) in [
            ("", "Inter"),
            ("Inter", " "),
            ("Bad\"Name", "Inter"),
            ("Inter", "Bad'Name"),
            ("One, Two", "Inter"),
            ("Bad\nName", "Inter"),
            (too_long.as_str(), "Inter"),
        ] {
            let error = set_fonts(&path, source_font, render_font).unwrap_err();
            assert!(
                error.to_string().starts_with("invalid font name:"),
                "{error}"
            );
            assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        }
        let broken = dir.path().join("broken.json");
        std::fs::write(&broken, "{").unwrap();
        assert!(set_fonts(&broken, "Inter", "Inter").is_err());
        assert_eq!(std::fs::read_to_string(&broken).unwrap(), "{");
        let missing = dir.path().join("missing.json");
        assert!(set_fonts(&missing, "Bad\"Name", "Inter").is_err());
        assert!(!missing.exists());
    }

    // covers: spec 0002 AC-12, the length limit counts characters, not UTF-8 bytes
    #[test]
    fn a_polish_font_name_of_two_hundred_characters_is_kept_and_one_more_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{\"locale\":\"pl\"}\n").unwrap();
        let longest = "ż".repeat(200);
        let saved = set_fonts(&path, &longest, "Źródło Sans").unwrap();
        assert_eq!(saved.source_font, longest);
        assert_eq!(saved.render_font, "Źródło Sans");
        let stored = std::fs::read_to_string(&path).unwrap();
        let reloaded = load_settings(&path).unwrap();
        assert_eq!(reloaded.source_font, longest);
        assert_eq!(reloaded.render_font, "Źródło Sans");

        let one_more = "ż".repeat(201);
        let error = set_fonts(&path, &one_more, "Inter").unwrap_err();
        assert!(
            error.to_string().starts_with("invalid font name:"),
            "{error}"
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), stored);
    }

    // covers: spec 0002 AC-12, a hand edited file with a non string or padded name
    #[test]
    fn a_font_that_is_not_a_string_reads_as_the_default_and_a_padded_one_is_trimmed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"en\",\"source_font\":12,\"render_font\":\"  Segoe UI  \",\"theme\":\"light\"}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.source_font, DEFAULT_SOURCE_FONT);
        assert_eq!(loaded.render_font, "Segoe UI");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);

        let tab =
            "{\"locale\":\"pl\",\"source_font\":\"Mono\\tTab\",\"render_font\":[\"Inter\"]}\n";
        std::fs::write(&path, tab).unwrap();
        let illegal = load_settings(&path).unwrap();
        assert_eq!(illegal.source_font, DEFAULT_SOURCE_FONT);
        assert_eq!(illegal.render_font, DEFAULT_RENDER_FONT);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), tab);
    }

    // covers: AC-7, AC-39, a new file has every key at its default
    #[test]
    fn every_key_reads_as_its_default_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\"}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert!(!loaded.page_follow);
        assert_eq!(loaded.accent, "blue");
        assert_eq!(loaded.ui_size, "m");
        assert_eq!(loaded.source_size, 13.0);
        assert!(!loaded.ligatures);
        assert_eq!(loaded.render_size, 17.0);
        assert_eq!(loaded.line_height, 1.65);
        assert_eq!(loaded.align, "left");
        assert_eq!(loaded.view, "split");
        assert!(
            loaded.line_numbers
                && loaded.wrap
                && loaded.autopair
                && loaded.list_continue
                && loaded.autocomplete
        );
        assert!(loaded.autosave);
        assert_eq!(loaded.autosave_delay, 1.0);
        assert!(loaded.restore_tabs);
        assert_eq!(loaded.pdf_paper, "A4");
        assert_eq!(loaded.pdf_margin, 2.5);
        assert!(loaded.pdf_numbers);
        assert!(!loaded.pdf_open);
        assert!(loaded.packages_online);
        assert_eq!(loaded.drafts_dir, "");
        assert!(loaded.keys.is_empty());
        assert!(loaded.preview_tabs && loaded.confirm_delete);
        assert!(loaded.spellcheck);
        assert_eq!(loaded.toolbar, "compact");
        assert!(loaded.status_bar);
        assert_eq!(loaded.ui_style, "fixed");
        assert!(!loaded.top_autohide && !loaded.sb_autohide && !loaded.status_autohide);
        assert!(loaded.vtb_autohide);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        let defaults = Settings::default();
        assert_eq!(defaults.accent, loaded.accent);
        assert_eq!(defaults.line_height, loaded.line_height);
        assert_eq!(defaults.vtb_autohide, loaded.vtb_autohide);
    }

    // covers: AC-7, a wrong type, a bad range, an off grid number, or an unknown word
    #[test]
    fn a_bad_stored_value_reads_as_its_default_and_the_file_is_not_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = serde_json::json!({
            "locale": "en",
            "page_follow": "yes",
            "accent": "pink",
            "ui_size": 1,
            "source_size": 40,
            "ligatures": 1,
            "render_size": 12.5,
            "line_height": 1.33,
            "align": "center",
            "view": "rendered",
            "line_numbers": null,
            "wrap": "false",
            "autopair": [],
            "list_continue": {},
            "autocomplete": "yes",
            "autosave": 0,
            "autosave_delay": 3,
            "restore_tabs": "no",
            "pdf_paper": "a4",
            "pdf_margin": 2.3,
            "pdf_numbers": "true",
            "pdf_open": 1,
            "packages_online": "off",
            "drafts_dir": "relative/drafts",
            "preview_tabs": 0,
            "confirm_delete": "1",
            "spellcheck": "true",
            "toolbar": "mini",
            "status_bar": 1,
            "ui_style": "floating",
            "top_autohide": "x",
            "sb_autohide": 2,
            "status_autohide": null,
            "vtb_autohide": "x",
            "ai_enabled": true,
        });
        let text = format!("{original}\n");
        std::fs::write(&path, &text).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.locale, "en");
        assert!(!loaded.page_follow);
        assert_eq!(loaded.accent, "blue");
        assert_eq!(loaded.ui_size, "m");
        assert_eq!(loaded.source_size, 13.0);
        assert!(!loaded.ligatures);
        assert_eq!(loaded.render_size, 17.0);
        assert_eq!(loaded.line_height, 1.65);
        assert_eq!(loaded.align, "left");
        assert_eq!(loaded.view, "split");
        assert!(
            loaded.line_numbers
                && loaded.wrap
                && loaded.autopair
                && loaded.list_continue
                && loaded.autocomplete
        );
        assert!(loaded.autosave);
        assert_eq!(loaded.autosave_delay, 1.0);
        assert!(loaded.restore_tabs);
        assert_eq!(loaded.pdf_paper, "A4");
        assert_eq!(loaded.pdf_margin, 2.5);
        assert!(loaded.pdf_numbers);
        assert!(!loaded.pdf_open);
        assert!(loaded.packages_online);
        assert_eq!(loaded.drafts_dir, "");
        assert!(loaded.preview_tabs && loaded.confirm_delete);
        assert!(loaded.spellcheck);
        assert_eq!(loaded.toolbar, "compact");
        assert!(loaded.status_bar);
        assert_eq!(loaded.ui_style, "fixed");
        assert!(!loaded.top_autohide && !loaded.sb_autohide && !loaded.status_autohide);
        assert!(loaded.vtb_autohide);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
    }

    // covers: AC-7, a good stored value is read as stored, ranges are inclusive
    #[test]
    fn good_stored_values_are_read_as_stored() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let drafts = dir.path().join("my drafts");
        let body = serde_json::json!({
            "locale": "pl",
            "page_follow": true,
            "accent": "amber",
            "ui_size": "l",
            "source_size": 13.0,
            "ligatures": true,
            "render_size": 24,
            "line_height": 1.3,
            "align": "justify",
            "view": "page",
            "line_numbers": false,
            "wrap": false,
            "autopair": false,
            "list_continue": false,
            "autocomplete": false,
            "autosave": false,
            "autosave_delay": 0.5,
            "restore_tabs": false,
            "pdf_paper": "Letter",
            "pdf_margin": 4,
            "pdf_numbers": false,
            "pdf_open": true,
            "packages_online": false,
            "drafts_dir": drafts.to_string_lossy(),
            "preview_tabs": false,
            "confirm_delete": false,
            "spellcheck": false,
            "toolbar": "full",
            "status_bar": false,
            "ui_style": "float",
            "top_autohide": true,
            "sb_autohide": true,
            "status_autohide": true,
            "vtb_autohide": false,
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert!(loaded.page_follow);
        assert_eq!(loaded.accent, "amber");
        assert_eq!(loaded.ui_size, "l");
        assert_eq!(loaded.source_size, 13.0);
        assert!(loaded.ligatures);
        assert_eq!(loaded.render_size, 24.0);
        assert_eq!(loaded.line_height, 1.3);
        assert_eq!(loaded.align, "justify");
        assert_eq!(loaded.view, "page");
        assert!(
            !loaded.line_numbers
                && !loaded.wrap
                && !loaded.autopair
                && !loaded.list_continue
                && !loaded.autocomplete
        );
        assert!(!loaded.autosave);
        assert_eq!(loaded.autosave_delay, 0.5);
        assert!(!loaded.restore_tabs);
        assert_eq!(loaded.pdf_paper, "Letter");
        assert_eq!(loaded.pdf_margin, 4.0);
        assert!(!loaded.pdf_numbers);
        assert!(loaded.pdf_open);
        assert!(!loaded.packages_online);
        assert_eq!(loaded.drafts_dir, drafts.to_string_lossy());
        assert!(!loaded.preview_tabs && !loaded.confirm_delete);
        assert!(!loaded.spellcheck);
        assert_eq!(loaded.toolbar, "full");
        assert!(!loaded.status_bar);
        assert_eq!(loaded.ui_style, "float");
        assert!(loaded.top_autohide && loaded.sb_autohide && loaded.status_autohide);
        assert!(!loaded.vtb_autohide);
    }

    // covers: AC-7, a number on its grid but past either end is not clamped
    #[test]
    fn numbers_past_the_range_read_as_the_default_not_the_edge() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "pl",
            "source_size": 21,
            "render_size": 12,
            "line_height": 2.05,
            "pdf_margin": 4.5,
            "autosave_delay": 10,
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.source_size, 13.0);
        assert_eq!(loaded.render_size, 17.0);
        assert_eq!(loaded.line_height, 1.65);
        assert_eq!(loaded.pdf_margin, 2.5);
        assert_eq!(loaded.autosave_delay, 1.0);
    }

    // covers: AC-7, AC-26, the critical scenario of spec 0010
    #[test]
    fn bad_values_and_bad_shortcuts_read_as_defaults_and_the_file_bytes_stay() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\",\"source_size\":40,\"accent\":\"pink\",\"keys\":{\"save\":\"S\",\"toggle-sidebar\":\"Ctrl+Alt+J\"}}\n";
        std::fs::write(&path, original).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.source_size, 13.0);
        assert_eq!(loaded.accent, "blue");
        assert!(!loaded.keys.contains_key("save"));
        assert_eq!(loaded.keys["toggle-sidebar"], "Ctrl+Alt+J");
        assert_eq!(loaded.keys.len(), 1);
        assert_eq!(std::fs::read(&path).unwrap(), original.as_bytes());
    }

    // covers: AC-26, each keys entry stands on its own
    #[test]
    fn each_keys_entry_is_checked_on_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "pl",
            "keys": {
                "save": "Ctrl+Shift+S",
                "Bad Id": "Ctrl+B",
                "bold": 12,
                "italic": "Ctrl+Alt+S",
                "underline": "",
                "future-action": "Ctrl+Alt+9",
                "": "Ctrl+B",
            }
        });
        let text = format!("{body}\n");
        std::fs::write(&path, &text).unwrap();
        let loaded = load_settings(&path).unwrap();
        let expected = key_map(&[
            ("save", "Ctrl+Shift+S"),
            ("underline", ""),
            ("future-action", "Ctrl+Alt+9"),
        ]);
        assert_eq!(loaded.keys, expected);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);

        for not_an_object in [
            serde_json::json!([]),
            serde_json::json!("Ctrl+S"),
            serde_json::json!(null),
        ] {
            let body = serde_json::json!({ "locale": "pl", "keys": not_an_object });
            std::fs::write(&path, format!("{body}\n")).unwrap();
            assert!(load_settings(&path).unwrap().keys.is_empty());
        }
    }

    fn key_map(entries: &[(&str, &str)]) -> BTreeMap<String, String> {
        entries
            .iter()
            .map(|(id, combo)| (id.to_string(), combo.to_string()))
            .collect()
    }

    // covers: AC-7, a drafts folder must be a non empty absolute path
    #[test]
    fn the_drafts_folder_must_be_absolute_and_not_empty() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for bad in [
            serde_json::json!(""),
            serde_json::json!("drafts"),
            serde_json::json!("..\\drafts"),
            serde_json::json!(7),
            serde_json::json!(null),
        ] {
            let body = serde_json::json!({ "locale": "pl", "drafts_dir": bad });
            std::fs::write(&path, format!("{body}\n")).unwrap();
            assert_eq!(load_settings(&path).unwrap().drafts_dir, "", "{bad}");
        }
        let absolute = dir.path().join("drafts");
        let body = serde_json::json!({ "locale": "pl", "drafts_dir": absolute.to_string_lossy() });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        assert_eq!(
            load_settings(&path).unwrap().drafts_dir,
            absolute.to_string_lossy()
        );
    }

    // covers: spec 0010 AC-8, AC-9, the drafts writer refuses a relative path
    #[test]
    fn the_drafts_writer_stores_an_absolute_folder_and_refuses_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{\"locale\":\"en\",\"ai_enabled\":true}\n").unwrap();
        let before = std::fs::read(&path).unwrap();
        for bad in ["", "drafts", "..\\drafts"] {
            let err = set_drafts_dir(&path, Path::new(bad)).unwrap_err();
            assert!(matches!(err, AppError::BadSetting { .. }), "{bad}");
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
        let folder = dir.path().join("Szkice");
        let saved = set_drafts_dir(&path, &folder).unwrap();
        assert_eq!(saved.drafts_dir, folder.to_string_lossy());
        assert_eq!(saved.locale, "en");
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"ai_enabled\": true"), "{text}");
    }

    // covers: spec 0010 AC-36, the viewer reads the raw bytes and writes nothing
    #[test]
    fn the_raw_reader_returns_the_file_as_it_is_and_creates_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(read_raw(&path).unwrap(), None);
        assert!(!path.exists(), "reading must not create the file");
        let body = "{\r\n  \"locale\": \"pl\",\r\n  \"accent\": \"pink\"\r\n}";
        std::fs::write(&path, body).unwrap();
        assert_eq!(read_raw(&path).unwrap().as_deref(), Some(body));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), body);
        std::fs::write(&path, "{ broken").unwrap();
        assert_eq!(read_raw(&path).unwrap().as_deref(), Some("{ broken"));
    }

    // covers: AC-6, every simple key round trips through the setter and a reload
    #[test]
    fn every_simple_setter_stores_its_value_and_it_survives_a_reload() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let changes = [
            (SettingChange::PageFollow(true), "page_follow"),
            (SettingChange::Accent("teal".into()), "accent"),
            (SettingChange::UiSize("l".into()), "ui_size"),
            (SettingChange::SourceSize(16.0), "source_size"),
            (SettingChange::Ligatures(true), "ligatures"),
            (SettingChange::RenderSize(20.0), "render_size"),
            (SettingChange::LineHeight(1.8), "line_height"),
            (SettingChange::Align("justify".into()), "align"),
            (SettingChange::View("page".into()), "view"),
            (SettingChange::LineNumbers(false), "line_numbers"),
            (SettingChange::Wrap(false), "wrap"),
            (SettingChange::Autopair(false), "autopair"),
            (SettingChange::ListContinue(false), "list_continue"),
            (SettingChange::Autocomplete(false), "autocomplete"),
            (SettingChange::Autosave(false), "autosave"),
            (SettingChange::AutosaveDelay(5.0), "autosave_delay"),
            (SettingChange::RestoreTabs(false), "restore_tabs"),
            (SettingChange::PdfPaper("Letter".into()), "pdf_paper"),
            (SettingChange::PdfMargin(3.5), "pdf_margin"),
            (SettingChange::PdfNumbers(false), "pdf_numbers"),
            (SettingChange::PdfOpen(true), "pdf_open"),
            (SettingChange::PackagesOnline(false), "packages_online"),
            (SettingChange::PreviewTabs(false), "preview_tabs"),
            (SettingChange::ConfirmDelete(false), "confirm_delete"),
            (SettingChange::Spellcheck(false), "spellcheck"),
            (SettingChange::Toolbar("full".into()), "toolbar"),
            (SettingChange::StatusBar(false), "status_bar"),
            (SettingChange::UiStyle("float".into()), "ui_style"),
            (SettingChange::TopAutohide(true), "top_autohide"),
            (SettingChange::SbAutohide(true), "sb_autohide"),
            (SettingChange::StatusAutohide(true), "status_autohide"),
            (SettingChange::VtbAutohide(false), "vtb_autohide"),
        ];
        for (change, key) in &changes {
            set_setting(&path, change).unwrap();
            assert!(read_settings(&path).get(key).is_some(), "{key}");
        }
        let saved = load_settings(&path).unwrap();
        assert!(saved.page_follow);
        assert_eq!(saved.accent, "teal");
        assert_eq!(saved.ui_size, "l");
        assert_eq!(saved.source_size, 16.0);
        assert!(saved.ligatures);
        assert_eq!(saved.render_size, 20.0);
        assert_eq!(saved.line_height, 1.8);
        assert_eq!(saved.align, "justify");
        assert_eq!(saved.view, "page");
        assert!(
            !saved.line_numbers
                && !saved.wrap
                && !saved.autopair
                && !saved.list_continue
                && !saved.autocomplete
        );
        assert!(!saved.autosave);
        assert_eq!(saved.autosave_delay, 5.0);
        assert!(!saved.restore_tabs);
        assert_eq!(saved.pdf_paper, "Letter");
        assert_eq!(saved.pdf_margin, 3.5);
        assert!(!saved.pdf_numbers);
        assert!(saved.pdf_open);
        assert!(!saved.packages_online);
        assert!(!saved.preview_tabs && !saved.confirm_delete);
        assert!(!saved.spellcheck);
        assert_eq!(saved.toolbar, "full");
        assert!(!saved.status_bar);
        assert_eq!(saved.ui_style, "float");
        assert!(saved.top_autohide && saved.sb_autohide && saved.status_autohide);
        assert!(!saved.vtb_autohide);
        let file = read_settings(&path);
        assert_eq!(file["source_size"].to_string(), "16");
        assert_eq!(file["line_height"].to_string(), "1.8");
        assert_eq!(file["autosave_delay"].to_string(), "5");
    }

    // covers: AC-8, the critical scenario: 1.33 is refused and the bytes stay
    #[test]
    fn an_illegal_value_is_refused_and_the_file_stays_byte_for_byte() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"en\",\"accent\":\"green\",\"zzz\":1}\n";
        std::fs::write(&path, original).unwrap();
        let refused = [
            (SettingChange::LineHeight(1.33), "line_height"),
            (SettingChange::LineHeight(2.05), "line_height"),
            (SettingChange::LineHeight(1.25), "line_height"),
            (SettingChange::LineHeight(f64::NAN), "line_height"),
            (SettingChange::SourceSize(10.0), "source_size"),
            (SettingChange::SourceSize(21.0), "source_size"),
            (SettingChange::SourceSize(13.5), "source_size"),
            (SettingChange::RenderSize(12.0), "render_size"),
            (SettingChange::RenderSize(25.0), "render_size"),
            (SettingChange::AutosaveDelay(3.0), "autosave_delay"),
            (SettingChange::AutosaveDelay(0.0), "autosave_delay"),
            (SettingChange::PdfMargin(2.3), "pdf_margin"),
            (SettingChange::PdfMargin(0.5), "pdf_margin"),
            (SettingChange::PdfMargin(4.5), "pdf_margin"),
            (SettingChange::Accent("pink".into()), "accent"),
            (SettingChange::Accent("Blue".into()), "accent"),
            (SettingChange::Accent(String::new()), "accent"),
            (SettingChange::UiSize("xl".into()), "ui_size"),
            (SettingChange::Align("center".into()), "align"),
            (SettingChange::View("rendered".into()), "view"),
            (SettingChange::PdfPaper("a4".into()), "pdf_paper"),
            (SettingChange::PdfPaper("A3".into()), "pdf_paper"),
            (SettingChange::Toolbar("mini".into()), "toolbar"),
            (SettingChange::UiStyle("floating".into()), "ui_style"),
        ];
        for (change, key) in refused {
            let error = set_setting(&path, &change).unwrap_err();
            assert!(
                matches!(&error, AppError::BadSetting { key: bad } if bad == key),
                "{change:?} gave {error}"
            );
            assert_eq!(std::fs::read(&path).unwrap(), original.as_bytes());
        }
        let missing = dir.path().join("missing.json");
        assert!(set_setting(&missing, &SettingChange::LineHeight(1.33)).is_err());
        assert!(!missing.exists());
    }

    // covers: AC-7, a broken settings file is still an error for the new writers
    #[test]
    fn a_broken_file_is_an_error_for_the_new_writers() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ broken").unwrap();
        assert!(set_setting(&path, &SettingChange::Wrap(false)).is_err());
        assert!(set_keys(&path, &BTreeMap::new()).is_err());
        assert!(load_settings(&path).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ broken");
    }

    // covers: spec 0027 criterion 2
    #[test]
    fn a_stored_source_view_reads_as_split_and_the_file_bytes_stay() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\",\"view\":\"source\"}\n";
        std::fs::write(&path, original).unwrap();
        assert_eq!(load_settings(&path).unwrap().view, "split");
        assert_eq!(std::fs::read(&path).unwrap(), original.as_bytes());
    }

    // covers: spec 0027 criterion 3
    #[test]
    fn setting_the_removed_source_view_is_refused_and_the_file_stays() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\",\"view\":\"page\"}\n";
        std::fs::write(&path, original).unwrap();
        let result = set_setting(&path, &SettingChange::View("source".into()));
        assert!(
            matches!(&result, Err(AppError::BadSetting { key }) if key == "view"),
            "gave {result:?}"
        );
        assert_eq!(std::fs::read(&path).unwrap(), original.as_bytes());
    }

    // covers: spec 0027 criterion 4
    #[test]
    fn a_stored_view_source_shortcut_stays_when_another_shortcut_is_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            "{\"locale\":\"pl\",\"keys\":{\"view-source\":\"Ctrl+Alt+K\"}}\n",
        )
        .unwrap();
        let mut keys = load_settings(&path).unwrap().keys;
        let _ = keys.insert("save".to_string(), "Ctrl+Shift+F".to_string());
        set_keys(&path, &keys).unwrap();
        assert_eq!(
            read_settings(&path)["keys"],
            serde_json::json!({"view-source": "Ctrl+Alt+K", "save": "Ctrl+Shift+F"})
        );
    }

    // covers: AC-9, the critical scenario: a write keeps ai_ and unknown keys
    #[test]
    fn a_write_changes_only_its_own_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "en",
            "theme": "dark",
            "ai_enabled": true,
            "ai_model": {"name": "x"},
            "future_field": [1, 2, 3],
            "display_name": "Ada",
            "keys": {"save": "Ctrl+Shift+S", "weird id": "Ctrl+B"},
            "recent_notes": {"workspaces": {"c:/notes": ["a.typ"]}},
            "session": {"tabs": ["c:/a.typ"], "active": "c:/a.typ"},
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        set_setting(&path, &SettingChange::Accent("violet".into())).unwrap();
        let mut expected = body.clone();
        expected["accent"] = serde_json::json!("violet");
        assert_eq!(read_settings(&path), expected);

        set_setting(&path, &SettingChange::LineHeight(1.5)).unwrap();
        set_setting(&path, &SettingChange::Autosave(false)).unwrap();
        let saved = read_settings(&path);
        expected["line_height"] = serde_json::json!(1.5);
        expected["autosave"] = serde_json::json!(false);
        assert_eq!(saved, expected);
        assert_eq!(saved["ai_enabled"], true);
        assert_eq!(saved["future_field"], serde_json::json!([1, 2, 3]));
    }

    // covers: AC-9, set_keys keeps every other key and the unreadable entries
    #[test]
    fn set_keys_writes_only_keys_and_keeps_entries_the_page_never_saw() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "en",
            "accent": "teal",
            "ai_enabled": true,
            "keys": {
                "save": "Ctrl+Shift+S",
                "bold": "Ctrl+Alt+B",
                "Bad Id": "Ctrl+B",
                "italic": "Ctrl+Alt+S",
                "underline": 5,
            },
        });
        std::fs::write(&path, format!("{body}\n")).unwrap();
        let sent = key_map(&[("save", "Ctrl+Shift+F"), ("view-page", "")]);
        let saved = set_keys(&path, &sent).unwrap();
        assert_eq!(saved.keys, sent);
        assert_eq!(saved.accent, "teal");
        let file = read_settings(&path);
        assert_eq!(file["locale"], "en");
        assert_eq!(file["accent"], "teal");
        assert_eq!(file["ai_enabled"], true);
        assert_eq!(
            file["keys"],
            serde_json::json!({
                "save": "Ctrl+Shift+F",
                "view-page": "",
                "Bad Id": "Ctrl+B",
                "italic": "Ctrl+Alt+S",
                "underline": 5,
            })
        );
        assert_eq!(load_settings(&path).unwrap().keys, sent);

        let empty = set_keys(&path, &BTreeMap::new()).unwrap();
        assert!(empty.keys.is_empty());
        assert_eq!(
            read_settings(&path)["keys"],
            serde_json::json!({"Bad Id": "Ctrl+B", "italic": "Ctrl+Alt+S", "underline": 5})
        );
    }

    // covers: AC-8, one bad entry refuses the whole map and the bytes stay
    #[test]
    fn one_bad_shortcut_refuses_the_whole_map() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = "{\"locale\":\"pl\",\"keys\":{\"save\":\"Ctrl+Shift+S\"}}\n";
        std::fs::write(&path, original).unwrap();
        let cases = [
            ("save", "S"),
            ("save", "Ctrl+Alt+S"),
            ("save", "Ctrl+C"),
            ("save", "Alt+F4"),
            ("save", "ctrl+s"),
            ("Save", "Ctrl+Shift+S"),
            ("", "Ctrl+Shift+S"),
        ];
        for (id, combo) in cases {
            let sent = key_map(&[("view-page", "Ctrl+Alt+R"), (id, combo)]);
            let error = set_keys(&path, &sent).unwrap_err();
            assert!(
                matches!(&error, AppError::BadShortcut { id: bad } if bad == id),
                "{id} {combo} gave {error}"
            );
            assert_eq!(std::fs::read(&path).unwrap(), original.as_bytes());
        }
        let missing = dir.path().join("missing.json");
        assert!(set_keys(&missing, &key_map(&[("save", "S")])).is_err());
        assert!(!missing.exists());
    }

    // covers: AC-8, the setter error names the key and the shortcut error names the action
    #[test]
    fn the_new_errors_name_what_was_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(
            set_setting(&path, &SettingChange::LineHeight(1.33))
                .unwrap_err()
                .to_string(),
            "invalid value for setting: line_height"
        );
        assert_eq!(
            set_keys(&path, &key_map(&[("save", "S")]))
                .unwrap_err()
                .to_string(),
            "invalid shortcut for action: save"
        );
    }

    // covers: AC-8, the page sends the change as a tagged value
    #[test]
    fn a_setting_change_reads_from_its_tagged_json() {
        let change: SettingChange =
            serde_json::from_str(r#"{"key":"line_height","value":1.5}"#).unwrap();
        assert_eq!(change, SettingChange::LineHeight(1.5));
        let change: SettingChange =
            serde_json::from_str(r#"{"key":"sb_autohide","value":true}"#).unwrap();
        assert_eq!(change, SettingChange::SbAutohide(true));
        let change: SettingChange =
            serde_json::from_str(r#"{"key":"pdf_paper","value":"A5"}"#).unwrap();
        assert_eq!(change, SettingChange::PdfPaper("A5".to_string()));
        assert!(serde_json::from_str::<SettingChange>(r#"{"key":"wrap","value":"yes"}"#).is_err());
        assert!(serde_json::from_str::<SettingChange>(r#"{"key":"locale","value":"en"}"#).is_err());
    }

    fn settings_with(dir: &tempfile::TempDir, recent: Value) -> (PathBuf, String) {
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "pl",
            "recent_symbols": recent,
            "from_a_later_version": {"kept": [1, 2]}
        });
        let text = format!("{}\n", serde_json::to_string_pretty(&body).unwrap());
        std::fs::write(&path, &text).unwrap();
        (path, text)
    }

    // covers: spec 0013 AC-13, newest first, no repeats, at most 14
    #[test]
    fn recording_a_symbol_puts_it_first_without_repeats() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(record_recent_symbol(&path, "alpha").unwrap(), ["alpha"]);
        assert_eq!(
            record_recent_symbol(&path, "lt.eq").unwrap(),
            ["lt.eq", "alpha"]
        );
        assert_eq!(
            record_recent_symbol(&path, "alpha").unwrap(),
            ["alpha", "lt.eq"]
        );
        assert_eq!(list_recent_symbols(&path).unwrap(), ["alpha", "lt.eq"]);
        let stored: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            stored["recent_symbols"],
            serde_json::json!(["alpha", "lt.eq"])
        );
    }

    // covers: spec 0013 AC-13, the list is capped at 14
    #[test]
    fn recording_caps_the_recent_symbols_at_fourteen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let names: Vec<&str> = symbols::list()
            .iter()
            .take(RECENT_SYMBOLS_LIMIT + 3)
            .map(|symbol| symbol.name.as_str())
            .collect();
        let mut listed = Vec::new();
        for name in &names {
            listed = record_recent_symbol(&path, name).unwrap();
        }
        assert_eq!(listed.len(), RECENT_SYMBOLS_LIMIT);
        assert_eq!(listed[0], names[names.len() - 1]);
        assert!(!listed.iter().any(|name| name == names[0]));
        assert_eq!(list_recent_symbols(&path).unwrap(), listed);
    }

    // covers: spec 0013 AC-13, spec 0010 AC-8, a refused name leaves the file as it was
    #[test]
    fn an_unknown_symbol_is_refused_and_the_file_is_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let (path, text) = settings_with(&dir, serde_json::json!(["alpha"]));
        for name in ["not.a.symbol", "", "join", "space"] {
            let err = record_recent_symbol(&path, name).unwrap_err();
            assert_eq!(err.to_string(), "invalid value for setting: recent_symbols");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
        // With no file at all a refusal does not create one.
        let missing = dir.path().join("missing.json");
        assert!(record_recent_symbol(&missing, "not.a.symbol").is_err());
        assert!(!missing.exists());
    }

    // covers: spec 0013 AC-13, spec 0010 AC-9, every write keeps the keys it does not know
    #[test]
    fn recording_a_symbol_keeps_the_other_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({
            "locale": "en",
            "theme": "dark",
            "recent_files": ["C:/notes/a.typ"],
            "from_a_later_version": {"kept": [1, 2]}
        });
        std::fs::write(&path, body.to_string()).unwrap();
        record_recent_symbol(&path, "alpha").unwrap();
        let stored: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(stored["locale"], "en");
        assert_eq!(stored["theme"], "dark");
        assert_eq!(
            stored["recent_files"],
            serde_json::json!(["C:/notes/a.typ"])
        );
        assert_eq!(
            stored["from_a_later_version"],
            serde_json::json!({"kept": [1, 2]})
        );
        assert_eq!(stored["recent_symbols"], serde_json::json!(["alpha"]));
    }

    // covers: spec 0013 AC-13, a bad value reads as [] and stays on disk
    #[test]
    fn a_bad_recent_symbols_value_reads_as_empty_and_stays_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        for bad in [
            serde_json::json!(5),
            serde_json::json!(["alpha", 5]),
            serde_json::json!("alpha"),
            serde_json::json!({"alpha": true}),
            serde_json::json!(null),
        ] {
            let (path, text) = settings_with(&dir, bad.clone());
            assert!(list_recent_symbols(&path).unwrap().is_empty(), "{bad}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text, "{bad}");
        }
    }

    // covers: spec 0013 AC-13, the next insertion writes a fresh list from what was read
    #[test]
    fn recording_over_a_bad_value_writes_a_fresh_list() {
        let dir = tempfile::tempdir().unwrap();
        let (path, _) = settings_with(&dir, serde_json::json!(["alpha", 5]));
        assert_eq!(record_recent_symbol(&path, "lt.eq").unwrap(), ["lt.eq"]);
        let (path, _) = settings_with(&dir, serde_json::json!(["alpha", "retired.name"]));
        assert_eq!(
            record_recent_symbol(&path, "lt.eq").unwrap(),
            ["lt.eq", "alpha"]
        );
        let stored: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            stored["recent_symbols"],
            serde_json::json!(["lt.eq", "alpha"])
        );
        assert_eq!(
            stored["from_a_later_version"],
            serde_json::json!({"kept": [1, 2]})
        );
    }

    // covers: spec 0013 AC-13, a retired name is skipped on read and the rest kept
    #[test]
    fn a_retired_symbol_name_is_skipped_and_the_rest_kept() {
        let dir = tempfile::tempdir().unwrap();
        let (path, text) = settings_with(
            &dir,
            serde_json::json!(["alpha", "retired.name", "alpha", "lt.eq"]),
        );
        assert_eq!(list_recent_symbols(&path).unwrap(), ["alpha", "lt.eq"]);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
    }

    // covers: spec 0013 AC-13, a list longer than 14 reads as its first 14
    #[test]
    fn a_long_recent_symbols_list_reads_as_its_first_fourteen() {
        let dir = tempfile::tempdir().unwrap();
        let names: Vec<String> = symbols::list()
            .iter()
            .take(RECENT_SYMBOLS_LIMIT + 4)
            .map(|symbol| symbol.name.clone())
            .collect();
        let (path, text) = settings_with(&dir, serde_json::json!(names));
        assert_eq!(
            list_recent_symbols(&path).unwrap(),
            names[..RECENT_SYMBOLS_LIMIT]
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
    }

    // covers: spec 0013 AC-13, a broken settings file is never overwritten by a recording
    #[test]
    fn recording_into_a_broken_settings_file_fails_and_leaves_it_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for broken in ["{", "[]", "\"alpha\"", "{\"locale\": 5}"] {
            std::fs::write(&path, broken).unwrap();
            let err = record_recent_symbol(&path, "alpha").unwrap_err();
            assert!(
                err.to_string().starts_with("settings file is broken"),
                "{broken}: {err}"
            );
            assert_eq!(std::fs::read(&path).unwrap(), broken.as_bytes(), "{broken}");
            assert!(list_recent_symbols(&path).is_err(), "{broken}");
            assert_eq!(std::fs::read(&path).unwrap(), broken.as_bytes(), "{broken}");
        }
    }

    // covers: spec 0013 AC-13, the first recording creates the file and its folder
    #[test]
    fn recording_into_a_missing_config_folder_creates_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("wysityp").join("settings.json");
        assert_eq!(record_recent_symbol(&path, "RR").unwrap(), ["RR"]);
        let stored: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(stored["recent_symbols"], serde_json::json!(["RR"]));
        assert_eq!(list_recent_symbols(&path).unwrap(), ["RR"]);
    }

    // covers: spec 0013 AC-13, names are case sensitive, as Typst's are
    #[test]
    fn recent_symbol_names_keep_their_letter_case() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        record_recent_symbol(&path, "alpha").unwrap();
        assert_eq!(
            record_recent_symbol(&path, "Alpha").unwrap(),
            ["Alpha", "alpha"]
        );
        let err = record_recent_symbol(&path, "ALPHA").unwrap_err();
        assert_eq!(err.to_string(), "invalid value for setting: recent_symbols");
        assert_eq!(list_recent_symbols(&path).unwrap(), ["Alpha", "alpha"]);
    }

    // covers: spec 0013 AC-13, review 2026-12-05 nit 3, no rewrite when list is unchanged
    #[test]
    fn recording_an_already_first_symbol_skips_the_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let compact = "{\"locale\":\"pl\",\"recent_symbols\":[\"alpha\",\"lt.eq\"]}";
        std::fs::write(&path, compact).unwrap();
        assert_eq!(
            record_recent_symbol(&path, "alpha").unwrap(),
            ["alpha", "lt.eq"]
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), compact);
    }

    // covers: spec 0013 AC-13, reading never writes
    #[test]
    fn listing_recent_symbols_never_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert!(list_recent_symbols(&path).unwrap().is_empty());
        assert!(!path.exists());
        let text = "{\"locale\": \"de\"}";
        std::fs::write(&path, text).unwrap();
        assert!(list_recent_symbols(&path).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        std::fs::write(&path, "{").unwrap();
        assert!(list_recent_symbols(&path).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"{");
    }

    // covers: AC-39, no ai_ key is read or written by any reader or writer
    #[test]
    fn ai_keys_are_never_read_or_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let body = serde_json::json!({"locale": "pl", "ai_enabled": "maybe", "ai_provider": 3});
        let text = format!("{body}\n");
        std::fs::write(&path, &text).unwrap();
        load_settings(&path).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        let needle = ["\"ai", "_"].concat();
        for source in [
            include_str!("settings.rs"),
            include_str!("settings/keys.rs"),
        ] {
            let code = source.split("#[cfg(test)]").next().unwrap();
            assert!(!code.contains(&needle));
        }
    }

    // covers: spec 0014 AC-12, autocomplete defaults to true, tolerates bad JSON types untouched, and persists with unknown keys kept
    #[test]
    fn autocomplete_reads_defaults_ignores_bad_types_and_persists_false() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for bad in [serde_json::json!("yes"), serde_json::json!(5)] {
            let body = serde_json::json!({
                "locale": "pl",
                "autocomplete": bad,
                "future_flag": "keep-me",
            });
            let text = format!("{body}\n");
            std::fs::write(&path, &text).unwrap();
            let loaded = load_settings(&path).unwrap();
            assert!(loaded.autocomplete, "bad value {bad} should default true");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
        let saved = set_setting(&path, &SettingChange::Autocomplete(false)).unwrap();
        assert!(!saved.autocomplete);
        let reloaded = load_settings(&path).unwrap();
        assert!(!reloaded.autocomplete);
        let raw = read_settings(&path);
        assert_eq!(raw["autocomplete"], serde_json::json!(false));
        assert_eq!(raw["future_flag"], serde_json::json!("keep-me"));
    }

    // covers: spec 0014 AC-13, Space shortcuts pass set_keys while Alt+Space and bare Space are refused
    #[test]
    fn space_shortcut_accepts_ctrl_space_and_refuses_alt_space() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let saved = set_keys(&path, &key_map(&[("trigger-suggest", "Ctrl+Space")])).unwrap();
        assert_eq!(saved.keys["trigger-suggest"], "Ctrl+Space");
        let before = std::fs::read(&path).unwrap();
        for rejected in ["Alt+Space", "Space"] {
            let err = set_keys(&path, &key_map(&[("trigger-suggest", rejected)])).unwrap_err();
            assert!(matches!(err, AppError::BadShortcut { .. }), "{rejected}");
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
    }

    // covers: spec 0015 AC-12, spellcheck defaults to true, tolerates invalid JSON types untouched, and persists false keeping unknown keys
    #[test]
    fn spellcheck_reads_defaults_ignores_bad_types_and_persists_false() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for bad in [
            serde_json::json!("false"),
            serde_json::json!(0),
            serde_json::json!(null),
        ] {
            let body = serde_json::json!({
                "locale": "pl",
                "spellcheck": bad,
                "future_flag": "keep-me",
            });
            let text = format!("{body}\n");
            std::fs::write(&path, &text).unwrap();
            let loaded = load_settings(&path).unwrap();
            assert!(loaded.spellcheck, "bad value {bad} should default true");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
        let saved = set_setting(&path, &SettingChange::Spellcheck(false)).unwrap();
        assert!(!saved.spellcheck);
        let reloaded = load_settings(&path).unwrap();
        assert!(!reloaded.spellcheck);
        let raw = read_settings(&path);
        assert_eq!(raw["spellcheck"], serde_json::json!(false));
        assert_eq!(raw["future_flag"], serde_json::json!("keep-me"));
    }

    // covers: spec 0015 AC-14, Enter shortcut combos pass set_keys while bare Enter and Shift+Enter are refused
    #[test]
    fn enter_shortcut_combos_pass_set_keys_and_bare_or_shift_enter_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for allowed in [
            "Alt+Enter",
            "Ctrl+Enter",
            "Ctrl+Shift+Enter",
            "Alt+Shift+Enter",
            "Ctrl+Alt+Enter",
        ] {
            let saved = set_keys(&path, &key_map(&[("spell-fix", allowed)])).unwrap();
            assert_eq!(saved.keys["spell-fix"], allowed);
        }
        let before = std::fs::read(&path).unwrap();
        for rejected in ["Enter", "Shift+Enter"] {
            let err = set_keys(&path, &key_map(&[("spell-fix", rejected)])).unwrap_err();
            assert!(matches!(err, AppError::BadShortcut { .. }), "{rejected}");
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
    }

    // covers: spec 0018 AC-1, AC-2, recent_folders caps at 8, deduplicates, preserves unknown keys, never writes on read
    #[test]
    fn recent_folders_records_dedups_caps_removes_and_never_writes_on_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");

        // Missing file reads empty and does not create settings.json.
        assert!(list_recent_folders(&path).unwrap().is_empty());
        assert!(!path.exists());

        // Bad shape reads empty and stays byte-for-byte untouched on disk.
        let bad = r#"{"locale":"pl","recent_folders":42,"future_key":"keep"}"#;
        std::fs::write(&path, bad).unwrap();
        assert!(list_recent_folders(&path).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), bad);

        // Relative / non-string entries are skipped on read without modifying disk.
        let mixed = r#"{"locale":"pl","recent_folders":["relative/path", 123, ""]}"#;
        std::fs::write(&path, mixed).unwrap();
        assert!(list_recent_folders(&path).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), mixed);

        // Record 10 distinct folders -> newest first, capped at 8, unknown keys kept.
        std::fs::write(&path, r#"{"locale":"pl","future_key":"keep"}"#).unwrap();
        let mut dirs = Vec::new();
        for i in 0..10 {
            let sub = dir.path().join(format!("ws_{i}"));
            std::fs::create_dir_all(&sub).unwrap();
            record_recent_folder(&path, &sub).unwrap();
            dirs.push(sub);
        }
        let listed = list_recent_folders(&path).unwrap();
        assert_eq!(listed.len(), RECENT_FOLDERS_LIMIT);
        assert!(listed[0].ends_with("ws_9"));
        assert!(listed[RECENT_FOLDERS_LIMIT - 1].ends_with("ws_2"));

        // Re-recording ws_5 moves it to index 0 without creating a duplicate.
        record_recent_folder(&path, &dirs[5]).unwrap();
        let reordered = list_recent_folders(&path).unwrap();
        assert_eq!(reordered.len(), RECENT_FOLDERS_LIMIT);
        assert!(reordered[0].ends_with("ws_5"));
        assert_eq!(reordered.iter().filter(|p| p.ends_with("ws_5")).count(), 1);

        // Removing ws_5 drops it cleanly and preserves unknown keys.
        let after_remove = remove_recent_folder(&path, &reordered[0]).unwrap();
        assert_eq!(after_remove.len(), RECENT_FOLDERS_LIMIT - 1);
        assert!(!after_remove.iter().any(|p| p.ends_with("ws_5")));
        let raw = read_settings(&path);
        assert_eq!(raw["future_key"], serde_json::json!("keep"));
    }
}
