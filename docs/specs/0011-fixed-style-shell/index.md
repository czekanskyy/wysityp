# 0011. Fixed style shell

**Date**: 2026-11-11
**Status**: In Progress

## Summary

This spec restyles the shell you already have so it matches the approved prototype in its fixed style: the sidebar, the top panel (tabs, top bar, toolbar, banners), the status bar, toasts, dialog chrome, the start page, and the welcome page. It is slice 2 of the build order in `design/prototype/HANDOFF.md`. The existing components are restyled in place, there is no second component set, and no prototype JavaScript is copied. The toolbar gains the overflow menu, the compact and full layouts, and the plain text actions that need no dialog. Settings gains the `toolbar`, `status_bar`, and `preview_tabs` controls that spec 0010 stored without a control.

The owner was not available. Every open choice below that is not theirs to make was settled at the default nearest the prototype and is listed under *Assumptions*. The choices that are theirs are listed under *Decisions waiting for the user*, and the build goes ahead on the named default meanwhile.

## Requirements

**User stories**:
- As a student, I want the shell to look and behave like the design I approved, so that the app feels calm and finished.
- As a student, I want the toolbar to fold into a menu instead of wrapping, so that a narrow window stays usable.
- As a student, I want short messages to appear and go away by themselves, so that results do not pile up in a status line.
- As a student, I want a start page with my recent notes and templates, so that I can begin a lecture in one click.

**Acceptance criteria** (each one is checked in the native window, `bun run tauri dev`, at 1440 × 900 unless it names another width, in Polish and English, light and dark). AC-40 to AC-42 were added after the cross check and sit beside the criteria they belong to:

*Shell frame*
- **AC-1**: The window is a flex row: sidebar, resize handle, edge button, then `main` (top panel, view, status bar). There is no collapsed rail with the folder mark any more (`nav-rail` and `nav-collapse` are gone).
- **AC-2**: The sidebar is 264 px wide at start. Dragging the 6 px resize handle changes the width between 240 px and 440 px, and the drag follows the pointer at every UI size (pointer delta divided by the UI zoom). Double click on the handle returns to 264 px. Hovering or dragging shows a 2 px accent line. The width holds for the session and is not written to disk.
- **AC-3**: The edge button (14 × 44 px, chevron icon) sits on the sidebar's right edge at half height. Clicking it, or `Ctrl+Alt+B`, hides the sidebar (width eases to 0 in 0.18 s) and moves the button to the window's left edge. Clicking again shows it. The tree stays mounted while hidden, and hidden content takes no focus.
- **AC-4**: At a window width of 760 px or less, the visible sidebar floats over the note with a large shadow (it takes no room in the row), and a click in `main` or `Esc` hides it (an addition to the prototype, which only positions it; the `Esc` order is in AC-41). The toolbar grid becomes `auto 1fr auto`.

