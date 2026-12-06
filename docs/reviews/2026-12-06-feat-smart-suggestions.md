# Review, feat/smart-suggestions, 2026-12-06

**Reviewed by**: Gemini 4 Hydrogen (independent review subagent)
**Scope**: 44 files, `git diff feat/math-symbol-entry..HEAD` (`b829798..1703474`), against spec 0014 (`AC-1` to `AC-18`, D1 to D10, Build notes) and the `AGENTS.md` invariants
**Verdict**: Blocked

## Summary

Feature #13 adds bundled Typst 0.15 engine completions, 20 curated lecture snippets, math and LaTeX triggers, a `typst_syntax` note and workspace `@` reference indexer with atomic single undo local labelling, the `autocomplete` setting, `"Space"` shortcut support, `trigger-suggest`, and cross view popup styling. The Rust completion extractor, `typst_syntax` AST parser, `access.rs` security boundaries, CodeMirror keymap precedence, `SelectionToolbar` suppression, DOM text node safety, and Polish and English copy are all solid and pass every check. One blocking bug in live `@` completion updates can corrupt heading or figure text and break self exclusion within the 300 ms debounce window, and one major turn counter race can drop `@` results when the debounce timer overlaps a manual or async refresh. Three minor gaps and two nits follow. Counts: 1 blocking, 1 major, 3 minor, 2 nits.

How this was checked: the full branch diff (`feat/math-symbol-entry..HEAD`) and surrounding file context were read across Rust, TypeScript, Svelte, CSS, and message files, and the test and lint suites ran cleanly (`bun run check`, `bun run test` with 1104 tests across 54 files, `bun run lint`, `bun run format:check`, `bun run rust:test` with 283 tests, `bun run rust:clippy`, and `bun run rust:fmt:check`).

## Blockers

### 🔴 Stale `noteRefs` offsets during `@prefix` typing corrupt targets below the caret and break self exclusion, `src/lib/editor.ts:549-608`

**Problem**: `Session` debounces `refreshNoteRefs()` by 300 ms on every edit (`src/lib/state/session.svelte.ts:453`, `:1377`). When `@` opens the popup (`suggestCompletionSource` populates `noteRefs` for `"Zobacz @\n\n= Heading\n"`) and the student keeps typing characters (`@hea`) before pressing `Enter` within 300 ms, `CompletionResult.update` (`src/lib/editor.ts:574-608`) synchronously calls `buildSuggestResult(nextTrigger, live, nextSource)`. `buildSuggestResult` (`src/lib/editor.ts:549-552`) reads `bridge.getNoteRefs()?.refs` without checking whether `cached.source === nextSource` or mapping byte offsets across the edit.
**Why it matters**: First, any unlabelled heading or `#figure(...)` positioned below `@` still carries `insert_byte` from before the `@prefix` letters were inserted (`k` bytes too small for `k` ASCII characters typed). Accepting with `Enter` or `Tab` runs `localLabelChanges` (`src/lib/editor.ts:474-480`) with that shifted `insertByte`, splicing `" <heading>"` into the middle of the heading title or `#figure` call (for example `= Head <heading>ing`) and corrupting the note. Second, if the caret sits inside an unlabelled heading (`= Heading @` followed by typing `h`), `caretByte` advances past the cached `end_byte`, so `start_byte <= caret_byte && caret_byte <= end_byte` evaluates false and the heading offers to auto label itself.
**Suggested fix**: Check `cached.source === nextSource` in `buildSuggestResult` / `CompletionResult.update`. Either map `start_byte`, `end_byte`, and `insert_byte` forward through `nextContext` document changes (or return `null` from `CompletionResult.update` whenever `nextTrigger.kind === "ref"` and `cached?.source !== nextSource` so CodeMirror invokes `suggestCompletionSource` to refresh `noteRefs` asynchronously), and also guard `apply` (`src/lib/editor.ts:473-491`) so `localLabelChanges` never dispatches against a stale `insertByte` without refreshing or remapping first. Add a test covering typing `@hea` above an unlabelled heading within the 300 ms debounce window and typing `@h` inside `= Heading @`.

