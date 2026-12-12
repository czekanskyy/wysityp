# Review, feat/palette-modes-icons-tags, 2026-12-12

**Reviewed by**: Sonnet 5.5 (claude-sonnet-5-5), read-only reviewer on a different model from the author
**Scope**: 46 files, branch vs main (merge base 96ee593), `src/bindings.ts` skimmed only (generated)
**Verdict**: Approve with nits

## Summary

The branch adds `metadata.json` (icons, colours, tags), the five-mode palette, titled-note creation and the `?` content search, per spec 0021. The Rust side is careful: lock order is access then metadata everywhere, lifecycle hooks are best effort and never create, overwrite or quarantine the file, `version > 1` is read-only, and corrupt files are quarantined only on a write path. Path handling goes through `AccessGate` and refuses symlinks, loose folders and the workspace root, and the page never sends a root. The UTF-16 column math and the CRLF-safe line:col conversion are correct. pl/en message parity holds (821 keys each).

I found no blockers and no majors. The most notable defects are a Svelte 5 over-tracking bug in `TagDialog.svelte` that resets typed input when metadata refreshes, and a stuck tag filter on the start page. The rest are edge cases and polish. No tests, lint or build commands were run by me; findings come from reading the diff and tests.

## Minor

### 🟡 TagDialog reset effect tracks `session.metadata`: `src/lib/shell/TagDialog.svelte:58`

**Problem**: The "reset when opened" `$effect` reads `session.metadata.tag_defs` (via `nextUnusedTagColor`) without `untrack`. Every metadata snapshot while the dialog is open (toggling a tag, recolouring, a refresh) re-runs it and sets `query = ""`, `recolorTag = null`, `pendingDeleteTag = null` and resets `newColor`.

**Why it matters**: After a user types a new tag name and toggles an existing tag, the typed name vanishes. An open recolour row closes under the pointer. A pending delete confirmation can be dismissed by a background refresh. The new-tag colour choice is reset after any tag change.

**Suggested fix**: Wrap the body in `untrack` and key the effect only on `open` (and the target path), or compute `newColor` once when `open` flips to true. Add a component test: open, type a query, apply a metadata change, assert the query survives.

### 🟡 Start-page tag filter can get stuck: `src/lib/shell/StartPage.svelte:80`

**Problem**: The filter chip row renders only while tags exist in the workspace, but `startTagFilter` stays set. If the filtered tag is removed from its last note (or deleted), the page shows the "no notes tagged X" empty state and the chip row to clear it is gone. It is reset only on openFolder and closeFolder.

**Why it matters**: The user sees an empty start page with no visible way out except switching workspaces.

**Suggested fix**: In `refreshMetadata` / `applyMetadataSnapshot`, clear `startTagFilter` when the tag no longer exists in the scoped counts, or always render the clear chip while a filter is set.

### 🟡 Search-hit jump can move the caret in an unrelated tab: `src/lib/state/session.svelte.ts:3292`

**Problem**: After `openNote(path)` or `openSidebarRow`, the code takes `this.active` and jumps without checking that it is the requested note. If the open fails (missing file, access refused), `this.active` is whatever tab was already open.

**Why it matters**: The caret and selection move in an unrelated note, and the user's position there is lost.

**Suggested fix**: Verify the active tab matches the path (for example with `findNote(path)` or `normalizeMetaKey(tab.key)`) before jumping; otherwise return after the status message.

### 🟡 `create_titled_note` writes the raw title into Typst: `src-tauri/src/files.rs:396`

**Problem**: The note is created as `= {title}\n` with the trimmed, whitespace-collapsed title. Titles such as `C# tips`, `#panic()` or an unbalanced `$` become live Typst markup and produce a syntax error on the first render. Title length is not bounded before it is written (only the slug is capped at 64).

**Why it matters**: A quick-create from the palette can produce a note that opens with a red error. The spec mandates `= <query>`, so this is a spec-level trade-off, but it is a student-facing papercut.

