# Verify: fixed style shell (slice 2)

Branch `feat/shell-restyle`. Spec `docs/specs/0011-fixed-style-shell/index.md`. Date 2026-12-03.

## Verdict: FAIL (first pass; superseded by "Re-verify (2026-12-04)" at the end, which is PASS)

The shell is close to the prototype and almost every criterion holds in the real app, including the native chords of AC-42 and the data safety scenarios. Five criteria fail because of three visible defects: the row context menu is clipped by the sidebar so its labels cannot be clicked (D1), a stray "Więcej działań na kartach" button sits in the tab strip and steals tab width (D2), and the brand mark shows the folder initial instead of "W" (D3). Nothing was written to the wrong file and no note was lost. Nothing was ticked in `docs/scope/scope.md`.

Totals for 43 criteria: 35 pass, 2 only partly proven (AC-8, AC-10), 5 fail (AC-5, AC-13, AC-14, AC-16, AC-33), 1 not checkable (AC-43, named in the spec intro but it has no text).

Next step: `/debug` on D1 and D2 (they are small), decide D3 (code or spec), then verify the failed criteria again.

## How it was run

- The real Tauri app, `bun run tauri dev` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`. The page was driven and read over CDP (key events, JS reads, viewport emulation at 1440 by 900, 980, 760 and 700, screenshots). Native dialogs were driven with Windows UI Automation. Real keyboard chords for AC-42 were sent as hardware scan codes with `SendInput`, with the window in front (see "How AC-42 was proven").
- The prototype was served with `python -m http.server 5199 --bind 127.0.0.1 --directory design/prototype` and read in a headless Edge on port 9333. Colours in headless Edge are unreliable because transitions get stuck, so colours below come from the spec tokens, and sizes were read at the end of the transition.
- Notes used were a throwaway folder (`S\notes`, `S\loose`). `S` is the scratch folder `C:\Users\Dominik\AppData\Local\Temp\claude\5ca3aefbe91ac477\33df217c-7abb-4f86-a7c4-84ead9dd2bc2\scratchpad` (scripts, 100+ screenshots in `S\shots`, hash lists, `S\measure-1440.json`).
- A real app restart was done once near the end: the seven tabs and the active tab came back, and the folder stayed closed as it was left.
- The console collector (`S\console.jsonl`) saw no error and no warning in the first session. It was not re attached after the restart.
- Rust tests, page tests, `check` and `lint` were not run in this pass (this pass drives the app only).

## Data protection

The dev app uses the real app folders, so a backup was taken first (robocopy) and restored at the end (robocopy, because `templates\CON.typ` is a reserved name that breaks `Copy-Item`).

| File | sha256 before, and after restore |
|---|---|
| `%APPDATA%\app.wysityp\settings.json` | `8f1c04ee1f20e0b58db10947a4266c6097e51df0af5dbafc5739906ec9f95aa1` (558 bytes), match |
| `%APPDATA%\app.wysityp\drafts\untitled.typ` | `b6a2655c29c082d6b45e08f57aab50284c847950b3954c7b5b363a7dca818086` (86 bytes), match |
| `%APPDATA%\app.wysityp\templates\CON.typ` | `2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881`, match |
| `%APPDATA%\app.wysityp\wysityp.log` | `5b29ab7095122fb9860d686d1551a89ec7ee8fa828abe92a92aa1f5b285a3e6b`, match (it is the app's own log and grew on each start, restored) |

- Before the restore, the real draft `untitled.typ` still had the same hash, so it was never changed by the app or by me. `settings.json` had changed as the app wrote it (session, recents, toolbar, `preview_tabs`, and others), which is expected. All four files were restored and all four hashes match.
- One picker mistake: the native "Otwieranie" dialog did not take my file name and opened the owner's real file `...\PSS\Wykład\unsaved.typ` as a loose note. I only looked at it and closed it with no typing. Hash `97444c161183f4d4328222a9b4a880aff42264b82eb2915348a0ef3de74946ef`, 38 bytes and modified time `2026-11-10 02:44:48` were identical before opening and after the last close. The owner's `lecture.typ` in that folder kept its time `2026-11-09 12:25:54`. (The same file was also reopened once by Ctrl+Shift+W, then closed again, still no change.)
- The drafts folder setting and the package cache were not touched. The real draft was only listed under Szkice and never opened for typing.
- Every write test used the throwaway folder only.

## Failures

### D1: the row context menu is clipped by the sidebar (AC-13, AC-33)

Steps: open any folder with notes, right click a note row (or hover and press its `…`).

What you see: the menu opens with its left edge at the row's `…` button (x about 231) and is 208 px wide, but the sidebar is 264 px wide, so only the icon column (pencil, trash) shows and the labels "Zmień nazwę" and "Usuń" are cut off. `document.elementFromPoint` at the centre of the item returns the editor, so a mouse click on the label text misses. Only the sliver at x about 250 works. Keyboard use works (Arrow keys then Enter). Screenshot `S\shots\ac13-rowmenu-state.png`.

Likely cause (not isolated): the sidebar clips a `position: fixed` menu, through `overflow: hidden` on `.sb` or the `mask-image` fade on `.sb-body` (AC-10). The folder menu opened from the root row fits, so it is the row menu position.

### D2: stray "Więcej działań na kartach" button in the tab strip (AC-14, AC-16)

The tab context menu is a second `Menu` in point mode, and `src/lib/ui/Menu.svelte` line 191 (`{#if !at}`) draws its default trigger when `at` is null. The label of that trigger shows in the strip next to the `+` and `⋯` buttons, and the tabs are 180.9 px each, so they do not use the free width. Visible in `S\shots\tabmenu-loose.png`. The real `⋯` tabs menu (its list and the disabled reopen item) was not opened, so AC-16 is not proven either.

### D3: brand mark shows the folder initial (AC-5)

With a folder open the mark shows `n` (first letter of `notes`) and with no folder it shows `W` (`session.workspaceMark`, `src/App.svelte` line 128). AC-5 and the prototype show `W`. Small, but it is a mismatch with the spec text. If the initial is intended, change the spec.

## Per criterion verdicts

Words: pass, partly proven, fail, not checkable. Evidence names are in `S\shots` unless a script is named.

| AC | Result | Evidence |
|---|---|---|
| AC-1 | pass | Frame 264 sidebar plus main, toolbar and status bar as specified. |
| AC-2 | pass | Drag clamps at 240 and 440, double click gives 264, 2 px accent line, 6 px handle. Not tried at other UI sizes. Width is not written to `settings.json` (hash only changed in the keys the app owns). |
| AC-3 | pass | Edge button 14 by 44 (18 on hover), sidebar becomes `inert` when hidden, `Ctrl+Alt+B` toggles. |
| AC-4 | pass | At 760 the sidebar floats (absolute, z 40, large shadow), toolbar grid `58px 1fr 99px`; at 761 it sits in the row. |
| AC-5 | fail | D3. |
| AC-6 | pass | Root row 26 px, four hover actions of 20 px, folder menu lists Nowa notatka, Nowy folder, Zwiń wszystkie, Otwórz folder…, Otwórz plik…, Utwórz przykładową notatkę, Zamknij folder, items 28 px. The menu is exactly 208 px (13 rem), so "Utwórz przykładową notatkę" is truncated. |
| AC-7 | pass | Rows 28 px, indent guides, chevron turns in 0.12 s, dirty dot and conflict warning icon shown. |
| AC-8 | partly proven | Szkice count 1 with the real draft, Luźne pliki count 5, no folder sentence plus Otwórz folder… button seen. The tooltip "Pliki otwarte spoza folderu" and the empty folder sentence were not checked. |
| AC-9 | pass | Sections and counts as above. |
| AC-10 | partly proven | Mask fade exists in CSS; not seen with a scrollable tree. |
| AC-11 | pass | Foot has Ustawienia and theme button. The cycle is system, light, dark, system: `data-theme` absent, `light`, `dark`, absent, with the tooltips "Motyw: systemowy. Kliknij, aby przełączyć na jasny." and the next two. `theme` on disk read `system` after the cycle. |
| AC-12 | pass | Search box 30 px, filters rows, `Esc` clears. The Aa, ab and `.*` toggles are not there (deferred to slice 5, see differences). |
| AC-13 | fail | D1. The rest passes: `F2` gives an inline input with the stem selected, Enter renames and the bytes stay identical (hash `C0F786274F87…` before and after), a taken name keeps the input open with "Ta nazwa jest już zajęta." and `aria-invalid`, `Esc` cancels; new folders get "Nowy folder", "Nowy folder 2", "Nowy folder 3" inside the selected folder (not the root, see observations); the delete confirm opens with focus on Anuluj and a held Enter cancels and does not delete; a real Tab then Enter on Usuń deletes only that file. |
| AC-14 | fail | D2. Geometry is right (tab 30 px, strip 40 px). |
| AC-15 | pass | Dirty dot 8 px. |
| AC-16 | fail | D2, and the `⋯` menu content was not opened. |
| AC-17 | pass | Tab menu: Zamknij Ctrl+W, Zamknij inne, Zamknij po prawej, Zamknij wszystkie, Kopiuj ścieżkę, Pokaż w drzewie (208 px). |
| AC-18 | pass | `Ctrl+Shift+W` reopens the right file (two presses, then the info toast "Brak zamkniętych kart do przywrócenia."). Preview tab: single click gives an italic tab, the next click replaces it, typing pins it; with `preview_tabs` off every open is a normal tab. |
| AC-19 | pass | Conflict dot `rgb(242,135,124)` 8 px, error tab wavy underline in the same colour. |
| AC-20 | pass | Breadcrumb `notes / r1b.typ` with the PDF button; a loose note shows "Luźny plik / Wykład / unsaved.typ" in the warning colour with the tooltip "Plik spoza folderu. Zapisujemy go w tym samym miejscu." |
| AC-21 | pass | Failed save (read only file): tab dirty, status "Błąd zapisu", danger banner with Zapisz jako…, Spróbuj ponownie, Opuść bez zapisywania (an extra button), error toast; Spróbuj ponownie saved after `attrib -R`. Disk conflict: banner and toast "Zmieniono na dysku", Wczytaj z dysku is a two step confirm. Loose file notice "Plik spoza folderu" with Rozumiem shown once per tab and gone after Rozumiem (`ac21-loose-notice.png`). |
| AC-22 | pass | Grid `112px 1fr 112px` at 1440, three columns from 761 px. |
| AC-23 | pass | Narrowing 1440 to 700 hides Wstaw, then Listy, then Matematyka, then Akapit, then Znaki; `⋯` always visible in compact, no wrap. |
| AC-24 | pass | `⋯` menu lists the section headers Listy, Matematyka, Wstaw, Pozostałe, a separator and the check item "Pełny pasek narzędzi". Compact hides sub, super, term list, outdent, indent, footnote, page break, outline; Full draws them. |
| AC-25 | pass | `#super[word]`, `#sub[word]`, `#highlight[word]`, `Ctrl+\` clears, each toggles back. |
| AC-26 | pass | Clear with no selection shows "Zaznacz tekst, z którego chcesz usunąć formatowanie." |
| AC-27 | pass | Colour popover 241 px, radius 14, 14 swatches; text swatch gives `#text(fill: red)[word]`, highlight swatch gives `#highlight(fill: red.lighten(60%))[#text(fill: red)[word]]`. |
| AC-28 | pass | Term list `/ Termin: opis`, `#pagebreak()`, `#outline()`, date as plain text "3 grudnia 2026", indent adds two spaces, `#footnote[word]`, alignment menu gives `#align(center)[line]`, right replaces, left unwraps, empty line gives `#align(center)[Tekst]`, justify inserts `#set par(justify: true)`. |
| AC-29 | pass | Status bar 29.6 px, 12 px, top border; Zapisano saves; "1 słowo", "2 słowa", "22 słowa"; path click copies (toast "Skopiowano ścieżkę: …"). Wording differences are listed below. |
| AC-30 | pass | Switch off removes `.status`, on restores it (`ac30-statusbar-off.png`). |
| AC-31 | pass | Toast at right 16, bottom 44, max 416 px (hugs content: 320 px for a short message), 24 px tinted round icon, 3 px drain bar `4.2s`, at most 4 shown for 5 triggers, role regions always mounted. Reduced motion: transitions and animations drop to 0.001 s. |
| AC-32 | pass | Confirm 416 px, head icon 32, title 15 px, no close button, foot on the base colour; palette list 416 px; shortcut sheet 640 px; new note dialog 480 px. `Esc` cancels. |
| AC-33 | fail | D1 for the row menu. Colour popover, tab menu and folder menu look right. |
| AC-34 | pass | Start page opens from the sidebar head home button (no tabs, toolbar, status bar), "Wróć do kart 6", `Esc` returns to the same tab and caret. |
| AC-35 | pass | Content 880 px; three card columns at 1440, two at 980, one at 720; two column grid at 1440 and 980, one at 720. |
| AC-36 | pass | Welcome: mark 40 by 40, three 38 px action rows with shortcuts, Ostatnie, footer line, "Wróć do kart 6". |
| AC-37 | pass | `Ctrl+,` opens Settings; Wygląd, Układ has Pasek narzędzi and Pasek stanu; Ogólne has Karty podglądu; toggles act at once and the disk values read `toolbar=compact status_bar=True preview_tabs=True`; they survived a real restart. |
| AC-38 | pass | Switched to English in Settings: `lang="en"`, no raw message key and no Polish string in the shell, start page, ⋯ menu or sidebar; back to Polish, `locale` on disk is `pl`. |
| AC-39 | pass | `html` has no `data-theme` with theme `system`; the light and dark values follow the spec; reduced motion works as in AC-31. |
| AC-40 | pass | Zamknij folder with a dirty tab saved only that tab's file; tabs stayed as Luźne pliki; settings keep absolute keys; after a real restart the same tabs and the closed folder state came back; reopening the folder through the picker kept the tabs. |
| AC-41 | pass | At 760: search filled, `Esc` clears, `Esc` blurs, `Esc` closes the sidebar; row menu then `Esc` closes the menu, then the sidebar; with the CodeMirror search panel field focused `Esc` closed the panel first. The app has no autocomplete to test. |
| AC-42 | pass | Real chords, see below. |
| AC-43 | not checkable | The intro says "AC-40 to AC-43" but the spec has no AC-43 item. |

## How AC-42 was proven

CDP key events skip the WebView2 accelerator layer, so they cannot prove this. `SendKeys` was tried first and does not work for the editor: it sends keys without a `code`, and the app matches chords by `code`, so nothing happened (a test artefact, not an app bug, because a real keyboard always sends a code). Then the chords were sent with `SendInput` as scan codes, the window in front (`GetForegroundWindow` said WYSITyp). State was read over CDP (`devicePixelRatio`, `visualViewport.scale`, the document text, open dialogs) and the process list was checked for an inspector window.

| Chord | Result |
|---|---|
| `Ctrl+.` | `word` becomes `#super[word]`, again removes it |
| `Ctrl+=` | `#sub[word]`, `devicePixelRatio` stayed 1.75 and `visualViewport.scale` stayed 1, so no zoom |
| `Ctrl+Shift+H` | `#highlight[word]` |
| `Ctrl+\` | clears the formatting |
| `Ctrl+Alt+F` | `#footnote[word]` |
| `Ctrl+Shift+C` | colour popover opens with focus on a swatch, no inspector window appeared |
| `Ctrl+Shift+W` | the closed tab came back as the active tab |
| `Ctrl+,` | Settings dialog opened |

## Visual differences from the prototype (measured)

The app was read at 1440 by 900 (the prototype page was 1408 wide in headless Edge, which changes only width driven values). The values are CSS pixels. The app uses CSS `zoom`, so its 1 px borders compute as 0.571429px (1 / 1.75); this is a unit effect, not a difference.

1. Tab strip `+` and `⋯` buttons: app 20 by 20 (container 42 by 20), prototype 28 by 28 (container 58 by 28). Plus the stray trigger (D2).
2. View switch: app 99 by 33.1, prototype 100 by 28. Toolbar height app 45.7, prototype 41 (the spec says at least 41, so allowed, but the control is taller).
3. PDF button text: app 13 px with line height 13, prototype `.btn.sm` 12 px.
4. Root row count badge colour: app text faint (dark `rgb(118, 119, 122)`, light `rgb(135, 140, 148)`), prototype text muted (dark `rgb(163, 163, 158)`, light `rgb(92, 99, 112)`).
5. Search box: no Aa, ab and `.*` toggles and no replace chevron (slice 5), input 243 px against 221 px.
6. Status bar wording and spacing: error count reads "Błędy: 1", prototype "1 błąd". The clean state "Bez błędów" is weight 400 with gap 6 and padding right 6; the prototype error case is weight 500, gap 5, padding right 4, margin left 2. The path is `display: block` with line height 22 (prototype flex). For a folder note only the file name shows, a draft shows the full path.
7. Brand mark: folder initial against `W` (D3).
8. Folder menu is exactly 208 px, so long labels truncate (AC-6 says at least 13 rem).
9. Row menu clipped by the sidebar (D1).
10. Prototype toast has a text button and a close button in its first example; the app toast has the close button (28 by 28, radius 5, as in the prototype) and an action button only when an action exists. Same box otherwise: padding `10px 10px 12px`, radius 10, gap 10, 24 px round icon, 3 px bar, offsets 16 and 44.
11. Confirm dialog: the prototype focuses the danger button (`autofocus`), the app focuses Anuluj on purpose (review fix); the head, body and foot sizes match (416 px wide, radius 14, title 15 px weight 600, foot 53 px against 52.6).
12. With the owner's `page_color: graphite` the editor text is almost unreadable in light mode and the gutter turns white in dark mode. The editor body is outside spec 0011, so it is only an observation. A fair look at light mode needs `page_color` white.

Matched the prototype within a pixel: sidebar 264, head and brand 28, brand mark 24 with radius 5, icon button 28, search 30, root row 26, tree row 28, status bar 29.6, tab 30, tab strip 40, top bar 44, toolbar button 28, confirm 416, palette list 416.

Not measured side by side in the prototype: menus, palette chrome, the start page and welcome at 760, and light theme values. The app values for these were measured (see the table), but the prototype screenshots in headless Edge hung when a dialog was open.

## Observations that are not criteria

- `Ctrl+S` on a clean note writes it. A pure CRLF note keeps its bytes but its modified time changes; a note with mixed line endings is rewritten with all endings normalised (`mixed.typ`: 43 bytes to 41). This goes against the AGENTS.md invariant "a note that has not changed is never written". It is the open product question already noted in the code review resolution (item c). Clicking Zapisano on a clean note does not write (checked: hash, length and modified time identical).
- Opening an unchanged CRLF note, switching tabs and closing it left hash, length and modified time identical.
- New folder and new note go into the last chosen folder, even when started from the root row. It may surprise people, but it matches the "place" idea in the code.
- After `Esc` cancels a rename, focus goes to `BODY` instead of the row (minor).
- A clipboard error toast shows the raw engine text ("Failed to execute 'writeText' on 'Clipboard': Document is not focused.") when the window is not focused. Only seen while the window was in the background.
- Dirty preview tabs cannot exist (typing pins the tab), so closing a dirty preview was not reachable.
- The stray tab trigger also shows in the English run ("More tab actions").

## Not proven or skipped

AC-2 at other UI sizes, AC-8 tooltip and empty folder sentence, AC-10 fade with a scrollable tree, AC-16 `⋯` tabs menu, reduced motion on the toast beyond the computed durations, prototype side by side for menus, palette, start and welcome at 760, the console after the restart.

## Resolution

Fixed on `feat/shell-restyle` (2026-12-03 and 2026-12-04):

- **D1 (AC-13, AC-33, Visual 9, row menu clipped by sidebar):** fixed in `6592e8c`. `Menu` opens as a manual popover in the top layer, outside the sidebar body's `mask-image` and `overflow: hidden`.
- **D2 (AC-14, AC-16, stray tab trigger and free tab width):** fixed in `9a0b4f6` (`Menu` draws a trigger only when `at === undefined`, not when `at` is `null`) and `7a7ac80` (point mode omits the `.menu-wrap` span so `.tabs` has no extra flex child or 4 px gap).
- **D3 (AC-5, Visual 7, brand mark initial):** fixed in `d891fd2`. The sidebar brand mark stays `"W"`.
- **Visual 1 (tab strip `+` and `⋯` button size):** fixed in `b2bd593` (buttons use `ibtn sm`, 28 by 28 px).
- **Visual 2 (view switch and toolbar height):** fixed in `4e2f572` (`.wt-toolbar .tb-r button.seg-option` is 22 px high, keeping the view switch at 28 px and the toolbar at 41 px).
- **Visual 3 (small button text size):** fixed in `c26aa6d` (`button.btn.sm` uses `12px`).
- **Visual 4 (root row count colour):** fixed in `d2e63d2` (`.sb button.root-btn .badge` uses `--color-text-muted`).
- **Visual 6 (status bar problem counts):** fixed in `ff5583a` (`st_errors_*` and `st_warnings_*` use Polish and English plural forms such as `"1 błąd"`, and `.err-cnt`, `.warn-cnt`, `.ok-cnt` match the prototype weight, gap, margin, and padding).
- **Visual 8 (folder menu width past 208 px):** resolved in `6592e8c` (opening in the top layer escapes the transformed `.root-act` containing block so the menu grows past 13 rem to fit `"Utwórz przykładową notatkę"`).
- **Observation (rename Esc focus):** fixed in `dd66f8f`. Cancelling an inline rename with `Esc` updates the roving tab stop and returns focus to the renamed row.
- **Observation (new folder and new note from root row):** fixed in `54b1d94`. Root row actions and the folder menu always create notes and folders in the workspace root (`""`), even when a subfolder is chosen.
- **Observation (clipboard error toast):** fixed in `b2e4317`. Clipboard write errors show the translated `st_copy_failed` message instead of the raw engine text, and `st_copy_failed` was added to both message files and the spec 0011 copy table.
- **Spec AC-43 typo:** fixed in `f1cf572` (`docs/specs/0011-fixed-style-shell/index.md` intro changed from `AC-40 to AC-43` to `AC-40 to AC-42`).

## Re-verify (2026-12-04)

### Verdict: PASS

Re-verified all fixes listed in `## Resolution` (`6592e8c..f1cf572`), the partly-proven `AC-8`, `AC-10`, and `AC-16` items, and side-by-side visual comparisons against the prototype (`http://127.0.0.1:5199/`) in the native Tauri window (`bun run tauri dev`) with full `%APPDATA%\app.wysityp\` backup/restore.

### Checks (after `6fd1283`)

- `bun run check` -> 0 errors, 0 warnings
- `bun run lint` -> pass
- `bun run format:check` -> pass
- `bun run test` -> 44 files, 836 passed
- `bun run build` -> pass
- `bun run rust:fmt:check` -> pass
- `bun run rust:clippy` -> pass
- `bun run rust:test` -> 239 passed

### Native app findings & measurements

0 app console errors and 0 warnings across both native runs (`task-334` dark + interactions, `task-386` light + side-by-side comparison).

- **D3 brand mark:** renders `"W"` with folder `notes` open (`roots[0].name === "notes"`).
- **D1 row `⋯` menu:** `popoverOpen: true`, `sidebarRight: 264`, `menuLeft: 221.71`, `menuRight: 429.71`, `menuWidth: 208` (extends cleanly past sidebar); `"Zmień nazwę"` (`clientW: 76, scrollW: 76`) and `"Usuń"` (`clientW: 29, scrollW: 29`) are unclipped with hit targets inside button bounds.
- **Inline rename `Escape` focus:** pressing `Escape` during inline rename cancels the edit and restores focus to `.tree-row[data-id="n01.typ"]` with roving `tabindex="0"`.
- **Root row creation targets:** with subfolder `sub` selected, clicking `Nowy folder` on the root row creates `"Nowy folder"` at root (`atRoot: true, inSub: false`), and root row `Nowa notatka` -> blank creates `"unsaved.typ"` at root (`atRoot: true, inSub: false`, active crumb `"unsaved.typ"`).
- **Visual 8 folder `+` menu:** width `210.92` px (`> 208` px), `"Utwórz przykładową notatkę"` (`clientW: 164, scrollW: 164, truncated: false`), item height `28` px, border radius `10px`, pad-top `4px`.
- **D2 & Visual 1 tab strip / AC-16 `⋯` menu:** `.tabs` direct children are `["tabs-scroll", "tab-act"]` (point menu drops `<span class="menu-wrap">`, leaving 1 trigger in `.tabs` and no extra flex gap); `scrollW: 1104 == sumTabs: 1104` across 4 open tabs (`273` px each, height `30` px), `+` and `⋯` buttons `28×28` px; `⋯` menu lists 5 entries (disabled `Otwórz ponownie zamkniętą kartę`, `Zamknij wszystkie karty`, `Zamknij zapisane karty`, separator, checked `menuitemcheckbox` `Karty podglądu (kursywa)`).
- **Visual 2–4 dark toolbar & root badge:** `.wt-toolbar` height `41` px, `.tb-r .seg` height `27.14` px at 1.75 DPR (`22` px option + `4` px padding + `2×0.571429` px border), `.seg-option` height `22` px, PDF `.btn.sm` font-size `12px`, dark root badge color `rgb(163, 163, 158)` (`--color-text-muted`).
- **Visual 6 status pill:** `#unknown` renders `"1 błąd"` (`fontWeight: "500"`, `gap: "5px"`, `marginLeft: "2px"`, `paddingRight: "4px"`, color `rgb(242, 135, 124)`); after undo renders `"Bez błędów"`.
- **AC-10 scroll fades:** scrollable tree (`scrollH: 999 > clientH: 767`) toggles `fade-top` / `fade-bottom` properly (`false/true` at top, `true/true` mid-scroll, `true/false` at bottom).
- **AC-8 empty states & loose files:** empty subfolder `empty-sub` renders `"Pusty folder"`; opening `loose\outside.typ` via native file picker shows `Luźny plik` / `outside.typ` and `Luźne pliki` tooltip `"Pliki otwarte spoza folderu"`; opening empty workspace `empty-notes` renders `"Ten folder jest pusty. Utwórz pierwszą notatkę przyciskiem +."`.

### Side-by-side prototype comparison (`light` + `page_color: white`)

| Surface | App | Prototype | Notes |
| --- | --- | --- | --- |
| Sidebar chrome | bg `rgb(246, 244, 239)`, fg `rgb(31, 35, 40)`, border `rgb(227, 222, 211)` | Exact match | Root badge `rgb(92, 99, 112)` matches |
| Active tab | bg `rgb(255, 253, 249)`, fg `rgb(31, 35, 40)`, border `rgb(227, 222, 211)` | Exact match | — |
| Toolbar / Status bar | `41` px / `29.60` px | `41` px / `29.59` px | Status bg `rgb(246, 244, 239)`, fg `rgb(92, 99, 112)` |
| Popover menus (`folderMenu`, `tabsMenu`, `tabMenu`, `rowMenu`, `toolbarMoreMenu`) | `padTop: 4px`, `radius: 10px`, bg `rgb(255, 255, 255)`, border `rgb(227, 222, 211)`, `itemH: 28px` | Same tokens and item heights | `tabMenu`/`rowMenu` `208` px; `toolbarMoreMenu` `240` px (`11px` uppercase head); `folderMenu` `210.92` vs `212.45` px; `tabsMenu` `368.54` vs `322.63` px (app renders `<Kbd>` badges for `Ctrl+Shift+W`) |
| Start page (1440 / 760) | `homeInW: 880` / `760`, `pad: 56px 48px 64px`, `grid3Cols: 3` / `2`, `h1: 30px`, `eyebrow: 11px` | `880` / `750`, same padding/cols/type | Greeting `"Dzień dobry. Co dziś notujemy?"`, back link present (`750` in Edge from scrollbar width) |
| Welcome page (1440 / 760) | `welcomeInW: 480`, 3 action rows (`38` px), `"WYSITyp"`, footer, mark `40×40` | `480`, 3 action rows (`38` px), `"WYSITyp"`, footer, mark `34.16×40` | App mark matches spec AC-36 `40×40` (prototype lacked `flex: none`) |

### Data protection (`%APPDATA%\app.wysityp\`)

`drafts\untitled.typ` stayed untouched throughout the run (`b6a2655c...` pre-restore). After cleanup and `/MIR` restore, every file matches pre-verify SHA-256 and size:

| File | Pre-verify SHA-256 | Post-restore SHA-256 | Bytes |
| --- | --- | --- | --- |
| `drafts\untitled.typ` | `b6a2655c29c082d6b45e08f57aab50284c847950b3954c7b5b363a7dca818086` | `b6a2655c29c082d6b45e08f57aab50284c847950b3954c7b5b363a7dca818086` | 86 |
| `settings.json` | `8f1c04ee1f20e0b58db10947a4266c6097e51df0af5dbafc5739906ec9f95aa1` | `8f1c04ee1f20e0b58db10947a4266c6097e51df0af5dbafc5739906ec9f95aa1` | 558 |
| `templates\CON.typ` | `2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881` | `2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881` | 1 |
| `wysityp.log` | `5b29ab7095122fb9860d686d1551a89ec7ee8fa828abe92a92aa1f5b285a3e6b` | `5b29ab7095122fb9860d686d1551a89ec7ee8fa828abe92a92aa1f5b285a3e6b` | 1292 |
