# 0012. Page view and problems panel

**Date**: 2026-12-04
**Status**: Proposed

## Summary

This spec brings slice 3 of `design/prototype/HANDOFF.md` into the working app: a draggable split divider between source and page, A4 sheets with fit width, fit page, and manual zoom, the vertical right rail view bar, a floating selection toolbar in page view, a VS Code style problems panel toggled with `Ctrl+J` and clickable status bar counts, and a floating error box over the page. CodeMirror stays the single live document from spec 0002, so nothing in the rendered editor is lost. Pin and autohide controls wait for slice 4, and the AI assistant buttons ("Zapytaj" and "Napraw") are left out so no dead control appears.

## Requirements

**User stories**:
- As a student taking lecture notes in split view, I want to drag the divider between source and preview and see compiled A4 sheets with fit and zoom controls, so that I can balance source space and print layout on any screen.
- As a student writing on the rendered page, I want an A4 sheet with zoom, backdrop colour, rounded corners, and a selection toolbar, so that the page stays calm and I can format text or jump straight to source without hunting through menus.
- As a student fixing a Typst mistake, I want a floating error box with a direct jump button and a collapsible problems panel grouped by open note, so that I can read every error and warning in one place and jump straight to the right line and column.

**Acceptance criteria** (each criterion is tested in the native window, `bun run tauri dev`, at `1440 × 900` and at the narrow `760 px` breakpoint, in Polish and English, in light and dark themes):

