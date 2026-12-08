# Code Review: Float style, pins and autohide (Spec 0020)

- **Date**: 2026-12-08
- **Branch**: `feat/float-style-pins-autohide`
- **Reviewer model**: Claude Opus 5.5 (fresh model, read only)
- **Outcome**: All High, Medium, and actionable Low findings resolved before merge.

## Resolved Findings

### High
1. **Unpinned sidebar stayed open when tree folders were expanded** (`src/styles/shell.css`): `:has(..., [aria-expanded="true"])` matched expanded workspace root and folder tree items. Fixed by scoping all hide and edge hint selectors to `[aria-haspopup][aria-expanded="true"]`.
2. **Colour popover clipped inside acrylic top header** (`src/lib/ui/Popover.svelte`, `src/styles/shell.css`): `backdrop-filter` and `overflow: hidden` on `header.top` trapped fixed descendants. Fixed by promoting `Popover` into the browser Top Layer via `popover="manual"` and `showPopover()` (matching `Menu.svelte`), with `.pop[popover]` margin/inset reset.

### Medium
3. **Narrow window + float + unpinned sidebar collapsed permanently on click or Esc** (`src/App.svelte`): Introduced `overlaySbOpen` derived state and `dismissOverlaySidebar()` so Esc or clicking the note closes a revealed float sidebar via `setFloatShow("sb", false)` without permanently collapsing it.
4. **Collapsed sidebar had no on screen restore button in float mode** (`src/styles/shell.css`): Scoped `.sb-edge` hiding to `.shell:not(.no-sb) > .sb-edge` and styled `.shell.no-sb > .sb-edge` as a frosted glass pill.
5. **Problems panel height limit measured `display: contents` container** (`src/lib/shell/NoteStage.svelte`): Passed the enclosing `.shell` element to `ProblemsPanel` while in float style.
6. **Pinning a hovered panel flickered before docking** (`src/lib/state/session.svelte.ts`): Updated `setPanelAutohide` to keep `floatShow*` active immediately when unpinning and clear it only after `setSetting` resolves when pinning.

### Low
7. Cleared `floatShow*` flags on effect cleanup and sidebar collapse (`src/App.svelte`, `src/lib/shell/NoteStage.svelte`).
8. Scoped open menu checks inside hide timers to each panel's own subtree (`src/App.svelte`, `src/lib/shell/NoteStage.svelte`).
9. Completed reduced motion overrides with `transition-delay: 0s !important` and edge hints (`src/styles/shell.css`).
10. Hid `.sb-resize` at `max-width: 760px` in float style (`src/styles/shell.css`) and fixed `pinTip || pinLabel` fallback in `src/lib/ui/Sidebar.svelte`.