*Sidebar*
- **AC-5**: The sidebar head shows the brand (a 24 px accent "W" mark and "WYSITyp"), then two icon buttons: start page and new note. Under it sits the search box (30 px high). No pin button is drawn.
- **AC-6**: With a folder open, the body shows the folder as a root section: a 26 px row with a chevron, the folder name, and a note count. On hover or keyboard focus the row shows four 20 px actions instead of the count: new note, new folder, collapse all folders, and more. More opens the folder menu: Nowa notatka, Nowy folder, Zwiń wszystkie, then a separator, then Otwórz folder…, Otwórz plik…, Utwórz przykładową notatkę, Zamknij folder.
- **AC-7**: Tree rows are 28 px high, indent 16 px per level, and draw a 1 px guide line per level. A folder row shows a chevron (turns 90° in 0.12 s), a folder icon, its name in weight 500, and a note count. A note row shows its icon, its name (fading out over the last 20 px when cut), a 7 px dot while unsaved (muted text colour; on the open row it takes the row's text colour), and a warning badge while in a disk conflict. The open note's row uses the accent soft background, accent soft text, and weight 500.
- **AC-8**: **Luźne pliki** appears under the folder only while at least one loose note tab is open. It lists those tabs, and its title tooltip says "Pliki otwarte spoza folderu". **Szkice** appears only while the drafts folder holds at least one top level `.typ` file. It lists those files from a new Rust command `list_drafts`. Both are collapsible root sections with a count. Their rows only open: no hover actions, no row menu, no F2, no delete, because `create_note`, `create_folder`, `rename_entry`, and `delete_entry` work inside the opened folder only. A Luźne pliki row activates its open tab. A Szkice row opens through `open_note` with the absolute path the list returned (the access gate resolves it against the drafts folder) as a `draft` tab, the same kind a restored draft gets; if a tab for it is open, that tab is activated.
- **AC-9**: With no folder open, the body shows the sentence "Nie otwarto żadnego folderu. Notatki możesz pisać jako szkice albo otworzyć pojedynczy plik." and an **Otwórz folder…** button, then Luźne pliki and Szkice when they have rows. An open folder with no notes shows "Ten folder jest pusty. Utwórz pierwszą notatkę przyciskiem +." inside the root section.
- **AC-10**: The body fades over 16 px at its top edge and bottom edge while it can scroll that way.
- **AC-11**: The foot holds a settings button (it shows the pressed style while the settings modal is open) and a theme button. The theme button cycles `system` → `light` → `dark` → `system` through `set_theme`, and its tooltip says "Motyw: {current}. Kliknij, aby przełączyć na {next}.". The language select, the open folder button, the sample action, and the save phrase are no longer in the foot.
- **AC-12**: Typing in the search box shows the note text hits in the sidebar body in place of the tree, with the searching and empty sentences you already have. Clearing the box brings the tree back. Grouping by note and replace wait for slice 5.
- **AC-13**: F2 on a row, or Zmień nazwę in its menu, renames the row in place in the tree (an input in the row; Enter confirms, Esc cancels). New folder picks the first name in "Nowy folder", "Nowy folder 2", "Nowy folder 3"… that no sibling in the tree uses (compared without case), creates it through `create_folder` (Rust never numbers a name; it refuses an existing one with `AlreadyExists`), and starts that same rename. If Rust still answers `AlreadyExists` (the disk changed under the tree), the tree refreshes and an err toast says the name is taken. A rename to a taken name keeps the input open with that message under it. These rules apply to rows of the opened folder only (AC-8). Usuń opens the danger confirm dialog (AC-32). The follow strip under the sidebar (`NavFollow.svelte`) is removed.
- **AC-40**: Zamknij folder runs the leave rules (save flush; a conflict or a failed save stops it with its banner). Then the page calls `release_workspace_paths` for every open tab of the folder, so those tabs stay open with absolute keys and show under Luźne pliki, and then the new Rust command `close_workspace`. After it the tree is empty, the sidebar shows the no folder body (AC-9), the start page gives way to the welcome page when no tab is active, and opening a note of that folder by relative path is refused. Stored tabs and recents are not touched, so the next launch restores what `restore_tabs` says.
- **AC-41**: `Esc` closes one layer per press, top first: an open menu or popover, then the confirm dialog or another dialog, then the command palette, then the settings modal, then the inline rename, then the overlay sidebar at 760 px or less, then the start page (AC-34). With none of these open it does nothing in the shell. Check by opening a row menu on the overlay sidebar and pressing `Esc` twice: the menu closes, then the sidebar hides.

*Top panel*
- **AC-14**: The tab strip is 40 px high on the `bg` colour with a bottom border. Each tab is 30 px high, at least 6.5 rem wide, and all tabs share the full width. The active tab has the surface colour, a 1 px border, and the small shadow. There is no accent bar. A new tab fades up 4 px over 0.16 s.
- **AC-15**: A tab's close button (20 px) shows on hover, on the active tab, and on a dirty tab. A dirty tab shows an 8 px dot in the muted text colour in place of the close button until hovered. A tab in a disk conflict shows the dot in the danger colour (an addition; the prototype draws one dot colour). A tab whose note has a Typst error underlines its name with a wavy danger line.
- **AC-16**: The end of the strip holds a **+** button (new note, same as `Ctrl+N`) and a more button that opens the tabs menu: Otwórz ponownie zamkniętą kartę (`Ctrl+Shift+W`, disabled when nothing was closed), Zamknij wszystkie karty, Zamknij zapisane karty, a separator, then the check item Karty podglądu (kursywa), which writes `preview_tabs`.
- **AC-17**: Right click on a tab opens: Zamknij, Zamknij inne, Zamknij po prawej, Zamknij wszystkie, Przypnij kartę (only on a preview tab), Kopiuj ścieżkę, Pokaż w drzewie. Every close here runs the close rules you already have (save flush, a conflict blocks).
- **AC-18**: `Ctrl+Shift+W` reopens the most recently closed note tab (a stack of up to 10 paths kept for the session). A path that no longer opens shows an error toast and is dropped. With nothing to reopen it shows the info toast "Brak zamkniętych kart do przywrócenia.".
- **AC-19**: With `preview_tabs` on, a single click on a note row opens a preview tab with its name in italics. The next single click replaces that preview tab if its note is saved, else opens a new preview tab. Typing in it, double clicking the tab, double clicking the row, or Przypnij kartę turns it into a normal tab. With `preview_tabs` off, every open makes a normal tab. Tabs restored at start are normal tabs.
- **AC-20**: The top bar is 44 px high under the tabs. Its left part is the breadcrumb: the folder name, each parent folder, then the note name in text colour weight 500. Clicking a folder part reveals it in the tree. A loose note shows "Luźny plik" in the warning colour with the tooltip "Plik spoza folderu. Zapisujemy go w tym samym miejscu.". A draft shows "Szkice". Its right part holds the **PDF** export button (the same action as `Ctrl+Shift+E`). The export button is no longer at the toolbar's end.
- **AC-21**: Banners sit under the top panel: the disk conflict (danger) with Wczytaj z dysku and Nadpisz, the failed save (danger) with Zapisz jako… and Spróbuj ponownie, and the loose file notice (warning) with Rozumiem. The notice shows once per loose tab per session; Rozumiem hides it for that tab. When a disk conflict or a failed save first appears on a tab, an err toast with an action also shows (HANDOFF section 6): "Zmieniono na dysku: {file}" with Pokaż, or "Nie udało się zapisać: {file}" with Spróbuj ponownie. Pokaż activates that tab so its banner is in view; Spróbuj ponownie runs the same retry as the banner. The banner stays until the state clears; the toast goes on its timer.

*Toolbar*
- **AC-22**: The toolbar is a three column grid `112px minmax(0,1fr) 112px`, at least 41 px high. Left: undo and redo. Middle, centred: the sections Akapit (paragraph style menu), Znaki (bold, italic, underline, strike, superscript, subscript, code, highlight, text colour, clear formatting), Listy (bullet, numbered, term list, quote, outdent, indent, alignment menu), Matematyka (inline math, block math, blocks), Wstaw (symbol, table, image, shape, link, footnote, page break, outline). A 1 px × 18 px rule separates visible sections. Right: the view switch as three icon buttons (source, split, page).
- **AC-23**: When the middle column cannot fit, whole sections move into the ⋯ menu, lowest priority first: Wstaw, then Listy, then Matematyka, then Akapit, then Znaki. The ⋯ button shows whenever a section is hidden, and always in compact. The check runs on window resize and on UI size change, and the toolbar never wraps to a second row.
- **AC-24**: With `toolbar` = `compact` (default), superscript, subscript, term list, outdent, indent, footnote, page break, and outline are not drawn in the bar and are listed in ⋯. With `full` they are drawn in their sections. The ⋯ menu lists each hidden section under its own header, then Pozostałe (or Więcej narzędzi when no section is hidden) with the compact only tools, code block, and date, then a separator and the check item Pełny pasek narzędzi, which writes `toolbar`.
- **AC-25**: The new actions edit the Typst source in the editor as the student would, through the existing `EditorHandle`, keep the caret and selection (mousedown does not take focus), and each is in the palette and on the shortcut sheet: superscript `#super[…]` (`Ctrl+.`), subscript `#sub[…]` (`Ctrl+=`), highlight `#highlight[…]` (`Ctrl+Shift+H`), text colour menu (`Ctrl+Shift+C`), clear formatting (`Ctrl+\`), term list `/ Termin: opis`, outdent and indent (two spaces per line of the selection), alignment menu (centre and right wrap the caret's whole line as `#align(center)[…]` or `#align(right)[…]`, replacing an existing `#align(left|center|right)[…]` wrap on that line; left removes that wrap and leaves the plain line; an empty line gets the placeholder "Tekst"; justify inserts `#set par(justify: true)`), footnote `#footnote[…]` (`Ctrl+Alt+F`), page break `#pagebreak()`, outline `#outline()`, date (today's date as plain local text, not a Typst `datetime` call). A wrap action on text that already has that exact wrap removes it.
- **AC-26**: Clear formatting with a selection removes `#highlight`, `#underline`, `#strike`, `#super`, `#sub`, `#text`, `#emph`, `#strong` wraps and the `*`, `_`, and backtick marks inside it. With no selection it shows the info toast "Zaznacz tekst, z którego chcesz usunąć formatowanie." and changes nothing.
- **AC-27**: The text colour menu (a popover, AC-33) shows two rows of swatches, Kolor tekstu and Wyróżnienie, with the prototype's colour list (`COLORS` in `design/prototype/js/data.js`): Domyślny, then six colours written as Typst named colours: Czerwony `red`, Pomarańczowy `orange`, Zielony `green`, Morski `teal`, Niebieski `blue`, Fioletowy `purple`. A text swatch wraps the selection in `#text(fill: red)[…]`. A highlight swatch wraps it in `#highlight(fill: red.lighten(60%))[…]`. Domyślny runs clear formatting. The note holds the Typst name, so it looks the same in light and dark. Swatches draw with the app's tag colour tokens; the nine `--ic-*` item colours belong to slice 5.
- **AC-42**: Every new chord is checked in the native window, not only in the browser, with `preventDefault` so WebView2 does nothing of its own. Editor owned (the CodeMirror keymap, `editor: true`, active only with focus in the source): `Ctrl+.`, `Ctrl+=` (WebView2 zoom in), `Ctrl+Shift+H`, `Ctrl+Shift+C` (WebView2 inspect element in dev builds), `Ctrl+\`, `Ctrl+Alt+F`. Window owned: `Ctrl+Shift+W`. In the source editor `Ctrl+=` subscripts and does not zoom; outside the editor the window zoom stays as it is today. In a dev build `Ctrl+Shift+C` in the editor opens the colour menu, not the inspector. None of these is in the reserved list of spec 0010, and each can be rebound in Settings › Skróty.
- **AC-28**: Symbol, shape, and blocks stay drawn and disabled with the "coming soon" tooltip from spec 0009, and are not in the palette. Table, image, and link keep the behaviour they have today. The paragraph menu keeps its four styles and adds the list items (bullet, numbered, term list, quote, code block) below a separator, each with its shortcut.

*Status bar, toasts, dialogs*
- **AC-29**: The status bar is 1.85 rem high on `bg` with a top border, 12 px text in the muted colour. Left: the save state as a 7 px dot plus one of Zapisano, Nie zapisano, Zapisuję…, Konflikt z dyskiem, Błąd zapisu, coloured per phase (the dot pulses while saving); clicking it saves. Then the note path in the faint colour, cut with an ellipsis; clicking it copies the path and shows "Skopiowano ścieżkę: {path}". Right: "Wr {line}, kol {column}" for the caret, the word count with Polish plural forms ("1 słowo", "2 słowa", "5 słów"; the counting rule and fixtures are in *Value sourcing*), "Typst {version}", and the error and warning counts of the current render, each with the same Polish plural forms ("1 błąd", "2 błędy", "5 błędów"; "1 ostrzeżenie", "2 ostrzeżenia", "5 ostrzeżeń"), drawn in weight 500 with a 5 px gap. Line and column and the counts are plain text in this slice (go to line and the problems panel come in slices 3 and 5).
- **AC-30**: With `status_bar` off, the status bar is not drawn and the view takes its room. The switch is in Settings › Wygląd › Układ and takes effect at once.
- **AC-31**: Toasts stack at the bottom right, 16 px from the right edge and 44 px from the bottom, at most four (the oldest goes first). Each has a type (ok, warn, err, info) with a 24 px round tinted icon, the message, an optional action button, and a close button. A 3 px bar drains over 4.2 s (6.7 s with an action) and the toast then fades out over 0.2 s. Hover or keyboard focus inside the toast pauses both the timer and the bar (focus is an addition to the prototype, so a keyboard user can reach the action). Every toast times out; the prototype's sticky toast (no timer) is not built. Every message that the old status line showed (`session.status`) is now a toast with a fitting type. Toasts use `role="status"`; err toasts use `role="alert"`.
- **AC-32**: Every dialog shares one head (32 px tinted icon, a 15 px title, an optional muted line, and a close button with "Zamknij (Esc)" on every dialog except the confirm dialog, which, as in the prototype, has none and closes with Anuluj or `Esc`) and one foot (a hint on the left, buttons on the right, on `bg` with a top border). The new note dialog, the shortcut sheet, and the command palette chrome use them, and the confirm dialog is new: 26 rem wide, title, text, an optional alternative button on the left, Anuluj, and OK; the danger variant has a danger icon and a danger OK. The palette keeps its behaviour; only its frame, input (16 px), list height (`min(60vh, 26rem)`), match mark, and empty state change.
- **AC-33**: Menus (tab, tabs, folder, row, card, toolbar) share one look: at least 13 rem wide, 4 px padding, large radius, medium shadow, 28 px items with an icon column, a check column when needed, and the shortcut on the right. Arrow keys move, Enter runs, Esc and a click outside close, and focus returns to the opener. Popovers (the colour menu here; later slices add more) share the prototype's `.pop` look: fixed, z 70, `surface-raised`, 1 px border, radius `xl`, `shadow-lg`, 13 px, enter `pop-in .14s`, an optional 11 px arrow and a foot on `surface-sunken`. The colour menu body is the `.cmenu` grid: 15 rem wide, padding 8, gap 8, row labels `600 11px` uppercase in `text-faint`. Popovers follow the same keyboard and focus rules as menus.

*Start page and welcome*
- **AC-34**: With a folder open and no tab, the start page fills `main` with no tabs, top bar, toolbar, or status bar. The start page button in the sidebar head shows it at any time without closing tabs; it is never a tab. A **Wróć do kart** button with the tab count, or `Esc`, returns to the last active tab. The start page button again does the same.
- **AC-35**: The start page shows, in an 880 px column: the eyebrow "{weekday, day month} · {folder name}", the heading "Dzień dobry. Co dziś notujemy?" (from 18:00 until 4:59 the first words are "Dobry wieczór"), the buttons Nowa notatka (primary, with its shortcut), Otwórz inny folder, and Otwórz plik…; then **Zacznij od szablonu** with the shipped and the student's templates as cards in three columns; then **Ostatnio otwierane** with up to eight recent notes of this folder as cards in two columns. A card shows the file name and its path. A card menu holds Otwórz, Pokaż w drzewie, Kopiuj ścieżkę, and Usuń. Grids drop to two columns at 980 px and to one at 720 px.
- **AC-36**: With no folder open and no tab, the welcome page shows the 40 px mark, "WYSITyp", the line "Piszesz na stronie, która renderuje się na bieżąco. Notatki zostają zwykłymi plikami Typst.", three 38 px action rows (Nowa notatka, Otwórz notatkę…, Otwórz folder…, each with its shortcut), **Ostatnie** with the last five notes from the global recent list, and the footer "{palette key} paleta poleceń · {sheet key} skróty · {settings key} ustawienia". With tabs open it also shows Wróć do kart at the top right.

*Settings and copy*
- **AC-37**: Settings › Wygląd shows the **Układ** section with Pasek narzędzi (segmented Zwarty or Pełny, hint "Zwarty chowa rzadziej używane narzędzia pod przyciskiem ⋯.") and Pasek stanu (switch). Settings › Ogólne shows Karty podglądu (switch, hint "Pojedyncze kliknięcie w drzewie otwiera kartę kursywą, którą zastąpi następna. Edycja albo podwójne kliknięcie ją przypina.") under the restore tabs row. Each writes through `set_setting`, takes effect at once, and survives a restart. Styl interfejsu stays hidden until slice 4.
- **AC-38**: Every new string is in `messages/pl.json` and `messages/en.json` (table *Copy*), no string is hard coded, and switching the language changes every shell string at once.
- **AC-39**: Light and dark use the values in *Measurements*. With theme `system`, `html` has no `data-theme`. With reduced motion, nothing in the shell animates and the toast bar does not drain visibly (the timer still runs).

## Decision

**Chosen option**: Restyle in place (option A in the rationale).

Restyle each existing shell component to the prototype's fixed style, add a small set of shared pieces (toast host, dialog head and foot, confirm dialog, menu look), and add two small Rust commands (`list_drafts` and `close_workspace`).

## Feature design

### Components and what changes

| Component | Change |
|---|---|
| `src/App.svelte` | New frame: sidebar, resize handle, edge button, `main`. Drops `nav-rail`, `nav-collapse`, `NavFollow`. Chooses start page, welcome, or `NoteStage`. Mounts the toast host. |
| `src/lib/ui/Sidebar.svelte` | New head, root sections (folder, Luźne pliki, Szkice), inline rename, fade, foot. Props stay plain data plus callbacks. The language select prop goes. |
| `src/lib/shell/TabStrip.svelte` | Rounded tabs, dirty and conflict dots, error underline, preview italics, **+**, tabs menu, tab menu, reopen. |
| `src/lib/shell/TopBar.svelte` (new, small) | Breadcrumb and the PDF button. |
| `src/lib/shell/EditorToolbar.svelte` | Grid, sections with priority, overflow measuring, ⋯ menu, compact and full, new actions, view switch as three icon buttons. |
| `src/lib/toolbarActions.ts` | `FormatAction` and `formatShortcut` gain the new format values in the *Actions* table; new pure edits for each, the colour wraps, the line wraps for alignment, and the wrap toggle. |
| `src/lib/actions.ts` | `LabelKey` gains the label keys in the *Actions* table; `ACTION_SPECS` gains every row of it. |
| `src/lib/shell/NoteStage.svelte` | Banners restyled, loose notice added, `TopBar` mounted. |
| `src/lib/shell/StatusBar.svelte` | Save state, path copy, line and column, words, Typst version, problem counts, `status_bar`. |
| `src/lib/shell/Welcome.svelte` | Welcome restyle (AC-36). |
| `src/lib/shell/StartPage.svelte` (new) | The start page (AC-34, AC-35). |
| `src/lib/ui/Toasts.svelte` (new) | The toast host (AC-31). |
| `src/lib/ui/Dialog.svelte` (new) and `ConfirmDialog.svelte` (new) | Shared head and foot; the confirm dialog (AC-32). |
| `src/lib/ui/Menu.svelte` | Menu look, headers, checks, separators, shortcuts (AC-33). |
| `src/lib/ui/CommandPalette.svelte`, `NewNoteDialog.svelte`, `ShortcutSheet.svelte` | Chrome only. |
| `src/lib/ui/SettingsModal.svelte` | Układ section and Karty podglądu row. |
| `src/lib/state/session.svelte.ts` | `notify(type, text, action?)` replaces `status`; preview tab flag; closed tab stack; start page flag; loose notice dismissals; drafts list; sidebar width. |
| `src/styles/shell.css` (new) | The shell styles from `design/prototype/css/app.css`, ported section by section, using the app tokens. |
| `src-tauri/src/commands.rs` | `list_drafts` and `close_workspace` (new), registered with specta; bindings regenerated. |

No component reads disk.

### Actions

Every new action, its id, its owner (editor owned actions have `editor: true` and their chord lives in the CodeMirror keymap; window owned chords go through the window handler), its default chord, and its label key. Format ids are `format:<FormatAction>`. Labels are in *Copy*.

| Id | Owner | Chord | Label key | Palette |
|---|---|---|---|---|
| `format:super` | editor | `Ctrl+.` | `fmt_super` | yes |
| `format:sub` | editor | `Ctrl+=` | `fmt_sub` | yes |
| `format:highlight` | editor | `Ctrl+Shift+H` | `fmt_highlight` | yes |
| `format:color` (opens the colour menu) | editor | `Ctrl+Shift+C` | `fmt_color` | yes |
| `format:clear` | editor | `Ctrl+\` | `fmt_clear` | yes |
| `format:term` | editor | none | `fmt_term` | yes |
| `format:indent` | editor | none | `fmt_indent` | yes |
| `format:outdent` | editor | none | `fmt_outdent` | yes |
| `format:align-left` | editor | none | `fmt_align_left` | yes |
| `format:align-center` | editor | none | `fmt_align_center` | yes |
| `format:align-right` | editor | none | `fmt_align_right` | yes |
| `format:justify` | editor | none | `fmt_align_justify` | yes |
| `format:footnote` | editor | `Ctrl+Alt+F` | `fmt_footnote` | yes |
| `format:pagebreak` | editor | none | `fmt_pagebreak` | yes |
| `format:outline` | editor | none | `fmt_outline` | yes |
| `format:date` | editor | none | `fmt_date` | yes |
| `reopen-tab` | window | `Ctrl+Shift+W` | `tabs_reopen` | yes |
| `show-start` | window | none | `sb_start` | yes |
| `cycle-theme` | window | none | `cycle_theme` | yes |
| `close-folder` | window | none | `menu_close_folder` | yes, only with a folder open |

The swatch choices themselves (text or highlight in a colour) are menu items, not actions, and are not in the palette. Editor owned actions with no chord still run from the palette and the toolbar while a note is open, and follow the same palette rule as the format actions you already have when no note is open. No component keeps global state outside the session object. No markup is built from strings.

### Data model sketch

No new persisted data. Three existing keys gain behaviour (spec 0010 table): `toolbar` (`compact` or `full`, default `compact`), `status_bar` (bool, default true), `preview_tabs` (bool, default true).

Session only state (page, lost on restart, never written):

| Field | Type | Rule |
|---|---|---|
| `sidebarWidth` | number, px | 240 to 440, default 264 |
| `tab.preview` | bool on `TabModel` | at most one preview tab at a time; restored tabs are false |
| `closedTabs` | string[] | note paths, newest last, at most 10; drafts and templates are not pushed |
| `startShown` | bool | true shows the start page or welcome over the tabs |
| `looseNoticeSeen` | Set of tab keys | Rozumiem adds the key |
| `drafts` | `{ name, path }[]` | from `list_drafts`, refreshed after create, save as, discard, and drafts move |
| `toasts` | `{ id, type, text, action? }[]` | at most four |

### API surface

| Command | Inputs | Output | Errors |
|---|---|---|---|
| `list_drafts` (new) | none | `DraftEntry[]` (`name`, `path`), top level `.typ` files of the drafts folder in use, sorted by name without case | broken settings JSON as other commands |
| `close_workspace` (new) | none | `()` | a poisoned lock, as other commands |
| `set_setting` (existing) | `{ key: "toolbar" \| "status_bar" \| "preview_tabs", value }` | `Settings` | spec 0010 refusals |
| `set_theme` (existing) | theme | `Settings` | as today |
| `create_folder`, `rename_entry`, `delete_entry`, `export_pdf`, `open_note`, `open_loose_file`, `list_recent_notes`, `list_global_recents`, `list_templates`, `create_sample_note`, `get_settings` | unchanged | unchanged | unchanged |

`list_drafts` returns names and paths, not text. It reads the drafts folder straight from the access gate (`gate.drafts_dir()`), not from the `drafts_dir_in_use` settings field, which only `settings_for_page` fills. It lists through `access::list_draft_files`, so a file in a subfolder of the drafts folder is never a draft. The page never sends a folder.

`close_workspace` is the reverse of the root part of `open_workspace` (`commands.rs`, `open_workspace`): it sets `workspace_root` to none, calls `gate.set_workspace(None)` so relative paths stop resolving, and calls `forget_relative()` on the note baselines, as `open_workspace` does when it swaps folders. It does not touch the drafts folder, the loose file allow list, stored tabs, recents, or settings. The page calls `release_workspace_paths` for the open folder tabs first, so their absolute paths are on the allow list before the root goes.

Rust tests (in `commands.rs` or `access.rs` beside the existing ones): `list_drafts` returns only top level `.typ` files (a `.typ` in a subfolder and a `.txt` at the top are left out) and sorts them without case; with an empty or missing drafts folder it returns an empty list. After `close_workspace`, a relative path no longer resolves, a released absolute path of that folder still resolves, and a drafts path still resolves.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Sidebar width | px | `sidebarWidth` session field, pointer delta ÷ `--ui-zoom` |
| Root section name, count | folder name, notes | `session.rootName`, the tree you already have |
| Luźne pliki rows | name, path | open tabs of kind `note` whose key is absolute (`pathsMatch` rules) |
| Szkice rows | name, path | `list_drafts` |
| Theme button tooltip | current and next | `settings.theme` and the cycle `system → light → dark` |
| Tab dirty, conflict, error | flags | `tab.dirty`, `tab.conflict`, the render diagnostics of that tab |
| Preview italics | flag | `tab.preview` and `settings.preview_tabs` |
| Breadcrumb parts | folder and note names | the tab key split on `/`, `session.rootName`; draft from `tab.kind`; loose from an absolute key |
| Toolbar layout | compact or full | `settings.toolbar` |
| Hidden sections | ids | measured: the middle column's `clientWidth` against the sections' widths, by priority |
| Colour swatches | six Typst named colours plus Domyślny | the prototype's `COLORS` list: `red`, `orange`, `green`, `teal`, `blue`, `purple`; swatch fill from the app's `--tag-*-fg` and `--tag-*-bg` tokens (Pomarańczowy uses amber, as in the prototype), the Typst name written into the note |
| Date insert | text | `Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" })` on the page |
| Save state word and colour | phase | `tab.savePhase`, `tab.conflict`, `tab.saveFailed` |
| Line and column | numbers | `EditorHandle.getPlace()` gives the head as an offset into the editor text (always `\n` line breaks). Line = 1 + the number of `\n` before the head; column = 1 + the offset minus the offset just after the last `\n` before it (UTF-16 units, as CodeMirror counts). A pure helper does this and has unit tests |
| Word count | number | A pure helper on the active tab text, run on a short idle delay. Steps: drop `//` line comments and `/* */` comments; drop raw text in backticks (inline and fenced); drop math between `$`; drop function names `#name` (`#[A-Za-z_][\w-]*`) and a parenthesised argument list right after one; then count `Intl.Segmenter(locale, { granularity: "word" })` segments where `isWordLike`. Fixtures: `= Tytuł` → 1; `*Ala* ma _kota_.` → 3; `#text(fill: red)[dwa słowa]` → 2; `Wzór $a + b$ działa // uwaga` → 2; `` `kod` i tekst `` → 2; empty → 0 ("0 słów"). Polish form from `Intl.PluralRules("pl")` (`one`, `few`, `many`), English from `Intl.PluralRules("en")` |
| Typst version | text | `Settings.typst_version` |
| Error and warning counts | numbers | the active tab's render diagnostics by severity |
| Greeting | words | the local hour on the page: 5:00 to 17:59 "Dzień dobry", else "Dobry wieczór" |
| Eyebrow date | text | `Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" })` |
| Recent cards | paths | `list_recent_notes` for the open folder, first eight |
| Template cards | templates | `list_templates` you already have |
| Welcome recents | paths | `list_global_recents`, first five |
| Welcome footer keys | shortcuts | the effective bindings of `show-palette`, `show-shortcuts`, `settings` |
| Tabs count on Wróć do kart | number | `session.tabs.length` |
| Toast lifetime | ms | 4200, plus 2500 with an action |

### Measurements

All sizes are CSS pixels at UI size `m` and scale with `--ui-zoom` (spec 0010 AC-13). Colours are app tokens; their light and dark values are in the next table. Source: `design/prototype/css/app.css` and `components.css`.

| Part | Measurements | Colours |
|---|---|---|
| Sidebar | width 264 (min 240, max 440), `width .18s ease`; body gap 10, padding `2 8 16`; head gap 10, padding `12 10 8`; foot gap 4, padding `6 8` | `bg`; right border `border` |
| Brand | height 28, gap 8, padding left 2; mark 24 × 24, radius `sm`, `700 14px` prose; name `650 14px` | mark `accent` on `on-accent`; name `text` |
| Sidebar search | height 30, padding left 7, radius `md`, input 13 px; focus 3 px ring | `surface-raised`, border `border`, focus border `focus-ring`, ring `accent-soft` |
| Resize handle | 6 wide, margin `0 -3px`, z 6; line 2 px | line `accent` on hover and drag |
| Edge button | 14 × 44 (18 wide on hover), border 1 with no left border, radius `0 8 8 0`, icon 12, focus ring 2 | `bg`, hover `surface-sunken`, icon `text-faint` |
| Root row | height 26, `600 12px`; actions 20 × 20, radius 4, right 2 | text `text-muted`; actions on `bg` |
| Tree | gap 1, top margin 2; groups 6 top margin; row height 28 (`control-sm`), indent `4 + (level − 1) × 16`, radius `sm`; guide at `10.5 + (level − 1) × 16`, 1 wide; chevron turn `.12s`; label mask last 20; dirty dot 7; badge min width 14 | active row `accent-soft` with `accent-soft-text`; guide `border`; badge `text-faint`; dirty `text-muted` (`currentColor` on the active row); conflict badge `warning` |
| Empty tree | padding 8, 12 px, line height 1.5 | `text-muted` |
| Body fade | 16 px mask at top and bottom while scrollable | none |
| Tab strip | height 40 (2.5 rem), gap 4, padding `0 4 0 6`, bottom border | `bg`, border `border` |
| Tab | flex `1 1 0`, min width 104 (6.5 rem), height 30, padding `0 4 0 10`, radius `md`, 13 px, enter `tab-in .16s` (translate Y 4 px) | text `text-muted`; hover `hover` with `text`; active `surface`, border `border`, `shadow-sm`, text `text` |
| Tab close and dot | close 20 × 20, radius 4; dirty dot 8 | dot `text-muted`; conflict dot `danger`; error underline wavy `danger` |
| Tab drag | drop marker 2 px at ±4 px; dragged tab opacity .45 | marker `accent` |
| Top bar | height 44, padding `0 12 0 16`, 13 px; crumb buttons padding `2 4`, radius 4; end gap 6 | text `text-muted`; current `text` weight 500; loose `warning` |
| Toolbar | grid `112px minmax(0,1fr) 112px`, gap 8, min height 41, padding `6 10`; section gap 2; rule 1 × 18, margin `0 6`; ⋯ margin left 2 (12 after a section); dropdown min width 120, height 28, padding `0 6 0 9`, radius 6, 13 px; more menu min width 240 | `surface`, bottom border `border`; dropdown `surface-raised` |
| Toolbar ≤ 760 | grid `auto 1fr auto` | same |
| Banner | padding `10 16`, gap 10, `13px/1.45`, bottom border; bold title as block; actions gap 6, pushed right | warning: `warning-soft`; danger: `danger-soft` |
| Status bar | height 29.6 (1.85 rem), gap 4, padding `0 8`, top border, 12 px; items height 22, padding `0 6`, radius 4, gap 6; save dot 7, saving pulse `.8s` to opacity .35 | `bg`, text `text-muted`, hover `hover`, path `text-faint`; save colours below; errors `danger`, clean `success` |
| Toasts | fixed right 16, bottom 44, z 90, gap 8; toast max width 416 (26 rem), padding `10 10 12 10`, radius 10, `shadow-md`, `13px/1.4`, enter `pop-in .16s`; icon 24 round; bar 3, opacity .6; out: opacity 0, translate Y 4 over .2 s; buttons 24 high | background `color-mix(type 6%, surface-raised)`, border `color-mix(type 30%, border)`, icon fill `color-mix(type 16%, transparent)`; type: ok `success`, warn `warning`, err `danger`, info `accent` (icon `accent-text`) |
| Scrim | z 60, padding `72 16 16`, fade .12 s | `overlay` |
| Dialog | radius `xl`, `shadow-lg`, 13 px, max height `calc(100vh − 100px)`, enter `pop-in .14s` (translate Y −3, scale .985); head gap 12, padding `14 12 12 16`, title `600 15px/1.3`; icon 32 × 32 radius 9; sub 12 px; body padding `4 16 14`, gap 12; foot gap 8, padding `10 16`, hint 12 px | `surface-raised`, border `border`; icon `accent-soft` with `accent-text` (danger: `danger-soft` with `danger`); foot `bg` with top border |
| Confirm | width 416 (26 rem); body padding `0 18 16 60` | as dialog |
| Palette | input 16 px; list max height `min(60vh, 26rem)`; empty padding 18 | mark `accent-text` weight 600 |
| Menu | z 80, min width 208 (13 rem), padding 4, radius `lg`, `shadow-md`; item height 28; header `600 11px` uppercase | `surface-raised`, border `border`; header `text-faint`; danger item `danger` |
| Start page | column max 880, padding `56 48 64`, gap 40; eyebrow `600 11px`, letter spacing .06em, uppercase; h1 `700 30px/1.25` prose, letter spacing −.01em; buttons gap 8, top 8; sections gap 12; grids gap 12; back count pill 18 high; ≤ 980 three columns become two; ≤ 720 one column and padding `32 20` | page `surface`; eyebrow `text-muted`; empty box dashed `border`, radius `lg` |
| Welcome | centred, padding `40 24`; column `min(30rem, 100%)`, gap 28; mark 40 × 40, radius 10, `700 22px` prose; h1 `700 26px` prose; action row height 38, padding `0 10`, radius `md`, 14 px; recent row padding `6 10`, 13 px, path 12 px; back button top 16, right 20 | icons `accent-text`; path `text-muted` |
| Scrollbars | 10 wide, 3 px transparent border (2 on hover) | thumb `color-mix(text 22%)`, hover 38 %, active 50 % |
| Buttons | `.wt-btn` height 32, radius `md`, `500 13px`; `sm` 28, 12 px; icon button 32 square (`sm` 28), radius `sm`; pressed `accent-soft`; disabled opacity .5 on `.wt-btn`, .4 on icon buttons | as spec 0004 |

Token values (from `src/styles/tokens.css`; accent tokens follow `accent`, spec 0010):

| Token | Light | Dark |
|---|---|---|
| `bg` | `#f6f4ef` | `#1a1b1e` |
| `surface` | `#fffdf9` | `#202124` |
| `surface-raised` | `#ffffff` | `#27292c` |
| `surface-sunken` | `#efece4` | `#161719` |
| `overlay` | `#1f232847` | `#0000008c` |
| `hover` | `#3c321e0f` | `#ffffff0f` |
| `border` | `#e3ded3` | `#2e3034` |
| `text` | `#1f2328` | `#e8e6e1` |
| `text-muted` | `#5c6370` | `#a3a39e` |
| `text-faint` | `#878c94` | `#76777a` |
| `accent` (blue) | `#2a4fbf` | `#8aa6f2` |
| `accent-soft` / `accent-soft-text` | `#e7edfb` / `#1e3f9a` | `#243155` / `#a9bdf5` |
| `danger` / `danger-soft` | `#b42318` / `#fdecea` | `#f2877c` / `#3a1f1d` |
| `warning` / `warning-soft` | `#8a5c00` / `#fff5d9` | `#e8b44c` / `#2e2716` |
| `success` | `#17703f` | `#6cc79a` |
| `st-unsaved` (new) | `#3d4249` | `#d9d9d4` |
| `st-saving` (new) | `#9a9ea5` | `#7c7d80` |
| `st-saved` (new) | `#3d8a5e` | `#7fbf9a` |

Save state colours: saved `st-saved`, unsaved `st-unsaved`, saving `st-saving`, conflict `warning`, failed `danger`. The three `st-*` tokens are added to `tokens.css` for light and both dark blocks (the media query block and `[data-theme="dark"]`).

### Copy

Every string below is new unless marked *existing*. Keys are a suggestion; `/develop` may reuse an existing key whose Polish matches word for word.

| Key | Polish | English |
|---|---|---|
| `sb_start` | Strona startowa | Start page |
| `sb_new_folder` | Nowy folder | New folder |
| `sb_collapse_all` | Zwiń wszystkie foldery | Collapse all folders |
| `sb_folder_more` | Więcej działań na folderze | More folder actions |
| `sb_folder_empty` | Ten folder jest pusty. Utwórz pierwszą notatkę przyciskiem +. | This folder is empty. Create your first note with the + button. |
| `sb_no_folder` | Nie otwarto żadnego folderu. Notatki możesz pisać jako szkice albo otworzyć pojedynczy plik. | No folder is open. You can write notes as drafts or open a single file. |
| `sb_open_folder` | Otwórz folder… | Open folder… |
| `sb_loose` | Luźne pliki | Loose files |
| `sb_loose_title` | Pliki otwarte spoza folderu | Files opened from outside the folder |
| `sb_drafts` | Szkice | Drafts |
| `sb_empty_folder` | Pusty folder | Empty folder |
| `sb_unsaved` | Niezapisane zmiany | Unsaved changes |
| `sb_conflict` | Zmieniono na dysku | Changed on disk |
| `sb_theme` | Motyw: {current}. Kliknij, aby przełączyć na {next}. | Theme: {current}. Click to switch to {next}. |
| `sb_theme_system` / `_light` / `_dark` | systemowy / jasny / ciemny | system / light / dark |
| `cycle_theme` | Przełącz motyw | Switch theme |
| `name_taken` | Ta nazwa jest już zajęta. | That name is already taken. |
| `sb_edge` | Schowaj albo pokaż pasek boczny ({key}) | Hide or show the sidebar ({key}) |
| `sb_resize` | Przeciągnij, aby zmienić szerokość. Podwójne kliknięcie przywraca domyślną. | Drag to change the width. Double click restores the default. |
| `sb_resize_label` | Szerokość paska bocznego | Sidebar width |
| `menu_collapse_all` | Zwiń wszystkie | Collapse all |
| `menu_open_file` | Otwórz plik… | Open file… |
| `menu_sample` | Utwórz przykładową notatkę | Create a sample note |
| `menu_close_folder` | Zamknij folder | Close folder |
| `menu_rename` | Zmień nazwę | Rename |
| `menu_delete` | Usuń | Delete |
| `menu_copy_path` | Kopiuj ścieżkę | Copy path |
| `menu_reveal` | Pokaż w drzewie | Show in tree |
| `menu_open` | Otwórz | Open |
| `tabs_none` | Brak otwartych kart | No open tabs |
| `tabs_more` | Więcej działań na kartach | More tab actions |
| `tab_close` *existing label* | Zamknij ({key}) | Close ({key}) |
| `tab_preview_suffix` | (podgląd, kliknij dwukrotnie, aby przypiąć) | (preview, double click to keep) |
| `tabs_reopen` | Otwórz ponownie zamkniętą kartę | Reopen closed tab |
| `tabs_close_all` | Zamknij wszystkie karty | Close all tabs |
| `tabs_close_saved` | Zamknij zapisane karty | Close saved tabs |
| `tabs_preview` | Karty podglądu (kursywa) | Preview tabs (italics) |
| `tab_menu_close` | Zamknij | Close |
| `tab_menu_close_others` | Zamknij inne | Close others |
| `tab_menu_close_right` | Zamknij po prawej | Close to the right |
| `tab_menu_close_all` | Zamknij wszystkie | Close all |
| `tab_menu_pin` | Przypnij kartę | Keep tab open |
| `tabs_reopen_none` | Brak zamkniętych kart do przywrócenia. | No closed tabs to reopen. |
| `crumb_label` | Ścieżka | Path |
| `crumb_loose` | Luźny plik | Loose file |
| `crumb_loose_title` | Plik spoza folderu. Zapisujemy go w tym samym miejscu. | A file from outside the folder. It is saved where it is. |
| `banner_conflict_title` | Zmieniono na dysku | Changed on disk |
| `banner_conflict_text` | Inny program zmienił „{file}”, a ta karta ma własną wersję. Wybierz, którą zostawić. | Another program changed “{file}”, and this tab has its own version. Choose which one to keep. |
| `banner_reload` | Wczytaj z dysku | Load from disk |
| `banner_overwrite` | Nadpisz | Overwrite |
| `banner_failed_title` | Nie udało się zapisać | Could not save |
| `banner_save_as` | Zapisz jako… | Save as… |
| `banner_retry` | Spróbuj ponownie | Try again |
| `banner_loose_title` | Plik spoza folderu | File from outside the folder |
| `banner_loose_text` | Ten plik wybrałeś w oknie systemowym. Zapisujemy go tam, gdzie leży: {path}. | You picked this file in a system dialog. It is saved where it is: {path}. |
| `banner_loose_ok` | Rozumiem | Got it |
| `tb_label` | Formatowanie | Formatting |
| `tb_more` | Więcej narzędzi | More tools |
| `tb_view` | Widok | View |
| `tb_sec_para` / `_chars` / `_lists` / `_math` / `_insert` | Akapit / Znaki / Listy / Matematyka / Wstaw | Paragraph / Characters / Lists / Math / Insert |
| `tb_rest` | Pozostałe | Other |
| `tb_full` | Pełny pasek narzędzi | Full toolbar |
| `tb_para_style` | Styl akapitu | Paragraph style |
| `tb_para_plain` | Zwykły akapit | Plain paragraph |
| `tb_blocks_title` | Wstaw blok: definicja, twierdzenie, dowód… | Insert a block: definition, theorem, proof… |
| `fmt_super` / `fmt_sub` | Indeks górny / Indeks dolny | Superscript / Subscript |
| `fmt_highlight` | Wyróżnienie | Highlight |
| `fmt_color` | Kolor tekstu | Text colour |
| `fmt_clear` | Wyczyść formatowanie | Clear formatting |
| `fmt_clear_none` | Zaznacz tekst, z którego chcesz usunąć formatowanie. | Select the text you want to clear formatting from. |
| `fmt_term` | Lista terminów | Term list |
| `fmt_term_sample` | Termin: opis | Term: description |
| `fmt_indent` / `fmt_outdent` | Zwiększ wcięcie / Zmniejsz wcięcie | Indent / Outdent |
| `fmt_align` | Wyrównanie | Alignment |
| `fmt_align_left` / `_center` / `_right` / `_justify` | Do lewej / Do środka / Do prawej / Wyjustuj całą notatkę | Left / Centre / Right / Justify the whole note |
| `fmt_footnote` | Przypis | Footnote |
| `fmt_footnote_sample` | Treść przypisu | Footnote text |
| `fmt_pagebreak` | Podział strony | Page break |
| `fmt_outline` | Spis treści | Table of contents |
| `fmt_date` | Data | Date |
| `color_text` / `color_highlight` | Kolor tekstu / Wyróżnienie | Text colour / Highlight |
| `color_none` | Domyślny | Default |
| `color_red` / `_orange` / `_green` / `_teal` / `_blue` / `_purple` | Czerwony / Pomarańczowy / Zielony / Morski / Niebieski / Fioletowy | Red / Orange / Green / Teal / Blue / Purple |
| `st_saved` / `st_unsaved` / `st_saving` / `st_conflict` / `st_failed` | Zapisano / Nie zapisano / Zapisuję… / Konflikt z dyskiem / Błąd zapisu | Saved / Not saved / Saving… / Conflict with disk / Save failed |
| `st_copy_path` | Kopiuj ścieżkę | Copy path |
| `st_copied` | Skopiowano ścieżkę: {path} | Path copied: {path} |
| `st_copy_failed` | Nie udało się skopiować ścieżki do schowka. | Could not copy the path to the clipboard. |
| `st_caret` | Wr {line}, kol {column} | Ln {line}, Col {column} |
| `st_words_one` / `_few` / `_many` | {count} słowo / {count} słowa / {count} słów | {count} word / {count} words / {count} words |
| `st_typst` | Typst {version} | Typst {version} |
| `st_errors_one` / `_few` / `_many` | {count} błąd / {count} błędy / {count} błędów | {count} error / {count} errors / {count} errors |
| `st_warnings_one` / `_few` / `_many` | {count} ostrzeżenie / {count} ostrzeżenia / {count} ostrzeżeń | {count} warning / {count} warnings / {count} warnings |
| `toast_close` | Zamknij | Close |
| `toast_conflict` | Zmieniono na dysku: {file} | Changed on disk: {file} |
| `toast_failed` | Nie udało się zapisać: {file} | Could not save: {file} |
| `toast_show` | Pokaż | Show |
| `dlg_close` | Zamknij (Esc) | Close (Esc) |
| `dlg_cancel` | Anuluj | Cancel |
| `confirm_delete_title` | Usunąć „{name}”? | Delete “{name}”? |
| `confirm_delete` *existing* | Usunąć tę notatkę albo ten folder? Folder zabiera ze sobą wszystko, co jest w środku. Tego nie da się cofnąć. | Delete this note or folder? A folder takes everything inside it with it. You cannot undo this. |
| `home_greeting_day` / `home_greeting_evening` | Dzień dobry. Co dziś notujemy? / Dobry wieczór. Co dziś notujemy? | Good morning. What are we noting today? / Good evening. What are we noting today? |
| `home_open_other` | Otwórz inny folder | Open another folder |
| `home_templates` | Zacznij od szablonu | Start from a template |
| `home_recent` | Ostatnio otwierane | Recently opened |
| `home_recent_empty` | Tu pojawią się notatki, które otworzysz. | Notes you open will show here. |
| `home_card_more` | Więcej | More |
| `home_back` | Wróć do kart | Back to tabs |
| `home_back_title` | Wróć do ostatniej karty (Esc) | Back to the last tab (Esc) |
| `welcome_line` | Piszesz na stronie, która renderuje się na bieżąco. Notatki zostają zwykłymi plikami Typst. | You write on a page that renders as you type. Notes stay plain Typst files. |
| `welcome_open_note` | Otwórz notatkę… | Open note… |
| `welcome_recent` | Ostatnie | Recent |
| `welcome_keys` | {palette} paleta poleceń · {sheet} skróty · {settings} ustawienia | {palette} command palette · {sheet} shortcuts · {settings} settings |
| `set_layout` | Układ | Layout |
| `set_toolbar` | Pasek narzędzi | Toolbar |
| `set_toolbar_compact` / `_full` | Zwarty / Pełny | Compact / Full |
| `set_toolbar_hint` | Zwarty chowa rzadziej używane narzędzia pod przyciskiem ⋯. | Compact keeps rarer tools behind the ⋯ button. |
| `set_status_bar` | Pasek stanu | Status bar |
| `set_preview_tabs` | Karty podglądu | Preview tabs |
| `set_preview_tabs_hint` | Pojedyncze kliknięcie w drzewie otwiera kartę kursywą, którą zastąpi następna. Edycja albo podwójne kliknięcie ją przypina. | A single click in the tree opens an italic tab that the next one replaces. Editing or a double click keeps it. |

English has only the `one` and `other` forms (`Intl.PluralRules("en")`). The page maps `other` to `st_words_many` (and `st_errors_many`, `st_warnings_many`), and the English file holds the same text for `_few` and `_many` so both files have every key.

### Key invariants

- Typst source is the truth. Every new toolbar action is an edit of the source through `EditorHandle`. Colours are written as Typst named colours, never as theme tokens.
- The page never touches disk. Drafts come from `list_drafts`; copy path uses the clipboard API on a path the page already holds.
- Settings live only in the settings JSON, written by Rust. `toolbar`, `status_bar`, `preview_tabs`, and the theme cycle write through `set_setting` and `set_theme`. Sidebar width and preview flags are session only.
- `system` theme leaves `data-theme` off `html`. The new `st-*` tokens are defined for both dark paths.
- Every string is in both message files. `src/bindings.ts` and `src/paraglide/` are regenerated, never hand edited.
- `Ctrl+,` stays Settings. Subscript is `Ctrl+=`, superscript `Ctrl+.`, the sidebar `Ctrl+Alt+B`, and no new default uses a reserved chord from spec 0010 (`Ctrl+Alt` plus A, C, E, L, N, O, S, X, Z). `Ctrl+Alt+F` and `Ctrl+Shift+W` are free today. `Ctrl+=` and `Ctrl+Shift+C` are WebView2 chords; AC-42 says how they are taken in the editor.
- A note that has not changed is never written. Closing tabs from menus uses the same flush.

### Security model

One local user, no roles. `list_drafts` lists only the drafts folder the gate already allows. `close_workspace` only narrows the gate (it removes the folder root). No path from the page widens the gate. The clipboard is written only on a click.

### Critical test scenarios

- Narrow the window from 1440 px to 700 px with a note open: sections leave the toolbar into ⋯ in priority order, the bar never wraps, and at 760 px the sidebar floats. Verifies **AC-4**, **AC-23**.
- Single click three notes in the tree with `preview_tabs` on: one italic tab is replaced each time; type in it and click another note: two tabs. Verifies **AC-19**.
- Select "a" and press `Ctrl+.` twice: `#super[a]` then `a` again. Verifies **AC-25**.
- Clear formatting with no selection shows the info toast and the file is unchanged. Verifies **AC-26**.
- Turn `status_bar` off and `toolbar` to `full`, restart: both hold. Verifies **AC-24**, **AC-30**, **AC-37**.
- A failed export and a refused rename each show an err toast; hovering it stops the drain. Verifies **AC-31**.
- Close two tabs, press `Ctrl+Shift+W` three times: two reopen, then the info toast. Verifies **AC-18**.
- Switch theme with the foot button from `system`: `html` gains `data-theme="light"`, then `"dark"`, then loses it. Verifies **AC-11**, **AC-39**.
- With a folder open close every tab: the start page shows; open a note and press the start page button, then `Esc`: back on that note with its caret. Verifies **AC-34**.
- Delete a note from its menu: the danger confirm shows; Anuluj keeps the file. Verifies **AC-13**, **AC-32**.
- With two folder notes open, choose Zamknij folder: both tabs stay and show under Luźne pliki, the tree is empty, and a restart restores the same tabs. Verifies **AC-40**.
- At 700 px open the sidebar, right click a row, press `Esc` twice: the menu closes, then the sidebar hides. Verifies **AC-41**.
- In a dev build, in the source, press `Ctrl+=` and `Ctrl+Shift+C`: subscript is inserted and the colour menu opens; the page does not zoom and the inspector does not open. Verifies **AC-42**.
- Make the note read only on disk and type: the failed save banner and an err toast with Spróbuj ponownie both show. Verifies **AC-21**.
- New folder twice in the same parent: "Nowy folder", then "Nowy folder 2". Verifies **AC-13**.

## Assumptions

Settled here because the owner was away and the call is not theirs. Each is the default nearest the prototype.

1. The sidebar width and the hidden state hold for the session only. The prototype stored them in `localStorage`, which the app does not use, and spec 0010 has no key for them.
2. **Luźne pliki** lists open loose tabs, as the prototype does. A loose file closed from its tab leaves the list.
3. **Szkice** needs `list_drafts`, because only `restore_session` and `restore_drafts` list drafts today, and they read the text.
4. The sidebar's Recent section (spec 0005) is dropped. Recent notes live on the start page cards and in the welcome list.
5. Open another folder and the sample action move into the folder menu (and the start page for open another folder). Close folder is added there, as in the prototype.
6. The follow strip under the sidebar goes. Search hits show in the sidebar body. Rename and new folder are inline in the tree. Delete uses the confirm dialog. The status line becomes toasts.
7. Toasts are for the shell. The settings modal keeps its inline messages (spec 0010).
8. The welcome page keeps the global recent notes (spec 0007) in **Ostatnie**, because recent folders wait for a decision (D1).
9. The no note variant of the status bar is not built: in the prototype the start page and the welcome hide the status bar, so it never shows.
10. Tab peek waits for slice 3, because it shows the first A4 sheet that slice 3 builds.
11. Line and column, error counts, and the language are plain text in the status bar. Go to line comes with palette modes (slice 5), the problems panel with slice 3.
12. Symbol, shape, and blocks stay disabled "coming soon" (spec 0009 rule) until slice 6 and their scope features. Reference and its menu wait for feature 13 (pointers to labels). Date and code block are in ⋯.
13. Toolbar section priority follows the prototype's `TB_SECS` (insert 1, lists 2, math 3, paragraph 4, characters 5) and its compact set (`TB_FULL`).
14. Outdent and indent move two spaces per selected line, the prototype's step.
15. The date insert is the plain local date text, not a Typst `datetime` call, so the note reads the same everywhere.
16. Closing a tab keeps the save flush from spec 0007 rather than the prototype's "Zapisać zmiany?" question. Autosave makes the question rare, and spec 0010 settled the close flush.
17. The card menu has no Eksportuj do PDF: export works on the open note only today.
18. The pin buttons (sidebar head, status bar, view bar) are not drawn. They belong to autohide in slice 4.
19. The AI button in the top bar is not drawn.
20. Delete always asks first. `confirm_delete` keeps no control and is not read, because delete is still permanent (spec 0010, line 220). The confirm dialog's text is the existing `confirm_delete` sentence.
21. Toasts differ from the prototype in two small ways: keyboard focus pauses them too (the prototype pauses on hover only), and there is no sticky toast with no timer (the prototype allows one). Errors that must stay are banners instead.
22. The Esc order (AC-41) and the overlay sidebar closing on a click away (AC-4) are additions; the prototype only positions the sidebar at 760 px.
23. Copy path writes the absolute path for a loose note or a draft, and the folder relative key joined to the folder path for a folder note.

## Decisions waiting for the user

Each one is built on the named default meanwhile.

- **D1. Recent folders.** The prototype shows recent folders on the welcome page and at the top of the folder menu. The app does not store them, and opening one by path would have the page send a root, which breaks the invariant. Doing it needs a Rust stored list and an open by index command. *Default meanwhile:* not built; the welcome keeps recent notes.
- **D2. The greeting.** Spec 0005 shows a daily phrase and the spoken name (`greeting_name`). The prototype shows a time of day greeting with no name. *Default meanwhile:* the prototype greeting; `greeting.ts` and `greeting_name` stay unused, and the saved name idea in Deferred stays there.
- **D3. Language in the sidebar.** Spec 0005 put a language select in the footer. The prototype has it only in Settings › Ogólne. *Default meanwhile:* only in settings.
- **D4. Duplicate and Show in Explorer.** The prototype's row menu has Duplikuj and Pokaż w Eksploratorze. Neither is in any slice of the build order. *Default meanwhile:* not built; listed in Follow-up.

## Deferred to later slices

| Slice | HANDOFF items left out here |
|---|---|
| 3. Page view | Tab peek, the problems panel and `Ctrl+J`, clickable error counts, the error box, the split divider, A4 sheets, fit modes, the view bar |
| 4. Float style | `ui_style`, Styl interfejsu in settings, acrylic and Mica, the four pins, `top_autohide`, `sb_autohide`, `status_autohide`, `vtb_autohide`, spring motion |
| 5. Palette and organising | Palette modes `> ? @ # :`, go to line from the status bar, note and folder icon and colour (deco picker and item colours in the tree, tabs, and cards), tags (top bar chips, tag dialog, start page tag filter, card tags), search and replace with grouped results and `Ctrl+F` / `Ctrl+H` |
| 6. Insert dialogs | Symbol picker, shapes, theorem blocks, link dialog, image dialog, table dialog |
| Not in this build order | AI assistant; section 15 prototype only items; recent folders (D1); duplicate and Show in Explorer (D4); preview paragraphs on cards |

## Supersedes and contradicts

Spec 0011 changes these lines when it is built. Until then they describe the app as it runs.

| Spec, line | It says | Spec 0011 says |
|---|---|---|
| 0004, line 33 (AC-10) | Appearance dialog opened by a footer button | Already gone (spec 0010). The foot has a settings button and a theme cycle button (AC-11) |
| 0004, line 35 (AC-12) | Failures show in the status line | Toasts (AC-31) |
| 0004, line 303 | The footer gains an Appearance button, no theme toggle | Settings button and theme cycle button |
| 0004, line 316 | Follow-up about the gear and theme button | Settled by AC-11 |
| 0005, line 23 (AC-3) | Sidebar Recent section | Removed; start page cards (AC-35) |
| 0005, line 24 (AC-4) | Section order Recent, Notes | Folder, Luźne pliki, Szkice (AC-6, AC-8) |
| 0005, line 30 (AC-10) | Hits under the field, above the tree | Hits in the body instead of the tree (AC-12) |
| 0005, line 31 (AC-11) | Language select in the footer; no gear or theme button | Gear and theme button; no language select (AC-11, D3) |
| 0005, line 32 (AC-12) | Open another folder in the footer | Folder menu and start page (AC-6, AC-35) |
| 0005, line 33 (AC-13) | Save phrase in the footer | Status bar (AC-29) |
| 0005, lines 34 and 35 (AC-14, AC-15) | Daily phrase and spoken name | Time of day greeting (AC-35, D2) |
| 0005, line 40 (AC-20) | Status line under the sidebar | Toasts (AC-31) |
| 0005, line 174 | Footer order | Foot is settings and theme only |
| 0005, line 229 | Save state in the footer | Status bar |
| 0007, line 23 (AC-4) | Dirty dot on the tab | Kept; the dot replaces the close button, plus preview tabs (AC-15, AC-19) |
| 0007, line 26 (AC-7) and line 8 | The welcome page shows whenever no tab is open | Welcome with no folder; start page with a folder (AC-34, AC-36) |
| 0007, line 35 | Source and split stay on the status bar | Stale since spec 0009: the view switch is on the toolbar (fixed in place) |
| 0009, line 18 | Sidebar is `Ctrl+\` | Stale since spec 0010: `Ctrl+Alt+B`; `Ctrl+\` is clear formatting (fixed in place) |
| 0009, line 21 | No folder: the status line says to open one | A toast |
| 0009, line 22 | The active tab grows an accent bar | Raised tab, no accent bar (AC-14) |
| 0009, line 24 | Status bar keeps save state and path | Adds caret, words, Typst version, counts; PDF moves to the top bar (AC-20, AC-29) |
| 0010, line 81 (AC-39) | `toolbar`, `status_bar`, `preview_tabs` have no control | Controls and behaviour (AC-37) |
| 0010, line 219 | Układ hidden until slice 2 | Shown (AC-37) |
| 0010, line 229 | No toast system | Toasts in the shell; the modal stays inline |

Stale lines from spec 0010 that this slice does not touch were fixed in place in the same change as this spec: 0001 lines 56 and 74 (PDF export compiles a wrapper with the page defaults), 0004 line 33 (the appearance dialog is gone), 0006 line 435 (PDF defaults are stored), 0007 lines 8, 20, 24, 27, 33, and 35 (the drafts folder can be chosen, `restore_tabs`, `autosave_delay`, the view switch on the toolbar), and 0009 line 18 (the sidebar chord). The lines this slice changes carry a short italic pointer to spec 0011.

## Build plan

Skateboard: each milestone leaves the app usable and is one commit. Shared pieces come first, so later milestones only use them.

1. **Toast host and routing.** Add `Toasts.svelte` and `session.notify`, and route every `session.status` write to a toast with a type (the old line stays empty, then goes). Add `shell.css` with the base, toast, and scrollbar sections and the `st-*` tokens. Add the toast copy. Satisfies **AC-31**, part of **AC-38** and **AC-39**.
2. **Dialog, menu, and popover chrome.** Add `Dialog.svelte` head and foot and `ConfirmDialog.svelte`, the menu look in `Menu.svelte`, and the popover base. Restyle `NewNoteDialog`, `ShortcutSheet`, and the `CommandPalette` frame. Add the scrim, dialog, menu, and popover sections of `shell.css`. Set the `Esc` layer order for menus, dialogs, the palette, and the settings modal. Satisfies **AC-32**, **AC-33**, part of **AC-41**.
3. **Frame and sidebar look.** Rebuild the frame in `App.svelte` (resize handle, edge button, 760 px overlay with click away and `Esc`) and drop the rail. Restyle `Sidebar.svelte`: head with brand and new note (the start page button comes in milestone 8), the folder root section, tree rows, the no folder body, the fade, search hits in the body, and the foot with settings and theme cycle (`cycle-theme`). What `NavFollow` still hosts keeps working until milestone 4. Satisfies **AC-1** to **AC-4**, **AC-6**, **AC-7**, **AC-9** to **AC-12**, part of **AC-5** and **AC-41**.
4. **Tree editing and the Rust commands.** Add `list_drafts` and `close_workspace` in Rust with their tests and regenerate the bindings. Add Luźne pliki and Szkice (open only), the folder menu with close folder (`close-folder`), inline rename, new folder naming, and the delete confirm. Remove `NavFollow.svelte`. Satisfies **AC-8**, **AC-13**, **AC-40**.
5. **Tabs, top bar, banners.** Restyle `TabStrip.svelte` with dots, error underline, **+**, tabs menu, tab menu, reopen stack (`reopen-tab`), and preview tabs. Add `TopBar.svelte` with the breadcrumb and PDF. Restyle the banners, add the loose notice and the conflict and failed save toasts with actions. Add Karty podglądu to Ogólne. Satisfies **AC-14** to **AC-21**, part of **AC-37**.
6. **Toolbar.** Rebuild `EditorToolbar.svelte` as the grid with sections, priority overflow, ⋯ menu, compact and full, and the icon view switch. Extend `FormatAction`, `formatShortcut`, `LabelKey`, and `ACTION_SPECS` per *Actions*, with unit tests for every new edit. Add the paragraph and alignment menus and the colour popover. Check each new chord in the native window. Add Pasek narzędzi to Układ. Satisfies **AC-22** to **AC-28**, **AC-42**, part of **AC-37**.
7. **Status bar.** Restyle `StatusBar.svelte` with save colours, save on click, copy path, caret (with the offset helper and its tests), words (with the counting helper and its fixtures), Typst version, and counts. Add Pasek stanu to Układ and hide the bar when off. Satisfies **AC-29**, **AC-30**, rest of **AC-37**.
8. **Start page and welcome.** Add `StartPage.svelte`, the start page flag, `show-start`, and the start page button in the sidebar head; Wróć do kart and `Esc`. Restyle `Welcome.svelte`. Check every part against the prototype at 1440 × 900, 1000 px, and 760 px in light and dark. Satisfies **AC-5**, **AC-34** to **AC-36**, and closes **AC-38**, **AC-39**, **AC-41**.

## Consequences

**Positive**:
- The shell matches the approved design, and the later slices build on the same frame, menus, dialogs, and toasts.
- Messages no longer pile up in one line; they come and go.
- The toolbar fits any width without wrapping.

**Negative / tradeoffs**:
- A large visual change in eight commits; spec 0005 and 0007 tests that look for the footer, the Recent section, the status line, or the rail will need updating.
- Toasts disappear. A student who looks away can miss a message (hover and focus pause it; errors use `role="alert"`).
- Overflow needs width measuring in the page, a small amount of layout code that a pure CSS toolbar would not need.
- Several prototype items wait (recent folders, tab peek, pins, tags), so the shell looks a little emptier than the prototype until slices 3 to 5.

**Neutral**:
- Two small Rust commands (`list_drafts`, `close_workspace`), no new settings key, no new package.
- `greeting.ts` and `greeting_name` stay in the code, unused, until D2 is answered.

## Follow-up

- [ ] Ask the owner D1 to D4.
- [ ] Recent folders need their own small design (Rust list, open by index) if D1 is yes.
- [ ] Duplicate and Show in Explorer need a scope row if D4 is yes.
- [ ] After milestone 8, run `/check verify fixed style shell` side by side with the prototype at 1440 × 900 in light and dark (HANDOFF section 18).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).