*Split divider*
- **AC-1**: In `split` view, a 6 px wide draggable divider (`.ed-gutter`) separates the source pane and the page preview pane, showing a 1 px border line at rest and a 3 px accent line on hover, during drag, or on keyboard focus. The divider is hidden in `source` and `page` (`rendered`) views.
- **AC-2**: Dragging the divider resizes the source pane flex basis (`--split`) and divides pointer deltas by `currentCSSZoom` so the divider tracks the pointer at every UI size (`s`, `m`, `l`). The ratio clamps so neither pane shrinks below 240 CSS px (capped at 45% on narrow windows). During drag, `.editor.resizing` turns off text selection and pane pointer events.
- **AC-3**: Double clicking the divider resets the ratio to 50% / 50%. The ratio persists for the session across tab switches and view switches and is never written to disk.
- **AC-4**: The divider is keyboard accessible (`role="separator"`, `tabindex="0"`, `aria-orientation="vertical"`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`): `ArrowLeft` and `ArrowRight` step by 5 percentage points, `Home` and `End` move to the minimum and maximum limits, and `Enter` resets to 50%.

*A4 sheets, page flow, and spec 0002 reconciliation*
- **AC-5**: CodeMirror 6 stays the single live document across `source`, `split`, and `page` (`rendered`) views. Every capability from spec 0002 (in place rendered headings, lists, quotes, emphasis, strong, typeset math widgets, pasted images, links, structure keys, single source undo stack, and steady caret) keeps working. Switching views or applying a render result never loses characters, selection, or focus.
- **AC-6**: In `split` view, the right pane (`.pane-page`) replaces the old `.preview-pane` card stack and its inline `.diagnostics` block with a desk backdrop (`.pg-scroll`) holding the compiled Typst SVG pages (`session.pageUrls`) inside A4 proportioned `.pg-sheet` cards (base 794 × 1123 px) separated by 20 px gaps. Each SVG renders as an `<img>` blob URL and updating pages never focuses the preview or moves the CodeMirror caret or scroll. When no SVG pages exist yet, one empty A4 sheet placeholder shows; when a later compile fails, the last good SVG sheets remain visible.
- **AC-7**: In `page` (`rendered`) view, the live rendered CodeMirror editor (`rendered: true`, `data-page={session.pageColor}`) sits inside an A4 proportioned `.pg-sheet` (base 794 px wide, minimum 1123 px tall, inner padding 72 px top, 76 px left and right, 56 px bottom, all scaled by `--pz`) centered on the desk backdrop (`.pane-page` / `.pg-scroll`). Text sizes, margins, and math widgets scale linearly through CSS variables (`--pz`) without setting CSS `zoom` on any CodeMirror ancestor, keeping `posAtCoords`, selection rects, and caret placement exact. Clicking empty sheet space below the last line focuses CodeMirror at the end of the document. When a note grows past one A4 sheet height, subtle horizontal page break guides mark each 1123 px page interval without splitting the CodeMirror DOM.
- **AC-8**: Fit width scales sheets to `(paneWidth − 40) / 794` clamped to 25%..300% (`split` view defaults to fit width). Fit page scales sheets to `min((paneWidth − 28) / 794, (paneHeight − 28) / 1123)` clamped to 5%..300% (skipping the 25% manual zoom floor) with a 14 px thin margin so a single sheet fits whole with no scrollbar (`overflow: hidden` when one page). Multi page notes in `split` fit page mode snap one sheet at a time (`scroll-snap-type: y mandatory`, `scroll-snap-align: center`, `scroll-snap-stop: always`, dynamic vertical gap `max(28, paneHeight − 1123 × zoom)`). `page` (`rendered`) view defaults to manual 100% zoom.
- **AC-9**: Manual zoom keeps a 25% floor and a 300% ceiling, stepping through `[25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300]%` via the view bar buttons or `Ctrl+Wheel` over `.pg-scroll` (calling `preventDefault` so WebView2 does not zoom the window). Changing zoom preserves relative vertical scroll position. Fit mode and zoom persist independently per view (`split` and `page`) for the session.

*Vertical right rail view bar (`.vtb`)*
- **AC-10**: A 44 px wide vertical view bar (`.vtb`, `role="toolbar"`, `aria-orientation="vertical"`) sits in the right rail (`.rail`) beside `.editor` in `split` and `page` views and hides in `source` view and on the start and welcome pages. From top to bottom in fixed style it shows: fit width, fit page, separator, zoom in, zoom percentage button, zoom out, separator, outside backdrop toggle, rounded page corners toggle, and the slanted page counter fraction docked at the foot (`margin-top: auto`). No pin button and no autohide toggle exist in this slice.
- **AC-11**: Clicking the zoom percentage button (`.vtb-pct`) opens the shared `Menu` with header "Powiększenie" / "Zoom", check items `50%`, `75%`, `100%`, `125%`, `150%`, `200%`, a separator, and check items for fit width and fit page. Clicking an active fit mode toggles fit off and keeps the current zoom (clamped to 25%..300%).
- **AC-12**: The outside backdrop toggle (`aria-pressed`) switches `.editor[data-out]` between `"theme"` (`--color-surface-sunken`, sheet keeps its border and shadow) and `"page"` (`--page-bg`, single sheet drops its shadow; multi sheet keeps a 1 px `--page-border` ring). The rounded corners toggle (`aria-pressed`, default on) switches `.editor[data-round="1"]` (`border-radius: 10px` on `.pg-sheet`, animated over 0.15 s unless reduced motion is set). Both toggles share one session state across `split` and `page` views and use `--page-border` defined for all four page colours (`white`, `beige`, `graphite`, `oled`).
- **AC-13**: The slanted page counter fraction (`.vtb-pg`, 34 × 30 px with a 38° diagonal divider, current page top left, total pages bottom right, `title` and `aria-label` "Strona {current} z {total}" / "Page {current} of {total}") tracks scroll via `requestAnimationFrame`, resize, and compile: in `split` view it reports the compiled sheet closest to the vertical centre of `.pg-scroll` out of total compiled sheets (at least 1); in `page` view it reports the A4 page index at the vertical centre of `.pg-scroll` out of `max(1, ceil(sheetContentHeight / (1123 × zoom)))`.
- **AC-14**: Buttons in `.vtb` call `preventDefault` on `mousedown` so clicking them never steals editor focus, while every button remains reachable by Tab and activates with Enter or Space.

*Floating selection toolbar (`.float-tb`)*
- **AC-15**: In `page` (`rendered`) view, making a non empty text selection opens the floating selection toolbar (`.float-tb`, `role="toolbar"`, `position: fixed; z-index: 65`) centered 8 px above the selection (flipping 8 px below if space above is too tight, clamped inside the viewport with an 8 px margin, zoom aware). It does not appear in `source` or `split` views.
- **AC-16**: `.float-tb` contains the seven formatting icon buttons (`bold`, `italic`, `underline`, `highlight`, `code`, `inlineMath`, `link`), a 1 × 16 px separator, and the ghost button "Edytuj źródło" / "Edit source". There is no AI "Zapytaj" button. Clicking any formatting button applies the corresponding `EditorHandle` format edit to the current CodeMirror selection without losing selection on `mousedown`, then closes `.float-tb` and keeps editor focus.
- **AC-17**: Clicking "Edytuj źródło" / "Edit source" closes `.float-tb`, switches from `page` (`rendered`) view to `split` view, keeps the exact CodeMirror selection (`anchor..head`), scrolls it into view (`nearest`), and focuses the source editor.
- **AC-18**: `.float-tb` hides when the selection collapses, when typing edits the document, when `.pg-scroll` scrolls, on a click outside `.float-tb`, on tab or view switch, or on `Esc` (registered in `src/lib/layers.ts` at `"menu"` rank so one `Esc` dismisses the toolbar first).

*Problems panel (`Ctrl+J`) and interactive status bar*
- **AC-19**: Pressing `Ctrl+J` (action `toggle-problems`, window owned, default `Ctrl+J`, overridable in Settings › Skróty klawiszowe, shown in Command Palette and Shortcut Sheet) or clicking the status bar problems button toggles the Problems panel (`.problems`) in `.dock`. The window capture handler calls `preventDefault` on `Ctrl+J` so WebView2 never opens its downloads UI; verified natively via hardware `SendInput`.
- **AC-20**: The status bar error, warning, and clean indicators become one interactive `.pb-btn` button (`aria-expanded`, `aria-controls`) displaying aggregate counts across all open tabs (errors in `--color-danger`, warnings in `--color-warning`, or a check plus "Bez błędów" / "No errors" in `--color-success` when both are 0) followed by a chevron (`chevronDown` when open, `chevronUp` when closed). While open, `.pb-btn[aria-expanded="true"]` uses `--color-pressed`. When `status_bar` is off, `Ctrl+J` still opens and closes the Problems panel in `.dock`.
- **AC-21**: The Problems panel sits above the status bar inside `.dock` with content pinned to the bottom (`justify-content: flex-end`), unrolling upward over 0.18 s ease out (collapsed `height: 0; visibility: hidden; inert`, open `height: var(--pb-h, 200px)`). The 32 px header (`.pb-h`) shows "Problemy" / "Problems", the total count pill (`.on` danger background when errors > 0, warning tint when only warnings > 0), scope text "w otwartych notatkach ({count})" / "in open notes ({count})", and a close icon button.
- **AC-22**: Dragging the 5 px top edge handle (`.pb-resize`, 2 px accent line on hover, drag, or focus) resizes the panel between 90 px and `max(120, stageHeight − 160)` CSS px, dividing pointer deltas by `currentCSSZoom` so drag tracks the pointer at every UI size (`s`, `m`, `l`). Double clicking `.pb-resize` resets height to 200 px. Keyboard controls (`role="separator"`, `aria-orientation="horizontal"`): `ArrowUp` (+16 px), `ArrowDown` (−16 px), `Home` (90 px), `End` (max), `Enter` (200 px). Height holds for the session only.
- **AC-23**: Diagnostics in the Problems panel group by open tab (collapsible `.pb-file` header with chevron, note icon, title, faint path, and count badge) and show both `error` rows (danger error icon) and `warning` rows (warning icon) with message text (full message plus hints in tooltip) and 1 based location ("Wr {line}, kol {column}" / "Ln {line}, Col {column}" computed via `byteOffsetToUtf16` and `caretFromOffset`; diagnostics from an included file outside the main note show `diagnostic.file` instead of a wrong buffer line). When no open tab has diagnostics, the empty state shows a green check and "Brak problemów w otwartych notatkach." / "No problems in open notes." (or "Brak otwartych notatek." / "No open notes.").
- **AC-24**: Clicking a diagnostic row activates its tab if inactive, switches from `page` (`rendered`) view to `split` view so the source pane is visible, selects the diagnostic range (`byteOffsetToUtf16` of `start`..`end`, or places the caret at `start`) with nearest scroll, and focuses the source editor. Clicking an included file diagnostic opens that file from the opened workspace folder if reachable, or shows an info toast naming the file.

*Floating Error box (`.diag-box`)*
- **AC-25**: When the active note has at least one `error` diagnostic and the Problems panel is closed, the floating Error box (`.diag-box`, `role="status"`) appears 16 px from the left, right, and bottom edges of `.editor` (`z-index: 4`). It displays the first error's location (`Wiersz {line}, kolumna {column}` or included file name), extra error count `(+{n})` when more than one error exists, the compiler message, the reassurance line ("Strona pokazuje resztę notatki. Źródło na dysku zostaje bez zmian." / "The page shows the rest of the note. Your source file on disk stays unchanged."), and a single **Przejdź** / **Go to** button. There is no AI "Napraw" button. Opening the Problems panel hides `.diag-box`. Warnings alone never show `.diag-box`. Clicking **Przejdź** switches from `page` to `split` if needed and jumps to the first error in source.

*Responsive, themes, UI size, reduced motion, and copy*
- **AC-26**: At `1440 × 900` and `760 px` window widths, in light and dark themes (keeping `system` with no `data-theme` on `html`), at UI sizes `s`, `m`, and `l` (`.vtb`, `.problems`, `.float-tb`, `.diag-box` scale with `--ui-zoom`, while `.editor` panes stay unzoomed), and with `prefers-reduced-motion: reduce` (transitions and pop animations snap without visible motion), every surface matches *Measurements and tokens* and every new string exists in both `messages/pl.json` and `messages/en.json` and switches live on locale change.

## Decision

**Chosen option**: Option 1, sheet framed CodeMirror in `page` view plus compiled Typst SVG A4 sheets in `split` view, backed by reactive per tab diagnostics in the existing `Session` and zero new Rust commands.

The single CodeMirror 6 document from spec 0002 stays the only live editing buffer across all three views. In `split` view, the left pane shows CodeMirror source, the draggable `.ed-gutter` separates the panes, and the right `.pane-page` lays out compiled Typst SVG pages (`session.pageUrls`) as A4 sheets. In `page` (`rendered`) view, the live rendered CodeMirror editor sits inside an A4 proportioned `.pg-sheet` scaled cleanly through CSS variables (`--pz`), paired with `.float-tb` on non empty selections. Both `split` and `page` views share the 44 px `.vtb` rail on the right, the floating `.diag-box` for active errors, and the bottom `.dock` holding `.problems` above `StatusBar`.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`)

