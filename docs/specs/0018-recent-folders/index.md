# 0018. Recent folders

**Date**: 2026-12-07
**Status**: Approved

## Summary

This spec adds recent note folders (scope feature 26) while strictly keeping the `AGENTS.md` path invariant: Rust stores up to 8 recently opened workspace folder paths under `recent_folders` in `settings.json`, exposes them as indexed display records (`list_recent_folders`), and opens a chosen folder strictly by numeric index (`open_recent_folder(index)`) so the page never sends a disk root path. Recent folders appear under **Ostatnie** on the welcome page and at the top of the sidebar folder menu (with a check mark on the active folder). Selecting a folder that no longer exists on disk drops that entry from `settings.json`, updates the UI list, and shows a clear localized message.

## Requirements

**User stories**:
- As a student switching between courses or semesters (e.g. `Semestr 3`, `Semestr 2`, `Projekt`), I want to reopen a recent folder in one click from the welcome page or the top of the sidebar folder menu without browsing through the native folder dialog every time.
- As a student who moved or deleted an old folder outside WYSITyp, I want clicking its stale entry to remove it cleanly from the list with a clear explanation instead of showing a cryptic IO error or leaving a dead entry behind.

**Acceptance criteria** (tested in the native window at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes):

*Rust storage, commands, and path invariant*
- **AC-1**: `settings.json` stores recently opened folders under the top-level key `"recent_folders"` as a JSON array of canonical absolute folder path strings, newest first, deduplicated (case-insensitively on Windows), capped at `8` (`RECENT_FOLDERS_LIMIT = 8`). Recording a folder preserves every unknown and existing key in `settings.json` and writes atomically via `files::write_atomically`.
- **AC-2**: A missing or illegal `"recent_folders"` value in `settings.json` (non-array, non-string elements, blank or relative entries) reads safely (returning only valid absolute entries, or empty) and is never rewritten on read (`list_recent_folders` never mutates `settings.json`).
- **AC-3**: New Tauri command `list_recent_folders() -> Result<Vec<RecentFolder>, String>` returns indexed entries `{ index: u32, name: String, path: String, active: bool }`, where `name` is the folder's final path segment, `path` is for display only, and `active` is `true` iff the entry matches the currently open `workspace_root`.
- **AC-4**: New Tauri command `open_recent_folder(index: u32) -> Result<WorkspaceInfo, String>` takes ONLY a numeric index (never a path string from the page). Rust resolves the path from `recent_folders[index]`:
  - If the folder exists as a real directory (and passes `files::canonical_root`), Rust activates it via the shared `activate_workspace` helper (setting `workspace_root`, resetting relative baselines, setting `AccessGate::set_workspace`, recording it at index `0` in `recent_folders`) and returns `WorkspaceInfo { root_name, notes }`.
  - If `index` is out of range or the folder is missing or not a directory, Rust removes that missing entry from `recent_folders` in `settings.json` (when `index` was in range) without touching `workspace_root` or `AccessGate`, and returns a structured missing-folder error (`recent-folder-missing`).
- **AC-5**: `open_workspace` (native folder dialog) also records the opened folder at index `0` in `recent_folders` via the same `activate_workspace` path.

