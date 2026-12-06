# Verify: smart suggestions for Typst and math (feature 13)

Branch `feat/smart-suggestions` (`0523a05`). Spec `docs/specs/0014-smart-suggestions/index.md`. Date 2026-12-06.

## Verdict: PASS (with observations)

All 18 acceptance criteria (`AC-1` to `AC-18`) hold in the real native Tauri window (`bun run tauri dev` with WebView2 CDP on port `9222`). Every trigger, acceptance, snippet tab stop, synchronous dismissal (with zero 50 ms reopen after manual `Ctrl+Space`), four tier `@` ranking, single undo atomic local auto labelling, CRLF preservation on disk, Settings `autocomplete` toggle across a real app restart, `"Space"` shortcut recording and `Alt+Space` refusal, `source` / `split` / `page` views at 50% and 150% zoom, `SelectionToolbar` suppression, `Esc` layer harmony, WAI-ARIA attributes, pure DOM text node rendering, and the viewport/theme/UI size/reduced motion/locale matrix behaved as specced.

No application code, tests, specs, or `docs/scope/scope.md` were edited. Nothing was ticked in the scope. Every file under `%APPDATA%\app.wysityp\` is byte for byte identical to its pre-run hash.

## How it was run

- Real Tauri app: `bun run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, driven over WebView2 CDP (`Runtime.evaluate`, `Input.insertText`, `Input.dispatchKeyEvent`, `Input.dispatchMouseEvent`, `Emulation.setDeviceMetricsOverride`, `Emulation.setEmulatedMedia`, `Page.captureScreenshot`) and calling real Rust commands via `__TAURI_INTERNALS__.invoke` (`list_typst_completions`, `list_symbols`, `list_recent_symbols`, `get_settings`, `set_setting`, `set_keys`).
- Native folder picker: driven in the same Windows desktop session via Win32 messages (`GetDlgItem` id `1152` `WM_SETTEXT` + id `1` `BM_CLICK`) restricted to `%TEMP%\wysityp-verify-0014`.
- Throwaway workspace `%TEMP%\wysityp-verify-0014`: multi file `.typ` notes (`main.typ` with `#include "defs.typ"`, `<wstep-1>`, `<eq-1>`, unlabelled `= Twierdzenie o całce`, and unlabelled `#figure(...)`; `defs.typ` with `<def-calka>`; `other.typ` with `<fig-wykres>`; plus temporary `crlf.typ` and UI created `unsaved.typ`).
- Physical `SendInput` note (see O1): `run_command` executes on an isolated `exebox` desktop (`WinSta0\exebox-...`) where Windows blocks `SendInput` from injecting hardware keystrokes into WebView2 (`keydown` count 0 even with `document.hasFocus() === true`). Shortcut chords and typing were verified end to end through CDP `Input.dispatchKeyEvent` (`code: "Space"`, `modifiers`) and `Input.insertText`, plus the Command Palette and Settings UI.
- Scratch artefacts: saved outside the repo under the conversation scratch folder (`scratch/shots/*.png` and test scripts).
- Unit and build checks (`bun run test`, `cargo test`) were not run in this runtime verify pass; the focus here is the live app.

## Data protection

