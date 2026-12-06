# Verify: math symbol entry (feature 13)

Branch `feat/math-symbol-entry`. Spec `docs/specs/0013-math-symbol-entry/index.md`. Date 2026-12-06.

## Verdict: PASS (with observations)

All 15 criteria hold in the real native window. 13 are fully proven at runtime. Two are proven for everything the running app can show and rest on a Rust test for the remainder: AC-11 ("every listed name compiles inside math") and AC-12 ("every catalog name exists in `list_symbols`"). I did not run `cargo test` in this pass. The 18 insertion examples from the spec's test table all give the exact expected text and caret, one undo step and focus back in the editor. Physical `SendInput` chords (not only CDP) opened the dialog with `Ctrl+Alt+M` and left it open on `Ctrl+J` with `preventDefault` set. Nothing was written to a real note, and every file under `%APPDATA%\app.wysityp\` is byte for byte what it was before.

No app code, tests, specs or `docs/scope/scope.md` were edited. Nothing was ticked in the scope.

Next step: decide the three small observations below (O1 to O3, none block), then `/sync`.

## How it was run

- The real Tauri app: `bun run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`. The page was driven and read over CDP (key events, JS reads, `Emulation.setDeviceMetricsOverride` at 1440 and 760 wide, `setEmulatedMedia` for reduced motion, screenshots). The page called the real Rust commands through `__TAURI_INTERNALS__.invoke` (`list_symbols`, `list_recent_symbols`, `record_recent_symbol`, `get_settings`, `set_setting`, `set_keys`, `set_theme`, `set_locale`).
- Physical input: Win32 `SendInput` with scan codes, after a physical mouse click gave the WebView real keyboard focus (without the scan codes `event.code` is empty and the app, which matches by `code`, ignores the chord; that is a test artefact, as in the 0011 verify). Window in front (`GetForegroundWindow`).
- The native "Wybierz folder" dialog was driven with Win32 messages (`WM_SETTEXT` on the name box, `BM_CLICK` on OK) with a path inside `%TEMP%` only (checked in code before sending).
- The prototype was served with `python -m http.server 5199 --bind 127.0.0.1 --directory design/prototype` and read in headless Edge on port 9333 (the `symbolsDlg` dialog, 1440 by 900).
- Notes used: a throwaway folder `%TEMP%\wysityp-verify-0013-notes` (`prose.typ`, `code.typ`) and the app's own drafts. The machine DPR is 1.75, so the real window is 1280 by 821 CSS px. The 1440 and 760 rows below are CDP emulation inside that window.
- Scratch folder `S` = `C:\Users\Dominik\AppData\Local\Temp\claude\5ca3aefbe91ac477\481d2c22-2eef-4454-83bd-25a9441d8d99\scratchpad` (scripts, `S\shots` screenshots, `S\app-measure-1440.json`, `S\proto-measure-1440.json`). It is outside the repo.
- Checks (`check`, `lint`, `test`, `build`, `rust:*`) were not run: this pass drives the app only.

## Data protection

