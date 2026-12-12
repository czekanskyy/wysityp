//! Item icons, colours, and subject tags stored in `<config_dir>/metadata.json`.
//!
//! All entries live in one atomic JSON file beside `settings.json`, keyed
//! internally by canonical forward-slash disk path (compared with Unicode
//! lowercase folding for Windows). `.typ` files and the student's notes folder
//! are never modified.
//!
//! Reads project only entries inside the open workspace (as workspace-relative
//! paths) plus currently allowed drafts and loose files (as canonical paths),
//! through `AccessGate` (spec 0021, AC-1 to AC-5).

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value};
use specta::Type;

use crate::access::AccessGate;
use crate::error::{AppError, AppResult};
use crate::files;

pub const SCHEMA_VERSION: u64 = 1;
pub const MAX_TAG_DEFS: usize = 200;
pub const MAX_TAGS_PER_NOTE: usize = 20;
pub const MAX_TAG_NAME_CHARS: usize = 40;

pub const NOTE_ICONS: [&str; 18] = [
    "file", "book", "bookmark", "sigma", "func", "grid", "atom", "flask", "chart", "code", "globe",
    "bulb", "star", "heart", "flag", "calendar", "cap", "edit",
];

pub const FOLDER_ICONS: [&str; 18] = [
    "folder", "book", "cap", "sigma", "func", "grid", "atom", "flask", "chart", "code", "globe",
    "bulb", "star", "heart", "flag", "calendar", "package", "bookmark",
];

pub const ITEM_COLORS: [&str; 8] = [
    "red", "orange", "amber", "green", "teal", "blue", "violet", "pink",
];

pub const TAG_COLORS: [&str; 7] = ["gray", "blue", "green", "amber", "red", "violet", "teal"];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct ItemDeco {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// Projected view sent to the webview. `deco` and `tags` are keyed by page key
/// (workspace-relative forward-slash path, or canonical path for allowed drafts
/// and loose files only). `global_tag_counts` reflects usage across all entries
/// in `metadata.json` so deleting a tag warns accurately across workspaces.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct MetadataSnapshot {
    pub tag_defs: BTreeMap<String, String>,
    pub global_tag_counts: BTreeMap<String, u32>,
    pub deco: BTreeMap<String, ItemDeco>,
    pub tags: BTreeMap<String, Vec<String>>,
    pub read_only: bool,
    pub quarantined: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct StoredItem {
    icon: Option<String>,
    color: Option<String>,
    tags: Vec<String>,
}

impl StoredItem {
    fn is_empty(&self) -> bool {
        self.icon.is_none() && self.color.is_none() && self.tags.is_empty()
    }
}

#[derive(Debug, Clone)]
struct MetadataDoc {
    version: u64,
    tag_defs: BTreeMap<String, String>,
    items: BTreeMap<String, StoredItem>,
    extra_top: Map<String, Value>,
}

impl MetadataDoc {
    fn empty_v1() -> Self {
        Self {
            version: SCHEMA_VERSION,
            tag_defs: BTreeMap::new(),
            items: BTreeMap::new(),
            extra_top: Map::new(),
        }
    }

    fn is_read_only(&self) -> bool {
        self.version > SCHEMA_VERSION
    }
}

enum LoadOutcome {
    Loaded(MetadataDoc),
    Corrupt(String),
}

/// Path to `metadata.json` beside `settings.json`.
pub fn metadata_path(settings_file: &Path) -> PathBuf {
    settings_file
        .parent()
        .unwrap_or_else(|| Path::new(""))
        .join("metadata.json")
}

fn clean_slashes(path: &str) -> String {
    let trimmed = path.trim().replace('\\', "/");
    let stripped = trimmed.trim_end_matches('/');
    if stripped.is_empty() {
        trimmed
    } else {
        stripped.to_string()
    }
}

pub fn normalize_key(path: &str) -> String {
    clean_slashes(path).to_lowercase()
}

fn split_segments(path: &str) -> Vec<&str> {
    path.split('/').filter(|seg| !seg.is_empty()).collect()
}

/// If `candidate` is equal to or strictly inside `base` on a `/` boundary
/// (compared segment-by-segment with Unicode lowercase), return the trailing
/// segments preserving `candidate`'s original casing. Empty Vec means exact match.
fn match_prefix_segments<'a>(candidate: &'a str, base: &str) -> Option<Vec<&'a str>> {
    let cand_segs = split_segments(candidate);
    let base_segs = split_segments(base);
    if base_segs.is_empty() || cand_segs.len() < base_segs.len() {
        return None;
    }
    let matched = cand_segs
        .iter()
        .take(base_segs.len())
        .zip(base_segs.iter())
        .all(|(a, b)| a.to_lowercase() == b.to_lowercase());
    if !matched {
        return None;
    }
    Some(cand_segs[base_segs.len()..].to_vec())
}

fn is_direct_typ_child(candidate: &str, dir_key: &str) -> bool {
    let Some(rest) = match_prefix_segments(candidate, dir_key) else {
        return false;
    };
    rest.len() == 1 && rest[0].to_lowercase().ends_with(".typ")
}

fn load_doc(path: &Path) -> AppResult<LoadOutcome> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Ok(LoadOutcome::Loaded(MetadataDoc::empty_v1()));
        }
        Err(err) => return Err(AppError::io(path, err)),
    };
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(err) => return Ok(LoadOutcome::Corrupt(format!("invalid UTF-8: {err}"))),
    };
    let value: Value = match serde_json::from_str(&text) {
        Ok(value) => value,
        Err(err) => return Ok(LoadOutcome::Corrupt(format!("invalid JSON: {err}"))),
    };
    let Value::Object(mut obj) = value else {
        return Ok(LoadOutcome::Corrupt(
            "root is not a JSON object".to_string(),
        ));
    };

    let version = match obj.remove("version") {
        Some(Value::Number(num)) => match num.as_u64() {
            Some(v) if v >= 1 => v,
            _ => return Ok(LoadOutcome::Corrupt("invalid schema version".to_string())),
        },
        Some(_) => {
            return Ok(LoadOutcome::Corrupt(
                "schema version must be an integer".to_string(),
            ));
        }
        None => SCHEMA_VERSION,
    };

    let mut tag_defs = BTreeMap::new();
    if let Some(raw_tags) = obj.remove("tag_defs") {
        let Value::Object(map) = raw_tags else {
            return Ok(LoadOutcome::Corrupt(
                "tag_defs must be a JSON object".to_string(),
            ));
        };
        for (k, v) in map {
            if let Some(color) = v.as_str()
                && TAG_COLORS.contains(&color)
                && validate_tag_name(&k).is_ok()
            {
                let trimmed = k.trim().to_string();
                let lower = trimmed.to_lowercase();
                if !tag_defs
                    .keys()
                    .any(|ex: &String| ex.to_lowercase() == lower)
                {
                    tag_defs.insert(trimmed, color.to_string());
                }
            }
        }
    }

    let mut items = BTreeMap::new();
    if let Some(raw_items) = obj.remove("items") {
        let Value::Object(map) = raw_items else {
            return Ok(LoadOutcome::Corrupt(
                "items must be a JSON object".to_string(),
            ));
        };
        for (raw_key, val) in map {
            let Value::Object(entry) = val else {
                continue;
            };
            let key = clean_slashes(&raw_key);
            if key.is_empty() {
                continue;
            }
            let icon = entry
                .get("icon")
                .and_then(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let color = entry
                .get("color")
                .and_then(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| ITEM_COLORS.contains(&s.as_str()));
            let tags = entry
                .get("tags")
                .and_then(Value::as_array)
                .map(|arr| {
                    let mut out = Vec::new();
                    let mut seen = HashSet::new();
                    for item in arr {
                        if let Some(t) = item.as_str() {
                            let trimmed = t.trim();
                            if !trimmed.is_empty() && seen.insert(trimmed.to_lowercase()) {
                                out.push(trimmed.to_string());
                            }
                        }
                    }
                    out
                })
                .unwrap_or_default();
            let stored = StoredItem { icon, color, tags };
            if !stored.is_empty() {
                items.insert(key, stored);
            }
        }
    }

    Ok(LoadOutcome::Loaded(MetadataDoc {
        version,
        tag_defs,
        items,
        extra_top: obj,
    }))
}