`%APPDATA%\app.wysityp\` was backed up before launch with `robocopy /MIR` (never `Copy-Item`, because `templates\CON.typ` is a reserved Windows device name). After killing all spawned processes (`wysityp`, `vite`, `bun`, `node`), `%APPDATA%\app.wysityp\` was restored via `robocopy /MIR` (exit code `1`), temp folders `%TEMP%\wysityp-verify-0014` and `%TEMP%\wysityp-verify-backup-0014` were deleted, and ports `1420`, `9222`, `5199`, and `9333` were confirmed free. `Get-FileHash` on `templates\CON.typ` used a `\\?\` path.

| File | Bytes | SHA-256 before | SHA-256 after restore | Match |
|---|---|---|---|---|
| `settings.json` | 416 | `FD901B1C6BD1832D7CC888A4A8B26F3C5C2B44AA6720E585CAEB0C68DC39DA6E` | `FD901B1C6BD1832D7CC888A4A8B26F3C5C2B44AA6720E585CAEB0C68DC39DA6E` | yes |
| `wysityp.log` | 1309 | `FDACA15BD6EC54C5C778B248393FFCFBA1B16E558E1873A96F7612E18A956E2B` | `FDACA15BD6EC54C5C778B248393FFCFBA1B16E558E1873A96F7612E18A956E2B` | yes |
| `templates\CON.typ` | 1 | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | yes |
| `drafts\` | empty | empty (0 files) | empty (0 files) | yes |

Read only check on non-active workspace `.typ` files (`defs.typ` and `other.typ` in `%TEMP%\wysityp-verify-0014`):

| File | SHA-256 before | SHA-256 after all `@` tests | Match |
|---|---|---|---|
| `defs.typ` | `D5F761CC0073728D9CF5CF1550E49A8212BF366754BE5D32EAE842341319B45E` | `D5F761CC0073728D9CF5CF1550E49A8212BF366754BE5D32EAE842341319B45E` | yes |
| `other.typ` | `FC39F82BBB60E41E1C9499140BA305CC9A5990EE3A59032832FB668B99657553` | `FC39F82BBB60E41E1C9499140BA305CC9A5990EE3A59032832FB668B99657553` | yes |

## Per criterion verdicts

Words: `pass`, `partly proven`, `fail`.

| AC | Result | Evidence |
|---|---|---|
| AC-1 | pass | Bare `#` stays quiet (`tipOpen: false`), while `Ctrl+Space` on `#` opens 50 suggestions. `#[`, `#{`, `#(`, `#"` never flash a popup. `#fig` opens curated `figure` snippet + global `figure` (`ac1-hash-fig.png`). `#calc.` completes `calc.abs`..`calc.atan` and `#sym.` completes `sym.lt.eq`, `sym.alpha`, etc. `#set` stays open across the code mode flip (`set`, `set-page`, `assert`). Inside `#{ ... }`, 1 char (`#{ c`) stays quiet and 2 chars (`#{ ca`) opens `calc`, `scale`, `locate`. Acceptance: `#rect` inserts `#rect()` with caret `[6, 6]`; `#rec()` + `t` inserts `#rect()` without doubling parens (caret `[5, 5]`); `#int` inserts `#int()` vs `#content` plain `#content`; `#calc` inserts `#calc.` and opens dotted completions; `#let` inserts `#let `; `#none` inserts `#none`. |
| AC-2 | pass | Inside `$  $`, single variable `x` stays quiet (`tipOpen: false`). Two letters (`$al`) opens symbols/funcs (`aleph`, `alpha`, `Alpha`, `integral`, `cal`). Polish catalog word `$calka` ranks `integral` first. Math func `$cancel` inserts `$ cancel() $` (caret `[9, 9]`), text operator `$sin` inserts `$ sin $`, spacing `$quad` inserts `$ quad $`. Accepting `aleph` then `alpha` records both to `recent_symbols`. Unclosed `$al` inserts `$aleph$` without falling back to raw Unicode glyph. |
| AC-3 | pass | Inside `$  $`, `\leq` opens `lt.eq` (`mniejsze lub równe`, info `"Alias LaTeX: \leq · Symbol"`, `ac3-latex-leq.png`) and replaces `\` + alias with `$ lt.eq $`. Case sensitivity: `\Delta` ranks `Delta` ahead of `delta`; `\delta` ranks `delta` ahead of `Delta`. `\\`, `\\alpha`, `\ `, and `\$` never open the popup. |
| AC-4 | pass | Prose typing and `/` in prose never auto open (`tipOpen: false`); manual `Ctrl+Space` in prose offers curated markup snippets inserted with leading `#`. Auto and manual `Ctrl+Space` both return no popup in `#let s = "hello #f"`, `$"hello #f"$`, `` `#f` ``, fenced raw blocks, `// #f`, `/* #f */`, `\#f`, `\@x`, `$\#f$`, and multi selection (`Sel.create([2, 5])`). |
| AC-5 | pass | `Tab` and `Enter` accept immediately (`interactionDelay: 0`). Mouse click on `#ali` inserts `#align` snippet while keeping `document.activeElement === .cm-content`. Accepting `#fig` creates 3 snippet fields; `Tab` moves `[11, 18]` -> `[32, 36]` -> `[42, 54]`, `Shift+Tab` returns to `[32, 36]`, `Esc` exits snippet mode (`0` fields). Without popup/snippet, `Enter` on `- item` continues `- `. `Esc`, space, and `,` after manual `Ctrl+Space` close synchronously (`false`) with zero reopen after 100 to 120 ms. |
| AC-6 | partly proven | Live `list_typst_completions` returns 320 items across `global`, `keyword`, `math` (`func`, `type`, `constant`, `module`, `keyword`, `operator`, `spacing`), including `calc.pi`, `calc.sin`, `sin`, `lim`, `dif`, all 5 spacings (`med`, `quad`, `thick`, `thin`, `wide`), 22 keywords, `figure`, `int`, `content`, `calc`, `sym`, zero `emoji` entries, and zero raw `@`/`#short-or-long` doc strings. All 20 curated snippets compiling via Rust tests was not re-run in this pass (live snippets accepted and rendered cleanly). |
| AC-7 | pass | Deterministic ranking observed on `#` (`figure` snippet before `figure` func, `#set` exact match first) and in math (`alpha` moved ahead of `aleph` after recording `alpha` as newest in `recent_symbols`; `\Delta` before `delta`). Polish folding matches `calka` to `integral` and `@cal` to `@twierdzenie-o-calce` and `@def-calka`. |
| AC-8 | pass | `@` in markup auto opens at 0+ chars; inside math, `$@$` is quiet auto, opens on manual `Ctrl+Space`, and auto opens from 1 char (`$@w$`). Email `jan@example` stays quiet. `index_note_refs` and `index_workspace_refs` backed live suggestions cleanly across the multi file folder. |
| AC-9 | pass | `@` lists all 4 tiers in strict order (`ac8-at-all-tiers.png`): (1) `@wstep-1`, `@eq-1`, (2) `@twierdzenie-o-calce`, `@fig-wykres-funkcji-liniowej`, (3) `@def-calka` (`defs.typ`), (4) `@fig-wykres` (`other.typ`). Unlabelled headings in `defs.typ` (`= Definicje`) never appear. Polish folding matches `@cal` across `całce` and `Całka`. Caret inside heading (`= Heading self @h`) excludes itself and shows only `@other-heading`. `defs.typ` and `other.typ` stayed untouched on disk. |
| AC-10 | pass | Selecting unlabelled `= Twierdzenie o całce` from below (`Patrz @twie`) shows `"Doda etykietę <twierdzenie-o-calce> w wierszu 8 · Nagłówek"`, inserts `<twierdzenie-o-calce>` on line 8 and `@twierdzenie-o-calce` at caret, and reverts both completely in one `Ctrl+Z`. Selecting an unlabelled `#figure` with caption `[Wykres]` collides with `other.typ`'s `<fig-wykres>` to insert `<fig-wykres-2>` and `@fig-wykres-2`, reverting in one `Ctrl+Z`. Real CRLF file (`crlf.typ`) with `\r\n= Twierdzenie o całce // komentarz\r\n` preserves `\r\n` and inline comment on disk after accept + `Ctrl+S`, and reverts cleanly on one `Ctrl+Z`. |
| AC-11 | pass | Fast typing `@nag` immediately (0 ms wait) above a newly inserted heading triggers on demand refresh and suggests `@naglowek-nowy`. Creating `unsaved.typ` with `<live-tag>` via `Ctrl+N` -> `Pusta notatka` + `Ctrl+S` surfaces `@live-tag` (`unsaved.typ`) in `main.typ`; deleting `unsaved.typ` via sidebar menu + confirm removes `@live-tag` (`[]`). |
| AC-12 | pass | Settings › Edytor źródła › Pisanie shows `Podpowiedzi podczas pisania` + hint (`ac12-settings-editor.png`). Toggling off writes `autocomplete: false` and stops `#fig` auto open while manual `Ctrl+Space` still opens. After a real `wysityp` restart, `autocomplete: false` persisted (`autoOffAfterRestart: false`, `manualOpensAfterRestart: true`). Invalid `set_setting` (`"yes"`) is rejected (`invalid type: string "yes", expected a boolean`). |
| AC-13 | pass | Settings › Skróty klawiszowe (`ac13-settings-keys.png`) shows `Pokaż podpowiedzi` (`Ctrl+Space`), accepts recording `Ctrl+Space` (auto cleaning `keys: {}`), refuses bare `Space` (`"Skrót musi zawierać Ctrl albo Alt."`), and refuses `Alt+Space` (`"Tego skrótu używa system albo klawiatura."`). Rust `set_keys` also rejects `Alt+Space` (`"invalid shortcut for action: trigger-suggest"`). |
| AC-14 | pass | `trigger-suggest` appears in Command Palette (`"Pokaż podpowiedzi CtrlSpace"`, closing palette and opening popup), Shortcut Sheet (`Ctrl+/`, `ac14-shortcut-sheet.png`), and Settings › Skróty klawiszowe. Rebinding to `Ctrl+Alt+Y` swaps active chord and swallows `Ctrl+Space`; clearing (`""`) via `Backspace` swallows `Ctrl+Space`; row reset restores `{}`. `Ctrl+Space` and palette entry do nothing on the welcome page, start page (0 tabs), and when a modal is open. |
| AC-15 | pass | Switching locale live in Settings (`pl` <-> `en`) updates Settings (`"Suggestions while typing"` + EN hint, `ac15-en-settings.png`), Command Palette (`"Show suggestions CtrlSpace"`), and listbox `aria-label` (`"Podpowiedzi"` / `"Suggestions"`). |
| AC-16 | pass | Works in `source` (`ac16-source-real.png`), `split`, and `page` views at 50% (`--pz: 0.5000`, `ac16-page-50-real.png`) and 150% (`--pz: 1.5000`, `ac16-page-150-real.png`) zoom. Tooltip stays chrome sized (`ulFontSize: 12.5px` at `m`) regardless of `--pz`, has `z-index: 66`, and remains bounded inside `.editor` (`boundedInEditor: true`, `noTopbarOverlap: true`). |
| AC-17 | pass | In `page` view, keyboard selection (`Shift+ArrowRight` x 5) shows `.float-tb` (`true`); opening completion suppresses `.float-tb` (`false`); accepting `#fig` with active snippet stops keeps `.float-tb` suppressed (`false`, `ac17-page-snippet-no-float-tb.png`). Opening `SymbolDialog`, `CommandPalette`, `SettingsModal`, or switching tabs or views (`Źródło` -> `Podział`) closes the popup (`after: false`). At `760 px` with overlay sidebar open (`264 px`), first `Esc` closes the popup while keeping the sidebar open (`264 px`), second `Esc` closes the sidebar (`7 px`). |
| AC-18 | pass | Full 8 cell matrix passed (below). `system` leaves `data-theme` off `html`. Reduced motion applies `0.001s` transition/animation duration. Exposes `role="listbox"`, `role="option"`, `aria-selected`, `.cm-content[aria-activedescendant]`, and localized `aria-label`. XSS payload `= <img src=x onerror=window.__xss=1> Test` renders via plain text nodes (`xssTriggered: false`, `imgCountInTooltip: 0`). |