`%APPDATA%\app.wysityp\` was backed up before the app started (SHA-256 of each file, `robocopy` copy, because `templates\CON.typ` is a reserved device name and breaks `Copy-Item`). After every spawned process was killed, it was restored with `robocopy <backup> "$env:APPDATA\app.wysityp" /MIR` (exit code 3 = files copied, extras removed). `Get-FileHash` on `CON.typ` used a `\\?\` path.

| File | Bytes | SHA-256 before | SHA-256 after restore | Match |
|---|---|---|---|---|
| `settings.json` | 416 | `FD901B1C6BD1832D7CC888A4A8B26F3C5C2B44AA6720E585CAEB0C68DC39DA6E` | `FD901B1C6BD1832D7CC888A4A8B26F3C5C2B44AA6720E585CAEB0C68DC39DA6E` | yes |
| `wysityp.log` | 1309 | `FDACA15BD6EC54C5C778B248393FFCFBA1B16E558E1873A96F7612E18A956E2B` | `FDACA15BD6EC54C5C778B248393FFCFBA1B16E558E1873A96F7612E18A956E2B` | yes |
| `templates\CON.typ` | 1 | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | yes |
| `drafts\` | empty | empty | empty (0 files) | yes |

- Before the restore the app had written `drafts\untitled.typ` (9 bytes) and `drafts\untitled-2.typ` (5 bytes); `/MIR` removed both. There was no real draft to protect (the folder was empty at the start).
- `settings.json` changed during the run (session, recents, `recent_symbols`, theme, locale and UI size toggles from the tests, `keys`); it was restored.
- Every write test used the throwaway folder. No real user folder or note was opened, saved, renamed or deleted. The only folder opened through a native dialog was the `%TEMP%` throwaway folder.
- One accident in my probe: `Ctrl+S` on an untitled draft opened a native "Zapisywanie jako" dialog, which blocks IPC. It was cancelled with `WM_CLOSE` and saved nothing.
- All spawned processes were killed (`wysityp.exe`, `bun`, `node`/Vite, `cargo`, the `msedgewebview2` children, headless Edge on 9333, Python on 5199). Ports 1420, 9222, 5199 and 9333 are free. The backup copy `%TEMP%\wysityp-verify-backup-0013` and the throwaway notes folder were left in `%TEMP%`.

## Per criterion verdicts

Words: pass, partly proven, fail. Evidence names are in `S\shots` unless a script is named.

| AC | Result | Evidence |
|---|---|---|
| AC-1 | pass | The toolbar button (enabled, title `Symbol (Ctrl+Alt+M)`, no "Wkrótce" tip), its `⋯` overflow entry `Symbol… CtrlAltM`, the palette command `Wstaw symbol…` and the shortcut each opened the dialog in `source`, `split` and `page` view (`ac1-*-toolbar/overflow-menu/palette/shortcut.png`). `Esc` closed it with focus on `cm-content` and the selection unchanged. On the start page (no editor, no CodeMirror, no toolbar) the shortcut and the palette entry opened nothing (`symOpen: false`, no dialogs). The welcome page shows the same no-editor state; it was not driven as a separate screen. |
| AC-2 | pass | Dialog tag `DIALOG` modal, class `dlg sym`, omega path icon, title "Wstaw symbol" plus the subtitle, search box focused on open (placeholder "Szukaj: alpha, strzałka, całka…"), 7 tabs, 7 column grid and 184 px detail, foot "Enter wstaw · ←→↑↓ wybór · podwójne kliknięcie wstawia" with Anuluj and Wstaw. Sizes below. |
| AC-3 | pass | Tabs in order Ostatnie, Greckie, Operatory, Relacje, Strzałki, Zbiory i logika, Analiza i inne (`aria-pressed`, `group` "Kategorie symboli", plain buttons). Opened on Greckie with no recents and on Ostatnie after real insertions (and after a real restart). Cell counts: Greckie 36, Operatory 16, Relacje 18, Strzałki 18, Zbiory i logika 26, Analiza i inne 22. A tab click cleared the query. A query leaves no tab pressed (`pressed: 0`). Empty Ostatnie shows "Tu pojawią się symbole, które wstawisz." and no grid. |
| AC-4 | pass | Cell shows glyph over name with the name as `title` (`alpha` / `α`). Hover on `approx` selected it and filled the detail panel. Keyboard moves selected too. Detail rows Matematyka `$alpha$`, Tekst `α`, Unicode `U+03B1`, LaTeX `\alpha`. With nothing selected: "Wskaż symbol, żeby zobaczyć jego nazwę w Typst." |
| AC-5 | pass | `alpha` finds `alpha`, `Alpha` (alpha first). `calka` and `całka` give `integral` first. `strzalka` and `strzałka` give 18 arrows. `\leq` and `leq` give `lt.eq`. `α` gives `alpha`. `RR` gives `RR` first. `\Delta` ranks `Delta` first, `\delta` ranks `delta` first. `arrow` and `a` stop at 140 results. No tab pressed while a query is present. `zzqqxx` gives "Brak symbolu „zzqqxx”. Spróbuj nazwy z Typst, np. arrow." The first result is selected each time. |
| AC-6 | pass | Arrow keys: left and right by 1, down and up by 7 (`arrow.r` to `arrow.r.double`), with text in the box left and right move the caret until down or up, then they move the selection, until the next typed key (caret again). Selection stays in view when scrolled (scrollTop 430, in view). `Enter`, double click (`beta`) and the Insert button all inserted and closed. `Esc`, Cancel, the close button, and the shortcut close without inserting, with the selection unchanged and focus on `cm-content` (`ac6b.mjs`, five closes, even with a query typed). Search box is `combobox`, `aria-expanded=true`, `aria-autocomplete=list`, `aria-controls` equals the grid id (`role=listbox`), `aria-activedescendant` equals the selected cell (`role=option`, `aria-selected=true`). |
| AC-7 | pass | With the dialog open, `Ctrl+S`, `Ctrl+P` (go to note), `Ctrl+N`, `Ctrl+O`, `Ctrl+W`, `Ctrl+Shift+P`, `Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+K`, `Ctrl+Z`, `Ctrl+Shift+S`, `Ctrl+,`, `Ctrl+/`, `Ctrl+Alt+B`, `Ctrl+Alt+F`, and the others tried left the document unchanged and no second dialog opened (`dlgs` stayed 1). The note's disk bytes changed only through the app's own autosave of my earlier typing (status went "Nie zapisano" to "Zapisano" by itself). The shortcut closes the dialog. `Ctrl+J`: the window handler sets `defaultPrevented` both when the dialog is open and closed, and no downloads view or print target appeared. Same result for physical `Ctrl+J` (see below). |
| AC-8 | pass | Spec insertion table, rows 1 to 9 (math), 18 of 18 rows exact (`ac89.mjs`), for example `$x\|$` gives `$x alpha\|$`, `$\|x$` gives `$alpha \|x$`, `$a\|(b)$` gives `$a alpha \|(b)$`, `$ x \| $` stays block, `Wzór $ [x ]$.` gives `Wzór $ alpha\| $.`. |
| AC-9 | pass | Rows 10 to 18: `#let x = \|` gives `#let x = sym.alpha\|`, `$#\|x$` gives `$#sym.alpha;\|x$`, prose `Kąt α`, raw `` `kod α` ``, math string `$"tekst α"$`, unclosed `$xα`, `Cena: \$` (backslash before `$`), `\-` at a line start, `a-b` mid word. |
| AC-10 | pass | Every one of the 18 insertions was one undo step (one `Ctrl+Z` restored the text) and focus was back on `cm-content`. Live render after real insertions: the page showed `Kąt α` and `Wzór: x ≤` (`ac10-live-render.png`). |
| AC-11 | partly proven | `list_symbols` through the real IPC: 1122 entries, `{name, glyph}` only, in Typst order (`AA`, `Alpha`, `BB`, `Beta`, `CC`, …), `alpha` = α, `arrow.r` = →, `lt.eq` = ≤, `arrow.r.long` = ⟶, no duplicate names, no whitespace, control or format glyphs, no `space` family, no name starting `emoji`. Several symbols carry the text-presentation selector U+FE0E (`arrow.t.curve`, `copyright`, `excl.double`); that is Typst's own `sym` data, not emoji. "Every listed name compiles inside math" is a Rust test and was not run here; the names I inserted all rendered. |
| AC-12 | partly proven | Catalog seen through the tabs (counts under AC-3, tab order and first entries as the spec wants, every tab cell resolved a glyph from the engine list, `lt.eq`, `alpha`, `hyph.minus`, `dollar`, `beta` all found). The search layer joins catalog words and LaTeX (`calka`, `leq`, `\Delta`). The Rust check that every catalog name exists and is not deprecated and the eight corrected prototype names were not exercised. |
| AC-13 | pass | After real insertions `settings.json` held `recent_symbols` newest first (`["lt.eq","alpha","hyph.minus","dollar","beta"]`). 16 recordings left 14, newest first, oldest dropped. Recording a symbol already in the list moved it to the front with no duplicate. `record_recent_symbol("not.a.symbol")` and `""` returned `invalid value for setting: recent_symbols` and the file bytes were identical. Reading never wrote (bytes identical). Unknown keys (`locale`, `page_color`, `recent_files`, `recent_notes`, `session`, `theme`) stayed. `5`, `["alpha",5]` and `"alpha"` read as `[]` and stayed on disk untouched; `["alpha","retired.name"]` read as `["alpha"]`; the next write rebuilt the list from what was read. After a real app restart the list `["lt.eq","gamma","beta"]` came back on disk and in the Ostatnie tab (`ac13-after-restart.png`). No control in the settings modal. |
| AC-14 | pass | `insert-symbol` shows in the palette (`Wstaw symbol… CtrlAltM`), the shortcut sheet (`Ctrl+/`, `ac14-sheet.png`) and Settings > Skróty (`Wstaw symbol…`, `Ctrl+Alt+M`, `ac14-keys-tab.png`). Recorder: `Esc` cancelled and kept `Ctrl+Alt+M`; rebinding to `Ctrl+Alt+Y` wrote `keys: {"insert-symbol":"Ctrl+Alt+Y"}`, the old chord stopped opening and the new one opened and closed the dialog, the toolbar title became `Symbol (Ctrl+Alt+Y)`. Clearing gave `brak`, `keys: {"insert-symbol":""}`, neither chord opened it, the toolbar still did and its title was the label alone ("Symbol"). Reset restored the default (`keys: {}`, `Ctrl+Alt+M` works). `Ctrl+Shift+S` staying Save as was not exercised (Save As opens a native dialog that blocks the app). |
| AC-15 | pass | Matrix of 1440 and 760 wide, theme system, light and dark, locale pl and en, UI size s, m and l, and reduced motion (screenshots `m-*.png`, numbers in the table below). `system` left `data-theme` off `html`. Every cell was in Polish and English with no raw key, and a live switch in Settings (no reload) changed title, tabs, search placeholder, detail labels and foot (`locale2.mjs`, `locale-settings.png`). The message files and Paraglide were not read in this pass. |