## Feature design

### Components and what changes

| File | Change |
|---|---|
| `src/lib/pageView.ts` (new, pure) | Constants (`PAGE_W`, `PAGE_H`, `PG_PAD`, `FIT_PAD`, `ZOOMS`, `ZOOM_PRESETS`, `PROBLEMS_MIN`, `PROBLEMS_DEFAULT`, `SPLIT_DEFAULT`), pure functions for split ratio clamping and keyboard stepping, zoom and fit calculations, page number calculation, and problems height clamping and keyboard stepping. Covered by `src/lib/pageView.test.ts`. |
| `src/lib/shell/PageViewBar.svelte` (new) | Vertical right rail toolbar (`.vtb`): fit width, fit page, zoom in/out, zoom percent `Menu`, outside backdrop toggle, rounded corners toggle, slanted page counter fraction (`.vtb-pg`). No pin button. |
| `src/lib/shell/SelectionToolbar.svelte` (new) | Floating selection toolbar (`.float-tb`) for `page` (`rendered`) view: seven format icon buttons plus "Edytuj źródło" / "Edit source". No AI "Zapytaj". Registers with `registerLayer("menu", ...)`. |
| `src/lib/shell/ProblemsPanel.svelte` (new) | Bottom pinned upward unrolling VS Code style problems panel (`.problems`) with draggable and keyboard accessible `.pb-resize` handle, header with count pill and close button, collapsible per tab file groups, error and warning rows, and empty states. |
| `src/lib/shell/ErrorBox.svelte` (new) | Floating `.diag-box` over `.editor` for the active note's first `error` diagnostic with **Przejdź** / **Go to**. Hidden when `session.problemsOpen` is true. No AI "Napraw". |
| `src/lib/shell/NoteStage.svelte` | Replaces `.panes` CSS grid and inline `.diagnostics` with `.mid` (`.editor` flex row + `.rail` hosting `PageViewBar`) and `.dock` (`ProblemsPanel` + `StatusBar`). Mounts `.ed-gutter`, A4 `.pg-sheet` wrapper in both `split` and `page` views, `SelectionToolbar`, and `ErrorBox`. |
| `src/lib/shell/StatusBar.svelte` | Turns the error, warning, and clean indicators into one interactive `.pb-btn` toggling `session.toggleProblems()` with aggregate open tab counts and an up/down chevron. |
| `src/lib/editor.ts` | Adds optional `onSelection?: (sel: EditorSelectionRect | null) => void` on `EditorShared` (reporting selection range and bounding viewport rect when non empty in rendered mode) and a focus at end helper for clicking empty sheet space below the last line. |
| `src/lib/state/session.svelte.ts` | Adds session state: `splitRatio`, `pageView` (`split` and `page` fit/zoom, `outside`, `round`), `problemsOpen`, `problemsHeight`, reactive `tabDiagnostics` map (`Record<number, RenderDiagnostic[]>`), `toggleProblems()`, `jumpToTabDiagnostic(tabId, diagnostic)`, `editSelectionInSource()`. |
| `src/lib/actions.ts` and `src/lib/actionLabels.ts` | Adds `toggle-problems` (`Ctrl+J`, window owned, group `view`, icon `warning`, labelKey `toggle_problems`). |
| `src/lib/ui/icons.ts` | Adds `minus`, `fitWidth`, `fitPage`, `surround` (supports optional `strokeDasharray` on `IconRect`), and `corner` from `design/prototype/js/icons.js`. |
| `src/styles/tokens.css`, `src/styles/editor.css`, `src/styles/shell.css`, `src/styles/settings.css`, `src/app.css` | Adds `--page-border` and `--page-highlight` in `tokens.css`; adds `.mid`, `.rail`, `.editor`, `.ed-gutter`, `.pane-src`, `.pane-page`, `.pg-scroll`, `.pg-pages`, `.pg-sheet`, `.vtb`, `.vtb-pct`, `.vtb-pg`, `.float-tb`, `.diag-box`, `.dock`, `.problems`, `.pb-*`, `.status .pb-btn` in `shell.css` and `editor.css`; adds `.vtb`, `.problems`, `.float-tb`, `.diag-box` to `--ui-zoom` in `settings.css`; removes the old `.panes` grid, `.diagnostics`, and 900 px stack rules from `app.css`. |