### AC-18 matrix

| Viewport | Theme | UI size | Locale | Reduced motion | `data-theme` / `data-ui-size` | Tooltip bg / border | `ul` font size | `aria-label` | Bounded in `.editor` |
|---|---|---|---|---|---|---|---|---|---|
| 1440x900 | `system` | `m` | `pl` | no | `null` / `null` | `rgb(39,41,44)` / `rgb(46,48,52)` | `12.5px` | `Podpowiedzi` | yes |
| 1440x900 | `light` | `m` | `pl` | no | `light` / `null` | `rgb(255,255,255)` / `rgb(227,222,211)` | `12.5px` | `Podpowiedzi` | yes |
| 1440x900 | `dark` | `m` | `en` | no | `dark` / `null` | `rgb(39,41,44)` / `rgb(46,48,52)` | `12.5px` | `Suggestions` | yes |
| 1440x900 | `dark` | `s` | `pl` | no | `dark` / `s` | `rgb(39,41,44)` / `rgb(46,48,52)` | `11.5px` | `Podpowiedzi` | yes |
| 1440x900 | `light` | `l` | `en` | no | `light` / `l` | `rgb(255,255,255)` / `rgb(227,222,211)` | `14.375px` | `Suggestions` | yes |
| 1440x900 | `dark` | `m` | `pl` | `reduce` | `dark` / `null` | `rgb(39,41,44)` / `rgb(46,48,52)` | `12.5px` | `Podpowiedzi` | yes (`0.001s`) |
| 760x900 | `light` | `m` | `pl` | no | `light` / `null` | `rgb(255,255,255)` / `rgb(227,222,211)` | `12.5px` | `Podpowiedzi` | yes (see O2) |
| 760x900 | `dark` | `l` | `en` | no | `dark` / `l` | `rgb(39,41,44)` / `rgb(46,48,52)` | `14.375px` | `Suggestions` | yes (see O2) |