## Major

### 🟠 Overlapping `scheduleNoteRefs` debounce timer can null out `@` completion results, `src/lib/state/session.svelte.ts:1517-1540`

**Problem**: `refreshNoteRefs(sourceOverride)` increments `this.noteRefsTurn` and returns `null` whenever `turn !== this.noteRefsTurn` (`src/lib/state/session.svelte.ts:1532-1536`). If a 300 ms `scheduleNoteRefs` timer from an earlier edit fires while `suggestCompletionSource`'s `bridge.refreshNoteRefs(source)` IPC call is in flight (for example when `trigger-suggest` runs via `Ctrl+Space` without a `docChanged` event resetting the debounce timer), the timer increments `noteRefsTurn`. When the completion call resolves, it sees `turn !== this.noteRefsTurn` and returns `null` while `context.aborted` is still `false`. `suggestCompletionSource` (`src/lib/editor.ts:625-628`) then calls `buildSuggestResult(trigger, live, source, null)`, passing `overrideNoteRefs = null` and ignoring `this.noteRefs`.
**Why it matters**: All current note labels, unlabelled local headings and figures, and `#include` / `#import` tier 3 links disappear from the `@` popup on that invocation even though the note buffer is valid and up to date.
**Suggested fix**: In `refreshNoteRefs`, if `turn !== this.noteRefsTurn` after `await` while `this.activeId === tabId` and `this.noteRefs?.source === source`, return `this.noteRefs.refs` instead of `null` (or coalesce in flight refreshes for the same `(tabId, source)`), and in `suggestCompletionSource` fall back to `bridge.getNoteRefs()` when `refs === null` and `cached?.source === source`.

## Minor

### 🟡 Adopting or saving a note into the open workspace leaves `noteRefs.linked_files` stale, `src/lib/state/session.svelte.ts:3824-3827`

**Problem**: When `openFolderNow` adopts an already open tab (`adoptBack()` at `:3868`, `applyKeys()` at `:3901-3919`) or `saveDraftAs` saves a draft into the workspace (`:3824-3827`), `tab.key` switches from an absolute or draft path (`in_workspace = false`, `linked_files: []`) to a workspace relative path, while `this.noteRefs` retains the previous `source` string and empty `linked_files`. Because the document text did not change, `suggestCompletionSource` (`src/lib/editor.ts:624`) sees `cached.source === source` and never re-runs `index_note_refs`.
**Why it matters**: `#include` and `#import` tier 3 ranking stays missing for that tab until the student edits the note or switches tabs.
**Suggested fix**: Call `void this.refreshNoteRefs()` (or clear `this.noteRefs`) in `applyKeys` when `notePath !== before` and in `saveDraftAs` when `!placed.draft`.

### 🟡 Empty snippet placeholders do not shield `Esc` from `layers.ts`, `src/lib/layers.ts:82`

**Problem**: `fieldTakesEscape` checks `editor.querySelector(".cm-tooltip, .cm-snippetField") !== null`. CodeMirror renders `.cm-snippetField` only for non empty placeholder ranges; an empty placeholder (`${3}` / `${4}` in the `grid` snippet, or any placeholder whose default text was cleared) renders a widget with `.cm-snippetFieldPosition` instead.
**Why it matters**: At narrow widths (`<= 760 px`) when the overlay sidebar is open and only empty snippet stops remain, pressing `Esc` closes the sidebar before clearing snippet mode.
**Suggested fix**: Update the selector at `src/lib/layers.ts:82` to `".cm-tooltip, .cm-snippetField, .cm-snippetFieldPosition"`.

### 🟡 Startup partial failure on `ensureSuggestLoaded` blocks later retries, `src/lib/editor.ts:632-641`