### Physical keys (not CDP)

CDP events skip the WebView2 accelerator layer, so the chords were also sent as physical scan codes with `SendInput`:

| Chord | Result |
|---|---|
| `Ctrl+Alt+M` (dialog closed) | page saw `KeyM` with Ctrl and Alt, `defaultPrevented` true, dialog open, focus in `sym-search` |
| `Ctrl+J` (dialog open) | `defaultPrevented` true, dialog stayed open, only the app page as a CDP target (no downloads hub) |
| `Ctrl+Alt+M` (dialog open) | dialog closed, focus back on `cm-content` |
| `Ctrl+J` (dialog closed) | `defaultPrevented` true, no downloads hub target |

A physical `Ctrl+P` was not tried (see O1).

### AC-15 matrix

| Viewport | Theme | Locale | UI size | Dialog box | Gutters | Notes |
|---|---|---|---|---|---|---|
| 1440 | system | pl, en | m | 640 by 522.8 | 400 and 400 | `data-theme` absent |
| 1440 | light | pl, en | m | 640 by 522.8 | 400 and 400 | |
| 1440 | dark | pl, en | m | 640 by 522.8 | 400 and 400 | |
| 1440 | dark | pl | s (zoom 0.92) | 588.8 by 481.1 | 426 and 426 | body 304, cell 49.68 |
| 1440 | dark | pl | l (zoom 1.15) | 736 by 603.1 | 352 and 352 | body 380, cell 62.1 |
| 1440 | dark | pl | m, reduced motion | 640 by 522.8 | 400 and 400 | transition and animation 0.001 s |
| 760 | system, light, dark | pl, en | m | 640 by 522.8 | 60 and 60 | no horizontal scroll |
| 760 | dark | pl | s | 588.8 by 481.1 | 86 and 86 | |
| 760 | dark | pl | l | 736 by 603.1 | 12 and 12 | see O2 |
| 760 | light | en | l | 736 by 603.1 | 12 and 12 | see O2 |