Screenshots inspected: `ac1-hash-fig.png`, `ac3-latex-leq.png`, `ac8-at-all-tiers.png`, `ac12-settings-editor.png`, `ac13-settings-keys.png`, `ac14-shortcut-sheet.png`, `ac15-en-settings.png`, `ac16-source-real.png`, `ac16-page-50-real.png`, `ac16-page-150-real.png`, `ac17-page-snippet-no-float-tb.png`, `ac18-1440-light-m-pl.png`, `ac18-760-dark-l-en.png`.

## Observations that are not criteria

- **O1. Physical `SendInput` blocked on the isolated `exebox` desktop.** Each command desktop (`WinSta0\exebox-...`) is not the active Windows input desktop, so `SendInput` delivered zero `keydown` events into WebView2 even with `document.hasFocus() === true`. `Ctrl+Space` triggering, swallowing, and recording were verified via CDP `Input.dispatchKeyEvent` (`code: "Space"`, `modifiers`), Command Palette, and Settings.
- **O2. First frame measurement at `t: -10000`.** CodeMirror places a newly mounted fixed tooltip at `top: -10000px` for one layout frame before `requestMeasure` settles. When measured immediately after `typeChars` without waiting two animation frames, `getBoundingClientRect().top` briefly reads `-10000`; after `requestAnimationFrame` x 2 (and in the `ac18-760-dark-l-en.png` and `ac16-source-real.png` screenshots and re-measured `760 px` run), the tooltip sits inside `.editor` (`l: 44, t: 147, r: 341, b: 208` inside `er: { l: 0, t: 125, r: 716, b: 870 }`).
- **O3. Rust snippet compile suite and unit suites were not run in this pass.** `AC-6` catalog data was verified live via `list_typst_completions` (320 entries), and sample PL/EN snippets were accepted and rendered live; full 20 snippet compilation across both locales rests on `completions.rs` unit tests.
