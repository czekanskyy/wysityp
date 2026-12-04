# 0012. Page view and problems panel: rationale

## Context

The product owner approved the visual prototype in `design/prototype/`. `design/prototype/HANDOFF.md` sets the build order in section 18: slice 1 (settings modal, spec 0010) and slice 2 (fixed style shell, spec 0011) are shipped and accepted. Slice 3 is the page view and problems panel: the draggable split divider, A4 sheets with fit width, fit page, and zoom, the vertical right rail view bar, the floating selection toolbar, the VS Code style problems panel (`Ctrl+J`), and the floating error box.

Today the app renders three views (`source`, `split`, `rendered`) using a single CodeMirror 6 editor (spec 0002) and a CSS grid in `NoteStage.svelte`. In `split` view the divider is fixed at 50% with no drag handle, compiled Typst SVG pages sit inside plain rounded cards with no A4 zoom or fit controls, and diagnostics sit as an unstyled list below the preview pages. In `rendered` (`page`) view the CodeMirror editor fills the whole pane edge to edge with no A4 sheet frame, no zoom rail, and no selection toolbar. The status bar displays static text counts for errors and warnings, and there is no problems panel or floating error box.

The central architectural tension is reconciling the prototype's paginated A4 blocks with spec 0002's load bearing invariant: CodeMirror 6 is the single live Typst document with in place rendered prose, live typeset math SVG widgets (spec 0008), pasted images, structure keys, single selection, single undo history, and a 16 ms typing latency budget.

## Options considered

### Option 1: Sheet framed CodeMirror in `page` view plus Typst SVG A4 sheets in `split` view (chosen)

Keep CodeMirror 6 as the single live editor across all three views. In `split` view, pair the source editor with `.ed-gutter` and render compiled Typst SVG pages (`session.pageUrls`) as A4 proportioned `.pg-sheet` cards with gaps, zoom, and fit page slide snapping. In `page` (`rendered`) view, place the live rendered CodeMirror editor inside an A4 `.pg-sheet` scaled via CSS variables (`--pz`, never CSS `zoom` on the CodeMirror ancestor) with subtle page break guides and `.float-tb` on non empty selections. Share `.vtb`, `.diag-box`, and the `.dock` problems panel across views.

**Pros**:
- Keeps every spec 0002 guarantee intact (single buffer, click to source, arrows, selection, undo, typeset math, pasted images, 16 ms typing budget).
- Avoids CSS `zoom` coordinate bugs in CodeMirror `posAtCoords` and selection positioning by scaling sheet dimensions, padding, and typography linearly through CSS variables.
- Gives `split` view true Typst A4 pagination, exact print layout, and slide snap fit page mode using the SVG pages Rust already compiles.
- Requires zero new Rust commands and zero new settings keys.

**Cons**:
- `page` (`rendered`) view shows one continuous A4 sheet with horizontal page break guides rather than physically separated multi sheet cards.
- Restored tabs that have not been focused yet do not contribute diagnostics to the Problems panel until visited once.

### Option 2: Replace `page` view with prototype style HTML block rendering and per block textareas

Compile or parse Typst into separate HTML blocks split across physical A4 `<div class="pg-sheet">` cards, opening a textarea only when a block is clicked (matching `design/prototype/js/app.js`).

**Pros**:
- Matches the prototype's physical multi sheet gaps in `page` view even without compiling through Typst.

**Cons**:
- Breaks spec 0002 (AC-1, AC-6, AC-7, AC-8) and throws away shipped rendered prose, live typeset math (spec 0008), pasted images, cross block selection, arrow navigation across blocks, and unified CodeMirror undo.
- Duplicates Typst parsing in JavaScript, which `HANDOFF.md` section 15 explicitly forbids ("fake renderer in `typst.js`: do not build").

### Option 3: Make `page` view read only compiled Typst SVG pages

Render `session.pageUrls` SVGs in `page` view and require switching to `split` or `source` to type.

**Pros**:
- Identical A4 pagination between `split` and `page` views, and identical PDF output.

**Cons**:
- Violates WYSITyp's core product promise ("you type on a page that renders as you type") and removes feature 6 (spec 0002) from `page` view.
- Leaves the floating selection toolbar unable to select or format text reliably because Typst SVG pages are rendered as `<img>` blob URLs for security.

## Rationale

Option 1 is the only choice that satisfies both the approved visual design in `design/prototype/` and the core invariants of `AGENTS.md` and spec 0002. Options 2 and 3 would either discard the shipped CodeMirror rendered editor or reintroduce a fake JavaScript Typst renderer that `HANDOFF.md` forbids.

Scaling the `page` view A4 sheet via CSS variables (`--pz`) instead of CSS `zoom` follows the lesson already recorded in spec 0010 (line 232): CodeMirror's DOM measurements stay exact when no ancestor applies CSS `zoom` (replacing `zoom: var(--editor-render-scale, 1)` on `.cm-math-formula` as well). Meanwhile `.rail` (hosting `.vtb`), `.problems`, `.float-tb`, and `.diag-box` are chrome and safely join `--ui-zoom` in `settings.css`, with pointer drag handles (`.ed-gutter`, `.pb-resize`) and fixed popups (`.float-tb`) dividing by `currentCSSZoom` just like `App.svelte` and `Menu.svelte`.

Omitting `.vtb` pin buttons, autohide, and AI buttons ("Zapytaj", "Napraw") obeys the "no dead controls" rule from `ORCHESTRATOR_PROMPT.md` and keeps slice boundaries clean: slice 4 owns float style and all four pins together, and the AI assistant awaits explicit owner approval.

Keeping per tab diagnostics in reactive `Session` state without compiling unvisited background tabs on startup avoids blocking Rust's `Engine` gate with a burst of compiles at launch while still giving VS Code style multi tab grouping across every tab the student has visited.

## Inventory

How every slice 3 item in `design/prototype/` maps to spec 0012 or a later slice:

| Prototype item | Spec 0012 | Later |
|---|---|---|
| Split divider `.ed-gutter`, double click reset, keyboard | AC-1 to AC-4 | |
| A4 `.pg-sheet`, gaps, outside colour, rounded corners | AC-6, AC-7, AC-12 | |
| Fit width, fit page (slide snap, skip 25% floor), manual zoom, `Ctrl+Wheel` | AC-8, AC-9 | |
| Vertical right rail `.vtb`, zoom menu, slanted page fraction `.vtb-pg` | AC-10 to AC-14 | |
| `.vtb` pin button, `vtb_autohide`, `.vtb-pg` at top | | slice 4 |
| Floating selection toolbar `.float-tb` (7 formats + Edytuj źródło) | AC-15 to AC-18 | |
| `.float-tb` "Zapytaj" AI button | | AI slice (needs owner approval) |
| Problems panel `.problems` (`Ctrl+J`), `.pb-resize`, grouped by note, click to jump | AC-19, AC-21 to AC-24 | |
| Interactive status bar `.pb-btn` with counts and chevron | AC-20 | |
| Status bar pin button, `status_autohide` | | slice 4 |
| Floating error box `.diag-box` with **Przejdź** | AC-25 | |
| `.diag-box` "Napraw" AI button | | AI slice (needs owner approval) |
| Tab peek hover thumbnail | | follow up after slice 3 |
