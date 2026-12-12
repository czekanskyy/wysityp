# Desktop Verification: Rendered page editor (Spec 0002) and design system (Spec 0004)

- **Date**: 2026-12-12
- **Branch**: `main` (head `1710161`)
- **Target**: Real Tauri 2 Windows desktop app (`bun run tauri dev`, WebView2 CDP on `127.0.0.1:9222`, window 1280 x 821 CSS px, device pixel ratio 1.75)
- **Result**: FAIL, then fixed (see Resolution).
  - Spec 0002 (feature 6): 11 of 12 criteria met. AC-5 failed: clicking a typeset formula did nothing (D1). Every editor change made earlier that night passed in the real window: arrows, Ctrl+A, Home and End, click and drag, and errors.
  - Spec 0004 (feature 4): 6 criteria met, 5 partly verified or replaced by later specs, none failed outright. One cosmetic finding against AC-9 (D2).
  - No console exceptions.

## How It Was Run

- The app was driven from Bun scripts over the Chrome DevTools Protocol, with real input (`Input.dispatchKeyEvent`, `Input.insertText`, `Input.dispatchMouseEvent` for clicks and drags), `Runtime.evaluate` to read the DOM and the CodeMirror state, and `Page.captureScreenshot`.
- Only the start position of some keyboard tests was placed with `view.dispatch({selection})`. Every movement under test was a real key or mouse event.
- Media emulation used `Emulation.setEmulatedMedia` for `prefers-color-scheme`, `prefers-reduced-motion`, `prefers-contrast` and `forced-colors: active`.
- `__TAURI_INTERNALS__.invoke` was used only for refusal checks: `render_note` outside the folder, `set_theme("blue")`, `set_page_color("navy")` and `get_settings`.
- Clipboard text was read from the copy and cut events and from the Windows clipboard.
- Scripts, logs and 39 screenshots are outside the repo, in the session scratch folder `verify-0002-0004\`.
- Only throwaway data was used: a workspace with `math.typ` (a formula mid line, at a line start and at a line end), `err.typ` (a formula line, then `- #foo(1)`), `struct.typ` (heading, emphasis, strong, bullets, enum, term, `#quote`, an unclosed `*`), `scratch.typ` and `long.typ` (5200 words, 588 lines, with math), plus an empty drafts folder. A test `settings.json` pointed at them.
- Rendered editor tests ran in the Strona view, the print preview in Podział.

## Spec 0002: Rendered page editor (feature 6)

| AC | Verdict | Evidence |
|---|---|---|
| AC-1 Buffer stays Typst | met | Every edit was undone, autosave wrote the restored buffer, and every seeded `.typ` file ended byte identical. Ctrl+A and Ctrl+C returned exactly the buffer. Opening, moving the caret and compiling never changed a file. |
| AC-2 Structure shown | met | Headings, prose, emphasis, strong, bullets, `1.`, term labels and quotes render with hidden markers. A paragraph the selection touches shows as source. |
| AC-3 Click opens the span in place | met (formula click: D1) | A click on rendered emphasis opened only `_kursywa_` without scrolling. Clicks past a line end and after a line start formula landed where clicked (27, 60, 40), and drags selected 9..60 and 36 to 12. None stopped inside a formula. |
| AC-4 Unclosed and error spans stay source | met | An unclosed `*` and `- #foo(1)` stay source with one error note each, matching the Problems panel. |
| AC-5 Math opens on click or arrow | **failed** | Arrow entry works. **D1**: a click on a typeset inline formula or a block formula did not move the caret, and the formula stayed an image (6 of 6 clicks). |
| AC-6 Arrows in source order | met | Right from just before `$x^2$` and Left from just after it open the formula; Shift+arrows extend the same way; formulas at a line start or end behave the same. Full Right and Left walks moved one position per key over three notes, with no skip and no stall. |
| AC-7 Selection, copy, cut, undo | met | Ctrl+A selected the whole note and Ctrl+C copied the complete source. A cut restored with one Ctrl+Z. End, Home, Ctrl+End, Ctrl+Home and their Shift forms reached the real line and note boundaries with formulas mid line, at the start and at the end. |
| AC-8 Long note | met | One letter in the 5200 word note took 4.8 to 6.3 ms of editor time against a 16 ms budget. A render arriving moved neither the caret, the scroll nor focus. |
| AC-9 Structure keys | met | Enter, Backspace, Tab and Shift+Tab behave as specified; focus stays in the editor. IME composition was not exercised. |
| AC-10 Diagnostic places | met | With an error below, an arrow still entered the formula and the error stayed. A new error typed inside the formula showed as the preview error, the error note, the banner and the status count. |
| AC-11 Print preview | met | Two pages appeared in order after `#pagebreak()`, without moving the caret, scroll or focus. `render_note` refused paths outside the folder. |
| AC-12 Fonts | met | Bundled faces with no `local()`, Polish letters in all three faces, a comma name refused with the file unchanged, an unknown family falling back to the stack. |

