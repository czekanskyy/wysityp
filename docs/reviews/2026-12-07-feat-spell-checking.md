# Review, feat/spell-checking, 2026-12-07

**Reviewed by**: Gemini 4 Hydrogen (independent review subagent)
**Scope**: Initial review `feat/smart-suggestions..62da665` (55 files) + Stage G2 re-review of `7ae8606` (10 files), against spec 0015 (`AC-1` to `AC-16`, D1 to D10) and `AGENTS.md` invariants
**Verdict**: Approve
**Severity counts**: 0 Blocker / 0 Major / 0 Minor / 0 Nit (initial review at `62da665`: 0 Blocker / 2 Major / 3 Minor / 1 Nit; all 6 resolved in `7ae8606`)

## Re-review (Stage G2, `7ae8606`)

All 6 findings from the initial review are thoroughly fixed in `7ae8606`, with no new edge cases or regressions found:

- **Concurrent dictionary serialization & atomic temp filenames** (`Major 1` resolved): [lib.rs:43-45](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/lib.rs#L43-L45) adds `dictionary_io_lock: Arc<Mutex<()>>` alongside `user_dictionary: Arc<Mutex<dictionary::UserDictionary>>`. [commands.rs:96-127](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/commands.rs#L96-L127) routes `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` through `run_dictionary_op`, which acquires `dictionary_io_lock` inside `spawn_blocking` (never across `.await`), performs disk I/O, and updates `user_dictionary` under strict `dictionary_io_lock` -> `user_dictionary` lock ordering with explicit poison error handling; `check_spelling` and `suggest_spelling` read only `user_dictionary` snapshots without waiting on disk I/O. [files.rs:1042-1054](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L1042-L1054) adds a process-wide `AtomicU64` sequence (`TEMP_SEQ`) to `write_atomically` temp filenames (`.wysityp-<pid>-<seq>.tmp`). Covered by `commands::tests::concurrent_dictionary_commands_preserve_exact_disk_and_state_parity` ([commands.rs:1969-2043](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/commands.rs#L1969-L2043)) and `files::tests::concurrent_write_atomically_uses_unique_temp_files_without_collisions` ([files.rs:2265-2316](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L2265-L2316)).
- **Deferred off-screen `Alt+Enter` (`spell-fix`)** (`Major 2` resolved): [editor.ts:1518-1624](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1518-L1624) checks vertical visibility in `.pg-scroll` or `view.scrollDOM` (`isPosVerticallyVisible`), opens visible caret issues synchronously without dispatching `scrollIntoView`, and for off-screen words schedules `requestMeasure` -> `requestAnimationFrame` gated by a per-view `PendingSpellFix` token so programmatic `scrollIntoView` and its `scroll` event settle before reading fresh coordinates and opening the menu. Pending opens are cancelled across `blur`, `contextmenu`, document edits, selection changes, `clearSpellIssues`, `setState`, repeated `openSpellFixAtCaret`, and `destroy()`. Covered by two new tests in [editor.test.ts:2077-2263](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.test.ts#L2077-L2263).
- **`expectedWord` guard in `replaceSpellWord`** (`Minor 1` resolved): [editor.ts:2673-2681](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L2673-L2681) verifies `view.state.sliceDoc(from, to) === expectedWord` when `expectedWord` is supplied, and [session.svelte.ts:1613](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.ts#L1613) passes `menu.word`. Covered in [editor.test.ts:2059-2075](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.test.ts#L2059-L2075).
- **Pre-check `activeSuppressPos` continuity** (`Minor 2` resolved): [editor.ts:1565-1575](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1565-L1575) and [editor.ts:1698-1715](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1698-L1715) preserve `activeSuppressPos` across single-line collapsed caret moves within contiguous word characters (`SPELL_SUPPRESS_WORD_RE`, capped at 128 code units) before `setSpellIssues` arrives, clearing immediately on whitespace, punctuation, line change, or non-collapsed selection. Covered in [editor.test.ts:2004-2057](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.test.ts#L2004-L2057).
- **`--ui-zoom` max-width scaling on `.menu.spell-menu`** (`Minor 3` resolved): [shell.css:1727-1731](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L1727-L1731) adds `max-width: calc((100vw - var(--space-4)) / var(--ui-zoom, 1));`, verified by [tokens.test.ts:314-322](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/tokens.test.ts#L314-L322).
- **Unconditional `.pg-scroll` `closeSpellMenu`** (`Nit 1` resolved): [NoteStage.svelte:291](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.svelte#L291) calls `session.closeSpellMenu?.(false);` unconditionally on `.pg-scroll` scroll, verified in [NoteStage.test.ts:823-830](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.test.ts#L823-L830).

### Re-review check results (`7ae8606`)

All 8 automated checks pass at `7ae8606`:
- `bun run check` (`paraglide-js compile` + `svelte-check`: 0 errors, 0 warnings)
- `bun run lint` (ESLint: 0 errors)
- `bun run format:check` (Prettier: passed)
- `bun run test` (Vitest: 56 files, 1159 tests passed)
- `bun run build` (Vite production build succeeded: 816 modules transformed)
- `bun run rust:fmt:check` (passed)
- `bun run rust:clippy` (0 warnings)
- `bun run rust:test` (319 Rust tests passed)

## Summary

Feature 11 adds offline Polish (`pl_PL`) and US English (`en_US`) Hunspell spell checking via `spellbook 0.4.2` over bundled gzipped UTF-8 dictionaries, lossless `typst_syntax` CST prose extraction, atomic personal dictionary persistence in `dictionary.txt`, CodeMirror `spellField` decorations with active word suppression, a top layer corrections menu (right click and `Alt+Enter`), `"Enter"` shortcut support, and a personal dictionary UI in Settings. The Rust CST extractor, URL/email/path/acronym filters, UTF-8 to UTF-16 byte mapping, Polish diacritic weighted suggestion ranking, `Menu.svelte` async clamping and focus transfer, XSS safe rendering, offline invariants, and Polish/English copy are strong and pass every automated check. Two major concurrency and scroll timing bugs need fixes before merge: unsynchronized concurrent personal dictionary commands can collide on `files::write_atomically`'s shared temp filename and leave `AppState.user_dictionary` stale, and `Alt+Enter` (`spell-fix`) reads pre-scroll coordinates before `scrollIntoView` finishes and then cancels or closes its own menu when the resulting scroll event fires. Three minor findings and one nit follow.

How this was checked: the branch diff (`feat/smart-suggestions..HEAD`) and surrounding file context were read across Rust, TypeScript, Svelte, CSS, licence notices, and message files, and the full check suite ran cleanly (`bun run check` with 0 errors and 0 warnings, `bun run lint`, `bun run format:check`, `bun run test` with 56 files / 1155 tests, `bun run build`, `bun run rust:fmt:check`, `bun run rust:clippy` with 0 warnings, and `bun run rust:test` with 317 passed).

## Initial review findings (`62da665`, resolved in `7ae8606`)

### Major

### 🟠 Unsynchronized concurrent dictionary commands race on disk and `AppState.user_dictionary`, [commands.rs:1232-1272](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/commands.rs#L1232-L1272)

**Problem**: `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` are `async` Tauri commands that run `dictionary::list`, `dictionary::add_word`, and `dictionary::remove_word` inside concurrent `tauri::async_runtime::spawn_blocking` tasks without serializing access to `dictionary.txt`, and only update `AppState.user_dictionary` (`replace_user_dictionary`) after the blocking work returns. Both `add_word` and `remove_word` call `files::write_atomically` ([files.rs:1042-1079](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L1042-L1079)), whose temporary path uses only `std::process::id()` (`<path>.wysityp-<pid>.tmp` at [files.rs:1046-1047](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L1046-L1047)).

**Why it matters**: If two dictionary commands overlap (for example opening Settings while an "Add to dictionary" write from the context menu is still in flight, or rapid add/remove clicks), both blocking threads share the same process ID and collide on `dictionary.txt.wysityp-<pid>.tmp` (causing `NotFound` or `PermissionDenied` errors on Windows), read-modify-write can drop a concurrently added or removed word, and an earlier `list_dictionary` finishing last can overwrite `AppState.user_dictionary` with stale words.

**Suggested fix**: Serialize dictionary operations with a shared `Arc<Mutex<()>>` (or move `UserDictionary` behind an `Arc<Mutex<UserDictionary>>` in `AppState`, [lib.rs:43](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/lib.rs#L43)) locked *inside* the `spawn_blocking` closure (never across `.await`) so reading/modifying `dictionary.txt`, atomic replacement, and updating `AppState.user_dictionary` execute in one serialized step. Also consider adding a per-thread or monotonic counter suffix to `write_atomically`'s temp filename in `files.rs` so concurrent writes in the same process never share one `.tmp` path.

### 🟠 `Alt+Enter` (`spell-fix`) measures pre-scroll coordinates and triggers scroll listeners that close its own menu, [editor.ts:1513-1530](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1513-L1530)

**Problem**: `openSpellFixAtCaretInView` dispatches `EditorView.scrollIntoView(issue.from)` ([editor.ts:1526](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1526)), immediately calls `spellMenuCoordinates(view, issue.from, head)` ([editor.ts:1527](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1527)), and emits `live.onSpellMenu({ issue, at })` ([editor.ts:1528](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1528)). In CodeMirror 6, `EditorView.scrollIntoView` commits scroll adjustments during a scheduled measure pass rather than instantaneously during `dispatch`. When the caret's misspelled word is scrolled outside the viewport (for example after scrolling away with the mouse wheel and pressing `Alt+Enter`), `view.coordsAtPos(issue.from)` returns the pre-scroll off-screen coordinates, and when the scroll commits on `view.scrollDOM` (`source`/`split`) or `.pg-scroll` (`page`), the browser fires a `scroll` event that hits `onScroll` ([editor.ts:2388-2394](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L2388-L2394)) and `.pg-scroll`'s `onScroll` ([NoteStage.svelte:287-293](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.svelte#L287-L293)), calling `session.closeSpellMenu(false)` ([session.svelte.ts:1598-1605](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.ts#L1598-L1605)) and immediately cancelling or closing the menu that just opened.

**Why it matters**: Pressing `Alt+Enter` while the caret's misspelled word is scrolled out of view places the menu at stale coordinates and then dismisses or aborts it before the student can pick a correction.

**Suggested fix**: Defer `spellMenuCoordinates` and `live.onSpellMenu` until CodeMirror's scroll measure completes (or suppress the scroll-close handler specifically for the programmatic `scrollIntoView` triggered by `openSpellFixAtCaretInView`), then read post-scroll coordinates and open the menu. Add a test verifying `Alt+Enter` stays open at post-scroll coordinates when `scrollIntoView` scrolls the container.

## Minor

### 🟡 `replaceSpellWord` does not verify the target text matches `expectedWord`, [editor.ts:2554-2569](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L2554-L2569)

**Problem**: `replaceSpellWord(from, to, replacement)` validates only `from >= 0 && from < to && to <= docLength` ([editor.ts:2556](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L2556)), without checking whether `view.state.sliceDoc(from, to)` still matches the word that opened the menu (`menu.word` in [session.svelte.ts:1608-1614](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.ts#L1608-L1614)). Normal typing closes `spellMenu` in `onEditorChange`, so this cannot fire in normal typing, though a direct `setText` or `setState` on `EditorHandle` does not close `spellMenu` and leaves `[from, to]` unchecked.

**Why it matters**: A defensive word check ensures a stale menu range can never overwrite unrelated text if the document changes without `onEditorChange`.

**Suggested fix**: Add an optional `expectedWord?: string` parameter to `replaceSpellWord` (returning `false` if `expectedWord !== undefined && view.state.sliceDoc(from, to) !== expectedWord`) and pass `menu.word` from `applySpellSuggestion`.

### 🟡 Caret moves inside a newly typed word before the 350 ms check clear `activeSuppressPos`, [editor.ts:1593-1610](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1593-L1610)

**Problem**: When a student types a new misspelled word (such as `"typoo"`) and presses `ArrowLeft` within the 350 ms debounce window before `check_spelling` has returned, `spellField.update` enters the `!tr.docChanged` selection branch ([editor.ts:1593-1610](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1593-L1610)) and looks for an existing issue covering `activeSuppressPos` (`issues.find(...)` at [editor.ts:1601](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1601)). Because `"typoo"` is not in `issues` yet, `current` is `undefined`, so `activeSuppressPos` resets to `null`, causing `"typoo"` to underline immediately when the 350 ms result arrives even though the caret never left the word.

**Why it matters**: Brief underline flicker while moving back to fix a character inside a freshly typed word before the first check finishes.

**Suggested fix**: When `current` is `undefined` in that selection update and the selection stays collapsed, keep `activeSuppressPos = head` if `head` moved only across contiguous word characters from the previous `activeSuppressPos` in `tr.newDoc`, clearing it as soon as the caret crosses whitespace/punctuation or a non-collapsed selection.

### 🟡 `.menu.spell-menu` scales `max-height` for `--ui-zoom` but leaves `max-width` unscaled, [shell.css:1727-1730](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L1727-L1730)

**Problem**: `.menu.spell-menu` sets `zoom: var(--ui-zoom)` and adjusts `max-height: calc((100vh - 24px) / var(--ui-zoom, 1))`, while inheriting `max-width: calc(100vw - var(--space-4))` from `.menu` ([ui.css:275](file:///C:/Users/Dominik/Dev/wysityp/src/styles/ui.css#L275)) without dividing by `var(--ui-zoom, 1)`.

**Why it matters**: Under `data-ui-size="l"` (`--ui-zoom: 1.15`) on a narrow `760 px` window, an unusually long word or menu label could stretch `.menu.spell-menu` up to `1.15 * (100vw - 16px)` and clip horizontally.

**Suggested fix**: Add `max-width: calc((100vw - var(--space-4)) / var(--ui-zoom, 1));` inside `.menu.spell-menu` ([shell.css:1727-1730](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L1727-L1730)).

## Nits

- ⚪ [NoteStage.svelte:291-293](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.svelte#L291-L293), `.pg-scroll` checks `if (session.spellMenu)` before calling `session.closeSpellMenu(false)`, whereas `editor.ts`'s `onSpellScroll` calls `session.closeSpellMenu(false)` unconditionally (which also cancels a pending 80 ms `openSpellMenu` turn before `spellMenu` becomes non-null). Removing the `if (session.spellMenu)` guard makes `page` view match `source`/`split`.

## Strengths

- [spellcheck.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/spellcheck.rs) keeps built-in `pl_PL` and `en_US` Hunspell dictionaries immutable in `OnceLock`, warms them on a background thread at startup without blocking window launch ([lib.rs:186-193](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/lib.rs#L186-L193)), exhaustively traverses `typst_syntax::parse` CST prose while skipping math, code, raw blocks, labels, references, comments, strings, and identifiers, inspects surrounding `source` chunks to catch emails, `ftp://`, `mailto:`, and Windows paths split across CST nodes, ranks suggestions with half-unit Polish diacritic weighting, and caps issues at 500 and suggestions at 6.
- [dictionary.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/dictionary.rs) derives `dictionary.txt` strictly from `AppState.settings_file` (zero paths accepted from the page), tolerates UTF-8 BOM, CRLF, blank lines, and invalid lines on read without clobbering corrupt non-UTF-8 files, normalizes smart apostrophes, validates words strictly (`checked_dictionary_word`, `BadDictionaryWord`), and ensures missing parent directories before atomic `\n` writes.
- [spell.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/spell.ts) converts UTF-8 byte spans to UTF-16 CodeMirror ranges in a single O(N) linear pass handling surrogate pairs and Polish diacritics, and `preserveReplacementCase` preserves titlecase across Polish letters without origin metadata.
- [Menu.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/Menu.svelte), [SettingsDictionary.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/SettingsDictionary.svelte), [NoteStage.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.svelte), and [SettingsShortcuts.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/SettingsShortcuts.svelte) coordinate top-layer popover placement, async resize/focus handoff out of loading, `SelectionToolbar` suppression, `Esc` focus restoration vs outside click, zero empty `[role="alert"]` nodes, `"Enter"` shortcut recording, and full Polish/English parity without `innerHTML` or network calls.
- CSS tokens in [tokens.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/tokens.css), [base.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/base.css), and [editor.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/editor.css) cover light, dark, `system` (`prefers-color-scheme: dark`), and all four `[data-page]` surfaces with zero motion on `.cm-spell-err`.

## Test coverage

All 8 automated checks pass at `62da665`:
- `bun run check` (`paraglide-js compile` + `svelte-check`: 0 errors, 0 warnings)
- `bun run lint` (ESLint: 0 errors)
- `bun run format:check` (Prettier: passed)
- `bun run test` (Vitest: 56 files, 1155 tests passed)
- `bun run build` (Vite production build succeeded)
- `bun run rust:fmt:check` (passed)
- `bun run rust:clippy` (0 warnings)
- `bun run rust:test` (317 Rust tests passed)

New tests in [spellcheck.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/spellcheck.rs), [dictionary.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/dictionary.rs), [settings.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/settings.rs), [keys.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/settings/keys.rs), [commands.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/commands.rs), [spell.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/spell.test.ts), [editor.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.test.ts), [session.svelte.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.test.ts), [Menu.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/Menu.test.ts), [NoteStage.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/NoteStage.test.ts), [SettingsDictionary.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/SettingsDictionary.test.ts), [SettingsModal.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/SettingsModal.test.ts), [SettingsShortcuts.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/SettingsShortcuts.test.ts), [actions.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/actions.test.ts), [shortcuts.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shortcuts.test.ts), [editorPrefs.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editorPrefs.test.ts), [shellMessages.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shellMessages.test.ts), and [tokens.test.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/ui/tokens.test.ts) cover the CST rules, dictionary persistence, UTF-16 mapping, active word suppression, single undo replacement, shortcut recording, and UI states. Two gaps match the major findings above: no test runs concurrent `add_dictionary_word` / `remove_dictionary_word` / `list_dictionary` calls, and no test exercises `Alt+Enter` when `EditorView.scrollIntoView` triggers a scroll event on `view.scrollDOM` or `.pg-scroll`.
