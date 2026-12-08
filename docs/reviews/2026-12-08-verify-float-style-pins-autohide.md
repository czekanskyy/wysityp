# Desktop Verification: Float style, pins and autohide (Spec 0020)

- **Date**: 2026-12-08
- **Branch**: `feat/float-style-pins-autohide`
- **Target**: Real Tauri 2 Windows desktop app (`bun run tauri dev` with WebView2 CDP on port 9222)
- **Result**: 14 / 14 checks passed, zero console or runtime errors.

## Runtime Bug Caught and Fixed During Verification
- In `src/App.svelte`, reading plain class getters (`session.startVisible`, `session.statusBarOn`) inside the float `$effect` tracked `this.settings` on every `set_setting` call, tearing down and resetting `floatShowSb` right after clicking the sidebar unpin button. Wrapping those inputs in Svelte 5 `$derived` booleans (`isFloatStyle`, `floatHasNoteBars`, `floatHasStatusBar`) fixed the premature reset immediately and was re-verified live.

## Verified Acceptance Criteria
- **AC-1**: Fixed baseline leaves `data-ui` off `<html>`; float persists and restores `data-ui="float"` and `data-*-auto` on reload before mount.
- **AC-2**: Settings › Wygląd displays the two illustrated Fixed and Float cards, switches to `float`, and reveals all four autohide switches.
- **AC-3**: Command palette (`F1`) finds `Przełącz styl interfejsu` (`toggle-ui-style`) and switches `float` back to `fixed`.
- **AC-4**: Float style renders the Mica grid (`display: grid`), acrylic `blur(30px) saturate(1.25)` panels, full height pinned sidebar, rounded `8px` note card, acrylic settings modal, unclipped Top Layer colour popover (`122.9 px` tall below `header.top`), and dark glass tokens (`--glass-line: rgb(255 255 255 / 0.08)`).
- **AC-5**: All four `.pin.float-only` buttons are hidden in `fixed`, visible in `float`, and keep a freshly unpinned panel open (`sb-show`, opacity `1`) until pointer leave.
- **AC-6**: Unpinned sidebar hides (`opacity: 0`) after pointer leave even with expanded tree folders, shows `.eh-left`, and slides back in on left edge hover without overlapping pinned top (`--top-off: 133px`) or bottom (`--dock-off: 43px`) bars. Unpinned top panel stays closed over the pinned sidebar and opens cleanly over the note column with `.eh-top`.
- **AC-7**: At `760 x 700` with `prefers-reduced-motion: reduce`, there is zero horizontal overflow, `.sb` floats cleanly, `.sb-resize` is hidden, and transition duration collapses to `0.01s`.
- **AC-8**: Polish and English strings (`Przełącz styl interfejsu`, `Pin sidebar`) render cleanly with zero missing keys.

## AppData Integrity
- Backed up `C:\Users\Dominik\AppData\Roaming\app.wysityp\settings.json` before testing and restored it afterwards.
- Verified identical SHA-256 hash (`91C608B6DF20484B2B255A2453D509D8E8D359D02E6BC84C16B4755ED50C88D0`).