## Spec 0004: Design system and UI foundation (feature 4)

| AC | Verdict | Evidence |
|---|---|---|
| AC-1 Tokens | met | Live values match the export: 58 light, 58 dark and 51 shared tokens. No UI font family tokens are defined. |
| AC-2 System, light, dark | met | `system` follows an emulated light or dark Windows setting with no reload; light and dark set `data-theme` and `color-scheme`. |
| AC-3 Page tokens | met | The four page colours set the expected `--page-bg`. |
| AC-4 Focus, motion, contrast, forced colours | met (motion values superseded) | Buttons have two rings; tree rows, the root row and search hits the inset ring. Under forced colours every control in a Tab walk, including the root row, search hits, the resize handle and the sidebar edge, showed a 2px `CanvasText` outline. Reduced motion and higher contrast apply. Motion values follow spec 0009. |
| AC-5 Components and icons | met (registry grown) | All 13 components are exported, all 35 listed icons exist among 102. |
| AC-6 Single line labels | partly verified | A 93 character Polish name ellipsizes with a full title in the tab and breadcrumb; the tree row uses the spec 0011 fade. Menus, cards and segmented labels were not stressed. |
| AC-7 Gap table | partly verified | System dark, motion, contrast, focus and the palette dialog were checked; sizes and disabled hover rows were not checked one by one. |
| AC-8 Theme storage | met | The sidebar button cycles the theme and the file follows; an unknown theme is refused with the file unchanged. |
| AC-9 Page colour storage | met (D2) | Swatches write `page_color` only; an unknown colour is refused. The Typst SVG is not recoloured, but see D2. |
| AC-10 Appearance dialog | superseded | Removed by spec 0010; the Settings Wygląd controls were checked instead. |
| AC-11 Settings fields | partly verified | `get_settings` returns resolved values and keeps other keys. The PDF page fill was not checked, because the command opens an external viewer. |
| AC-12 Failure paths | partly verified | Refused writes leave the file unchanged. The UI after a failure and a startup read failure were not exercised. |

## Defects

**D1 (0002 AC-5 and AC-3, major): clicking a typeset formula did not open its source.**

1. Open `math.typ` in Strona view.
2. Press Ctrl+End.
3. Click the `x²` image, or `a+b`, `c²`, or a block `$ a/b $`.

Expected: the caret lands inside the formula and `$x^2$` shows in place. Actual: the caret did not move and the formula stayed an image. Formula widgets return true from `ignoreEvent` for mouse events, so the editor's own mousedown handler never ran; pictures worked because they listen on their own element.

**D2 (0004 AC-9, cosmetic): the print preview sheet took the page colour.**

1. Choose OLED or Grafitowa in Settings › Wygląd.
2. Open a note in Podział view.

The preview sheet sat inside `.editor[data-page]`, so its background turned black or graphite, leaving a thin dark rim around the white Typst page.