**Problem**: `suggestCompletionSource` calls `bridge.ensureLoaded()` only when `bridge.getCompletions().length === 0 && bridge.getSymbols().length === 0`. If `listSymbols()` succeeds during boot while `listTypstCompletions()` fails transiently (or the reverse), the non empty array stops `ensureLoaded()` from ever running again.
**Why it matters**: `#` or math completions remain empty for the rest of the session after a transient failure on one of the two startup commands.
**Suggested fix**: Check `bridge.getCompletions().length === 0` for `#`/`code` triggers and `bridge.getCompletions().length === 0 || bridge.getSymbols().length === 0` for math triggers.

## Nits

- ⚪ `src/lib/state/session.svelte.ts:2499-2502`, recheck the `!this.startVisible` and modal guard inside the `requestAnimationFrame` callback for `trigger-suggest` so a fast state transition before the frame cannot open suggestions over a modal or start page.
- ⚪ `src/lib/state/session.svelte.ts:394-398` (`onFormat`), invoking the `color` format shortcut from inside the editor opens the colour popover without blurring CodeMirror or calling `this.editor?.closeSuggest()` (the popover still paints above at `--z-pop: 70`).

## Strengths

- `src-tauri/src/completions.rs` extracts global, `calc.*`, math, and keyword completions directly from bundled `typst-library` 0.15 via `OnceLock` without touching the compile engine lock, strips Typst internal doc markup cleanly, and compiles both `pl` and `en` instantiations of all 20 curated snippets and supplemental LaTeX aliases through `Engine` in unit tests.
- `src-tauri/src/refs.rs` keeps disk reads strictly inside `AppState.workspace_root` via `files::resolve_inside_root`, skips symlinks, dotfiles, `*.assets`, non UTF 8 files, and files over 2 MB with a 500 file cap, excludes code context `#figure` calls, and computes exact UTF 8 `insert_byte` positions before trailing spaces, inline comments, and `\r\n` / `\n`.
- `src/lib/editor.ts` and `src/styles/editor.css` handle CodeMirror 6 lifecycle carefully: `Prec.highest` keymaps unify completion acceptance, snippet stops, and structure editing; `SelectionToolbar` is suppressed via public `@codemirror/autocomplete` APIs; `tooltips({ position: "fixed", tooltipSpace })` and explicit `calc(... * var(--ui-zoom, 1))` font sizes keep popups clamped and immune to `--pz` sheet zoom; specificity `(0, 3, 0)` keeps `z-index: 66` below popovers, menus, and toasts; and every popup label, doc summary, and reference title renders strictly through DOM text nodes.
- `src/lib/shortcuts.ts` and `src-tauri/src/settings/keys.rs` add `"Space"` and reserve `Alt+Space` symmetrically on both sides, while `HISTORY_DEFAULTS` swallows `Ctrl+Space` whenever `trigger-suggest` is rebound or cleared so `basicSetup`'s built in `completionKeymap` cannot leak through.

## Test coverage

All existing and newly added automated checks pass at `1703474` (`svelte-check` 0 errors/warnings, Vitest 54 files / 1104 tests, ESLint, Prettier, `cargo test` 283 tests, `cargo clippy`, and `cargo fmt --check`). `suggest.test.ts`, `editor.test.ts`, `editorKeys.test.ts`, `session.svelte.test.ts`, `completions.rs`, `refs.rs`, `settings.rs`, and `settings/keys.rs` thoroughly cover triggers, ranking tiers, LaTeX case sensitivity, `mathSymbolInsertion`, atomic single undo local labelling, XSS text node escaping, `autocomplete` setting persistence, `"Space"` / `Alt+Space` validation, and modal/tab dismissal. Two gaps match the findings above: no test types `@prefix` within the 300 ms debounce window before accepting an unlabelled heading below `@` or inside `= Heading @`, and no test races `scheduleNoteRefs` against `suggestCompletionSource`'s `refreshNoteRefs` call.

## Resolution (2026-12-06)