fn save_doc(path: &Path, doc: &MetadataDoc) -> AppResult<()> {
    if doc.is_read_only() {
        return Err(AppError::MetadataReadOnly(doc.version));
    }
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent).map_err(|err| AppError::io(parent, err))?;
    }
    let mut root = doc.extra_top.clone();
    root.insert("version".to_string(), Value::from(SCHEMA_VERSION));

    let mut tag_map = Map::new();
    for (name, color) in &doc.tag_defs {
        tag_map.insert(name.clone(), Value::from(color.as_str()));
    }
    root.insert("tag_defs".to_string(), Value::Object(tag_map));

    let mut items_map = Map::new();
    for (key, item) in &doc.items {
        if item.is_empty() {
            continue;
        }
        let mut entry = Map::new();
        if let Some(icon) = &item.icon {
            entry.insert("icon".to_string(), Value::from(icon.as_str()));
        }
        if let Some(color) = &item.color {
            entry.insert("color".to_string(), Value::from(color.as_str()));
        }
        if !item.tags.is_empty() {
            entry.insert(
                "tags".to_string(),
                Value::Array(item.tags.iter().map(|t| Value::from(t.as_str())).collect()),
            );
        }
        items_map.insert(key.clone(), Value::Object(entry));
    }
    root.insert("items".to_string(), Value::Object(items_map));

    let mut json = serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|err| AppError::Message(err.to_string()))?;
    json.push('\n');
    files::write_atomically(path, json.as_bytes())
}

fn quarantine_corrupt(path: &Path) -> AppResult<PathBuf> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    for attempt in 0..100u32 {
        let name = if attempt == 0 {
            format!("metadata.corrupt-{ts}.json")
        } else {
            format!("metadata.corrupt-{ts}-{attempt}.json")
        };
        let target = dir.join(name);
        if !target.exists() {
            std::fs::rename(path, &target).map_err(|err| AppError::io(&target, err))?;
            return Ok(target);
        }
    }
    Err(AppError::Message(
        "could not find a free quarantine filename for corrupt metadata.json".to_string(),
    ))
}

fn load_for_write(path: &Path) -> AppResult<(MetadataDoc, bool)> {
    match load_doc(path)? {
        LoadOutcome::Loaded(doc) => {
            if doc.is_read_only() {
                return Err(AppError::MetadataReadOnly(doc.version));
            }
            Ok((doc, false))
        }
        LoadOutcome::Corrupt(_) => {
            quarantine_corrupt(path)?;
            Ok((MetadataDoc::empty_v1(), true))
        }
    }
}

fn find_item_key(items: &BTreeMap<String, StoredItem>, canon_key: &str) -> Option<String> {
    let want = normalize_key(canon_key);
    items.keys().find(|k| normalize_key(k) == want).cloned()
}

fn find_tag_key(tag_defs: &BTreeMap<String, String>, name: &str) -> Option<String> {
    let want = name.trim().to_lowercase();
    tag_defs.keys().find(|k| k.to_lowercase() == want).cloned()
}