## Observations Outside the Specs

- **O1**: Down onto a line that starts with a rendered formula lands just after it, and the formula does not open.
- **O2**: during a drag the touched paragraph switches to source and covered formulas expand, so the line end moves under the pointer.
- **O3**: spec 0004 still states values later specs replaced (motion 90/160 ms, exactly 35 icons, the appearance dialog, the tree row ellipsis).
- **O4**: tabs use the browser `auto` outline and the sidebar search draws focus on its wrapper, not the two ring rule; both still show an outline under forced colours.
- **O5**: the status bar counts errors across all open notes, while spec 0011 AC-29 says the current render.
- **O6**: a note that never compiled shows a blank preview page.
- **O7**: 13 `ERR_FILE_NOT_FOUND` console errors, likely revoked blob URLs, and the known ResizeObserver loop lines in the dev log. No exceptions.
- **O8**: Typst stops at the first error, so a new error inside a formula hides a later one.

## AppData Integrity

- `%APPDATA%\app.wysityp\` was hashed and backed up before launch and restored with `robocopy /MIR` afterwards. Every started process was stopped by PID, and ports 1420 and 9222 were free.

| File | SHA-256 before | After restore | Bytes |
|---|---|---|---|
| `dictionary.txt` | `489FA317E088D6EBB08F143CDA59164B110C367759AE6DD1324D1538BC2084D5` | identical | 16 |
| `settings.json` | `D118BB7FF2E2F61BDCBB6A5E5CFB2CC52C75EAEA5BE853BBCEF8202632678493` | identical | 934 |
| `wysityp.log` | `D0BC3B38CCAF040BB3B0A8874E065408FF9785B71E123D904C4CE4820E185167` | identical | 1479 |
| `drafts\untitled.typ` | `184C2C38203D0FA581327041EA9746FBB6D7ABB2938E3C78A0E780FD07753F8E` | identical | 368 |
| `templates\CON.typ` | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | identical | 1 |

The throwaway notes ended identical to their seeds. `git status` showed only the untracked `.claude/`, and `src/bindings.ts` was not modified.

## Resolution

Both defects were fixed on `fix/formula-click`, each with a test that fails without the fix:

- **D1**: `fix(editor): open a typeset formula's source where the student clicks it`. Formula widgets and math chips open their own source on a primary press, the way pictures already did.
- **D2**: `fix(ui): keep the print preview sheet paper white on a dark page colour`, then `fix(ui): give the print preview sheet the white page ring too`.

### Follow up desktop run on `fix/formula-click`

The same procedure ran again on the fix branch, with a fresh AppData backup and the same throwaway notes.

| Check | Verdict | Evidence |
|---|---|---|
| D1, inline formulas | met | Clicks on `x²`, `a+b` and `c²` put the caret just inside (16, 29, 56) and showed the `$…$` source in place, with the scroll unchanged. |
| D1, block formula | met | A click on `$ a/b $` put the caret at 9 and showed the source. |
| D1, scrolled note | met | In `long.typ` scrolled to 9000 px, a click on a formula opened it and the scroll stayed at 9000. |
| D1, untypeset math chip | met | A click on a chip shown before its compile put the caret inside the formula. |
| Regressions | met | Arrows, Shift+arrows, Ctrl+A and Ctrl+C, End, Home, Ctrl+End and clicks or drags past a formula behaved exactly as in the first run. |
| D2, sheet background | met | On OLED and Grafitowa the sheet behind the Typst page is white, and the empty preview of a never compiled note keeps the page colour. |
| D2, sheet ring | failed, then fixed | The 1px ring still used the dark page border. The second D2 commit gives the sheet the white page ring as well; that CSS change is covered by a unit test and was not run in the app again. |

Every AppData file hashed identical after the restore, every started process was stopped, and the worktree ended clean. No console exceptions.

O1 to O8 stay open.