*Welcome page and sidebar folder menu*
- **AC-6**: On the welcome page (`Welcome.svelte`), under **Ostatnie**, recent folders appear above global recent notes, each row showing the `folder` icon, folder `name`, and muted `path` (`.recent-row`, single-line truncated with ellipsis). Clicking a folder row switches to that folder via `open_recent_folder(folder.index)`. The empty message renders only when both recent folders and global recent notes are empty.
- **AC-7**: At the top of the sidebar folder menu (`folderMenu` in `session.svelte.ts`), when `recentFolders.length > 0`, a header (`"Ostatnie foldery"` / `"Recent folders"`), one menu item per recent folder (`icon: "folder"`, `check: folder.active`), and a separator appear above `Nowa notatka`. Clicking the already-active folder is a clean no-op.
- **AC-8**: Switching folders via `openRecentFolder` honours all leave-safety rules: it flushes pending saves first (blocking the switch if a disk conflict or failed save holds the active tab), releases/adopts open tabs cleanly (matching `openFolder`), refreshes the tree, workspace refs, and `recentFolders` (updating `active` marks), and resets active search state. Closing the folder (`closeFolder`) refreshes `recentFolders` so `active` clears to `false`.
- **AC-9**: When clicking a missing recent folder from either the welcome page or the folder menu, the app shows a clear warning toast naming the folder (`"Folder „{name}” nie istnieje i został usunięty z ostatnich."` / `"Folder “{name}” no longer exists and was removed from recent folders."`), refreshes `recentFolders` immediately so the entry disappears, and leaves the current workspace (if any) untouched.
- **AC-10**: `src/bindings.ts` is regenerated by `cargo test` (`export_bindings`, never hand-edited). All new PL/EN strings exist in both `messages/pl.json` and `messages/en.json`, update live on locale change, render cleanly in light/dark themes at `1440 × 900` and `760 px`, and pass all 8 CI checks.

## Decision

**Chosen option**: Store `"recent_folders"` (capped at 8) in `settings.json` alongside `"recent_symbols"` and `"recent_notes"`, expose `list_recent_folders` and `open_recent_folder(index: u32)` through `tauri-specta`, and surface recent folders in `Welcome.svelte` and at the top of `folderMenu` in `session.svelte.ts`.

Opening strictly by index keeps `AGENTS.md`'s path invariant airtight: even a compromised or buggy page cannot ask Rust to open an arbitrary directory path. Lazy pruning on `open_recent_folder` keeps startup reads side-effect free (honouring Spec 0010's read-never-rewrites rule) and lets the student see a clear toast explaining why a vanished folder was dropped.

## Architecture

### Rust backend (`src-tauri/src/`)

- **`src-tauri/src/settings.rs`**:
  - `const RECENT_FOLDERS_KEY: &str = "recent_folders";`
  - `pub const RECENT_FOLDERS_LIMIT: usize = 8;`
  - `recent_folders_from(value: Option<&Value>) -> Vec<String>`: parses JSON array, keeps only non-empty absolute path strings, deduplicates via `same_workspace`, truncates to `RECENT_FOLDERS_LIMIT`.
  - `pub fn list_recent_folders(settings_path: &Path) -> AppResult<Vec<String>>`: reads `settings.json` without creating or modifying it (matching `list_recent_symbols`).
  - `pub fn record_recent_folder(settings_path: &Path, root: &Path) -> AppResult<Vec<String>>`: canonicalizes `root` to its stored key (`files::canonical_key(root)`), inserts at index `0`, collapses duplicates via `same_workspace`, caps at `RECENT_FOLDERS_LIMIT`, writes atomically via `save_file` only when changed.
  - `pub fn remove_recent_folder(settings_path: &Path, target: &str) -> AppResult<Vec<String>>`: removes matching entry (`same_workspace`), writes atomically when changed.
- **`src-tauri/src/commands.rs` & `src-tauri/src/lib.rs`**:
  - `#[derive(Debug, Clone, Serialize, Type)] pub struct RecentFolder { pub index: u32, pub name: String, pub path: String, pub active: bool }`
  - Shared helper `activate_workspace(state: &AppState, root: PathBuf) -> Result<WorkspaceInfo, String>` used by both `open_workspace` and `open_recent_folder` (also records `root` in `recent_folders`, ignoring settings write failure gracefully so a read-only settings file never blocks opening a folder).
  - `#[tauri::command] #[specta::specta] pub fn list_recent_folders(state: State<'_, AppState>) -> Result<Vec<RecentFolder>, String>`
  - `#[tauri::command] #[specta::specta] pub fn open_recent_folder(state: State<'_, AppState>, index: u32) -> Result<WorkspaceInfo, String>`: looks up entry `index` in `settings::list_recent_folders`; verifies `Path::new(&entry).is_dir()` and `files::canonical_root`; if missing/invalid, calls `settings::remove_recent_folder` and returns `Err("recent-folder-missing".to_string())`; otherwise calls `activate_workspace`.
  - Register both commands in `specta_builder()` and `tauri::generate_handler![]` (already unified via `specta_builder()`), and run `cargo test export_bindings` to regenerate `src/bindings.ts`.

