# Review, feat/page-view, 2026-12-04

**Reviewed by**: Gemini 4 Hydrogen (fresh model reviewer, did not write the code)
**Scope**: 37 files, `feat/shell-restyle..feat/page-view` (merge-base `1f97383`, commits `30d2ba1..cac201b`), read against `docs/specs/0012-page-view/index.md` (`AC-1`..`AC-26`) and `docs/specs/0002-rendered-page-editor/index.md`
**Verdict**: Approve with nits

## Summary

Slice 3 implements the draggable split divider, A4 page sheets with fit and manual zoom, the vertical right rail view bar, the floating selection toolbar in `page` view, the collapsible `Ctrl+J` problems panel with an interactive status bar button, and the floating error box, with zero Rust changes and zero dead pin/autohide/AI controls. Core invariants hold: CodeMirror 6 stays the single live document reparented cleanly via a single `.editor-host` node, `--pz` scales `page` view linearly without CSS `zoom` on any CodeMirror ancestor, `Ctrl+J` captures and prevents WebView2 Downloads across overlays and `startVisible`, diagnostic locations compute against stored `sentSource`, and all 27 new strings exist with matching placeholders in both `messages/pl.json` and `messages/en.json`. Four minor edge cases and a handful of nits remain for follow-up, none blocking merge.

## Minor

### 🟡 Zoom scroll preservation triggers across `split` / `page` view switches, `src/lib/shell/NoteStage.svelte:135-158`
**Problem**: The `$effect.pre` / `$effect` pair that preserves `.pg-scroll`'s vertical scroll fraction across zoom changes compares `lastAppliedZoom` with `effectiveZoom` without checking whether `session.viewMode` changed. Because `split` defaults to `fit: "width"` and `page` defaults to `100%` manual zoom, switching between `split` and `rendered` views while `.pg-scroll` is scrolled triggers `pendingScrollRel` and writes `sc.scrollTop = pendingScrollRel * sc.scrollHeight` using the previous view's scroll ratio. Moreover, because component script `$effect` runs before template `{@attach reparentEditor}`, switching `split` → `rendered` measures `sc.scrollHeight` before `.editor-host` is inside `.pg-sheet-live` (an empty 1123 px sheet).
**Why it matters**: Switching between `split` preview and `page` view after scrolling jumps `.pg-scroll` to an unintended offset computed against the wrong view's content height.
**Suggested fix**: Track the last view mode alongside `lastAppliedZoom` and reset `pendingScrollRel` / `lastAppliedZoom` whenever `session.viewMode` changes so relative scroll preservation only runs on zoom changes within the same view.

### 🟡 Already-open CRLF workspace includes use LF text for byte offsets, `src/lib/state/session.svelte.ts:1816-1829`
**Problem**: In `jumpToTabDiagnostic`, opening an unopened workspace-included file (`1837-1843`) converts UTF-8 byte offsets against raw disk `note.text` and normalizes `\r\n` to `\n` via `editorText(note.text.slice(0, rawStart)).length`. However, when that included file is already open in another tab (`1816-1829`), `existing.text` (and `editor.getText()`) holds `\n`-normalized text, whereas `src-tauri/src/typst_engine.rs` (`BufferLoader::load` → `SystemFiles::load`) reads included files directly from disk with `\r\n`.
**Why it matters**: Clicking a diagnostic targeting an already-open CRLF included file on Windows shifts the jumped caret/selection right by one character per preceding `\r\n` line break.
**Suggested fix**: Store or reconstruct raw `\r\n` offsets (or normalize diagnostic byte offsets when an included file is read from disk) for already-open tabs whose disk line endings are CRLF.

### 🟡 Page counter `offsetTop` assumes `offsetParent` is `.editor` at `y = 0`, `src/lib/shell/NoteStage.svelte:163-172`
**Problem**: `updatePageNumber()` passes `pageSheetEl.offsetTop` as `sheetTop` to `pageIndexForScroll`. Because neither `.pg-scroll`, `.pg-pages`, nor `.pane-page` establishes a positioning context (`position: relative`), `pageSheetEl.offsetParent` resolves to `.editor`, which only equals `.pg-scroll`'s local offset while `.pane-page` starts at `y = 0` inside `.editor` (and evaluates to `0` in `jsdom`).
**Why it matters**: Any future element above `.pg-scroll` inside `.pane-page` or a `position: relative` rule on `.pg-pages` would silently skew the `page` view `.vtb-pg` counter.
**Suggested fix**: Compute `sheetTop` relative to `pgScrollEl` via `getBoundingClientRect()` (`sheetRect.top - scRect.top + sc.scrollTop`) just as the `split` branch already does, or set `position: relative` on `.pg-scroll`.

### 🟡 Changing `ui_size` while Problems panel is near max height skips re-clamping, `src/lib/shell/ProblemsPanel.svelte:111-130`
**Problem**: The `ResizeObserver` `$effect` re-clamps `session.problemsHeight` when `stageEl` resizes, and `maxHeight` (`aria-valuemax`) updates with `session.uiSize`, but `session.problemsHeight` itself is not re-clamped when `session.uiSize` increases (e.g. `m` → `l`, where `zoom: 1.15` lowers `problemsMaxHeight`).
**Why it matters**: A Problems panel dragged near its maximum height at `ui_size: "s"` or `"m"` can briefly consume more of `.stage-body` than intended after switching to `"l"` until the next resize or handle drag.
**Suggested fix**: Track `session.uiSize` in the clamping `$effect` so `session.problemsHeight` immediately clamps to the new `problemsMaxHeight`.

## Nits

