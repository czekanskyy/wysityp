# 0021. Palette modes, note icons and tags

**Date**: 2026-12-08
**Status**: In Progress

## Summary

This spec upgrades the command palette into a five mode universal navigator (`>`, `?`, `@`, `#`, `:`) and adds custom icons, nine item colours, and subject tags for notes and folders across the open workspace, drafts, and loose files. All tag definitions, item icons, item colours, and note tag assignments live in one atomic `metadata.json` file beside `settings.json` in the app config folder, keyed internally by canonical disk path and projected onto page keys through `AccessGate`, so `.typ` files stay untouched and no hidden files are added to the student's notes folder. The build lands in four Skateboard milestones so each slice ships working value on its own.

## Requirements

**User stories**:
- As a student, I want one keyboard palette (`Ctrl+P` universal, `Ctrl+Shift+P` or `F1` commands) with `> ? @ # :` modes so that I can jump to any note, command, heading, line, tag, or full text match without leaving the keyboard.
- As a student, I want to give any note or folder a custom icon and one of nine colours so that subjects stand out in the sidebar tree, tabs, palette, and start page cards without altering my `.typ` files.
- As a student, I want to create coloured subject tags, assign them to notes, see them in the top bar, jump to matching notes from `#` in the palette, and filter notes by tag on the start page.
- As a student, I want renaming, duplicating, discarding, saving as, or deleting a note or folder to keep its icon, colour, and tags in sync automatically.

**Acceptance criteria**:

- **AC-1 (Metadata storage and purity)**: Tag definitions, item icons, item colours, and note tag assignments live solely in `metadata.json` (`version: 1`) beside `settings.json` in the app config folder, written atomically with unknown top level JSON keys preserved. Entries are keyed internally by canonical absolute path (compared with Unicode lowercase folding for Windows). A file with `version > 1` opens read only (writes refused with an explicit error so an older build never strips newer fields). A corrupt file is quarantined to `metadata.corrupt-<timestamp>.json` on the first write attempt with an informational toast, letting the app recover cleanly. Neither `.typ` files nor the student's notes folder are modified when changing icons, colours, or tags.
- **AC-2 (Path security and access gate)**: Every Rust metadata command resolves paths through `AccessGate` (open workspace, drafts folder, or in memory allow list), rejects non existent paths, symlinks, and the workspace root (`""`), and derives note vs folder kind directly from disk metadata (`is_file()` / `is_dir()`) instead of trusting the page. `get_metadata` projects internal canonical entries onto page keys (workspace relative forward slash paths for the open workspace, canonical paths only for currently allowed drafts and loose files). The page never sends or receives the open workspace root path or the config folder path.
- **AC-3 (Scope across workspace, drafts, and loose files)**: Notes and folders in the open workspace, top level drafts, and allowed loose files all support custom icons, colours, and tags, and keep their metadata seamlessly across `close_workspace` and `open_folder` (adopt/release). Loose folders are not supported. Templates never carry tags or custom item decorations.
- **AC-4 (Best effort lifecycle sync on file operations)**: All file lifecycle hooks are best effort (a metadata I/O failure never aborts the underlying file operation) and always acquire locks in the order `access` then `metadata`:
  - `rename_entry` moves matching entries (and every descendant entry on a `/` boundary, compared with Unicode lowercase, when renaming a folder).
  - `duplicate_note` copies the source note's icon, colour, and tags to the duplicate.
  - `delete_entry` removes matching entries (and every descendant entry for a folder).
  - `create_draft_file` clears any stale entry at the reused draft path (`untitled.typ`, `untitled-2.typ`, …).
  - `discard_draft` removes the discarded draft's entry.
  - `save_draft_as` moves the draft's entry to the new target path (inside the workspace or elsewhere).
  - Moving the drafts folder migrates all moved draft entries to their new canonical paths.
  - The page refreshes its metadata snapshot (guarded by a monotonic `metadataEpoch` counter that discards stale replies) after opening or closing a folder, opening a loose file, creating/saving/discarding a draft, renaming, duplicating, deleting, or moving the drafts folder.