fn validate_tag_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > MAX_TAG_NAME_CHARS {
        return Err(AppError::BadTagName(format!(
            "tag name must be 1..={MAX_TAG_NAME_CHARS} characters"
        )));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(AppError::BadTagName(
            "tag name cannot contain control characters".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_tag_color(color: &str) -> AppResult<String> {
    let trimmed = color.trim();
    if !TAG_COLORS.contains(&trimmed) {
        return Err(AppError::BadTagColor(color.to_string()));
    }
    Ok(trimmed.to_string())
}

fn validate_item_icon(icon: Option<String>, is_dir: bool) -> AppResult<Option<String>> {
    let Some(raw) = icon else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let allowed: &[&str] = if is_dir { &FOLDER_ICONS } else { &NOTE_ICONS };
    if !allowed.contains(&trimmed) {
        return Err(AppError::BadItemIcon(trimmed.to_string()));
    }
    Ok(Some(trimmed.to_string()))
}

fn validate_item_color(color: Option<String>) -> AppResult<Option<String>> {
    let Some(raw) = color else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if !ITEM_COLORS.contains(&trimmed) {
        return Err(AppError::BadItemColor(trimmed.to_string()));
    }
    Ok(Some(trimmed.to_string()))
}

fn project_snapshot(doc: &MetadataDoc, gate: &AccessGate, quarantined: bool) -> MetadataSnapshot {
    let ws_key = gate
        .workspace()
        .map(|ws| files::canonical_key(ws).unwrap_or_else(|_| clean_slashes(&ws.to_string_lossy())))
        .map(|s| clean_slashes(&s));
    let drafts_key = files::canonical_key(gate.drafts_dir())
        .unwrap_or_else(|_| clean_slashes(&gate.drafts_dir().to_string_lossy()));
    let drafts_key = clean_slashes(&drafts_key);
    let allowed_norm: HashSet<String> = gate
        .allowed_keys()
        .iter()
        .map(|k| normalize_key(k))
        .collect();

    // Build canonical lookup for tag names.
    let mut tag_canon_by_lower: BTreeMap<String, String> = BTreeMap::new();
    let mut global_tag_counts: BTreeMap<String, u32> = BTreeMap::new();
    for canonical in doc.tag_defs.keys() {
        tag_canon_by_lower.insert(canonical.to_lowercase(), canonical.clone());
        global_tag_counts.insert(canonical.clone(), 0);
    }

    let mut deco = BTreeMap::new();
    let mut tags = BTreeMap::new();

    for (raw_key, item) in &doc.items {
        // Count global tag usage across ALL items in metadata.json.
        let mut counted_in_item = HashSet::new();
        for tag in &item.tags {
            let lower = tag.to_lowercase();
            if let Some(canonical) = tag_canon_by_lower.get(&lower)
                && counted_in_item.insert(canonical.clone())
            {
                *global_tag_counts.entry(canonical.clone()).or_insert(0) += 1;
            }
        }

        // Project only authorized items onto page keys.
        let clean_key = clean_slashes(raw_key);
        let page_key = if let Some(ws) = ws_key.as_deref()
            && let Some(rest) = match_prefix_segments(&clean_key, ws)
        {
            if rest.is_empty() {
                None
            } else {
                Some(rest.join("/"))
            }
        } else if allowed_norm.contains(&normalize_key(&clean_key))
            || is_direct_typ_child(&clean_key, &drafts_key)
        {
            Some(clean_key)
        } else {
            None
        };

        let Some(page_key) = page_key else {
            continue;
        };

        if item.icon.is_some() || item.color.is_some() {
            deco.insert(
                page_key.clone(),
                ItemDeco {
                    icon: item.icon.clone(),
                    color: item.color.clone(),
                },
            );
        }
        if !item.tags.is_empty() {
            let normalized: Vec<String> = item
                .tags
                .iter()
                .filter_map(|t| tag_canon_by_lower.get(&t.to_lowercase()).cloned())
                .collect();
            if !normalized.is_empty() {
                tags.insert(page_key, normalized);
            }
        }
    }

    MetadataSnapshot {
        tag_defs: doc.tag_defs.clone(),
        global_tag_counts,
        deco,
        tags,
        read_only: doc.is_read_only(),
        quarantined,
    }
}

/// Read `metadata.json` and project authorized entries onto page keys.
/// A `version > 1` file opens read-only (`read_only: true`).
/// A corrupt file returns `MetadataCorrupt` without modifying disk.
pub fn get_metadata(path: &Path, gate: &AccessGate) -> AppResult<MetadataSnapshot> {
    match load_doc(path)? {
        LoadOutcome::Loaded(doc) => Ok(project_snapshot(&doc, gate, false)),
        LoadOutcome::Corrupt(reason) => Err(AppError::MetadataCorrupt(reason)),
    }
}

/// Set or clear an item's custom icon and colour. Path is resolved through
/// `AccessGate` and `is_dir` is derived directly from disk.
pub fn set_item_deco(
    meta_path: &Path,
    gate: &AccessGate,
    path: &str,
    icon: Option<String>,
    color: Option<String>,
) -> AppResult<MetadataSnapshot> {
    let (canon, is_dir) = gate.resolve_metadata_item(path)?;
    let icon = validate_item_icon(icon, is_dir)?;
    let color = validate_item_color(color)?;
    let canon_key = files::canonical_key(&canon)?;

    let (mut doc, quarantined) = load_for_write(meta_path)?;
    let existing_key = find_item_key(&doc.items, &canon_key);
    let mut entry = existing_key
        .as_deref()
        .and_then(|k| doc.items.remove(k))
        .unwrap_or_default();
    entry.icon = icon;
    entry.color = color;
    if is_dir {
        entry.tags.clear();
    }
    if !entry.is_empty() {
        doc.items.insert(canon_key, entry);
    }
    save_doc(meta_path, &doc)?;
    Ok(project_snapshot(&doc, gate, quarantined))
}

/// Replace the assigned tags for a note. Normalizes names to canonical spelling
/// in `tag_defs`, deduplicates preserving order, and rejects unknown tags or >20 tags.
pub fn set_note_tags(
    meta_path: &Path,
    gate: &AccessGate,
    path: &str,
    tags: Vec<String>,
) -> AppResult<MetadataSnapshot> {
    let (canon, is_dir) = gate.resolve_metadata_item(path)?;
    if is_dir {
        return Err(AppError::NotAllowed(path.to_string()));
    }
    let canon_key = files::canonical_key(&canon)?;

    let (mut doc, quarantined) = load_for_write(meta_path)?;
    let mut normalized = Vec::new();
    let mut seen = HashSet::new();
    for raw in tags {
        let Some(canonical) = find_tag_key(&doc.tag_defs, &raw) else {
            return Err(AppError::UnknownTag(raw));
        };
        if seen.insert(canonical.to_lowercase()) {
            normalized.push(canonical);
        }
    }
    if normalized.len() > MAX_TAGS_PER_NOTE {
        return Err(AppError::TooManyTags(format!(
            "a note can have at most {MAX_TAGS_PER_NOTE} tags"
        )));
    }

    let existing_key = find_item_key(&doc.items, &canon_key);
    let mut entry = existing_key
        .as_deref()
        .and_then(|k| doc.items.remove(k))
        .unwrap_or_default();
    entry.tags = normalized;
    if !entry.is_empty() {
        doc.items.insert(canon_key, entry);
    }
    save_doc(meta_path, &doc)?;
    Ok(project_snapshot(&doc, gate, quarantined))
}

/// Create a new tag definition or update the colour of an existing tag matched
/// case-insensitively under Unicode lowercase folding.
pub fn upsert_tag_def(
    meta_path: &Path,
    gate: &AccessGate,
    name: &str,
    color: &str,
) -> AppResult<MetadataSnapshot> {
    let trimmed = validate_tag_name(name)?;
    let color = validate_tag_color(color)?;

    let (mut doc, quarantined) = load_for_write(meta_path)?;
    if let Some(existing) = find_tag_key(&doc.tag_defs, &trimmed) {
        doc.tag_defs.insert(existing, color);
    } else {
        if doc.tag_defs.len() >= MAX_TAG_DEFS {
            return Err(AppError::TooManyTags(format!(
                "at most {MAX_TAG_DEFS} tags are allowed"
            )));
        }
        doc.tag_defs.insert(trimmed, color);
    }
    save_doc(meta_path, &doc)?;
    Ok(project_snapshot(&doc, gate, quarantined))
}

/// Atomically create (or update colour of) a tag definition and assign it to a
/// note in a single write.
pub fn create_and_assign_tag(
    meta_path: &Path,
    gate: &AccessGate,
    path: &str,
    name: &str,
    color: &str,
) -> AppResult<MetadataSnapshot> {
    let (canon, is_dir) = gate.resolve_metadata_item(path)?;
    if is_dir {
        return Err(AppError::NotAllowed(path.to_string()));
    }
    let trimmed = validate_tag_name(name)?;
    let color = validate_tag_color(color)?;
    let canon_key = files::canonical_key(&canon)?;

    let (mut doc, quarantined) = load_for_write(meta_path)?;

    let canonical_tag = if let Some(existing) = find_tag_key(&doc.tag_defs, &trimmed) {
        existing
    } else {
        if doc.tag_defs.len() >= MAX_TAG_DEFS {
            return Err(AppError::TooManyTags(format!(
                "at most {MAX_TAG_DEFS} tags are allowed"
            )));
        }
        trimmed
    };

    let existing_item_key = find_item_key(&doc.items, &canon_key);
    let mut entry = existing_item_key
        .as_deref()
        .and_then(|k| doc.items.get(k).cloned())
        .unwrap_or_default();

    let already_has = entry
        .tags
        .iter()
        .any(|t| t.to_lowercase() == canonical_tag.to_lowercase());
    if !already_has {
        if entry.tags.len() >= MAX_TAGS_PER_NOTE {
            return Err(AppError::TooManyTags(format!(
                "a note can have at most {MAX_TAGS_PER_NOTE} tags"
            )));
        }
        entry.tags.push(canonical_tag.clone());
    }

    // Mutate only after all checks pass so failure leaves disk untouched.
    doc.tag_defs.insert(canonical_tag, color);
    if let Some(old_k) = existing_item_key {
        doc.items.remove(&old_k);
    }
    doc.items.insert(canon_key, entry);

    save_doc(meta_path, &doc)?;
    Ok(project_snapshot(&doc, gate, quarantined))
}

/// Remove a tag definition and strip it from every item across `metadata.json`.
pub fn delete_tag_def(
    meta_path: &Path,
    gate: &AccessGate,
    name: &str,
) -> AppResult<MetadataSnapshot> {
    let (mut doc, quarantined) = load_for_write(meta_path)?;
    let Some(existing) = find_tag_key(&doc.tag_defs, name) else {
        return Err(AppError::UnknownTag(name.to_string()));
    };
    let want = existing.to_lowercase();
    doc.tag_defs.remove(&existing);
    for item in doc.items.values_mut() {
        item.tags.retain(|t| t.to_lowercase() != want);
    }
    doc.items.retain(|_, item| !item.is_empty());
    save_doc(meta_path, &doc)?;
    Ok(project_snapshot(&doc, gate, quarantined))
}

// ---------------------------------------------------------------------------
// Best-effort file lifecycle hooks (AC-4)
// ---------------------------------------------------------------------------

/// Load an existing writable v1 `metadata.json` for a lifecycle hook.
/// Returns `Ok(None)` when the file does not exist, is corrupt, or is read-only,
/// so background file operations never create, overwrite, or quarantine it.
fn load_for_lifecycle(meta_path: &Path) -> AppResult<Option<MetadataDoc>> {
    if !meta_path.exists() {
        return Ok(None);
    }
    match load_doc(meta_path)? {
        LoadOutcome::Loaded(doc) if !doc.is_read_only() => Ok(Some(doc)),
        _ => Ok(None),
    }
}

/// Re-key an item and every descendant on a `/` boundary (Unicode lowercase).
pub fn retarget_tree(meta_path: &Path, old_canon: &str, new_canon: &str) -> AppResult<()> {
    let Some(mut doc) = load_for_lifecycle(meta_path)? else {
        return Ok(());
    };
    let old_clean = clean_slashes(old_canon);
    let new_clean = clean_slashes(new_canon);
    if old_clean.is_empty() || new_clean.is_empty() {
        return Ok(());
    }
    let mut changed = false;
    let mut next_items = BTreeMap::new();
    let mut moved = Vec::new();
    let old_items = std::mem::take(&mut doc.items);
    for (key, item) in old_items {
        if let Some(rest) = match_prefix_segments(&key, &old_clean) {
            let updated_key = if rest.is_empty() {
                new_clean.clone()
            } else {
                format!("{new_clean}/{}", rest.join("/"))
            };
            if updated_key != key {
                changed = true;
            }
            moved.push((updated_key, item));
        } else if match_prefix_segments(&key, &new_clean).is_some() {
            // A stale entry already under the new name (left by an item
            // deleted or moved outside the app). The moved item wins.
            changed = true;
        } else {
            next_items.insert(key, item);
        }
    }
    next_items.extend(moved);
    doc.items = next_items;
    if changed {
        save_doc(meta_path, &doc)?;
    }
    Ok(())
}

/// Re-key a batch of `(old_canon, new_canon)` pairs in one atomic write
/// (used when moving the drafts folder).
pub fn retarget_batch(meta_path: &Path, pairs: &[(String, String)]) -> AppResult<()> {
    if pairs.is_empty() {
        return Ok(());
    }
    let Some(mut doc) = load_for_lifecycle(meta_path)? else {
        return Ok(());
    };
    let mut changed = false;
    for (old_canon, new_canon) in pairs {
        let new_clean = clean_slashes(new_canon);
        if let Some(existing_key) = find_item_key(&doc.items, old_canon)
            && let Some(item) = doc.items.remove(&existing_key)
        {
            if let Some(clash) = find_item_key(&doc.items, &new_clean) {
                doc.items.remove(&clash);
            }
            doc.items.insert(new_clean, item);
            changed = true;
        }
    }
    if changed {
        save_doc(meta_path, &doc)?;
    }
    Ok(())
}

/// Copy `src_canon`'s icon, colour, and tags to `dst_canon`.
pub fn clone_item(meta_path: &Path, src_canon: &str, dst_canon: &str) -> AppResult<()> {
    let Some(mut doc) = load_for_lifecycle(meta_path)? else {
        return Ok(());
    };
    let Some(existing_key) = find_item_key(&doc.items, src_canon) else {
        return Ok(());
    };
    let Some(cloned) = doc.items.get(&existing_key).cloned() else {
        return Ok(());
    };
    let dst_clean = clean_slashes(dst_canon);
    if let Some(clash) = find_item_key(&doc.items, &dst_clean) {
        doc.items.remove(&clash);
    }
    doc.items.insert(dst_clean, cloned);
    save_doc(meta_path, &doc)
}

/// Remove an entry and every descendant on a `/` boundary (Unicode lowercase).
pub fn delete_tree(meta_path: &Path, target_canon: &str) -> AppResult<()> {
    let Some(mut doc) = load_for_lifecycle(meta_path)? else {
        return Ok(());
    };
    let target_clean = clean_slashes(target_canon);
    if target_clean.is_empty() {
        return Ok(());
    }
    let before = doc.items.len();
    doc.items
        .retain(|key, _| match_prefix_segments(key, &target_clean).is_none());
    if doc.items.len() != before {
        save_doc(meta_path, &doc)?;
    }
    Ok(())
}

/// Remove a single item entry (exact canonical path match, Unicode lowercase).
pub fn delete_item(meta_path: &Path, target_canon: &str) -> AppResult<()> {
    let Some(mut doc) = load_for_lifecycle(meta_path)? else {
        return Ok(());
    };
    let Some(existing_key) = find_item_key(&doc.items, target_canon) else {
        return Ok(());
    };
    doc.items.remove(&existing_key);
    save_doc(meta_path, &doc)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_file(path: &Path, text: &str) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, text).unwrap();
    }

    // covers: spec 0021 AC-1, AC-2, AC-3, AC-5, persistence, purity, projection, and cross-workspace continuity
    #[test]
    fn deco_and_tags_persist_atomically_leave_typ_untouched_and_survive_workspace_close() {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        let ws = tmp.path().join("workspace");
        let other_ws = tmp.path().join("other");
        std::fs::create_dir_all(&drafts).unwrap();
        let note = ws.join("Analiza").join("wyklad-07.typ");
        let other_note = other_ws.join("secret.typ");
        write_file(&note, "= Całka\r\nTreść\r\n");
        write_file(&other_note, "= Inny\n");
        let original_bytes = std::fs::read(&note).unwrap();

        let mut gate = AccessGate::new(drafts.clone());
        gate.set_workspace(Some(ws.clone()));

        // Seed an unknown top-level key in metadata.json to verify preservation (AC-1).
        write_file(&meta, "{\n  \"version\": 1,\n  \"future_flag\": true\n}\n");

        let snap = set_item_deco(
            &meta,
            &gate,
            "Analiza",
            Some("sigma".to_string()),
            Some("blue".to_string()),
        )
        .unwrap();
        assert_eq!(snap.deco["Analiza"].icon.as_deref(), Some("sigma"));
        assert_eq!(snap.deco["Analiza"].color.as_deref(), Some("blue"));

        let snap = create_and_assign_tag(&meta, &gate, "Analiza/wyklad-07.typ", "Analiza", "blue")
            .unwrap();
        assert_eq!(snap.tag_defs["Analiza"], "blue");
        assert_eq!(snap.tags["Analiza/wyklad-07.typ"], vec!["Analiza"]);
        assert_eq!(snap.global_tag_counts["Analiza"], 1);

        // .typ bytes are untouched.
        assert_eq!(std::fs::read(&note).unwrap(), original_bytes);

        // Unknown top-level key preserved on disk.
        let raw = std::fs::read_to_string(&meta).unwrap();
        assert!(raw.contains("\"future_flag\": true"), "{raw}");

        // Close workspace, release open tab to allow list -> still projected under canonical key!
        gate.set_workspace(None);
        let note_canon = gate.allow_file(&note).unwrap();
        let after_close = get_metadata(&meta, &gate).unwrap();
        assert!(!after_close.deco.contains_key("Analiza"));
        assert_eq!(after_close.tags[&note_canon], vec!["Analiza"]);
        assert_eq!(after_close.global_tag_counts["Analiza"], 1);

        // Switch to another workspace: unrelated note is never projected, but global count stays 1.
        gate.set_workspace(Some(other_ws.clone()));
        let other_gate = AccessGate::new(drafts.clone());
        let empty_snap = get_metadata(&meta, &other_gate).unwrap();
        assert!(empty_snap.deco.is_empty());
        assert!(empty_snap.tags.is_empty());
        assert_eq!(empty_snap.global_tag_counts["Analiza"], 1);
    }

    // covers: spec 0021 AC-2, AC-5, strict AccessGate and validation rules
    #[test]
    fn refuses_unauthorized_paths_root_templates_wrong_kind_icons_and_bad_tags() {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        let ws = tmp.path().join("ws");
        let outside = tmp.path().join("outside");
        std::fs::create_dir_all(&drafts).unwrap();
        let note = ws.join("Analiza").join("a.typ");
        let outside_note = outside.join("b.typ");
        write_file(&note, "= A\n");
        write_file(&outside_note, "= B\n");

        let mut gate = AccessGate::new(drafts);
        gate.set_workspace(Some(ws));

        // Workspace root, dot, templates, missing paths, outside paths refused.
        assert!(set_item_deco(&meta, &gate, "", Some("folder".into()), None).is_err());
        assert!(set_item_deco(&meta, &gate, ".", Some("folder".into()), None).is_err());
        assert!(
            set_item_deco(
                &meta,
                &gate,
                "template:lecture.typ",
                Some("file".into()),
                None
            )
            .is_err()
        );
        assert!(
            set_item_deco(
                &meta,
                &gate,
                "Analiza/missing.typ",
                Some("file".into()),
                None
            )
            .is_err()
        );
        assert!(
            set_item_deco(
                &meta,
                &gate,
                &outside_note.to_string_lossy(),
                Some("file".into()),
                None
            )
            .is_err()
        );
        assert!(
            set_item_deco(
                &meta,
                &gate,
                &outside.to_string_lossy(),
                Some("folder".into()),
                None
            )
            .is_err()
        );

        // Note-only icon refused on folder (`edit` is note-only; `package` is folder-only).
        assert!(matches!(
            set_item_deco(&meta, &gate, "Analiza", Some("edit".into()), None),
            Err(AppError::BadItemIcon(_))
        ));
        assert!(matches!(
            set_item_deco(&meta, &gate, "Analiza/a.typ", Some("package".into()), None),
            Err(AppError::BadItemIcon(_))
        ));
        assert!(matches!(
            set_item_deco(&meta, &gate, "Analiza/a.typ", None, Some("neon".into())),
            Err(AppError::BadItemColor(_))
        ));

        // Folders cannot hold tags.
        upsert_tag_def(&meta, &gate, "Analiza", "blue").unwrap();
        assert!(set_note_tags(&meta, &gate, "Analiza", vec!["Analiza".into()]).is_err());

        // Case-insensitive upsert updates existing canonical key, no duplicate.
        let snap = upsert_tag_def(&meta, &gate, "  ANALIZA ", "teal").unwrap();
        assert_eq!(snap.tag_defs.len(), 1);
        assert_eq!(snap.tag_defs["Analiza"], "teal");

        // Unknown tag and invalid tag names refused.
        assert!(matches!(
            set_note_tags(&meta, &gate, "Analiza/a.typ", vec!["Nope".into()]),
            Err(AppError::UnknownTag(_))
        ));
        assert!(matches!(
            upsert_tag_def(&meta, &gate, "   ", "blue"),
            Err(AppError::BadTagName(_))
        ));
        assert!(matches!(
            upsert_tag_def(&meta, &gate, &"x".repeat(41), "blue"),
            Err(AppError::BadTagName(_))
        ));
        assert!(matches!(
            upsert_tag_def(&meta, &gate, "bad\nname", "blue"),
            Err(AppError::BadTagName(_))
        ));
        assert!(matches!(
            upsert_tag_def(&meta, &gate, "Valid", "magenta"),
            Err(AppError::BadTagColor(_))
        ));

        // Normalizes casing and deduplicates while preserving order.
        upsert_tag_def(&meta, &gate, "Egzamin", "amber").unwrap();
        let snap = set_note_tags(
            &meta,
            &gate,
            "Analiza/a.typ",
            vec!["egzamin".into(), "ANALIZA".into(), "Egzamin".into()],
        )
        .unwrap();
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["Egzamin", "Analiza"]);
    }

    // covers: spec 0021 AC-1, version > 1 opens read-only and corrupt file quarantines on first write
    #[test]
    fn handles_newer_schema_read_only_and_quarantines_corrupt_on_write() {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        std::fs::create_dir_all(&drafts).unwrap();
        let gate = AccessGate::new(drafts);

        // Version 2 opens read-only and refuses writes without modifying disk.
        let v2 = "{\n  \"version\": 2,\n  \"tag_defs\": { \"Fizyka\": \"green\" },\n  \"items\": {}\n}\n";
        write_file(&meta, v2);
        let snap = get_metadata(&meta, &gate).unwrap();
        assert!(snap.read_only);
        assert_eq!(snap.tag_defs["Fizyka"], "green");
        assert!(matches!(
            upsert_tag_def(&meta, &gate, "Nowy", "blue"),
            Err(AppError::MetadataReadOnly(2))
        ));
        assert_eq!(std::fs::read_to_string(&meta).unwrap(), v2);

        // Corrupt JSON errors on read without touching disk, then quarantines on first write.
        write_file(&meta, "{ broken json");
        assert!(matches!(
            get_metadata(&meta, &gate),
            Err(AppError::MetadataCorrupt(_))
        ));
        let quarantined_before: Vec<_> = std::fs::read_dir(meta.parent().unwrap())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".corrupt-"))
            .collect();
        assert!(quarantined_before.is_empty());

        let snap = upsert_tag_def(&meta, &gate, "Analiza", "blue").unwrap();
        assert!(snap.quarantined);
        assert!(!snap.read_only);
        assert_eq!(snap.tag_defs["Analiza"], "blue");
        let quarantined_after: Vec<_> = std::fs::read_dir(meta.parent().unwrap())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".corrupt-"))
            .collect();
        assert_eq!(quarantined_after.len(), 1);
        assert_eq!(
            std::fs::read_to_string(quarantined_after[0].path()).unwrap(),
            "{ broken json"
        );
    }

    // covers: spec 0021 AC-4, lifecycle hooks handle Unicode Polish casing, boundaries, clone, delete, batch
    #[test]
    fn lifecycle_hooks_move_clone_and_delete_entries_on_slash_boundaries() {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        let ws = tmp.path().join("ws");
        std::fs::create_dir_all(&drafts).unwrap();
        let dir_a = ws.join("Ćwiczenia");
        let dir_a2 = ws.join("Ćwiczenia2");
        let note_a = dir_a.join("lista-1.typ");
        let note_a2 = dir_a2.join("lista-2.typ");
        write_file(&note_a, "= 1\n");
        write_file(&note_a2, "= 2\n");

        let mut gate = AccessGate::new(drafts);
        gate.set_workspace(Some(ws.clone()));

        set_item_deco(
            &meta,
            &gate,
            "Ćwiczenia",
            Some("sigma".into()),
            Some("blue".into()),
        )
        .unwrap();
        create_and_assign_tag(&meta, &gate, "Ćwiczenia/lista-1.typ", "Analiza", "blue").unwrap();
        set_item_deco(
            &meta,
            &gate,
            "Ćwiczenia2/lista-2.typ",
            Some("star".into()),
            None,
        )
        .unwrap();

        // Rename Ćwiczenia -> Zadania (using lowercase Unicode match `ćwiczenia`).
        let old_dir_key = files::canonical_key(&dir_a)
            .unwrap()
            .replace("Ćwiczenia", "ćwiczenia");
        let new_dir = ws.join("Zadania");
        std::fs::rename(&dir_a, &new_dir).unwrap();
        let new_dir_key = files::canonical_key(&new_dir).unwrap();
        retarget_tree(&meta, &old_dir_key, &new_dir_key).unwrap();

        let snap = get_metadata(&meta, &gate).unwrap();
        assert!(!snap.deco.contains_key("Ćwiczenia"));
        assert_eq!(snap.deco["Zadania"].icon.as_deref(), Some("sigma"));
        assert_eq!(snap.tags["Zadania/lista-1.typ"], vec!["Analiza"]);
        // Sibling with matching prefix `Ćwiczenia2` is untouched!
        assert_eq!(
            snap.deco["Ćwiczenia2/lista-2.typ"].icon.as_deref(),
            Some("star")
        );

        // Clone item (duplicate).
        let src_note = new_dir.join("lista-1.typ");
        let dup_note = new_dir.join("lista-1-kopia.typ");
        write_file(&dup_note, "= 1\n");
        clone_item(
            &meta,
            &files::canonical_key(&src_note).unwrap(),
            &files::canonical_key(&dup_note).unwrap(),
        )
        .unwrap();
        let snap = get_metadata(&meta, &gate).unwrap();
        assert_eq!(snap.tags["Zadania/lista-1-kopia.typ"], vec!["Analiza"]);

        // Delete folder tree removes folder and both notes inside, keeping Ćwiczenia2.
        delete_tree(&meta, &new_dir_key).unwrap();
        let snap = get_metadata(&meta, &gate).unwrap();
        assert!(!snap.deco.contains_key("Zadania"));
        assert!(!snap.tags.contains_key("Zadania/lista-1.typ"));
        assert!(!snap.tags.contains_key("Zadania/lista-1-kopia.typ"));
        assert_eq!(
            snap.deco["Ćwiczenia2/lista-2.typ"].icon.as_deref(),
            Some("star")
        );
    }

    // covers: spec 0021 AC-5, delete_tag_def strips tag globally and enforces 20 tags/note limit
    #[test]
    fn delete_tag_def_strips_every_note_and_limits_are_enforced() {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        let ws = tmp.path().join("ws");
        std::fs::create_dir_all(&drafts).unwrap();
        let note = ws.join("a.typ");
        write_file(&note, "= A\n");

        let mut gate = AccessGate::new(drafts);
        gate.set_workspace(Some(ws));

        for i in 1..=20 {
            create_and_assign_tag(&meta, &gate, "a.typ", &format!("Tag {i}"), "blue").unwrap();
        }
        // 21st tag on same note is refused atomically without creating Tag 21 in tag_defs.
        assert!(matches!(
            create_and_assign_tag(&meta, &gate, "a.typ", "Tag 21", "green"),
            Err(AppError::TooManyTags(_))
        ));
        let snap = get_metadata(&meta, &gate).unwrap();
        assert!(!snap.tag_defs.contains_key("Tag 21"));
        assert_eq!(snap.tags["a.typ"].len(), 20);

        let snap = delete_tag_def(&meta, &gate, "tag 1").unwrap();
        assert!(!snap.tag_defs.contains_key("Tag 1"));
        assert_eq!(snap.tags["a.typ"].len(), 19);
    }

    /// Temp folder with `config/metadata.json` (not yet written), an empty
    /// drafts folder, and a workspace holding `Analiza/a.typ`.
    struct Fixture {
        _tmp: tempfile::TempDir,
        meta: PathBuf,
        drafts: PathBuf,
        ws: PathBuf,
    }

    fn fixture() -> Fixture {
        let tmp = tempfile::tempdir().unwrap();
        let meta = tmp.path().join("config").join("metadata.json");
        let drafts = tmp.path().join("drafts");
        let ws = tmp.path().join("ws");
        std::fs::create_dir_all(&drafts).unwrap();
        write_file(&ws.join("Analiza").join("a.typ"), "= A\n");
        Fixture {
            _tmp: tmp,
            meta,
            drafts,
            ws,
        }
    }

    fn ws_gate(fx: &Fixture) -> AccessGate {
        let mut gate = AccessGate::new(fx.drafts.clone());
        gate.set_workspace(Some(fx.ws.clone()));
        gate
    }

    fn raw_items(meta: &Path) -> Map<String, Value> {
        let value: Value = serde_json::from_str(&std::fs::read_to_string(meta).unwrap()).unwrap();
        value["items"].as_object().cloned().unwrap_or_default()
    }

    // covers: spec 0021 AC-1, metadata_path sits beside settings.json; keys fold slashes and case
    #[test]
    fn metadata_path_sits_beside_settings_and_keys_fold_slashes_and_unicode_case() {
        assert_eq!(
            metadata_path(Path::new("cfg/settings.json")),
            Path::new("cfg").join("metadata.json")
        );
        assert_eq!(
            normalize_key("  C:\\Users\\Ćwiczenia\\Lista.TYP\\ "),
            "c:/users/ćwiczenia/lista.typ"
        );
        assert_eq!(normalize_key("C:/Notes/"), normalize_key("c:\\notes"));
    }

    // covers: spec 0021 AC-5, every illegal write fails with AppError and leaves metadata.json unchanged
    #[test]
    fn illegal_writes_leave_metadata_json_byte_identical() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "Analiza", "blue").unwrap();
        set_item_deco(&fx.meta, &gate, "Analiza", Some("sigma".into()), None).unwrap();
        let before = std::fs::read(&fx.meta).unwrap();

        let refusals: Vec<AppResult<MetadataSnapshot>> = vec![
            set_item_deco(&fx.meta, &gate, "Analiza/a.typ", None, Some("neon".into())),
            set_item_deco(
                &fx.meta,
                &gate,
                "Analiza/a.typ",
                Some("folder".into()),
                None,
            ),
            set_item_deco(&fx.meta, &gate, "Analiza/missing.typ", None, None),
            set_note_tags(&fx.meta, &gate, "Analiza/a.typ", vec!["Ghost".into()]),
            set_note_tags(&fx.meta, &gate, "Analiza", vec!["Analiza".into()]),
            upsert_tag_def(&fx.meta, &gate, "", "blue"),
            upsert_tag_def(&fx.meta, &gate, "Ok", "pink"),
            create_and_assign_tag(&fx.meta, &gate, "Analiza", "Nowy", "blue"),
            create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "Nowy", "orange"),
            create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "tab\there", "blue"),
            delete_tag_def(&fx.meta, &gate, "Ghost"),
        ];
        for (i, result) in refusals.into_iter().enumerate() {
            assert!(result.is_err(), "refusal #{i} unexpectedly succeeded");
        }
        assert_eq!(std::fs::read(&fx.meta).unwrap(), before);
    }

    // covers: spec 0021 AC-5, tag names are trimmed, 40 characters (not bytes) is the limit
    #[test]
    fn tag_names_are_trimmed_and_counted_in_characters() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        let forty_polish = "ż".repeat(40);
        let snap = upsert_tag_def(&fx.meta, &gate, &format!("  {forty_polish}  "), "red").unwrap();
        assert_eq!(snap.tag_defs[&forty_polish], "red");
        assert!(matches!(
            upsert_tag_def(&fx.meta, &gate, &"ż".repeat(41), "red"),
            Err(AppError::BadTagName(_))
        ));
    }

    // covers: spec 0021 AC-13, Reset (no icon, no colour) drops the deco but keeps the note's tags
    #[test]
    fn resetting_deco_keeps_tags_and_clearing_everything_drops_the_entry() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "Egzamin", "amber").unwrap();
        set_item_deco(
            &fx.meta,
            &gate,
            "Analiza/a.typ",
            Some("star".into()),
            Some("pink".into()),
        )
        .unwrap();

        // Blank strings count as "default", like `None`.
        let snap = set_item_deco(
            &fx.meta,
            &gate,
            "Analiza/a.typ",
            Some("  ".into()),
            Some(String::new()),
        )
        .unwrap();
        assert!(!snap.deco.contains_key("Analiza/a.typ"));
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["Egzamin"]);

        let snap = set_note_tags(&fx.meta, &gate, "Analiza/a.typ", vec![]).unwrap();
        assert!(!snap.tags.contains_key("Analiza/a.typ"));
        assert!(
            raw_items(&fx.meta).is_empty(),
            "an empty entry stays on disk"
        );
        // The tag definition itself survives with zero uses.
        assert_eq!(snap.global_tag_counts["Egzamin"], 0);
    }

    // covers: spec 0021 AC-5, at most 200 tag definitions; existing names still update
    #[test]
    fn tag_definition_limit_of_two_hundred_is_enforced() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        for i in 0..MAX_TAG_DEFS {
            upsert_tag_def(&fx.meta, &gate, &format!("T{i}"), "gray").unwrap();
        }
        let before = std::fs::read(&fx.meta).unwrap();
        assert!(matches!(
            upsert_tag_def(&fx.meta, &gate, "Extra", "blue"),
            Err(AppError::TooManyTags(_))
        ));
        assert!(matches!(
            create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "Extra", "blue"),
            Err(AppError::TooManyTags(_))
        ));
        assert_eq!(std::fs::read(&fx.meta).unwrap(), before);

        // An existing tag (matched case insensitively) still updates and assigns.
        let snap = upsert_tag_def(&fx.meta, &gate, "t7", "teal").unwrap();
        assert_eq!(snap.tag_defs.len(), MAX_TAG_DEFS);
        assert_eq!(snap.tag_defs["T7"], "teal");
        let snap = create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "T8", "red").unwrap();
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["T8"]);
    }

    // covers: spec 0021 AC-5, the 20 tags per note limit counts unique tags after folding
    #[test]
    fn set_note_tags_limit_counts_unique_tags_after_case_folding() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        for i in 1..=21 {
            upsert_tag_def(&fx.meta, &gate, &format!("Tag {i}"), "blue").unwrap();
        }
        let twenty_one: Vec<String> = (1..=21).map(|i| format!("Tag {i}")).collect();
        assert!(matches!(
            set_note_tags(&fx.meta, &gate, "Analiza/a.typ", twenty_one),
            Err(AppError::TooManyTags(_))
        ));

        let mut twenty_with_dupe: Vec<String> = (1..=20).map(|i| format!("Tag {i}")).collect();
        twenty_with_dupe.push("TAG 1".into());
        let snap = set_note_tags(&fx.meta, &gate, "Analiza/a.typ", twenty_with_dupe).unwrap();
        assert_eq!(snap.tags["Analiza/a.typ"].len(), 20);
        assert_eq!(snap.tags["Analiza/a.typ"][0], "Tag 1");
    }

    // covers: spec 0021 AC-5, AC-14, create_and_assign reuses a tag case insensitively and never double assigns
    #[test]
    fn create_and_assign_reuses_existing_tag_and_updates_its_colour() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        upsert_tag_def(&fx.meta, &gate, "Analiza", "blue").unwrap();

        let snap =
            create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", " analiza ", "red").unwrap();
        assert_eq!(snap.tag_defs.len(), 1);
        assert_eq!(snap.tag_defs["Analiza"], "red");
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["Analiza"]);

        let snap =
            create_and_assign_tag(&fx.meta, &gate, "Analiza/a.typ", "ANALIZA", "red").unwrap();
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["Analiza"]);
        assert_eq!(snap.global_tag_counts["Analiza"], 1);
    }

    // covers: spec 0021 AC-1, AC-2, loading drops illegal entries; projection hides undefined tags and the workspace root
    #[test]
    fn loading_drops_illegal_entries_and_projection_hides_undefined_tags() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        let ws_key = files::canonical_key(&fx.ws).unwrap();
        let note_key = files::canonical_key(&fx.ws.join("Analiza").join("a.typ")).unwrap();
        let seeded = serde_json::json!({
            "version": 1,
            "tag_defs": { "Good": "blue", "Bad": "magenta", "": "blue", "x\u{0007}": "red" },
            "items": {
                ws_key.clone(): { "icon": "folder" },
                note_key.clone(): { "icon": "sigma", "color": "neon", "tags": ["Good", "Ghost", "good", 5] },
                format!("{ws_key}/Analiza"): 5,
            }
        });
        write_file(&fx.meta, &seeded.to_string());

        let snap = get_metadata(&fx.meta, &gate).unwrap();
        assert_eq!(
            snap.tag_defs.keys().collect::<Vec<_>>(),
            vec!["Good"],
            "illegal colours, names, and blanks are dropped"
        );
        assert_eq!(snap.tags["Analiza/a.typ"], vec!["Good"]);
        assert_eq!(snap.global_tag_counts["Good"], 1);
        let deco = &snap.deco["Analiza/a.typ"];
        assert_eq!(deco.icon.as_deref(), Some("sigma"));
        assert_eq!(deco.color, None, "an illegal colour reads as default");
        assert!(
            !snap.deco.contains_key(""),
            "the workspace root is never projected"
        );
        assert!(
            !snap.deco.contains_key("Analiza"),
            "a non object entry is skipped"
        );
        assert_eq!(snap.deco.len(), 1);
    }

    // covers: spec 0021 AC-1, every corrupt shape errors on read and leaves the file alone; a missing file reads empty
    #[test]
    fn corrupt_shapes_error_on_read_without_touching_disk() {
        let fx = fixture();
        let gate = ws_gate(&fx);

        let empty = get_metadata(&fx.meta, &gate).unwrap();
        assert_eq!(empty, MetadataSnapshot::default());
        assert!(!fx.meta.exists(), "reading never creates metadata.json");

        let shapes: [&[u8]; 6] = [
            b"[]",
            b"{\"version\": 0}",
            b"{\"version\": \"1\"}",
            b"{\"items\": []}",
            b"{\"tag_defs\": 5}",
            &[0xff, 0xfe, 0x7b],
        ];
        for bytes in shapes {
            std::fs::create_dir_all(fx.meta.parent().unwrap()).unwrap();
            std::fs::write(&fx.meta, bytes).unwrap();
            assert!(
                matches!(
                    get_metadata(&fx.meta, &gate),
                    Err(AppError::MetadataCorrupt(_))
                ),
                "{:?} should read as corrupt",
                String::from_utf8_lossy(bytes)
            );
            assert_eq!(std::fs::read(&fx.meta).unwrap(), bytes);
        }
    }

    // covers: spec 0021 AC-2, AC-3, projection shows workspace, top level drafts, and allowed loose files only
    #[test]
    fn projection_scopes_workspace_drafts_and_allowed_loose_files() {
        let fx = fixture();
        let sibling = fx.ws.with_file_name("ws2");
        let sibling_note = sibling.join("a.typ");
        let top_draft = fx.drafts.join("szkic.typ");
        let nested_draft = fx.drafts.join("sub").join("n.typ");
        write_file(&sibling_note, "= S\n");
        write_file(&top_draft, "= D\n");
        write_file(&nested_draft, "= N\n");

        // Write deco for each item through a gate that can reach it.
        let mut writer = AccessGate::new(fx.drafts.clone());
        writer.set_workspace(Some(sibling.clone()));
        set_item_deco(&fx.meta, &writer, "a.typ", Some("star".into()), None).unwrap();
        writer.set_workspace(Some(fx.ws.clone()));
        set_item_deco(
            &fx.meta,
            &writer,
            "Analiza/a.typ",
            Some("book".into()),
            None,
        )
        .unwrap();
        let top_key = files::canonical_key(&top_draft).unwrap();
        set_item_deco(&fx.meta, &writer, &top_key, Some("bulb".into()), None).unwrap();
        let nested_key = writer.allow_file(&nested_draft).unwrap();
        set_item_deco(&fx.meta, &writer, &nested_key, Some("flag".into()), None).unwrap();

        // A fresh gate on `ws` with nothing allowed.
        let reader = ws_gate(&fx);
        let snap = get_metadata(&fx.meta, &reader).unwrap();
        let keys: Vec<&String> = snap.deco.keys().collect();
        assert!(snap.deco.contains_key("Analiza/a.typ"), "{keys:?}");
        assert!(snap.deco.contains_key(&top_key), "{keys:?}");
        assert!(
            !snap.deco.contains_key("a.typ"),
            "sibling ws2 leaked: {keys:?}"
        );
        assert!(
            !snap.deco.contains_key(&nested_key),
            "nested draft leaked: {keys:?}"
        );
        assert_eq!(snap.deco.len(), 2, "{keys:?}");

        // Once the nested file is allowed again, it shows under its canonical key.
        let mut reader = reader;
        reader.allow_file(&nested_draft).unwrap();
        let snap = get_metadata(&fx.meta, &reader).unwrap();
        assert_eq!(snap.deco[&nested_key].icon.as_deref(), Some("flag"));
    }

    // covers: spec 0021 AC-4, lifecycle hooks never create, quarantine, or overwrite metadata.json
    #[test]
    fn lifecycle_hooks_skip_missing_corrupt_and_read_only_files() {
        let fx = fixture();
        let run_all = |meta: &Path| {
            retarget_tree(meta, "C:/a", "C:/b").unwrap();
            retarget_batch(meta, &[("C:/a/x.typ".into(), "C:/b/x.typ".into())]).unwrap();
            clone_item(meta, "C:/a/x.typ", "C:/a/y.typ").unwrap();
            delete_tree(meta, "C:/a").unwrap();
            delete_item(meta, "C:/a/x.typ").unwrap();
        };

        run_all(&fx.meta);
        assert!(!fx.meta.exists(), "a hook created metadata.json");

        let config_dir = fx.meta.parent().unwrap().to_path_buf();
        for text in [
            "{ broken".to_string(),
            serde_json::json!({
                "version": 2,
                "items": { "C:/a/x.typ": { "icon": "star" } }
            })
            .to_string(),
        ] {
            write_file(&fx.meta, &text);
            run_all(&fx.meta);
            assert_eq!(std::fs::read_to_string(&fx.meta).unwrap(), text);
            let quarantined = std::fs::read_dir(&config_dir)
                .unwrap()
                .flatten()
                .any(|e| e.file_name().to_string_lossy().contains(".corrupt-"));
            assert!(!quarantined, "a hook quarantined metadata.json");
        }
    }

    // covers: spec 0021 AC-4, batch retarget replaces clashes; delete_item is exact; clone of a missing source is a no-op
    #[test]
    fn batch_retarget_clone_and_delete_item_follow_exact_keys() {
        let fx = fixture();
        let seeded = serde_json::json!({
            "version": 1,
            "tag_defs": {},
            "items": {
                "C:/old/a.typ": { "icon": "star" },
                "C:/old/b.typ": { "icon": "book" },
                "C:/new/b.typ": { "icon": "flag" },
                "C:/keep/dir": { "icon": "folder" },
                "C:/keep/dir/n.typ": { "icon": "bulb" },
            }
        });
        write_file(&fx.meta, &seeded.to_string());

        retarget_batch(
            &fx.meta,
            &[
                ("c:/OLD/a.typ".into(), "C:/new/a.typ".into()),
                ("C:/old/b.typ".into(), "C:/NEW/B.typ".into()),
                ("C:/old/missing.typ".into(), "C:/new/missing.typ".into()),
            ],
        )
        .unwrap();
        let items = raw_items(&fx.meta);
        assert_eq!(items["C:/new/a.typ"]["icon"], "star");
        assert_eq!(
            items["C:/NEW/B.typ"]["icon"], "book",
            "moved entry wins the clash"
        );
        assert!(!items.contains_key("C:/new/b.typ"));
        assert!(!items.contains_key("C:/old/a.typ"));
        assert!(!items.keys().any(|k| k.contains("missing")));

        // delete_item removes only the exact entry, never descendants.
        delete_item(&fx.meta, "C:/KEEP/DIR").unwrap();
        let items = raw_items(&fx.meta);
        assert!(!items.contains_key("C:/keep/dir"));
        assert_eq!(items["C:/keep/dir/n.typ"]["icon"], "bulb");

        let before = std::fs::read(&fx.meta).unwrap();
        clone_item(&fx.meta, "C:/nowhere.typ", "C:/copy.typ").unwrap();
        retarget_batch(&fx.meta, &[]).unwrap();
        delete_item(&fx.meta, "C:/nowhere.typ").unwrap();
        assert_eq!(std::fs::read(&fx.meta).unwrap(), before);
    }

    // covers: spec 0021 AC-4, a stale entry under the new name never wins over the moved item
    #[test]
    fn retarget_tree_lets_the_moved_item_replace_a_stale_target_entry() {
        let fx = fixture();
        let gate = ws_gate(&fx);
        let dir = fx.ws.join("Analiza");
        let old_note = dir.join("a.typ");
        let new_note = dir.join("b.typ");
        let old_key = files::canonical_key(&old_note).unwrap();
        let dir_key = files::canonical_key(&dir).unwrap();
        let seeded = serde_json::json!({
            "version": 1,
            "items": {
                old_key.clone(): { "icon": "sigma" },
                format!("{dir_key}/b.typ"): { "icon": "star", "color": "red" },
                format!("{dir_key}/b.typ/old"): { "icon": "star" },
                format!("{dir_key}/B.TYP"): { "icon": "flask" },
            }
        });
        write_file(&fx.meta, &seeded.to_string());

        std::fs::rename(&old_note, &new_note).unwrap();
        let new_key = files::canonical_key(&new_note).unwrap();
        retarget_tree(&fx.meta, &old_key, &new_key).unwrap();

        let items = raw_items(&fx.meta);
        assert_eq!(
            items.len(),
            1,
            "stale entries under the new name are gone: {items:?}"
        );
        assert_eq!(items[&new_key]["icon"], "sigma");
        let snap = get_metadata(&fx.meta, &gate).unwrap();
        assert_eq!(snap.deco["Analiza/b.typ"].icon.as_deref(), Some("sigma"));
        assert_eq!(snap.deco["Analiza/b.typ"].color, None);
    }
}
