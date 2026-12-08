# 0020. Float style, pins and autohide

**Date**: 2026-12-08
**Status**: Approved

## Summary

This spec adds the second approved UI style (`float`, frosted acrylic panels over a Mica-like backdrop) along with pin controls and edge-triggered autohide for the four panels around the note (sidebar, top panel, page view bar, and bottom dock), fulfilling scope feature #29 from `design/prototype/HANDOFF.md` section 5. The five settings keys (`ui_style`, `top_autohide`, `sb_autohide`, `status_autohide`, `vtb_autohide`) already exist in Rust (`src-tauri/src/settings.rs` and `keys.rs`, spec 0010); this feature wires them into the DOM (`html[data-ui="float"]`, `data-top-auto`, `data-sb-auto`, `data-status-auto`, `data-vtb-auto`), Settings › Appearance (with mini window drawings and autohide switches), the command palette (`toggle-ui-style`), pin buttons on each of the four panels, and pointer/keyboard reveal behavior.

## Requirements

**User stories**:
- As a student writing lecture notes, I want to switch between `fixed` (solid edge-docked bars) and `float` (acrylic panels over a Mica backdrop) from Settings › Wygląd or the command palette.
- As a student in float style, I want a pin button on each of the four panels (sidebar, top panel, page view bar, status bar) so a pinned panel docks and reserves grid space while an unpinned panel floats over the note and hides quietly at its edge until my pointer approaches or keyboard focus enters it.
- As a student, I want a pinned sidebar to run the full window height and unpinned top/bottom bars to sit beside a pinned sidebar (never covering it), and an unpinned sidebar to keep clear of pinned top and bottom bars.
- As a student, I want the float layout, acrylic popups, pins, and autohide to work cleanly in both light and dark themes (including `system` theme), in Polish and English, at `1440 × 900` and narrow `760 px` windows, and to respect `prefers-reduced-motion: reduce`.

## Architecture & Decisions

1. **Settings & DOM reflection (`src/lib/appearance.ts`, `src/main.ts`, `src/lib/state/session.svelte.ts`)**:
   - Mirror `ui_style` (`"fixed"` | `"float"`) to `document.documentElement.dataset.ui` (`"float"` when float, removed or `"fixed"` when fixed — we set `data-ui="float"` for float and remove `data-ui` for fixed so fixed stays zero-overhead and `html[data-ui="float"]` matches cleanly).
   - Mirror the four booleans to boolean attributes on `<html>`: `data-top-auto`, `data-sb-auto`, `data-status-auto`, `data-vtb-auto` (toggled via `toggleAttribute` regardless of style, with float CSS rules scoped to `html[data-ui="float"]` so fixed style stays unchanged, matching `design/prototype/css/app.css`).
   - Apply all five attributes before Svelte mounts in `src/main.ts` so there is zero flash of wrong style on startup.
   - Dark glass overrides must work BOTH when `html[data-theme="dark"]` is explicitly set AND when `theme === "system"` (`html:not([data-theme])`) with `@media (prefers-color-scheme: dark)`, preserving the `AGENTS.md` invariant that `system` leaves `data-theme` off `html`.

2. **Float grid layout & acrylic surfaces (`src/styles/shell.css`, `src/styles/ui.css`, `src/styles/settings.css`)**:
   - Wrap `TabStrip`, `TopBar`, and `EditorToolbar` inside `<header class="top">` in `NoteStage.svelte`.
   - Wrap banners + `.editor` cleanly so `.editor` (the note card) sits in grid area `2 / 2` with `border-radius: var(--glass-r)` and `box-shadow: var(--card-shadow)`, while `.top` spans `1 / 2 / 2 / 4`, `.sb` spans `1 / 1 / -1 / 2` (full height), `.rail` sits at `2 / 3`, and `.dock` spans `3 / 2 / 4 / 4`.
   - On Start page / Welcome (`session.startVisible`), `.stage` sits cleanly in `1 / 2 / -1 / -1` as a rounded surface card on the Mica backdrop so both start surfaces look native in float style.
   - Acrylic backdrop (`backdrop-filter: var(--glass-blur)` + subtle SVG fractal noise + translucent glass fill + spring animations) applies to `.top`, `.shell > .sb`, `.vtb`, `.dock`, `.float-tb`, `.menu`, `.pop`, `.dlg`, `.st-modal`, `.toast`, `.diag-box`.
   - `prefers-reduced-motion: reduce` collapses panel transitions and popup spring animations to `0.01s`.