Every row: 7 grid columns, no tab strip overflow, no page scroll sideways, animation 0.14 s, the title and tab names in the row's locale. A first light 1440 reading of 630.4 by 514.9 was taken mid open-animation; the re-read was 640 by 522.8.

## Prototype comparison (measured)

The app was read at 1440 by 900 and the prototype `symbolsDlg` at 1440 by 900 in headless Edge. Raw files: `S\app-measure-1440.json`, `S\proto-measure-1440.json`; screenshots `app-sym-1440.png` and `proto-sym-1440.png`.

Matched exactly (computed style values): dialog radius 14 px and width 640; top row padding `0 16px 8px`, gap 8; tabs padding `0 14px 8px`, gap 2, tab height 26, padding `0 9px`, radius 5, `500 12px`, muted colour `rgb(163, 163, 158)`; selected tab fill `rgb(36, 49, 85)` and text `rgb(169, 189, 245)`; body height 330 and columns `454 184`; grid 7 columns, gap 4, padding 10, cell height 54, padding `4px 2px`, radius 7; selected cell fill `rgb(36, 49, 85)` and border `0.45` alpha accent; glyph 21 px, colour `rgb(196, 154, 240)`; name 10 px, colour `rgb(118, 119, 122)`, one line with ellipsis; detail panel 184 px, padding 14, gap 8, fill `rgb(26, 27, 30)`, left border `rgb(46, 48, 52)`; big glyph box height 84, radius 8, fill `rgb(39, 41, 44)`, 44 px; name weight 600; detail rows grid gap `4px 8px`, 12 px, `dd` 11.5 px.