All 7 findings (1 Blocking, 1 Major, 3 Minor, 2 Nits) and the matching test gaps are resolved in `99ed4ce` (`fix(suggest): remap live ref offsets, coalesce ref refreshes, and close review gaps`):

- **Blocking (`src/lib/editor.ts`, `src/lib/suggest.ts`)**: Added `remapNoteRefs` and `remapByteOffset` with UTF-8/UTF-16 surrogate-safe single-edit diffing and structural character/boundary guards. `buildSuggestResult`, `CompletionResult.update`, and `localLabelChanges` now remap live ref byte offsets during the 300 ms debounce window (preserving inclusive self-exclusion inside `= Heading @`) and return `null` on structural edits so CodeMirror refreshes from Rust instead of splicing stale bytes.
- **Major (`src/lib/state/session.svelte.ts`, `src/lib/editor.ts`)**: Coalesced overlapping `refreshNoteRefs` calls on `(tabId, path, source)` via `noteRefsPending`, kept returning cached matching-source `refs` when an overlapping turn finishes identically, and added matching fallback in `suggestCompletionSource`.
- **Minor 1 (`src/lib/state/session.svelte.ts`)**: Invalidated `noteRefs` / `noteRefsPending` and kicked off `refreshNoteRefs()` in `applyKeys` when adopting open notes (`notePath !== before`) and in `saveDraftAs` when saving a draft into the workspace (`!placed.draft`).
- **Minor 2 (`src/lib/layers.ts`)**: Included `.cm-snippetFieldPosition` in `fieldTakesEscape` so empty snippet stops keep `Esc` inside the editor ahead of overlay layers.
- **Minor 3 (`src/lib/editor.ts`)**: Checked missing `completions` and context-required `symbols` independently in `suggestCompletionSource` so partial startup failures still retry `ensureLoaded()`.
- **Nits 1–2 (`src/lib/state/session.svelte.ts`)**: Re-checked `canTriggerSuggest()` + `this.palette === "closed"` inside the `requestAnimationFrame` callback for `trigger-suggest`, and closed active completion in `runEditorFormat("color")`.
- **Regression tests & checks**: Added tests in `src/lib/suggest.test.ts`, `src/lib/editor.test.ts`, `src/lib/state/session.svelte.test.ts`, and `src/lib/layersKeys.test.ts`. Verified all 8 CI checks green after final edits (`bun run check` 0 errors/warnings, `bun run lint`, `bun run format:check`, `bun run test` 54 files / 1110 tests, `bun run build`, `bun run rust:fmt:check`, `bun run rust:clippy`, `bun run rust:test` 283 passed).

## Re-review (2026-12-06)

**Reviewed by**: Gemini 4 Hydrogen (independent review subagent)
**Scope**: `git diff 316f7e9..99ed4ce` (8 changed files across `src/lib/suggest.ts`, `src/lib/editor.ts`, `src/lib/state/session.svelte.ts`, `src/lib/layers.ts`, and their test files, plus resolution commit `630f10d`) against spec 0014 (`AC-1` to `AC-18`) and all 7 prior findings
**Verdict**: Approve

### Verification summary

Every finding from the initial review (1 blocking, 1 major, 3 minor, 2 nits) is cleanly resolved without regressions. Counts: 0 blocking, 0 major, 0 minor, 0 nits.