No Rust file changes and no new Tauri commands are required.

### Data model sketch

No new persisted settings keys and no disk storage changes. Every state field below is session only on `Session` (lost on restart, matching spec 0011 `sidebarWidth` and `HANDOFF.md` section 12):

| Field | Type | Default | Constraints |
|---|---|---|---|
| `splitRatio` | `number` | `0.5` | Clamped to `[min, 1 − min]` where `min = Math.min(0.45, 240 / containerCssWidth)`, rounded to 3 decimals |
| `pageView.split` | `{ fit: "width" \| "page" \| null; zoom: number }` | `{ fit: "width", zoom: 1 }` | Manual zoom `0.25..3.0`; fit page computed zoom `0.05..3.0` |
| `pageView.page` | `{ fit: "width" \| "page" \| null; zoom: number }` | `{ fit: null, zoom: 1 }` | Same clamping rules; independent of `split` |
| `pageView.outside` | `"theme" \| "page"` | `"theme"` | Shared across `split` and `page` views |
| `pageView.round` | `boolean` | `true` | Shared across `split` and `page` views |
| `problemsOpen` | `boolean` | `false` | Toggled by `Ctrl+J`, `.pb-btn`, or panel close button |
| `problemsHeight` | `number` (CSS px) | `200` | Clamped to `[90, Math.max(120, stageHeight − 160)]` |
| `tabDiagnostics` | `Record<number, RenderDiagnostic[]>` | `{}` | Updated on render apply, cleared on tab close; non visited restored tabs default to `[]` until first focused |

### API surface

Existing Tauri commands stay unchanged (`render_note` already returns `RenderResult { revision, pages, diagnostics }` where each `RenderDiagnostic` has `severity`, `file`, `start`, `end`, `message`, `hints`; `open_note` already checks the access gate when opening an included workspace file).

New internal TypeScript interfaces:

| Function / callback | Location | Key inputs | Key outputs | Errors / edge cases |
|---|---|---|---|---|
| `clampSplitRatio(ratio, widthPx)` | `src/lib/pageView.ts` | `ratio: number`, `widthPx: number` | Clamped ratio rounded to 3 decimals | Non finite input returns `0.5`; narrow width (`< 534 px`) caps `min` at `0.45` |
| `splitRatioForKey(key, ratio, widthPx)` | `src/lib/pageView.ts` | `key: string`, `ratio`, `widthPx` | Next ratio or `null` | Unhandled keys return `null` |
| `computePageZoom(state, paneWidth, paneHeight)` | `src/lib/pageView.ts` | `ViewZoomState`, viewport CSS px | Effective zoom number | Non positive dimensions return `state.zoom` clamped to `[0.25, 3]` |
| `nextZoomStep(currentZoom, direction)` | `src/lib/pageView.ts` | `currentZoom: number`, `1 \| -1` | Next preset in `ZOOMS` or `null` | At min/max returns `null` (no wrap) |
| `closestPageIndex(rects, viewportCenterY)` | `src/lib/pageView.ts` | Sheet top/bottom pairs, centre Y | 1 based page index | Empty array returns `1` |
| `pageCountForHeight(contentHeight, zoom)` | `src/lib/pageView.ts` | Scaled height px, `zoom` | `>= 1` page count | Non positive values return `1` |
| `clampProblemsHeight(height, stageHeight)` | `src/lib/pageView.ts` | `height`, `stageHeight` | Integer px in `[90, max]` | Non finite input returns `200` |
| `problemsHeightForKey(key, height, stageHeight)` | `src/lib/pageView.ts` | `key`, `height`, `stageHeight` | Next height or `null` | Unhandled keys return `null` |
| `EditorShared.onSelection` | `src/lib/editor.ts` | `sel: { from, to, rect } \| null` | Updates `SelectionToolbar` anchor | `null` when collapsed, blurred, or not in rendered mode |

### Value sourcing