3. **Pins & autohide proximity reveal**:
   - Add `pin` and `pinOff` SVG icons from `design/prototype/js/icons.js` to `src/lib/ui/icons.ts`.
   - Each of the four panels gets a `.pin.float-only` toggle button (`aria-pressed={pinned}`, tooltip explaining pin/unpin, hidden in fixed style via `html:not([data-ui="float"]) .float-only { display: none; }`):
     - Sidebar head (`Sidebar.svelte`, beside New Note button): toggles `sb_autohide`.
     - Top panel (`TabStrip.svelte`, in `.tab-act` beside More): toggles `top_autohide`.
     - Page view bar (`PageViewBar.svelte`, at bottom of `.vtb`): toggles `vtb_autohide`.
     - Status bar (`StatusBar.svelte`, after problems button): toggles `status_autohide`.
   - When a user unpins a panel via its pin button, keep that panel revealed (`top-show` / `sb-show` / `dock-show` / `vtb-show`) until the pointer leaves it, so it never vanishes instantaneously under the cursor.
   - Edge proximity reveal (`App.svelte` / `NoteStage.svelte`):
     - Measure pinned `.top` and `.dock` heights via `ResizeObserver` and set `--top-off` and `--dock-off` on `.shell` so an unpinned sidebar sits cleanly between pinned top/bottom bars and never covers them.
     - Unpinned `.top` and `.dock` occupy `grid-area: 1 / 2 / -1 / 3` (`position: absolute; left: 0; right: 0`), so they stay strictly within the note column and never cover a pinned sidebar.
     - Hovering near the top edge (within 28 px, or panel height + 24 px while shown, strictly over the note column X bounds), left edge (within 24 px, or sidebar width + 24 px while shown, strictly between `--top-off` and `--dock-off`), bottom edge (within 36 px, or dock height + 28 px while shown, over the note column X bounds), or right preview edge (within 96 px of `.pane-page` right edge) reveals the corresponding panel; leaving hides it after a 450 ms grace timer unless an overlay/menu is open or keyboard focus is inside the panel.
     - Thin edge hint pills (`.eh-top`, `.eh-left`, `.dock-hint`, and `.rail::after`) indicate where unpinned panels wait and fade out while the panel is revealed.
   - Narrow viewport (`<= 760 px`): sidebar stays a clean glass overlay (`left: 8px; top: calc(8px + var(--top-off, 0px)); bottom: calc(8px + var(--dock-off, 0px))`), toggleable via `Ctrl+Alt+B` / edge reveal without horizontal overflow.

4. **Settings › Wygląd controls & Command Palette action**:
   - In `SettingsModal.svelte` (Appearance section, between Page colour and Layout), add **Styl interfejsu** (`Interface style`) with two illustrated radio cards (`.uis`, `.ui-opt`, `.ui-pv.fixed`, `.ui-pv.float`): **Stały** (`Fixed`) and **Pływający** (`Float`).
   - When `ui_style === "float"`, reveal the four autohide switches inside a `.cd` card right below the radio group (`top_autohide`, `sb_autohide`, `status_autohide`, `vtb_autohide`) with explanatory Polish & English descriptions.
   - Add action `toggle-ui-style` (**Przełącz styl interfejsu** / **Toggle interface style**) in `src/lib/actions.ts` under group `view` (no default shortcut, rebindable in Shortcuts settings) and wire it in `Session.perform`.

## Acceptance Criteria

- **AC-1**: `ui_style` (`fixed` | `float`) and the four autohide keys (`top_autohide`, `sb_autohide`, `status_autohide`, `vtb_autohide`) apply on startup before mount (`src/main.ts`) and live on change, mirroring `data-ui="float"` and `data-*-auto` attributes on `<html>`.
- **AC-2**: Settings › Wygląd displays the illustrated `Fixed` / `Float` radio cards; choosing `Float` persists `ui_style: "float"` via `set_setting` and displays the four autohide switches.
- **AC-3**: Command palette includes `toggle-ui-style` (`Przełącz styl interfejsu` / `Toggle interface style`), which toggles `fixed` ↔ `float` and persists via `set_setting`.
- **AC-4**: In `float` style, the shell switches to the Mica grid with acrylic glass `.sb` (full height when pinned), `.top`, `.editor` card, `.rail`/`.vtb`, `.dock`, and acrylic overlays/modals/toasts in both light and dark themes (including `theme: "system"` dark mode).
- **AC-5**: Each of the four panels renders its `.pin.float-only` button (visible only in `float` style) with `aria-pressed` reflecting pinned state (`!autohide`), toggling the corresponding `*_autohide` setting via `set_setting` and keeping a freshly unpinned panel visible until pointer leave.
- **AC-6**: Unpinned panels hide off-edge with subtle edge hints, slide back in on pointer proximity or keyboard focus / open menu / open problems panel, never overlap a pinned panel (`--top-off`, `--dock-off`, note-column bounds), and hide again after leaving.
- **AC-7**: Narrow windows (`<= 760 px`) and `prefers-reduced-motion: reduce` work cleanly without horizontal overflow or stuck panels.
- **AC-8**: Every new UI string exists in both `messages/pl.json` and `messages/en.json` with matching placeholders and tests.