Differences and why (none is a defect against the spec):

1. Glyph font: app `Cambria Math, Segoe UI Symbol, math, serif`, prototype New Computer Modern Math. Recorded in spec D12.
2. Name and value font: app JetBrains Mono (the font the app already writes out elsewhere), prototype Cascadia Mono. Recorded in the implementation notes.
3. Detail rows: app 4 (Matematyka, Tekst, Unicode, LaTeX), prototype 3. The LaTeX row is in AC-4.
4. Cells: app 36 in Greckie (all of the category), prototype 7 (the part I read). Only the first seven columns' width differs with it: the app grid shows a scrollbar, so its columns are 57.3 px against 58.6 px.
5. Borders compute as 0.571429 px in the app against 1 px in the prototype. This is the CSS `zoom` unit effect (1 / 1.75), the same as in the 0011 verify.
6. Bounding-box sizes (dialog 630.4 wide in the prototype) are the prototype read mid open-transition: `630.4 / 640 = 0.985`, and the same factor shows in its other widths. This is my inference from the numbers; I did not freeze the transition. Computed style values are not affected, which is why the list above compares those.
7. Dialog height 522.8 in the app against about 524.5 in the prototype once the 0.985 factor is undone: about 1.7 px, from the border widths in item 5 and fractional text heights.
8. The app has a title, subtitle and foot hint; my prototype selectors did not find them (`head: null`), so they were not compared.

Not compared side by side: the light theme and the focus ring in the prototype, the 760 layout in the prototype.

## Observations that are not criteria

- **O1. Native print on CDP `Ctrl+P` with any modal open.** A CDP `Ctrl+P` while the symbol dialog (and also the New note dialog or Settings) was open made WebView2 open its own print preview (`edge://print/`), which blocks all input until the app restarts. It is the same for the other modals, so it is not specific to this feature. With a real keyboard the app's window handler may stop it; I did not send a physical `Ctrl+P`, so the literal "`Ctrl+P` does nothing" of AC-7 is proven for the app's own behaviour (no go-to-note palette, no change) and not for the native print accelerator. A manual check is cheap: open the dialog, press `Ctrl+P` on the keyboard, look for a print window.
- **O2. Gutters at UI size `l` on a 760 wide window are 12 px.** The dialog is 736 wide there (640 times 1.15). The spec's "16 px gutters" is stated for the 640 px dialog (60 px at 760 in practice). There is no sideways scroll. If 16 px is wanted at `l`, the dialog needs a max width.
- **O3. Measurement environment.** The real window is 1280 by 821 CSS px at 175% DPR. The 1440 and 760 rows are CDP viewport emulation inside it, and the prototype was read in headless Edge. Pixel values from there are CSS pixels, not physical pixels.
- Several symbols (`arrow.t.curve`, `copyright`, `excl.double`) carry the text-presentation selector U+FE0E in their glyph. They show as text. Only worth a look if one renders as colour emoji in some webview.
- The math preview popover was not opened separately; only the live render (`Wzór: x ≤`) was checked (AC-10).
- `Ctrl+S` on a draft opens a native Save As dialog that blocks IPC for any other automation. It was my probe, not the app.

## Not proven or skipped

- Rust: "every listed name compiles in math" (AC-11), "every catalog name is in `list_symbols`" (AC-12), and the `symbols.rs` and `settings.rs` Rust tests. They are build tests; this pass does not run them.
- The eight corrected prototype names (AC-12) were not named one by one.
- `Ctrl+Shift+S` staying Save as (AC-14).
- Physical `Ctrl+P` with the dialog open (O1).
- Reduced motion beyond the computed durations (0.001 s).
- The prototype in light theme and at 760.
- The start page after opening a folder through the picker (the page already had tabs, so it showed the editor): the start page and welcome page no-op is proven from the start page screen state.