| Action / surface | Value produced or displayed | Source |
|---|---|---|
| Split divider position | `--split` percentage, `aria-valuenow` | `session.splitRatio`, updated by drag delta ÷ `currentCSSZoom` or `splitRatioForKey` |
| Compiled sheets (`split`) | SVG page images and count | `session.pageUrls` from `render_note` (kept last good on error per spec 0002 AC-11) |
| Rendered sheet (`page`) | Live editable A4 prose, math, images | Single CodeMirror 6 instance (`rendered: true`), `data-page={session.pageColor}`, scaled via `--pz` |
| Zoom percentage button | `Math.round(effectiveZoom * 100) + "%"` | `computePageZoom` on active view's `pageView` entry and `.pg-scroll` `ResizeObserver` size |
| Fit width / fit page pressed state | `aria-pressed` booleans | `pageView[activeView].fit === "width"` or `"page"` |
| Outside backdrop and rounded corners | `data-out`, `data-round`, `aria-pressed` | `session.pageView.outside` and `session.pageView.round` |
| Slanted page counter (`split`) | `current` and `total` | `closestPageIndex` over `.pg-sheet` rects on `.pg-scroll` scroll; `Math.max(1, session.pageUrls.length)` |
| Slanted page counter (`page`) | `current` and `total` | Vertical centre of `.pg-scroll` divided by `1123 × zoom`; `pageCountForHeight(sheetScrollHeight, zoom)` |
| Selection toolbar anchor | `left`, `top` (px) | CodeMirror selection bounding rect (`coordsAtPos` / DOM range rect), clamped with 8 px margin and `currentCSSZoom` |
| Selection toolbar buttons | 7 format actions + Edit source | `ACTION_SPECS` icons and live shortcuts (`shortcutFor`), running `session.runEditorFormat` or `session.editSelectionInSource` |
| Status bar `.pb-btn` counts | Aggregate error and warning totals | Sum over `session.tabs` of `session.tabDiagnostics[tab.id]` by `severity`, pluralized with `wordForm` (spec 0011) |
| Problems panel header | Count pill, open note count | Total diagnostics across `session.tabs`; `session.tabs.length` |
| Problems panel groups | Tab title, path, per tab count | `session.tabs` filtered to tabs with `tabDiagnostics[tab.id].length > 0`, using `session.tabLabel(tab)` and tab `key` |
| Problem row message and hints | Message text, tooltip with hints | `RenderDiagnostic.message` and `RenderDiagnostic.hints` from `typst_engine.rs` (untranslated compiler text, spec 0002 AC-10) |
| Problem row location | `Wr {line}, kol {column}` or included file | `byteOffsetToUtf16(tabSource, diagnostic.start)` then `caretFromOffset` when `diagnostic.file` is empty or matches `renderPath(tab)`; otherwise `diagnostic.file` |
| Error box content | First error location, `(+N)`, message | First `severity === "error"` item in active tab's diagnostics; `(+N)` when error count > 1 |
| Problems panel height | `--pb-h`, `aria-valuenow` | `session.problemsHeight`, updated by drag delta ÷ `currentCSSZoom` or `problemsHeightForKey` |

### Measurements and tokens

All chrome sizes below are CSS pixels at UI size `m` and scale with `--ui-zoom` (`.vtb`, `.problems`, `.float-tb`, `.diag-box` join the `zoom: var(--ui-zoom)` list in `src/styles/settings.css`, while `.editor`, `.pane-src`, and `.pane-page` stay unzoomed). Source: `design/prototype/css/app.css`.