- ⚪ `src/lib/shell/NoteStage.svelte:298-309`, `src/lib/shell/ProblemsPanel.svelte:152-164`: `document.body.style.cursor` is set on `pointerdown` and cleared on `pointerup`/`pointercancel`, with no `$effect` teardown fallback if the component unmounts mid-drag.
- ⚪ `src/lib/shell/NoteStage.svelte:92-96`, `src/lib/shell/SelectionToolbar.svelte:54-58`, `src/lib/shell/ProblemsPanel.svelte:51-56`: `cssZoom()` is duplicated across all three components (alongside existing copies in `src/App.svelte` and `src/lib/ui/Menu.svelte`); extracting a shared helper would trim boilerplate.
- ⚪ `src/lib/shell/ProblemsPanel.svelte:82-90`, `src/lib/shell/ErrorBox.svelte:23-30`: Both components repeat the `diagnosticApplies` + `byteOffsetToUtf16` + `caretFromOffset` location-formatting pattern.
- ⚪ `src/lib/shell/NoteStage.svelte:517-519`: `.pg-sheet-svg > img` uses `alt=""` without an `aria-label` on the sheet; fine for decorative preview, though a localized page label could improve screen-reader navigation.
- ⚪ `src/lib/shell/NoteStage.test.ts:135-188`: `NoteStage`'s scroll-driven `updatePageNumber` and zoom scroll preservation branches are only tested via `src/lib/pageView.test.ts` rather than in component tests.

## Strengths

- **Single live CodeMirror architecture**: `NoteStage.svelte` keeps one `.editor-host` node reparented via `{@attach reparentEditor}` with `requestMeasure()` and focus capture before `inert`/reparenting, preserving all spec 0002 capabilities, image/math caches, and undo history.
- **Exact coordinate math without CSS `zoom` distortion**: `page` view scales typography, indents, quotes, math widgets, and pictures linearly through `var(--pz)` while keeping `.editor` unzoomed, and `.rail`, `.float-tb`, `.diag-box`, and `.problems` properly divide pointer deltas and fixed viewport positions by `currentCSSZoom`.
- **Resilient diagnostics & security boundaries**: `tabDiagnostics` updates even on first-compile failure (`pages.length === 0`), keeps prior `sentSource` when a render result is rejected (`accept === false`), opens workspace includes strictly through access-gated `api.openNote`, and intercepts `Ctrl+J` in window capture across all overlays and `startVisible`.
- **Clean PL/EN copy & test signal**: All 27 new localization keys match spec 0012 word-for-word in both locales, `svelte-check`, `eslint`, and `prettier:check` pass with 0 errors/warnings, and 895 Vitest + 235 Rust tests pass.

## Test coverage

Configured (`vitest` + `cargo test`). Verified after final commit: `bun run check` (0 errors, 0 warnings), `bun run lint` (0 errors), `bun run format:check` (clean), `bun run test` (50 files, 895 tests passed), and `cargo test --manifest-path src-tauri/Cargo.toml` (235 tests passed). New unit and component suites (`pageView.test.ts`, `PageViewBar.test.ts`, `SelectionToolbar.test.ts`, `ProblemsPanel.test.ts`, `ErrorBox.test.ts`, `NoteStage.test.ts`, `StatusBar.test.ts`, `editor.test.ts`, `spans.test.ts`, `session.svelte.test.ts`, `actions.test.ts`, `shellMessages.test.ts`, `tokens.test.ts`) thoroughly exercise the pure math, ARIA contracts, `currentCSSZoom` scaling, `Ctrl+J` gating, `diagnosticApplies`, and `pendingJump` flows; only `NoteStage`'s `updatePageNumber` scroll handler and zoom scroll preservation rely on the `pageView.test.ts` math tests plus upcoming native `/check verify`.

## Resolution

All 4 Minor findings and Nit 1 were fixed directly in the review-fix commit (`fix(page-view): resolve code review findings`):

- **Zoom scroll preservation across view switches** (`src/lib/shell/NoteStage.svelte`): tracked `lastViewMode` alongside `lastAppliedZoom` so relative scroll preservation runs only on zoom changes within the same view mode.
- **Already-open CRLF workspace includes** (`src/lib/tabs.ts`, `src/lib/state/session.svelte.ts`, `src/lib/state/session.svelte.test.ts`): recorded `eol` (`"\r\n" | "\n"`) on `TabModel` in `createTab` and `replaceTabText`, and mapped `diagnostic.start..end` against CRLF bytes in `jumpToTabDiagnostic` for already-open includes (verified with a CRLF already-open test in `session.svelte.test.ts`).
- **Page counter `offsetTop` assumption** (`src/lib/shell/NoteStage.svelte`): computed `sheetTop` relative to `.pg-scroll` via `getBoundingClientRect()` in `updatePageNumber()`.
- **Problems panel clamping on `ui_size` increase** (`src/lib/shell/ProblemsPanel.svelte`): read `session.uiSize` inside the height-clamping `$effect` so `problemsHeight` re-clamps immediately when UI zoom grows.
- **Unmounted mid-drag cursor leak (Nit 1)** (`src/lib/shell/NoteStage.svelte`, `src/lib/shell/ProblemsPanel.svelte`): added `$effect` teardown clearing `document.body.style.cursor` if unmounted while dragging.

Nits 2–5 (`cssZoom` helper deduplication, diagnostic location formatting helper, SVG sheet `aria-label`, and component-level scroll spy test) are deferred as non-blocking follow-ups; `updatePageNumber` and zoom scroll preservation are exercised directly in Stage H native verification. All 8 CI checks passed after these fixes (895 Vitest, 235 Rust).