**Suggested fix**: Escape Typst markup characters in the heading text (`\#`, `\$`, `\*`, `\_`, `\@`, `\<`, backticks, and so on), or accept the spec behaviour and document it. Cap the title length (for example 200 chars) in Rust.

### 🟡 `retarget_tree` can let a stale target entry win: `src-tauri/src/metadata.rs:724`

**Problem**: The migrated entries are collected into a `BTreeMap`. If an entry already exists under the new key (stale from an earlier deleted or externally moved item), whichever is inserted last wins, which depends on key order rather than intent.

**Why it matters**: After a rename onto a previously decorated path, the renamed note may take the old decoration or lose its own, nondeterministically from the user's point of view.

**Suggested fix**: Remove entries under the target prefix first, then insert the migrated ones (moved item wins), as `retarget_batch` is documented to do. Add a test with a pre-existing target entry.

### 🟡 Invalid entries and unknown nested fields are dropped on the next write: `src-tauri/src/metadata.rs:161`

**Problem**: `load_doc` silently discards invalid `tag_defs` and `items` entries and unknown fields inside an item. Only unknown top-level keys are preserved (`extra_top`). The next successful write rewrites the file without them.

**Why it matters**: A newer app version that adds a field to an item (without bumping `version`) would have that field erased by this build. The spec requires only top-level preservation, so this is a forward-compatibility risk, not a violation.

**Suggested fix**: Keep unknown item fields in a flattened `extra` map, or treat any unknown item field as a reason to bump `version`.

### 🟡 `search_notes_palette` allocates per line: `src-tauri/src/files.rs:1359`

**Problem**: `find_first_match_utf16` builds lowercase char vectors and a mapping for every line of every note before testing for the needle.

**Why it matters**: Cost grows with workspace size on each debounced keystroke in `?` mode; large workspaces will feel it.

**Suggested fix**: Do a cheap whole-line `to_lowercase().contains(needle)` pre-check (or ASCII fast path) and build the column map only for matching lines.

### 🟡 `toggleTag` computes from a possibly stale list: `src/lib/shell/TagDialog.svelte:92`

**Problem**: The next tag list is derived from `noteTags` at click time and sent as a full replacement. Two quick clicks before the first reply lands can drop the first change.

**Why it matters**: Rare, but it silently loses a tag assignment.

**Suggested fix**: Serialise the calls (await in-flight state and disable the rows) or send add/remove deltas.

## Nits

- ⚪ `src/lib/state/session.svelte.ts:4643`: `commandStatus` maps only the `metadata-read-only` and `metadata-corrupt` prefixes. `bad-tag-color`, `unknown-tag`, `bad-item-icon` and `bad-item-color` fall through to the generic message.
- ⚪ `src-tauri/src/metadata.rs`: key folding uses `str::to_lowercase`, which differs from NTFS upcase folding in edge cases (Greek final sigma, some special casings). Same for `find_first_match_utf16`'s per-char versus whole-needle lowercase.
- ⚪ `src/lib/state/session.svelte.ts`: a mutation reply and a concurrent `refreshMetadata` can apply out of order; `applyMetadataSnapshot` without a sequence only bumps the epoch. Rare because Tauri commands run in order.
- ⚪ `src/lib/shell/DecoPopover.svelte`: the anchor element is captured at open time and can go stale after a tree re-render.
- ⚪ `src-tauri/src/access.rs`: the symlink test returns silently when symlinks cannot be created (common without developer mode on Windows), so it can pass vacuously. Print a skip note or mark it ignored.
- ⚪ `src/lib/metadata.ts`: lookups are O(n) per call and become O(n^2) when called per tree row. Fine at current sizes; index by key if workspaces grow.

## Strengths