| Part | Measurements | Colours and tokens |
|---|---|---|
| `.mid` | `flex: 1; min-height: 0; display: flex` | none |
| `.editor` | `flex: 1; min-width: 0; min-height: 0; display: flex; position: relative` | none |
| `.pane-src` | `flex: 0 0 var(--split, 50%)` in split, `flex: 1` in source | `var(--color-surface-raised)` |
| `.ed-gutter` | `flex: none; width: 6px; margin: 0 -3px; z-index: 6; cursor: col-resize`; resting line 1 px centred; hover/drag/focus line 3 px centred (`transition: opacity 0.12s 0.08s`) | resting `var(--color-border)`; active `var(--color-accent)` |
| `.pane-page` | `flex: 1 1 0; min-width: 0; display: flex; overflow: hidden; --pz: 1` | `data-out="theme"`: `var(--color-surface-sunken)`; `data-out="page"`: `var(--page-bg)` |
| `.pg-scroll` | `flex: 1; min-width: 0; min-height: 0; overflow: auto; padding: 20px 20px 28px` (fit page: dynamic `gap/2` vertical, `14px` horizontal; `<= 760px` normal: `12px 12px 20px`) | inherits `.pane-page` |
| `.pg-pages` | `display: flex; flex-direction: column; gap: 20px` (fit page: dynamic `max(28px, paneHeight − 1123 × pz)`) | none |
| `.pg-sheet` | Base A4 `width: calc(794px * var(--pz))`, `min-height: calc(1123px * var(--pz))`, `margin: 0 auto`; `data-round="1"` sets `border-radius: 10px`; `transition: border-radius 0.15s, box-shadow 0.15s`; rendered editor inner padding `calc(72px * var(--pz)) calc(76px * var(--pz)) calc(56px * var(--pz))` | `background: var(--page-bg)`; `color: var(--page-text)`; default shadow `0 0 0 1px var(--page-border), var(--shadow-md)`; `data-out="page"` single sheet `box-shadow: none`, multi sheet `0 0 0 1px var(--page-border)` |
| `.rail` and `.vtb` | `.vtb`: `width: 44px; padding: 8px 0; gap: 2px; z-index: 5; overflow-y: auto`; separator `20 × 1px`, `margin: 4px 0` | `background: var(--color-bg)`; `border-left: 1px solid var(--color-border)`; pressed button `var(--color-accent-soft)` / `var(--color-accent-soft-text)` |
| `.vtb-pct` | `width: 38px; height: 24px; border-radius: 6px; font: 600 10.5px tabular-nums` | text `var(--color-text)`; hover / expanded `var(--color-hover)` |
| `.vtb-pg` | `width: 34px; height: 30px; margin-top: auto; font: 600 11px/1 tabular-nums`; diagonal rule `1 × 26px`, `rotate(38deg)`; `.n` `left: 4px; top: 2px`; `.d` `right: 4px; bottom: 2px` | `.n` `var(--color-text)`; `.d` `var(--color-text-muted)`; rule `var(--color-text-faint)` |
| `.float-tb` | `position: fixed; z-index: 65; gap: 2px; padding: 3px; border-radius: 9px`; separator `1 × 16px`, `margin: 0 3px`; button height `var(--control-sm)` (28 px); enter `pop-in 0.12s` | `var(--color-surface-raised)`, border `var(--color-border)`, `var(--shadow-md)` |
| `.diag-box` | `position: absolute; left: 16px; right: 16px; bottom: 16px; z-index: 4; gap: 8px; padding: 8px 12px; border-radius: 7px; font: 12px/1.4`; enter `pop-in 0.15s`; `.acts` `gap: 4px; margin-left: auto` | `var(--color-danger-soft)`, border `1px solid var(--color-danger)`, icon `var(--color-danger)`, text `var(--color-text)`, `var(--shadow-md)` |
| `.dock` and `.problems` | `.dock`: `z-index: 20; display: flex; flex-direction: column`; `.problems`: `height: 0` closed, `height: var(--pb-h, 200px)` open, `justify-content: flex-end`, `font-size: 12.5px`, `transition: height 0.18s ease-out` | `var(--color-bg)`, top border `var(--color-border)` when open, text `var(--color-text)` |
| `.pb-resize` | `top: 0; height: 5px; z-index: 3; cursor: row-resize`; active bar `top: 2px; height: 2px` | hover/drag/focus `var(--color-accent)` |
| `.pb-h` | `height: 32px; gap: 8px; padding: 0 6px 0 14px`; title `600 11px uppercase .06em`; pill `min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; 600 11px/18px`; scope `12px` | bottom border `var(--color-border)`; pill `var(--color-surface-sunken)` / `var(--color-text-muted)`; `.on` `var(--color-danger)` / `var(--color-on-danger)`; warning only pill `var(--color-warning-soft)` / `var(--color-warning)`; scope `var(--color-text-faint)` |
| `.pb-list`, `.pb-file`, `.pb-row` | list `height: calc(var(--pb-h, 200px) - 33px); padding: 4px 0 8px`; file and row `height: 24px; gap: 6px; padding: 0 14px 0 8px`; row `padding-left: 34px`; path and loc `11.5px`; badge `min-width: 18px; height: 16px; border-radius: 8px; 600 10.5px/16px` | hover `var(--color-hover)`; focus inset `1px solid var(--color-focus-ring)`; error icon `var(--color-danger)`; warning icon `var(--color-warning)`; empty check `var(--color-success)`; path and loc `var(--color-text-faint)` |
| `.status .pb-btn` | `margin-left: 2px; padding-right: 4px; gap: 5px; font-weight: 500` | `aria-expanded="true"` background `var(--color-pressed)`; trailing chevron `var(--color-text-muted)` |

New page colour tokens added to `src/styles/tokens.css` (from `design/prototype/css/app.css` lines 4 to 7):

| Page colour | `--page-border` | `--page-highlight` |
|---|---|---|
| `white` | `#e3ded3` | `#fff1a8` |
| `beige` | `#ddd0b5` | `#f6dc8a` |
| `graphite` | `#3e4146` | `#5a4a12` |
| `oled` | `#2a2a2a` | `#4d3f0f` |

### Actions and shortcuts

| Action id | Owner | Default chord | Group | Icon | Label key | Palette | Shortcut sheet | Native `SendInput` check |
|---|---|---|---|---|---|---|---|---|
| `toggle-problems` | window | `Ctrl+J` | `view` | `warning` | `toggle_problems` | yes | yes | yes (must intercept WebView2 downloads chord via capture `preventDefault`) |

`Ctrl+J` is not in spec 0010's reserved list, does not clash with any existing shortcut in `src/lib/actions.ts`, and is already valid under `src-tauri/src/settings/keys.rs` (`is_action_id` and `is_valid_combination`). Students can rebind or clear it in Settings › Skróty klawiszowe.

Non action pointer gesture: `Ctrl+Wheel` over `.pg-scroll` steps page zoom (`preventDefault` stops WebView2 browser zoom).

### Copy

Every new string for `messages/pl.json` and `messages/en.json`. Polish text matches `design/prototype/js/app.js` and `design/prototype/js/data.js` word for word. Existing keys (`st_errors_*`, `st_warnings_*`, `st_clean`, `st_caret`, `bold`, `italic`, `underline`, `fmt_highlight`, `inline_code`, `inline_math`, `insert_link`) are reused.

