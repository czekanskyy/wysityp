# Review, Release 3 (`main..HEAD`), 2026-12-07

**Reviewed by**: Claude Opus 5.5 (`claude-opus-5-5-high`, independent subagent; author model: Gemini 4 Neon)
**Scope**: `main..HEAD` — Release 3 (Specs 0017 Search screen, 0018 Recent folders, 0019 Duplicate and Show in Explorer)
**Initial Verdict**: CHANGES REQUESTED
**Post-fix Verdict**: PASS (all 4 blocking findings B1–B4, 8 non-blocking findings N2/N3/N4/N5/N6/N8/N12/N14, and test gaps fixed and verified across all 8 CI checks: 1237 Vitest + 331 Cargo tests passing)

## Summary

Release 3 adds:
- Grouped sidebar search with `<mark class="hit">` highlights, summary plurals (`100+` cap), collapsible file headers, and line/match jump (Spec 0017).
- Recent folders persisted in `settings.json` (`recent_folders`, max 8), surfaced on the Welcome page and top of the sidebar folder menu, opened strictly by index from Rust (Spec 0018).
- Duplicate note and Show in Explorer sidebar actions backed by `AccessGate`-checked Rust commands (Spec 0019).

## Blocking Findings & Resolutions

### B1. Search stepping uses stale results and stale active index — **FIXED**
- **Where**: `src/lib/ui/Sidebar.svelte`, `src/lib/state/session.svelte.ts`
- **Issue**: During the 200 ms debounce window after typing a new query, `sidebarSearch` still exposed previous hits so `Enter` could step into old results; rapid unawaited `Enter` presses computed the same next index twice.
- **Resolution**: Added `searchHitsQuery` to track the query that produced `searchHits`, turned `searchGroups` into a `$derived` field (also fixing N8), treated `searchHitsQuery !== searchQuery` as `pending: true` (`groups: []`, `total: 0`), guarded `Enter` in `Sidebar.svelte` with `!search.pending`, updated `searchActiveIndex` and uncollapsed target group synchronously in `stepSearchHit` before queuing `openSearchHit`, and used `matchQuery = this.searchHitsQuery` for `findLineMatchOffset`. Added regression test in `src/lib/state/session.svelte.test.ts`.

### B2. Stale index on rapid/double-click recent folder row — **FIXED**
- **Where**: `src/lib/state/session.svelte.ts`
- **Issue**: Clicking a recent folder twice quickly queued two `openRecentFolder(index)` calls; after the first call reordered the list to move the opened folder to index `0`, the second call opened whichever folder shifted into `index`.
- **Resolution**: Captured the clicked row's display `path` at click time and re-resolved the current numeric `index` against the refreshed `this.recentFolders` inside the serialized `this.run(...)` task (no-op if gone or already active), keeping the Rust index-only contract intact. Added regression test in `src/lib/state/session.svelte.test.ts`.

### B3. `duplicate_note` did not refuse non-`.typ` files inside workspace — **FIXED**
- **Where**: `src-tauri/src/access.rs` (`duplicate_note_file`)
- **Issue**: `AccessGate::resolve` allowed relative workspace paths regardless of extension, so `duplicate_note("notes/readme.md")` was not rejected at the Rust boundary (Spec 0019 AC-1).
- **Resolution**: Enforced case-insensitive `.typ` extension check at the start of `duplicate_note_file` returning `AppError::NotAllowed`. Added Rust unit tests in `access.rs` and `commands.rs`.

### B4. Collapse-all icon differed from Spec 0017 AC-5 — **FIXED**
- **Where**: `src/lib/ui/Sidebar.svelte`
- **Issue**: Collapse-all button rendered `bulletList` instead of `chevronUp` / `chevronDown`.
- **Resolution**: Updated to `<Icon id={search.allCollapsed ? "chevronDown" : "chevronUp"} size="sm" />`.

## Non-blocking Findings Resolved Alongside Blocking Fixes

- **N2 / N14**: `activate_workspace` now returns an `AppError::io(..., NotFound)` rather than `"recent-folder-missing"`; `open_recent_folder_in` only drops a recent folder entry when `!candidate.is_dir()`, propagating other errors cleanly.
- **N3 / N12**: `duplicate_note_file` now uses `OpenOptions::new().write(true).create_new(true)` inside `create_unique_duplicate` (zero TOCTOU overwrite gap) with `block_assets = true` so a duplicate never hijacks a leftover `.assets` directory.
- **N4 / N5**: `reveal_in_explorer` is now `async`, resolving the target under the lock, dropping the guard, and running `opener().reveal_item_in_dir(&target)` inside `tauri::async_runtime::spawn_blocking` (with `open_path` fallback for parentless drive roots).
- **N6**: Derived `activeSearchIndex` in `Sidebar.svelte` so the scroll-into-view `$effect` only runs when `activeIndex` actually changes.
- **Test coverage**: Added tests for B1, B2, B3, case-insensitive clash + leftover `.assets` skip, baseline registration on duplicate (`save_note_in` without `force`), dirty active tab flush before duplicate, and exact menu ordering (`Pokaż w Eksploratorze` directly above `Zamknij folder`).