- **Blocking (`remapNoteRefs`, `remapByteOffset`, `buildSuggestResult`, `CompletionResult.update`, `apply`)**: Verified in `src/lib/suggest.ts:1193-1327` and `src/lib/editor.ts:476-517, 566-681`. `diffSingleEdit` clamps prefix high surrogates (`clampHighSurrogate`) and suffix low surrogates (`0xdc00..0xdfff`) before computing UTF-8 byte deltas and checking `/[\r\n<>#=]/`. `remapNoteRefs` preserves upstream targets (`endByte < editStartByte`), shifts downstream targets (`startByte > oldEndByte`) by `deltaByte`, expands enclosing targets (`editStartByte > startByte && oldEndByte <= endByte`) so inclusive self exclusion inside `= Heading @` holds across `@prefix` typing, and returns `null` when an edit touches `editStartByte === startByte` or introduces structural characters. `CompletionResult.update` remaps live refs during the 300 ms debounce window, returns `null` on structural or boundary edits when `bridge.refreshNoteRefs` is present so CodeMirror refreshes from Rust, and returns `{ from, to, options: [], filter: false }` (never `null`) when `!nextTrigger` or when zero candidates remain, avoiding the 50 ms pending state and stale `Ctrl+Space` reopen. `toSuggestCompletion`'s `apply` remaps `item.autoLabel.insertByte` from `builtSource` to `currentSource` via `remapByteOffset` and falls back to inserting `@${item.autoLabel.slug}` without splicing stale bytes if `remapByteOffset` returns `null`. Verified by `src/lib/suggest.test.ts:1235-1320` and `src/lib/editor.test.ts:1231-1338`.
- **Major (`noteRefsPending` coalescing and fallback)**: Verified in `src/lib/state/session.svelte.ts:330-336, 1518-1589` and `src/lib/editor.ts:694-707`. `refreshNoteRefs` coalesces concurrent calls matching `(tabId, path, source)` on `noteRefsPending`, clears `noteRefsPending` in `finally` when `this.noteRefsPending?.turn === turn`, and returns `this.noteRefs.refs` when an overlapping turn already cached the same `(tabId, path, source)` for the active tab. `suggestCompletionSource` falls back to `bridge.getNoteRefs()` when `refs === null` and `fallback.source === source`. Verified by `src/lib/state/session.svelte.test.ts:3788-3856`.
- **Minor 1 (`applyKeys` and `saveDraftAs` ref refresh)**: Verified in `src/lib/state/session.svelte.ts:3876-3884, 3977-3984`. Both `saveDraftAs` (`!placed.draft && this.activeId === id`) and `applyKeys` (`notePath !== before`) bump `noteRefsTurn`, clear `noteRefs` and `noteRefsPending`, and invoke `void this.refreshNoteRefs()`. Verified by `src/lib/state/session.svelte.test.ts:4147-4244`.
- **Minor 2 (`.cm-snippetFieldPosition` in `layers.ts`)**: Verified in `src/lib/layers.ts:82-84`. `fieldTakesEscape` checks `".cm-tooltip, .cm-snippetField, .cm-snippetFieldPosition"`. Verified by `src/lib/layersKeys.test.ts:237-256`.
- **Minor 3 (`needsCompletions || needsSymbols` in `editor.ts`)**: Verified in `src/lib/editor.ts:708-720`. `suggestCompletionSource` evaluates `needsCompletions` (`trigger.kind !== "prose"`) and `needsSymbols` (`math`, `latex`, or `sym` dotted scope) independently before calling `ensureLoaded()`. Verified by `src/lib/editor.test.ts:1341-1431`.
- **Nits 1 and 2 (`canTriggerSuggest()` and `editor.closeSuggest()`)**: Verified in `src/lib/state/session.svelte.ts:2321-2325, 2536-2560`. `perform("trigger-suggest")` rechecks `!this.canTriggerSuggest() || this.palette !== "closed"` inside `requestAnimationFrame`, and `runEditorFormat("color")` calls `editor.closeSuggest()`. Verified by `src/lib/state/session.svelte.test.ts:3946-3958`.

### Checks

All checks ran cleanly on the final tree (`630f10d`):
- `bun run check` (0 errors, 0 warnings)
- `bun run lint` (0 errors)
- `bun run format:check` (all matched files use Prettier code style)
- `bun run test` (54 files, 1110 tests passed)
- `bun run build` (Vite production build succeeded)
- `bun run rust:fmt:check` (passed)
- `bun run rust:clippy` (0 warnings)
- `bun run rust:test` (283 tests passed)
