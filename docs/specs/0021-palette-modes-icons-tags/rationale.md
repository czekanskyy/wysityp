# 0021. Rationale: Palette modes, note icons and tags

## Context

Feature #30 completes Release 4 (Interface polish) from `docs/scope/scope.md` and `design/prototype/HANDOFF.md` (sections 6, 7, 8, 9, and 13). Today WYSITyp has a single purpose command palette (`Ctrl+Shift+P` for commands and `Ctrl+P` for a flat note list) and plain file/folder icons in the sidebar and tabs, with no subject tags.

Three forces shape this design:
- **Pure Typst invariant**: `AGENTS.md` and spec `0006` commit to keeping every note a plain `.typ` file on disk with no extra sidecar files dropped into the student's folder. Rendering, viewing, or organizing notes should not silently rewrite user files or trigger spurious Git diffs and disk conflict banners.
- **Path boundary invariant**: the webview never touches disk and never learns the open workspace root path or app config path. Every file operation goes through Rust's `AccessGate`.
- **Keyboard speed for lecture notes**: STEM students jump constantly between headings, lines, notes, and subject groups during lectures and exam prep. The approved prototype unifies these jumps into one palette with `> ? @ # :` modes, while also surfacing tags in the top bar and on the start page.

## Options considered

### Storage for icons, colours, and tags

#### Option 1: Single canonical path keyed `metadata.json` in app config beside `settings.json` (chosen)
Store tag definitions (`tag_defs`) and one flat `items` map keyed by canonical absolute path (compared with Unicode lowercase) inside `metadata.json` in the app config folder, written atomically with unknown top level keys preserved. On read (`get_metadata`), Rust projects only workspace entries and currently allowed draft/loose entries onto page keys through `AccessGate`.

**Pros**:
- Keeps every `.typ` file and the student's notes folder completely untouched (no hidden files, no save conflicts, no spurious Git changes).
- Eliminates dual key drift when a workspace opens or closes (`adopt_open_paths` / `release_workspace_paths`), and handles `rename_entry`, `save_draft_as`, and drafts folder moves with one uniform path rewrite rule.
- Instant full workspace tag and icon lookup without scanning every `.typ` file header on folder open, plus accurate global tag counts for safe cross workspace tag deletion.

**Cons**:
- Metadata stays on the current machine rather than syncing automatically with a shared cloud folder of `.typ` files.
- Files deleted and later recreated at the exact same path outside WYSITyp can inherit stale metadata unless pruned.

#### Option 2: Split `workspaces` + `loose` maps in `metadata.json`
Store workspace entries under workspace relative paths and loose/draft entries in a separate `loose` map.

**Pros**:
- Mirrors `recent_notes.workspaces` in `settings.json`.

**Cons**:
- The same file changes keys when a workspace closes or reopens, causing icons and tags to disappear or diverge between workspace and loose views unless complex cross map merging is added.
- Still ties workspace entries to absolute workspace folder paths, so moving a folder outside WYSITyp offers no extra portability over a flat canonical map.

#### Option 3: Tags in a top comment inside `.typ` files, icons/colours in app config
Write tags as `// wysityp-tags: Analiza, Na egzamin` at line 1 of each `.typ` file (matching the prototype's footer note), while keeping tag colours and item icons/colours in app config.

**Pros**:
- Tag names travel with individual `.typ` files when shared or synced, and can be edited directly in source view.

**Cons**:
- Assigning or removing a tag modifies the `.typ` file on disk, risking conflicts with unsaved editor buffers, external edits, or Git history.
- Listing all tags in a workspace requires scanning and parsing every `.typ` file whenever a folder opens.
- Splits one domain (tags and tag colours) across two different persistence mechanisms.

#### Option 4: Hidden `.wysityp.json` inside the workspace folder (plus app config fallback for drafts and loose files)
Place a hidden metadata file inside the opened notes folder so decorations and tags travel with synced folders, while keeping a second store in app config for drafts and loose files.

**Pros**:
- Keeps `.typ` files untouched while letting metadata sync across machines via OneDrive or Git.

**Cons**:
- Breaks spec `0006`'s promise that opening a folder adds no extra app files inside the student's notes directory.
- Requires two separate storage code paths and external change handling inside the workspace.

### Palette `?` full text search and `#` tag browsing

#### Option A: Inline `?` results via `search_notes_palette` (plus dirty buffer override) and two step `#` note browsing inside the palette plus Start page tag filter (chosen)
Add a bounded Rust command returning `{ path, line, col, snippet }` (6 per note, 60 total, 1 based UTF-16 `col`), override open dirty buffers in memory, and let `#` either open a tagged note right inside the palette or jump to the Start page filtered by that tag.

**Pros**:
- Keeps fast keyboard flows entirely inside the palette without closing open tabs or forcing a view switch.
- Fixes the missing column offset, per note fairness cap, and unsaved buffer staleness of the basic sidebar `search_notes` command.
- Still delivers the Start page tag filter strip for visual browsing by subject.

**Cons**:
- Adds a small two step state (`#` tag list -> `#` notes for tag) and debounced async search merging inside `CommandPalette.svelte`.

#### Option B: Delegate `?` to sidebar search and `#` strictly to Start page
Forward `?` queries to the existing sidebar search input and always switch to the Start page when picking a tag in `#` or clicking a top bar tag chip.

**Pros**:
- Simpler palette component with no async search state or two step tag drilldown.

**Cons**:
- Forces context switches away from the active note every time a student wants to jump to a full text match or another note with the same tag.

## Rationale

Option 1 (one canonical path keyed `metadata.json` beside `settings.json`) satisfies both core repo invariants (pure `.typ` files and no hidden files in the student's notes folder from spec `0006`) while avoiding the two key drift bug that a split `workspaces` + `loose` layout creates on `close_workspace` and `adopt_open_paths`. Because Rust projects canonical entries onto `AccessGate` authorized page keys on every `get_metadata` call and derives `note` vs `folder` from disk directly, the webview still never sees raw workspace roots or unauthorized paths. Making every file lifecycle hook (`rename_entry`, `duplicate_note`, `delete_entry`, `create_draft_file`, `discard_draft`, `save_draft_as`, drafts move) best effort under a fixed `access` then `metadata` lock order ensures metadata I/O can never block or deadlock real file operations.

For the palette, adding `search_notes_palette` with UTF-16 column offsets and per note caps plus dirty buffer merging (Option A) makes `?`, `@`, and `:` jump accurately to line and column in both LF and CRLF files, while two step `#` browsing keeps keyboard navigation fast without giving up the Start page subject filter.