| Key | Polish | English |
|---|---|---|
| `split_resize_label` | Proporcje kodu i podglądu | Source and preview split ratio |
| `split_resize_title` | Przeciągnij, aby zmienić proporcje. Podwójne kliknięcie przywraca pół na pół. | Drag to resize the split. Double click restores half and half. |
| `pv_toolbar_label` | Widok strony | Page view |
| `pv_fit_width` | Strona na pełną szerokość | Fit page width |
| `pv_fit_page` | Pokaż całą stronę | Fit whole page |
| `pv_zoom_in` | Powiększ (Ctrl+kółko) | Zoom in (Ctrl+wheel) |
| `pv_zoom_out` | Pomniejsz (Ctrl+kółko) | Zoom out (Ctrl+wheel) |
| `pv_zoom_menu` | Powiększenie | Zoom |
| `pv_outside` | Tło wokół strony w kolorze strony | Match backdrop to page colour |
| `pv_round` | Zaokrąglone rogi strony | Rounded page corners |
| `pv_page_of` | Strona {current} z {total} | Page {current} of {total} |
| `float_tb_label` | Formatuj zaznaczenie | Format selection |
| `float_tb_edit_source` | Edytuj źródło | Edit source |
| `toggle_problems` | Pokaż lub zwiń panel problemów | Show or hide the problems panel |
| `pb_title` | Problemy | Problems |
| `pb_expand` | Rozwiń panel problemów ({key}) | Expand problems panel ({key}) |
| `pb_collapse` | Zwiń panel problemów ({key}) | Collapse problems panel ({key}) |
| `pb_close` | Zamknij panel problemów ({key}) | Close problems panel ({key}) |
| `pb_resize_label` | Wysokość panelu problemów | Problems panel height |
| `pb_resize_title` | Przeciągnij, aby zmienić wysokość | Drag to change height |
| `pb_scope` | w otwartych notatkach ({count}) | in open notes ({count}) |
| `pb_empty_open` | Brak problemów w otwartych notatkach. | No problems in open notes. |
| `pb_empty_none` | Brak otwartych notatek. | No open notes. |
| `pb_included_file` | Ten problem pochodzi z dołączonego pliku: {file}. | This problem comes from an included file: {file}. |
| `diag_location` | Wiersz {line}, kolumna {column} | Line {line}, column {column} |
| `diag_reassurance` | Strona pokazuje resztę notatki. Źródło na dysku zostaje bez zmian. | The page shows the rest of the note. Your source file on disk stays unchanged. |
| `diag_go` | Przejdź | Go to |

### Recorded differences from the prototype

- **No pin buttons and no autohide**: `.vtb`'s pin button, `vtb_autohide`, and the status bar pin wait for slice 4 (`ui_style: "float"`, pins, and autohide) so no dead control is rendered.
- **No AI buttons**: `.float-tb` omits **Zapytaj** (`.ai-ask`) and `.diag-box` omits **Napraw** (`aiFix`).
- **Fixed style `.vtb-pg` position**: follows the prototype's fixed style CSS (`margin-top: auto`, docked at the foot of `.vtb`); float style in slice 4 moves it to `order: -1` at the top.
- **Rendered `page` view keeps one continuous CodeMirror editor**: instead of splitting a note into separate prototype DOM `<article>` blocks with block textareas, CodeMirror 6 stays one live document inside an A4 `.pg-sheet` with subtle page break guides (spec 0002), while `split` view displays real Typst paginated SVG `.pg-sheet` cards.
- **Warnings as well as errors**: the prototype's fake renderer emits errors only. Real Typst emits both `error` and `warning` severities; the Problems panel and status bar `.pb-btn` display both, while `.diag-box` triggers on `error` only (spec 0002 AC-10).
- **Problems panel header close button**: uses the prototype's `.pb-h .grow` slot to include a keyboard accessible close icon button alongside `Ctrl+J` and `.pb-btn`.
- **Narrow `.pg-scroll` top padding**: in fixed style at `<= 760 px`, the top panel is docked above `.mid` rather than floating over it, so `.pg-scroll` uses `12px 12px 20px` padding in normal mode instead of the prototype's `56px` float top clearance.
- **Selection toolbar "Edytuj źródło"**: because CodeMirror already edits inline in `page` view, clicking "Edytuj źródło" switches `page` to `split` view with the exact source selection intact and focused.

### Key invariants

- Typst source is the truth. Zoom, fit, outside backdrop, rounded corners, and the problems panel never edit a note file.
- The page never touches disk. Opening an included file from a problem row goes through `open_note` and Rust's access gate.
- `page_color` and page view toggles never affect PDF export.
- Every new string exists in both `messages/pl.json` and `messages/en.json`.
- `system` theme leaves `data-theme` off `html`.
- No dead controls: pins, autohide, and AI buttons are omitted until their own slices.

### Security model

Local single user app with no new network or disk surface. SVG preview pages remain rendered via `<img>` blob URLs (no inline SVG script execution, spec 0002). Diagnostic messages and hints render as Svelte text nodes, never `{@html}`. Clicking an included file diagnostic calls the existing access gated `open_note` command; files outside the opened folder are refused by Rust.

### Critical test scenarios

- Drag split divider at UI size `s`, `m`, and `l`: tracks pointer without drift, clamps at 240 px minimum per pane, double click resets to 50%, keyboard arrows/Home/End/Enter work. Verifies **AC-1** to **AC-4**, **AC-26**.
- Switch between `source`, `split`, and `page` views on a multi page note with headings, math, and an image: CodeMirror buffer, selection, and undo stay intact; `split` renders compiled A4 SVG sheets with gaps; `page` renders the live CodeMirror editor inside an A4 sheet without CSS `zoom` distortion. Verifies **AC-5** to **AC-7**.
- Toggle fit width, fit page, zoom presets, zoom in/out, `Ctrl+Wheel`, outside backdrop, and rounded corners in both `split` and `page` views: fit page fits a single sheet with no scrollbar and ignores the 25% manual floor; multi page `split` snaps sheet by sheet; page counter updates on scroll; editor focus is preserved. Verifies **AC-8** to **AC-14**.
- Select text in `page` view, click Bold in `.float-tb`, then select text and click "Edytuj źródło": Bold wraps source cleanly, "Edytuj źródło" switches to `split` with the exact selection focused, and `Esc` dismisses `.float-tb`. Verifies **AC-15** to **AC-18**.
- Introduce a Typst error in one tab and a warning in another: `.diag-box` shows the first error with **Przejdź** (no "Napraw"); pressing `Ctrl+J` (native `SendInput`) opens `.problems` and hides `.diag-box`; `.pb-btn` shows aggregate counts; dragging and keyboard resizing `.pb-resize` works at all UI sizes; clicking a row in the inactive tab activates that tab, switches from `page` to `split`, and selects the diagnostic location. Verifies **AC-19** to **AC-25**.