- **AC-5 (Validation and tag semantics)**: Tag names are trimmed, 1 to 40 characters long, contain no control characters, and are unique under Unicode lowercase folding (maximum 200 tag definitions globally, maximum 20 tags per note). `upsert_tag_def` matches existing names case insensitively (updating that tag's colour under its existing canonical spelling rather than creating a duplicate). `set_note_tags` normalizes supplied tag names to their canonical spelling in `tag_defs`, deduplicates while preserving order, and rejects unknown tag names. Tag colours must be one of `gray`, `blue`, `green`, `amber`, `red`, `violet`, `teal`. Item colours must be one of `red`, `orange`, `amber`, `green`, `teal`, `blue`, `violet`, `pink` (or omitted for default). Item icons must belong to the 18 note icons (for files) or 18 folder icons (for folders), or be omitted for default. Illegal writes fail with `AppError` and leave `metadata.json` unchanged.
- **AC-6 (Universal command palette and mode switching)**: Existing action IDs stay intact so user shortcut overrides in `settings.keys` keep working: `go-to-note` (`Ctrl+P`) opens universal mode, `command-palette` (`Ctrl+Shift+P` and `F1`) opens `>` (commands) mode, and a new bindable action `go-to-line` (also triggered by clicking the line and column indicator in `StatusBar`) opens `:` mode. If the palette is already open in a different mode, invoking another mode's shortcut switches mode in place instead of closing; invoking the same mode's shortcut toggles closed. Typing a leading `>`, `?`, `@`, `#`, or `:` in universal mode switches into that mode, displays a removable mode chip, and strips the prefix character. Pressing `Backspace` at caret 0 with an empty selection (or clicking the chip) steps back one level (from `#` tag detail to `#` tag list, and from any mode to universal).
- **AC-7 (Universal mode results and quick create)**: With an empty query, universal mode shows up to 6 recent or open notes (from `session.tabs`, `session.folderRecents`, and `session.recentNotes` in current scope) plus the available mode switchers (`@` and `:` hidden when no tab is open; both allowed on note and template tabs). With a non empty query, it fuzzy matches with Polish diacritic folding across notes (workspace `tree` notes, `session.drafts`, and open loose tabs; max 6), active tab headings (max 5), commands (max 6), and tags (max 4), followed by quick actions: search the query in note contents (`?`) and, when a workspace folder is open, create a new blank note titled with the query in `selectedFolder` (or workspace root) using a safe filename slug (suffix `-1` through `-99` on clash, body `= <query>\n`) and open it immediately.
- **AC-8 (Commands `>` mode)**: Lists all real actions from `src/lib/actions.ts` (including `go-to-line` and `manage-tags`) with live bound shortcut badges from `settings.keys`, grouped by action group when empty and fuzzy ranked when filtered.
- **AC-9 (Full text `?` mode)**: Searches note contents across the open workspace via Rust `search_notes_palette(query, max_per_note: 6, max_total: 60)` (debounced 150 ms, minimum 2 characters or immediate on Enter, stale replies dropped by sequence counter) returning `{ path, line, col, snippet }` where `col` is 1 based in UTF-16 code units. For any open dirty workspace tab, in memory buffer matches replace the disk matches for that path; open draft and loose tabs are also scanned in memory. Results group by note, highlight hits safely via `highlightSnippet` from `src/lib/search.ts` (rendered as typed segments, never raw `@html`), and jumping opens the note and moves the caret using the existing CRLF safe UTF-16 `line:col` offset converter. Without an open folder or open notes, shows a clear empty state.
- **AC-10 (Headings `@` mode)**: Lists all headings (`=`, `==`, up to level 5) from the active tab's live buffer via `classifySpans` with level indentation and 1 based line numbers (works on both notes and templates). Picking a heading jumps to that line (column 1) using the CRLF safe offset converter and focuses the editor. When no tab is open or the buffer has no headings, shows a clear empty message.
- **AC-11 (Go to line `:` mode)**: Accepts `line`, `line:col`, or `line,col` (works on both notes and templates), clamps line to `1..totalLines` and column to `>= 1`, previews the target line and column, and jumps the editor caret using the CRLF safe UTF-16 `line:col` offset converter.
- **AC-12 (Tags `#` mode two step browse)**: Lists all tags with colour swatches and localized note counts in current scope. Choosing a tag stays inside the palette under a removable tag chip (`# <tag>`) and lists all notes in current scope (workspace, drafts, open loose files) carrying that tag, opening any chosen note without closing tabs. When an open workspace has at least one matching note for that tag, also shows a "Pokaż na stronie startowej" / "Show on Start page" item that sets `session.startTagFilter` and opens the Start page (hidden when no workspace is open or zero workspace notes carry that tag).
- **AC-13 (Note and folder icon and colour picker)**: Every workspace note and folder row menu, plus new compact row menus on draft and loose file rows in `Sidebar.svelte`, offers "Zmień ikonę i kolor…" / "Change icon and colour…". Each `SidebarItem` carries its explicit metadata path key separately from its UI row id (`draft:...`, `loose:...`). The anchored popover (`DecoPopover.svelte`) shows the item name, a Reset button (`Domyślne` / `Reset`, disabled when default), 9 colour radio buttons, and 18 icon radio buttons. Changes persist immediately through Rust and reflect live in the sidebar tree, tab strip, palette rows, and start page cards (matched case insensitively on the page via a normalized lookup helper).
- **AC-14 (Tags dialog)**: Accessible from the `TopBar` `+` button, sidebar note row menus (workspace, drafts, loose files), and the bindable `manage-tags` command (group `file`, icon `tag`, no default shortcut). Displays the active note's tags as removable chips, a filter/create input (creating a new tag with a 7 colour swatch selector defaulting to the first unused non gray colour, and assigning it in one flow), a checkable list of all tags with in scope counts, inline colour editing via each tag's colour dot, and tag deletion. Deleting checks `global_tag_counts[tag]` from Rust: unused globally deletes immediately, while any global usage (including in other workspaces) opens `ConfirmDialog` showing the global note count before calling `delete_tag_def`.
- **AC-15 (Top bar tag chips)**: When a note tab (not a template) is active, `TopBar` shows its assigned tags as coloured chips and a `+` button to manage tags. Clicking a tag chip opens the palette directly in `#` mode scoped to that tag. Below `760 px` width, the top bar tag chips hide cleanly to preserve breadcrumb space.
- **AC-16 (Start page tag filter)**: `Session` holds `startTagFilter: string | null` (reset when switching or closing the workspace). When the open workspace has at least one tag assigned to any note in `session.tree`, `StartPage.svelte` displays a tag filter row (`Wszystkie` / `All` plus each used tag chip). Selecting a tag filters the notes grid to all workspace notes from `session.tree` carrying that tag; selecting `Wszystkie` / `All` returns to recent notes (`session.folderRecents`).
- **AC-17 (Theme, float style, motion, and i18n)**: All new tokens (`--ic-*` light and dark with at least 4.5:1 contrast, covering explicit `[data-theme="dark"]` and `html:not([data-theme])` under `@media (prefers-color-scheme: dark)`), palette chrome, deco popover, and tags dialog work in `fixed` and `float` (acrylic) styles, respect `prefers-reduced-motion: reduce`, and provide complete Polish and English copy in `messages/pl.json` and `messages/en.json` with zero hardcoded strings.

## Decision

**Chosen option**: Option 1: Single canonical keyed `metadata.json` beside `settings.json` with `AccessGate` projection and unified five mode palette.

Store all tag definitions and canonical path keyed item metadata in one Rust owned `metadata.json` file beside `settings.json`, project authorized entries onto page keys through `AccessGate`, and extend the existing `CommandPalette`, `Sidebar`, `TabStrip`, `TopBar`, `StatusBar`, and `StartPage` components in place.

**Implementation skills**: `tauri-v2` (`local`, `.agents/skills/tauri-v2/`) · `svelte-core-bestpractices` (`local`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`local`, `.agents/skills/vitest/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:

One JSON file `metadata.json` in the app config folder (beside `settings.json`), schema version 1 (`version: 1`). Unknown top level keys are preserved on write.

```json
{
  "version": 1,
  "tag_defs": {
    "Analiza": "blue",
    "Na egzamin": "amber"
  },
  "items": {
    "C:/Users/Dominik/Notes/Analiza": {
      "icon": "sigma",
      "color": "blue"
    },
    "C:/Users/Dominik/Notes/Analiza/wyklad-07.typ": {
      "color": "red",
      "tags": ["Analiza", "Na egzamin"]
    }
  }
}
```

| Entity | Key | Fields | Required / constraints | Links |
|---|---|---|---|---|
| `TagDef` (`tag_defs`) | canonical tag name (unique under Unicode lowercase) | `color`: `"gray" \| "blue" \| "green" \| "amber" \| "red" \| "violet" \| "teal"` | trimmed length 1..40, no control chars, max 200 global | 1:N to `ItemMeta.tags` |
| `ItemMeta` (`items`) | canonical path with forward slashes (matched with Unicode lowercase; never sent raw for workspace files) | `icon?: string`, `color?: string`, `tags?: string[]` | `icon` in 18 note or 18 folder ids; `color` in 8 named colours; `tags` max 20 unique valid names; empty entry removed | 0..1 per note or folder on disk |
| `MetadataSnapshot` (IPC DTO to page) | projected by Rust `AccessGate` | `tag_defs: Record<string, string>`, `global_tag_counts: Record<string, number>`, `deco: Record<string, { icon?: string, color?: string }>`, `tags: Record<string, string[]>` | `deco` and `tags` keyed by page key (workspace relative forward slash path, or canonical path for allowed drafts and loose files only) | read only projection per request |

**Allowed icon and colour sets** (ported from `design/prototype/js/data.js` and `icons.js` into `src/lib/ui/icons.ts`):
- Note icons (18): `file`, `book`, `bookmark`, `sigma`, `func`, `grid`, `atom`, `flask`, `chart`, `code`, `globe`, `bulb`, `star`, `heart`, `flag`, `calendar`, `cap`, `edit`.
- Folder icons (18): `folder`, `book`, `cap`, `sigma`, `func`, `grid`, `atom`, `flask`, `chart`, `code`, `globe`, `bulb`, `star`, `heart`, `flag`, `calendar`, `package`, `bookmark`.
- Item colour ids (8 plus empty string for default): `""`, `red`, `orange`, `amber`, `green`, `teal`, `blue`, `violet`, `pink`.
- Tag colour ids (7): `gray`, `blue`, `green`, `amber`, `red`, `violet`, `teal`.
- Palette mode icons: `command`, `search`, `heading`, `tag`, `lineNum`.

**State transitions**:

Palette mode state machine:
- Closed -> Universal (`go-to-note`, `Ctrl+P`), Commands (`command-palette`, `Ctrl+Shift+P` / `F1`), Go to line (`go-to-line` or `StatusBar` caret click), or Tag detail (`#` + tag from a `TopBar` tag chip).
- Open in mode A + shortcut for mode B (B != A) -> switches directly to mode B; shortcut for mode A -> closes palette.
- Universal -> `>` | `?` | `@` | `#` | `:` (by typing the leading prefix character, clicking a mode switcher row, or choosing the quick full text search row).
- `#` (tag list) -> `#` (tag detail with active tag chip) on selecting a tag; Backspace at caret 0 or clicking the tag chip steps back to `#` (tag list), then another Backspace at caret 0 returns to Universal.
- Any mode -> Universal (Backspace at caret 0 with empty selection, or clicking the mode chip).
- Any mode -> Closed (`Esc` via `layers.ts`, outside click, or running a terminal item).

**API surface** (Tauri commands, all exported via `tauri-specta` into `src/bindings.ts`):

| Command | Key inputs | Key outputs | Auth / Gate | Key errors |
|---|---|---|---|---|
| `get_metadata` | none | `MetadataSnapshot` | `AccessGate` (workspace relative keys + allowed drafts/loose keys only) | version unsupported, corrupt/unreadable file |
| `set_item_deco` | `path: String`, `icon: Option<String>`, `color: Option<String>` | `MetadataSnapshot` | `AccessGate::resolve_entry` (rejects `""`, missing paths, symlinks; derives file vs folder kind from disk; rejects loose folders) | path refused, invalid icon for disk kind, invalid colour, read only schema |
| `set_note_tags` | `path: String`, `tags: Vec<String>` | `MetadataSnapshot` | `AccessGate::resolve_note` + exists as regular non symlink file (templates refused) | path refused, unknown tag, > 20 tags, read only schema |
| `upsert_tag_def` | `name: String`, `color: String` | `MetadataSnapshot` | local config | invalid name (empty, > 40 chars, control char), invalid colour, > 200 tags, read only schema |
| `create_and_assign_tag` | `path: String`, `name: String`, `color: String` | `MetadataSnapshot` | `AccessGate::resolve_note` + regular file | same as `upsert_tag_def` + `set_note_tags` (atomic single write) |
| `delete_tag_def` | `name: String` | `MetadataSnapshot` (removes tag from `tag_defs` and all items across `metadata.json`) | local config | unknown tag, read only schema |
| `create_titled_note` | `parent: String`, `title: String` | `Note` (creates `{slug}.typ` or `{slug}-1..99.typ` with `= {title}\n`) | open workspace via `AccessGate` | no folder open, bad parent, `note-names-exhausted:` |
| `search_notes_palette` | `query: String`, `max_per_note: u32`, `max_total: u32` | `Vec<PaletteSearchHit>` (`{ path, line, col, snippet }`, 1 based UTF-16 `col`) | open workspace root | no workspace open |

Best effort lifecycle hooks inside existing Rust commands (lock order always `access` then `metadata`):
- `rename_entry`: re-keys exact canonical path plus any descendant on a `/` boundary (Unicode lowercase match).
- `duplicate_note`: clones `ItemMeta` (`icon`, `color`, `tags`) from source canonical path to duplicate canonical path.
- `delete_entry`: deletes exact canonical path plus any descendant on a `/` boundary.
- `create_draft_file`: deletes any stale `ItemMeta` at the newly created draft's canonical path.
- `discard_draft`: deletes `ItemMeta` at the discarded draft's canonical path.
- `save_draft_as`: moves `ItemMeta` from the draft's canonical path to the saved target's canonical path.
- `choose_drafts_dir` / drafts move: re-keys every moved draft from its old canonical path to its new canonical path.

**Value sourcing**:

| Action / Surface | Value produced or displayed | Source |
|---|---|---|
| Palette universal empty state | Recent or open notes (max 6) with title, folder sublabel, custom icon and colour | Deduplicated `session.tabs` (non templates) + `session.folderRecents` + `session.recentNotes` (in current scope) + normalized `session.metadata.deco` lookup |
| Palette universal query | Matched notes (max 6), active tab headings (max 5), commands (max 6), tags (max 4), quick actions | `rankByFuzzy` over workspace `session.tree` notes + `session.drafts` + open loose tabs; `classifySpans` headings on active tab; `src/lib/actions.ts` + `settings.keys`; `session.metadata.tag_defs` + scoped counts |
| Palette universal quick create | New note title, folder, filename | User query trimmed, `session.selectedFolder` (or workspace root), Rust `create_titled_note` slug + `-1..99` clash resolution; row hidden when no workspace is open |
| Palette `?` full text hits | Grouped note titles, 1 based line and UTF-16 column, safe `<mark>` segments | Rust `search_notes_palette(query, 6, 60)` for workspace notes (dirty open workspace tabs replaced by in memory buffer scan) + in memory scan of open draft/loose tabs; segments via `highlightSnippet` (`src/lib/search.ts`) |
| Palette `@` headings | Heading text, indentation level (1..5), 1 based line number | `classifySpans` heading spans on active tab buffer (note or template) |
| Palette `:` go to line | Clamped target line (`1..total`), column (`>= 1`), document offset | Parsed `/^(\d+)(?:[:,](\d+))?$/` + active editor line count + existing CRLF safe UTF-16 `line:col` to offset helper |
| Palette `#` tags and filtered notes | Tag colour, tag name, localized in scope count, matching notes, optional Start page action | `session.metadata.tag_defs`, `session.metadata.tags` intersected with current scope keys, Paraglide plural helper; Start page action shown only when workspace is open and has >= 1 matching workspace note |
| `DecoPopover` | Item display name, current icon/colour, Reset disabled state, target path key | `SidebarItem.label`, `SidebarItem.metaPath`, normalized `session.metadata.deco` lookup |
| `TagDialog` | Active note title, assigned tags, all tags sorted by locale, in scope display counts, global delete confirmation counts, default colour for new tag | `session.activeTab`, `session.metadata.tag_defs`, `session.metadata.tags`, `session.metadata.global_tag_counts`, first unused non gray colour from `TAG_COLORS` |
| `TopBar` tag chips | Active note's tag chips and colours | Normalized `session.metadata.tags[tab.path]` joined with `session.metadata.tag_defs` |
| `StartPage` tag filter | Used workspace tags and filtered workspace note cards | `session.metadata.tags` intersected with all `.typ` paths in `session.tree`; active filter stored in `session.startTagFilter` |

**Key invariants**:
- `.typ` note files on disk are never rewritten for icons, colours, or tags.
- `metadata.json` writes are atomic (write temp file in config dir, then rename) under a dedicated `Mutex`, preserving unknown top level fields. Lock acquisition order is always `access` then `metadata` to prevent deadlocks.
- Schema forward compatibility: `version > 1` opens read only and refuses writes; corrupt JSON is quarantined to `metadata.corrupt-<timestamp>.json` on the first write with a toast so the student is never permanently stuck.
- Every metadata key exposed to the page is either a workspace relative path with forward slashes or a key already authorized in `AccessGate`; page lookups normalize case consistently so Windows casing differences never miss.
- Stale async `get_metadata` and `search_notes_palette` replies are discarded by monotonic sequence counters (`metadataEpoch`, `paletteSearchSeq`).
- No hardcoded UI strings; every label, placeholder, empty state, and plural form exists in both `messages/pl.json` and `messages/en.json`.

**Security model**:
- Desktop local single user app; no accounts, no network traffic.
- `AccessGate` prevents the page from reading or writing metadata for arbitrary disk paths outside the open workspace, drafts folder, or in memory allow list. Symlinks, missing paths, and the workspace root (`""`) are refused.
- `kind` (note vs folder) is always derived by Rust from disk metadata, never trusted from the page.
- `get_metadata` projects only workspace entries and currently allowed draft/loose keys so unrelated paths from past sessions never leak to the webview.
- Tag names, snippets, and icon/colour values are strictly validated in Rust and rendered in Svelte with plain text interpolation (zero raw `@html`).

**Critical test scenarios**:
- Happy path (persistence and cross workspace continuity): setting folder/note icon and colour, creating and assigning a tag writes `metadata.json` atomically, leaves the `.typ` file byte identical, preserves metadata across `close_workspace` and `open_folder`, and restores on reload, verifies **AC-1**, **AC-3**, **AC-13**, **AC-14**.
- Full file and draft lifecycle sync: renaming a folder moves child entries (including Unicode Polish casing like `Ćwiczenia`/`ćwiczenia`); duplicating copies entries; deleting removes entries; `discard_draft` and `create_draft_file` clear stale draft entries; `save_draft_as` moves entries cleanly; a failing metadata write never blocks a file rename or delete, verifies **AC-4**.
- Security, validation, and recovery: rejecting unauthorized paths, symlinks, workspace root `""`, templates, invalid icons for disk kind, > 40 char tag names, `version: 2` read only guard, and corrupt file quarantine on write, verifies **AC-1**, **AC-2**, **AC-5**.
- Palette mode transitions and search accuracy: `Ctrl+P` universal, `Ctrl+Shift+P` `>`, switching modes while open, Backspace stepping, `?` debounced search returning accurate 1 based UTF-16 `col` and overriding dirty open tabs, `@` headings, `:` CRLF safe line:col jump, `#` two step browse and conditional Start page hand off, and universal quick note creation, verifies **AC-6** through **AC-12**.
- Tags dialog, Top bar, and Start page flows: `create_and_assign_tag` atomicity, global count confirmation when deleting a tag used in another folder, clicking a top bar chip opens `# <tag>`, Start page tag filter switches cleanly between all tagged workspace notes and recent notes, verifies **AC-14**, **AC-15**, **AC-16**.
- Theme, float style, and i18n: `--ic-*` tokens work in light, dark, and `system` dark mode, float acrylic styles apply cleanly, and every PL/EN key parity check passes, verifies **AC-17**.

## Build plan

Ordered in four Skateboard slices so each slice is independently testable and shippable:

1. **Rust `metadata.rs` store, `AccessGate` projection, lifecycle hooks, and palette helpers**: add `src-tauri/src/metadata.rs` (canonical keyed `items`, Unicode lowercase matching, `version > 1` read only guard, corrupt quarantine, `Mutex` lock order), register `get_metadata`, `set_item_deco`, `set_note_tags`, `upsert_tag_def`, `create_and_assign_tag`, `delete_tag_def`, `create_titled_note`, and `search_notes_palette` in `commands.rs` and `lib.rs`, regenerate `src/bindings.ts`, wire best effort lifecycle hooks into `rename_entry`, `duplicate_note`, `delete_entry`, `create_draft_file`, `discard_draft`, `save_draft_as`, and drafts move, and add thorough Rust unit tests, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-7**, **AC-9**.
2. **Icons, colour tokens, session metadata store, and Deco picker**: port the missing deco and palette icons into `src/lib/ui/icons.ts`, add `--ic-*` light/dark/system tokens and deco/tag/palette CSS to `tokens.css`/`shell.css`/`ui.css`, add reactive `metadata`, `metadataEpoch`, normalized lookup helpers, and `refreshMetadata()` triggers on `Session`, add compact row menus + `metaPath` on draft and loose `SidebarItem` rows, build `DecoPopover.svelte`, and render custom icons and colours across `Sidebar.svelte`, `TabStrip.svelte`, and `StartPage.svelte`, satisfies **AC-3**, **AC-4**, **AC-13**, **AC-17**.
3. **Tags dialog, Top bar tag chips, and Start page tag filter**: build `TagDialog.svelte` (create and assign atomically, toggle, inline recolour, global count confirmed delete), register `manage-tags` in `actions.ts` and sidebar note row menus, render clickable tag chips and `+` button in `TopBar.svelte` (hidden under `760 px`), and add `session.startTagFilter` plus the tag filter row and all workspace note filtering to `StartPage.svelte`, satisfies **AC-14**, **AC-15**, **AC-16**, **AC-17**.
4. **Five mode universal command palette (`> ? @ # :`)**: build pure `src/lib/palette.ts` (mode state, fuzzy scoring, heading extraction, CRLF safe `line:col` parsing, in memory dirty/draft/loose search merge, `#` two step filtering), register `go-to-line` and wire `StatusBar` caret click + `TopBar` tag chip click + `go-to-note` / `command-palette` mode switching, upgrade `CommandPalette.svelte` with mode chip, mode switchers, debounced `?` search, `@` headings, `:` go to line, `#` tag browse, universal quick note create, and complete PL/EN messages plus Vitest unit and component tests, satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-17**.

## Consequences

**Positive**:
- Notes remain 100% pure Typst files with zero hidden sidecar files in the student's folder and zero unwanted diffs or save conflicts.
- Storing one canonical path map inside Rust eliminates key drift when folders close or reopen, while `AccessGate` projection keeps every path invariant intact.
- One universal keyboard surface covers notes, commands, headings, lines, full text search, and tags without forcing the student to memorize separate dialogs.
- Consistent icon and colour styling carries across sidebar, tabs, palette, and start page from a single reactive source.

**Negative / tradeoffs**:
- Because metadata lives in the app config folder (`metadata.json`) rather than inside the notes folder, icons, colours, and tags do not automatically travel if a student copies their notes folder to another computer.
- Files deleted or renamed outside WYSITyp (in Windows Explorer) can leave stale entries in `metadata.json`; if a student manually recreates a file with the exact same path later, it may inherit old metadata until a future orphan cleanup pass is added.
- Expanding `CommandPalette.svelte` into a five mode navigator with debounced search and dirty buffer merging adds state complexity that requires thorough unit and component test coverage.

## Follow-up

- [ ] Update root `AGENTS.md` (via `/sync` after shipping) to document `metadata.json` beside `settings.json` and the invariant that note icons, colours, and tags never touch `.typ` files.
- [ ] Optional future enhancement: add an orphan pruning pass for `metadata.json` entries whose files no longer exist on disk.