- Lock ordering (settings file, then access, then metadata) is consistent, and hooks drop the access and baseline guards before taking the metadata lock. A test proves a corrupt `metadata.json` never blocks rename or delete.
- `resolve_metadata_item` refuses symlinks, loose folders, the workspace root and templates, and derives file-or-folder from disk instead of trusting the page.
- The read-only (`version > 1`) guard and corrupt-file quarantine are implemented as specified and covered by tests, and `get_metadata` never writes on a corrupt file.
- UTF-16 column math on the Rust side and the CRLF-safe `offsetFromLineCol` on the page agree, with tests for Polish text and CRLF notes.
- Message parity between `messages/pl.json` and `messages/en.json` is complete, and generated files were not hand edited.

## Test coverage

Rust has thorough unit tests in `metadata.rs` (persistence, refusal paths, limits, v2 read-only, corrupt shapes, Polish case folding, projection scoping, lifecycle hooks, batch retarget), `access.rs`, `files.rs` (slug, titled note, palette search caps and UTF-16 columns) and `commands.rs` lifecycle. The page has Vitest suites for `metadata.ts`, `palette.ts`, `CommandPalette`, `TagDialog` and `session` (jump, search merge, quick create, tag filter).

Gaps, each tied to a finding above: no test that `TagDialog` keeps typed input across a metadata refresh; no test for the start-page filter clearing when its tag disappears; no test for `retarget_tree` with a pre-existing target entry; no test for a failed `openNote` followed by `jumpToPaletteSearchHit`. Not verified by me: no tests, lint, `check` or build were run; CSS contrast for the `--ic-*` tokens (AC-17), the 760px chip hide and reduced-motion rules were only skimmed.

## Resolution

Fixed on the branch before merge:

- TagDialog keeps typed input across a metadata refresh, and tag toggles run one after another from the latest list (`fix(shell): resolve review findings in tag dialog, start filter and jumps`).
- The start page filter keeps the All chip while a tag is set, so it can always be cleared (same commit).
- A search hit whose note fails to open no longer moves the caret in another tab (same commit).
- `create_titled_note` escapes Typst markup in the heading and caps the title at 200 characters (`fix(metadata): resolve review findings in titled notes, rename and search`).
- A renamed item replaces stale entries under its new name, and the palette search skips notes without a match before it builds column maps (same commit).
- The symlink nit: a Windows junction test now runs without developer mode, so the link refusal is always exercised (`fix(metadata): refuse links before resolving an item`).

Left open, on purpose:

- Invalid entries and unknown fields inside an item are still dropped on the next write. Spec 0021 only asks to keep unknown top level keys. A future field inside an item should come with a `version` bump.
- The nits on `commandStatus` prefixes, `to_lowercase` versus NTFS case folding, the stale popover anchor and O(n) lookups stay as notes.

### Second family review (Grok)

Codex was out of credits, so the second family review ran on Grok Build. Its findings:

- **Blocker, fixed**: `pathsMatch` in `src/lib/tabs.ts` matched two relative keys by suffix, so `notatka.typ` and `analiza/notatka.typ` counted as one note. A palette jump or a tree click could focus the wrong tab. This was already on `main`, and the new jumps made it easy to hit (`fix(tabs): never match two notes of the opened folder by suffix`).
- **Major, fixed**: `resolve_metadata_item` canonicalised before it checked for links, so a junction inside the workspace could point a metadata key at another item. Links are now refused first (`fix(metadata): refuse links before resolving an item`).
- **Minor, fixed**: DecoPopover could drop a colour picked just before an icon. Writes now wait their turn and read the latest snapshot (`fix(shell): keep a colour picked just before an icon`).
- **Minor, fixed**: an old `?` reply could land while a newer query waited out the pause (`fix(palette): resolve verify findings in recents, search, tags and copy`).
- **Minor, open**: key folding with `to_lowercase` differs from NTFS upcase folding for a few letters (dotted İ, final sigma). Same as the nit above.