### Frontend (`src/`)

- **`src/lib/api.ts`**: wrap `commands.listRecentFolders()` and `commands.openRecentFolder(index)` (`unwrap`).
- **`src/lib/state/session.svelte.ts`**:
  - State: `recentFolders = $state.raw<RecentFolder[]>([])`.
  - `refreshRecentFolders()`: calls `api.listRecentFolders()`, resets to `[]` on error without crashing startup.
  - Called in `start()` (`boot`), after `openFolderNow()`, after `openRecentFolderNow()`, and after `closeFolderNow()`.
  - `folderMenu`: prepends `{ header: m.recent_folders_head() }`, one item per `folder` (`icon: "folder"`, `check: folder.active`, `onclick: () => void this.openRecentFolder(folder.index, folder.name)`), and `{ separator: true }` whenever `this.recentFolders.length > 0`.
  - `openRecentFolder(index: number, name: string)`: checks if already active (no-op), runs the shared workspace-switch pipeline (`flushBeforeLeave`, `releaseWorkspacePaths` for current folder tabs if switching from an open workspace, `api.openRecentFolder(index)`, `adoptBack`, `refreshTree`, `refreshRecentFolders`, `refreshWorkspaceRefs`). On `"recent-folder-missing"` error, calls `refreshRecentFolders()` and shows `this.notify("warn", m.recent_folder_missing({ name }))`!
- **`src/lib/shell/Welcome.svelte`**:
  - Under `welcome-recent`, renders `session.recentFolders` rows (`<Icon id="folder" />`, `folder.name`, `folder.path`) followed by `session.welcomeItems` note rows (`<Icon id="note" />`, `fileName(path)`, `path`). Empty message shows only when both lists are empty and `!session.recentPending && !session.recentError`.

### Copy (`messages/pl.json` and `messages/en.json`)

| Key | Polish (`pl.json`) | English (`en.json`) |
|---|---|---|
| `recent_folders_head` | `Ostatnie foldery` | `Recent folders` |
| `recent_folder_missing` | `Folder „{name}” nie istnieje i został usunięty z ostatnich.` | `Folder “{name}” no longer exists and was removed from recent folders.` |

## Build plan

1. **Rust settings & commands (`settings.rs`, `commands.rs`, `lib.rs`, `bindings.ts`)**: `recent_folders` read/record/remove + unit tests, `RecentFolder` struct, `list_recent_folders`, `open_recent_folder(index)`, shared `activate_workspace`, Rust tests, and `bindings.ts` regeneration. Covers AC-1 to AC-5, AC-10.
2. **Frontend session, Welcome page, folder menu, copy, and tests (`api.ts`, `session.svelte.ts`, `Welcome.svelte`, `messages/*.json`, tests)**: wire `recentFolders`, `openRecentFolder`, Welcome rows, folder menu items with active checkmark, missing-folder warning toast + drop, and Vitest coverage. Covers AC-6 to AC-10.
3. **Verification**: all 8 CI checks, fresh-model code review, native Tauri 2 desktop verification (switching between 2 real temp folders + deleting one on disk and verifying clean drop + toast), and `/sync`.

## Out of scope

- Pinning/reordering recent folders or clearing the list manually.
- Showing recent folders on the Start page (Scope 26 specifies welcome page and top of sidebar folder menu).