## Build plan

Skateboard: each milestone leaves the app building, tested, and usable, and lands as one logical commit.

1. **Page view model, tokens, icons, and split divider.** Add `src/lib/pageView.ts` with unit tests (`src/lib/pageView.test.ts`), add `--page-border` and `--page-highlight` to `src/styles/tokens.css`, add the five missing icons to `src/lib/ui/icons.ts`, and replace the `.panes` grid in `src/app.css` and `NoteStage.svelte` with the flex `.editor` layout and draggable, zoom aware, keyboard accessible `.ed-gutter` divider. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, part of **AC-26**.
2. **A4 sheets and vertical right rail view bar.** Frame compiled SVG pages in `split` view as A4 `.pg-sheet` cards with gaps and slide snap fit page mode, and frame the live rendered CodeMirror editor in `page` (`rendered`) view inside an A4 `.pg-sheet` scaled via CSS variables (`--pz`) with click at end focus and page break guides. Mount `PageViewBar.svelte` (`.vtb`) in `.rail` with fit width, fit page, zoom in/out, zoom menu, `Ctrl+Wheel` zoom, outside backdrop toggle, rounded corners toggle, and scroll tracked slanted page counter fraction. Remove the old inline `.diagnostics` block from `.preview-pane`. Satisfies **AC-5**, **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-13**, **AC-14**, part of **AC-26**.
3. **Floating selection toolbar in page view.** Expose selection range and rect notifications from `EditorHandle` (`src/lib/editor.ts`), add `SelectionToolbar.svelte` (`.float-tb`) for `page` (`rendered`) view with the seven formatting buttons and "Edytuj źródło" / "Edit source" (no AI "Zapytaj"), zoom aware viewport clamping, focus preserving `mousedown`, and `Esc` layer registration. Satisfies **AC-15**, **AC-16**, **AC-17**, **AC-18**, part of **AC-26**.
4. **Problems panel (`Ctrl+J`) and interactive status bar.** Track per tab diagnostics reactively on `Session`, register `toggle-problems` on `Ctrl+J` in `src/lib/actions.ts` with native capture `preventDefault`, upgrade `StatusBar.svelte` counts into the interactive `.pb-btn` button with aggregate counts and chevron, and add `ProblemsPanel.svelte` inside `.dock` with bottom pinned upward unroll, zoom aware draggable and keyboard accessible `.pb-resize` handle, collapsible per file groups, error and warning rows, and cross tab click to jump. Satisfies **AC-19**, **AC-20**, **AC-21**, **AC-22**, **AC-23**, **AC-24**, part of **AC-26**.
5. **Floating Error box and final polish.** Add `ErrorBox.svelte` (`.diag-box`) over `.editor` for the active note's first error (hidden while Problems panel is open, no AI "Napraw") with **Przejdź** / **Go to**. Wire `.vtb`, `.problems`, `.float-tb`, and `.diag-box` into `--ui-zoom` in `src/styles/settings.css`, complete Polish and English strings in `messages/pl.json` and `messages/en.json`, and verify at `1440 × 900` and `760 px` in light and dark with reduced motion and native hardware `SendInput` for `Ctrl+J`. Satisfies **AC-25**, **AC-26**.

## Consequences

**Positive**:
- Split and page views match the approved prototype's calm A4 paper feel, zoom, fit modes, and right rail while preserving every CodeMirror editing guarantee from spec 0002.
- Errors and warnings leave the cramped preview footer and gain a dedicated VS Code style dock plus a non intrusive floating error box.
- Zero Rust changes and zero new persisted settings keep the risk surface small and fast to verify.

**Negative / tradeoffs**:
- Tabs restored at startup that have not been focused yet report no problems in the Problems panel until they are visited, avoiding heavy background compiles on startup.
- In `page` (`rendered`) view, CodeMirror renders as one continuous sheet with horizontal page break guides rather than separated physical sheet cards, because splitting a live CodeMirror buffer across multiple DOM containers would break single selection, arrow navigation, and undo.
- Compiled Typst SVGs in `split` view keep Typst's own rendered page fill and ink colours rather than CSS inverting them, so dark page colours affect the desk backdrop and the live `page` view editor without distorting coloured Typst figures.

**Neutral**:
- Spec 0011's plain text error and warning spans in `StatusBar.svelte` become the interactive `.pb-btn` button.
- The old inline `.diagnostics` section in `NoteStage.svelte` and the `@media (max-width: 900px)` vertical pane stack rule in `src/app.css` are removed.

## Deferred to later slices

| Slice | HANDOFF items left out here |
|---|---|
| 4. Float style | `ui_style: "float"`, acrylic and Mica, `.vtb` pin button and `vtb_autohide`, status bar pin, sidebar and top pins, spring dock animation, `.vtb-pg` moved to top (`order: -1`) |
| 5. Palette and organising | Palette modes (`> ? @ # :`), status bar clickable go to line, deco icons and colours, tags, search and replace |
| 6. Insert dialogs | Symbol picker, shapes, theorem blocks, link, image, and table dialogs |
| Follow up | Tab peek (hover thumbnail of a tab's first A4 sheet; needs cached or background first page SVG rendering for unvisited tabs) |
| Owner approval needed | AI assistant buttons ("Zapytaj" in `.float-tb` and "Napraw" in `.diag-box`) and AI panel |

## Follow-up

- [ ] After milestone 5, run `/check verify page view and problems panel` side by side with `design/prototype/` at `1440 × 900` and `760 px` in light and dark, including hardware `SendInput` for `Ctrl+J` and `Ctrl+Wheel`.
- [ ] Design Tab peek as a focused follow up once cached first page SVG rendering for background tabs is decided.
- [ ] Update spec 0002 and spec 0011 pointers during `/sync` once this slice ships (replacing the inline `.diagnostics` footer and plain text status bar counts).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).
