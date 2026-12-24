# 0010. Settings modal and settings keys

**Date**: 2026-11-11
**Status**: Accepted

## Summary

The small appearance dialog becomes the large settings modal from the approved design: sections on the left, the chosen section in the middle, and a live preview on the right. Every new setting is one more key in the same settings JSON that Rust already owns. A missing or broken value reads as its default and stays on disk untouched.

A control appears only when its behaviour exists. Keys whose behaviour comes with a later slice are stored and checked now, but get no control yet. The AI assistant is not part of this spec.

The product owner was not available. Every choice that had to be made here is listed under *Assumptions* and *Recorded differences from the prototype*.

## Requirements

**User stories**:
- As a student, I want one place for every setting, opened with `Ctrl+,`, so that I do not hunt through menus.
- As a student, I want to see a change at once in a preview and in the app, so that I can try a look without fear.
- As a student, I want to change shortcuts, so that the keys fit my hands and my keyboard.
- As a student, I want my choices to survive a restart and a broken settings file, so that the app never loses or rewrites what I chose.

**Acceptance criteria**:

Modal and layout
- **AC-1**: `Ctrl+,` opens the settings modal from anywhere in the window (editor focused, welcome page, sidebar). `Ctrl+,` again, `Esc`, the close button, or a click on the scrim closes it, and focus returns to where it was. The palette entry "Ustawienia" / "Settings" opens it too. `AppearanceDialog.svelte` and the `appearance` action no longer exist.
- **AC-2**: The modal is a grid of a 232px nav, the section, and a 456px preview, at most 1560px wide, over a scrim with 28px padding and an 8px blur. At 1240px window width or less the grid is 220px, the section, and 360px. At 1040px or less the preview hides. At 820px or less each row stacks its label over its control.
- **AC-3**: The nav lists, in this order: Ogólne, Wygląd, Skróty klawiszowe, Edytor źródła, Strona, Eksport PDF, Pakiety Typst, Pliki i foldery, Prywatność, O programie (English names in `en.json`). There is no "Asystent AI" section and no "Prototyp" card. Every label, lead, and hint is the Polish of `design/prototype/js/settings.js`, word for word, except the recorded differences below.
- **AC-4**: Focus stays inside the open modal. Every control has an accessible name, is reachable with Tab, and works with the keyboard. The nav marks the current section.
- **AC-5**: The live preview shows a small window and a page sample. It follows theme, accent, UI size, page colour (after `page_follow`), source font, source size, ligatures, line numbers, page font, page size, line height, and alignment, as soon as each one changes. It runs no Typst compile.

Storage and validation
- **AC-6**: Every control writes through a Rust command at once (no Save button). The app shows the change at once, and after a restart every value is the same.
- **AC-7**: A missing key, a value of the wrong JSON type, an out of range number, a number off its step, or an unknown enum string reads as that key's default (table *Settings keys*). The file is not rewritten by reading. A broken JSON file stays an error for every reader and writer, as today.
- **AC-8**: A writer that gets an illegal value refuses it, returns an error, and leaves the file byte for byte unchanged. The control then shows the saved value again.
- **AC-9**: A write changes only its own key. Keys the app does not know (including any `ai_*` key) and every other key survive the write unchanged.

Ogólne and Wygląd
- **AC-10**: Language switches at once with no restart, as today.
- **AC-11**: Theme `system` leaves `data-theme` off `html`. `light` and `dark` set it, as today.
- **AC-12**: Accent `blue` leaves `data-accent` off `html`. `teal`, `violet`, `amber`, and `green` set `data-accent` and change the accent tokens in light and dark.
- **AC-13**: UI size `s`, `m`, `l` scales the chrome (sidebar, tab strip, toolbar, status bar, menus, dialogs, the settings modal) by 0.92, 1, and 1.15. Note text in the source and page views keeps its own size. Drag handles (sidebar width, split ratio) still follow the pointer exactly at every size.
- **AC-14**: With `page_follow` on, the page is white when the resolved theme is light and graphite when it is dark, and it updates live when `system` follows a Windows change. The swatches dim, and `page_color` stays stored as it was. With it off, `page_color` decides, as today.
- **AC-15**: With `restore_tabs` off, the app starts with no tabs (the welcome page), except that drafts holding text in the drafts folder still open. The stored session is not read and stays on disk, so turning it back on restores at the next start.

Edytor źródła and Strona
- **AC-16**: Source font, source size (11 to 20 px), and ligatures apply to the source pane at once.
- **AC-17**: Page font, page text size (13 to 24 px), line height (1.30 to 2.00), and alignment apply to the in app rendered page at once. They never change the note file or the PDF.
- **AC-18**: The app starts in the view stored in `view` (`split` or `page`, where `page` is the app's rendered view). A stored `source`, left from the removed source only view, reads as `split` and stays in the file ([spec 0027](../0027-typeset-page-editing.md)). Changing it in settings switches the current view at once. Switching the view from the toolbar or a shortcut holds for the session and is not written.
- **AC-19**: `line_numbers` shows or hides line numbers in the source pane (split view). The rendered view never shows them. `wrap` turns line wrapping on or off in the source pane. The rendered page always wraps.
- **AC-20**: With `autopair` on, typing `$`, `(`, `[`, or `"` also inserts its closer, and typing the closer over an auto inserted one steps over it. Off, nothing extra is inserted.
- **AC-21**: With `list_continue` on, Enter at the end of a `- ` or `+ ` item starts a new item with the same marker, Enter on a `N. ` item starts `N+1. `, and Enter on an empty item removes its marker. Off, Enter only breaks the line.
- **AC-22**: With `autosave` on, a note saves `autosave_delay` seconds (0.5, 1, 2, or 5) after typing stops. Off, there is no timed save and no save when the window loses focus, while `Ctrl+S`, the tab close prompt, and the window close flush still work.

Shortcuts
- **AC-23**: "Skróty klawiszowe" lists every action of `ACTION_SPECS` that has or may have a shortcut, grouped as the palette groups them, with a filter by name or key. Clicking a shortcut records the next combination. `Esc` cancels. `Backspace` or `Delete` removes the shortcut. A changed row shows "domyślnie X" and an undo button. A "Zmienione: N" count and "Przywróć domyślne" appear when anything changed.
- **AC-24**: The recorder refuses a combination without Ctrl or Alt ("Skrót musi zawierać Ctrl albo Alt."), and refuses the reserved combinations in *Shortcut rules*. A combination already used by another action moves to the new action. The other action is left with none, and an inline warning names it ("X był przypisany do „Y”. Tam usunęliśmy skrót.").
- **AC-25**: Overrides live only in `keys`. They take effect at once, with no restart, for window chords, editor chords, toolbar tooltips, the palette, and the shortcut sheet.
- **AC-26**: A `keys` entry with a bad action id or a bad combination is ignored on its own (that action uses its default). The other entries still apply. Entries for unknown action ids stay in the file.
- **AC-27**: Default shortcuts match the table *Default shortcuts*. Settings is `Ctrl+,`.

Eksport PDF
- **AC-28**: A PDF export uses `pdf_paper`, `pdf_margin`, and `pdf_numbers` as defaults. A note that sets its own `#set page(...)` values wins for those values. Diagnostics still point at the right line of the note.
- **AC-29**: With `pdf_open` on, a successful export opens the PDF in the system default PDF viewer. A failure to open does not turn the export into a failure.
- **AC-30**: PDF export never reads `page_color`, `page_follow`, the editor fonts, the page size, the line height, or the alignment.

Pakiety Typst
- **AC-31**: With `packages_online` off, the app makes no network request. A package already in the cache still works. A package not in the cache gives a Typst diagnostic in the note. On, behaviour is as today.
- **AC-32**: "Pobrane pakiety" lists the downloaded packages (namespace, name, version) from the Typst package cache, or "Pamięć pakietów jest pusta.". "Wyczyść pamięć" asks first ("Wyczyścić pamięć pakietów?"), then deletes only the download cache (never `@local` packages) and reports the freed size. The button is disabled when the cache is empty.

Pliki i foldery
- **AC-33**: "Folder szkiców" shows the drafts folder in use. "Zmień…" opens a native folder picker run by Rust. On a pick, Rust moves every draft and its `.assets` folder into the new folder, open draft tabs and the stored session follow the move, and new drafts go there. The old folder is no longer allowed by the access gate. The new one is.
- **AC-34**: If any draft name already exists in the new folder, the whole change is refused, nothing moves, and the old setting stays. If a move fails partway, the moved items go back and the old setting stays. Either way the section shows why.
- **AC-35**: A stored `drafts_dir` that is missing, not absolute, not a usable folder, a drive root, or the home folder at start falls back to the default for that session. The key stays on disk.
- **AC-36**: "Pokaż zawartość" shows the settings file path and its raw text, read only, both returned by a Rust command.

Prywatność and O programie
- **AC-37**: "Prywatność" shows the rows Telemetria, Połączenia sieciowe (its button opens Pakiety Typst), and Twoje notatki. It has no AI row.
- **AC-38**: "O programie" shows the app version read from Tauri, the Typst version, the MIT licence row, the updates row, and a button that opens the shortcut sheet with its current shortcut.

Later keys and both languages
- **AC-39**: `preview_tabs`, `confirm_delete`, `spellcheck`, `toolbar`, `status_bar`, `ui_style`, `top_autohide`, `sb_autohide`, `status_autohide`, and `vtb_autohide` are read and validated by Rust and returned by `get_settings`, but no control shows them and the app does not act on them. *(Spec 0011 gives `toolbar`, `status_bar`, and `preview_tabs` their controls and behaviour when built.)*
- **AC-40**: Every new string is in `messages/pl.json` and `messages/en.json`. The modal works in Polish and English, in light and dark.

## Decision

**Chosen option**: Option 2, one typed setter for simple keys plus dedicated commands for the keys that need Rust to act.

The modal grows out of `AppearanceDialog.svelte` and the existing primitives. Simple keys go through one `set_setting(change)` command, whose tagged enum carries a typed value per key and is validated in Rust. Shortcuts, the drafts folder, the settings file viewer, and the package cache each get their own command, because Rust does real work for them.

## Feature design

### Settings keys

Read rule for every key: the value must have the JSON type shown and pass the check, or it reads as the default. Reading never writes. Writers refuse anything a reader would not accept.

| Key | JSON type and check | Default | Control now |
|---|---|---|---|
| `locale` | string, `pl` or `en` (existing) | `pl` | yes |
| `theme` | string, `system`, `light`, `dark` (existing) | `system` | yes |
| `page_color` | string, `white`, `beige`, `graphite`, `oled` (existing) | `white` | yes |
| `page_follow` | bool | `false` | yes |
| `accent` | string, `blue`, `teal`, `violet`, `amber`, `green` | `blue` | yes |
| `ui_size` | string, `s`, `m`, `l` | `m` | yes |
| `source_font`, `render_font` | string, existing font rule | JetBrains Mono, Inter | yes |
| `source_size` | number, whole, 11 to 20 (`13.0` accepted) | 13 | yes |
| `ligatures` | bool | `false` | yes |
| `render_size` | number, whole, 13 to 24 | 17 | yes |
| `line_height` | number, 1.30 to 2.00 on a 0.05 grid (tolerance 0.001) | 1.65 | yes |
| `align` | string, `left`, `justify` | `left` | yes |
| `view` | string, `split`, `page` ([spec 0027](../0027-typeset-page-editing.md) removed `source`) | `split` | yes |
| `line_numbers`, `wrap`, `autopair`, `list_continue` | bool | `true` | yes |
| `autosave` | bool | `true` | yes |
| `autosave_delay` | number, one of 0.5, 1, 2, 5 | 1 | yes |
| `restore_tabs` | bool | `true` | yes |
| `pdf_paper` | string, `A4`, `A5`, `Letter` | `A4` | yes |
| `pdf_margin` | number, 1 to 4 on a 0.5 grid (cm) | 2.5 | yes |
| `pdf_numbers` | bool | `true` | yes |
| `pdf_open` | bool | `false` | yes |
| `packages_online` | bool | `true` | yes |
| `drafts_dir` | string, non empty absolute path to an existing folder that is not a drive root or the home folder | app data `drafts` folder | yes |
| `keys` | object, see *Shortcut rules* | `{}` | yes |
| `preview_tabs`, `confirm_delete` | bool | `true` | later |
| `spellcheck` | bool | `false` | later (feature 11) |
| `toolbar` | string, `compact`, `full` | `compact` | later (slice 2) |
| `status_bar` | bool | `true` | later (slice 2) |
| `ui_style` | string, `fixed`, `float` | `fixed` | later (slice 4) |
| `top_autohide`, `sb_autohide`, `status_autohide` | bool | `false` | later (slice 4) |
| `vtb_autohide` | bool | `true` | later (slice 4) |
| `recent_symbols` | array of strings, known Typst symbol names, at most 14 (spec 0013, AC-13) | `[]` | no |

Out of range numbers read as the default. They are not clamped. `ai_*` keys are not read, not validated, and never written. They only ride along like any unknown key.

### Data model

- `settings.rs` keeps `SettingsFile { locale, object, recent }` and its load, change one field, save atomically pattern. New readers follow `resolved_setting` and `resolved_font`: they read from `object` and never write.
- `Settings` (returned by `get_settings`, generated into `src/bindings.ts`) gains one resolved field per key in the table, plus `keys: Record<string, string>` with only the valid entries, plus `drafts_dir_in_use: string` (the folder the access gate really uses this session).
- `AppState` gains `packages_online: AtomicBool`, loaded at start and updated by its setter.
- The access gate's drafts folder is set at start from `drafts_dir` (falling back per AC-35) instead of always `data_dir.join("drafts")`.

### API surface (Tauri commands)

| Command | Inputs | Output | Errors |
|---|---|---|---|
| `get_settings` (existing, extended) | none | `Settings` | broken JSON |
| `set_locale`, `set_theme`, `set_page_color`, `set_fonts` (existing) | as today | as today | as today |
| `set_setting` (new) | `change: SettingChange`, a tagged enum with one variant per simple key in the table, typed (`bool`, `f64`, or a string enum) | `Settings` | `BadSetting { key }`, broken JSON |
| `set_keys` (new) | `keys: Record<string, string>`, the full override map | `Settings` | `BadShortcut { id }`, broken JSON |
| `choose_drafts_dir` (new) | none (Rust opens the native folder picker) | `{ settings: Settings, moved: { from, to }[] } \| null` when cancelled | `DraftNameTaken { name }`, `DraftsDirHasNotes { name }`, `DraftsDirTooWide { path }`, `DraftsLinkRefused { path }`, `DraftsMoveFailed`, broken JSON |
| `read_settings_file` (new) | none | `{ path, exists, text }`, `exists` false before the first write | read failure |
| `list_packages` (new) | none | `{ namespace, name, version, bytes }[]` | read failure |
| `clear_package_cache` (new) | none | `{ freed_bytes }` | delete failure |
| `export_pdf` (existing, extended) | as today | as today | as today |

`set_keys` validates each entry and refuses the whole map if any entry is bad. Unknown ids already in the file are kept even when the page omits them. `clear_package_cache` deletes only the download cache folder that `typst_kit` uses (`%LOCALAPPDATA%\typst\packages` on Windows), never the `@local` data folder. The page shows the confirm before it calls.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Open the modal | every control's value | `get_settings` |
| Any control change | the saved value | the `Settings` returned by the setter |
| Wygląd hint for `system` | "teraz: ciemny/jasny" | `matchMedia("(prefers-color-scheme: dark)")` |
| Page colour shown | white, beige, graphite, or oled | `page_follow` plus resolved theme, else `page_color` |
| UI size | zoom 0.92, 1, 1.15 | `ui_size`, mapped in the page |
| Accent colours | light and dark token values | `design/prototype/css/app.css` lines 17 to 40 |
| Font lists | the choices | the existing `AppearanceDialog` lists and custom font input |
| Startup view | `split`, `rendered` | `view` (`page` maps to `rendered`) |
| Autosave wait | milliseconds | `autosave_delay` × 1000, replacing `AUTOSAVE_WAIT_MS` |
| Effective shortcut of an action | combination or none | `keys[id]` if valid, else the default table |
| Default shortcut shown as "domyślnie X" | combination or "brak" | `ACTION_SPECS` |
| PDF page defaults | paper, margin, numbering | `pdf_paper`, `pdf_margin`, `pdf_numbers`, read in Rust by a PDF only reader |
| PDF open after export | yes or no | `pdf_open`, read in Rust |
| Package list | namespace, name, version, size | `list_packages` walking the cache folder |
| Freed size message | MB with a Polish decimal comma | `clear_package_cache` |
| Drafts folder shown | path | `Settings.drafts_dir_in_use` |
| Settings file path and text | path, raw text | `read_settings_file` |
| App version | `0.x.y` | Tauri `getVersion()` |
| Typst version | `0.15.x` | a constant generated from `Cargo.lock` at build time, returned as `Settings.typst_version` |

### Shortcut rules

- A combination is canonical text: modifiers in the order `Ctrl`, `Alt`, `Shift`, then one key, joined by `+`. At least `Ctrl` or `Alt` is required.
- Allowed keys: `A` to `Z`, `0` to `9`, `F1` to `F12`, `Tab`, and `,` `.` `/` `\` `=` `-` `[` `]` `;` `'` `` ` ``. Each maps to a `KeyboardEvent.code` (`KeyB`, `Digit1`, `Comma`, `Equal`, and so on), so matching does not depend on the keyboard layout.
- `keys` values: `""` means the shortcut is removed. Any other value must be canonical. Action ids match `^[a-z0-9:-]{1,64}$`.
- Reserved, refused by the recorder and by `set_keys`: `Ctrl+C`, `Ctrl+V`, `Ctrl+X`, `Ctrl+A` (clipboard and select all), `Alt+F4`, `Alt+Tab`, and `Ctrl+Alt` (with or without `Shift`) plus `A`, `C`, `E`, `L`, `N`, `O`, `S`, `X`, `Z`, because AltGr types Polish letters there. The refusal message is "Tego skrótu używa system albo klawiatura." / "The system or the keyboard uses this shortcut.".
- `windowActionId` becomes a matcher over the effective bindings, not the fixed `chord` fields. The CodeMirror keymap for editor owned actions is rebuilt from the effective bindings through a compartment when `keys` changes. `formatCmKeys` and `formatShortcut` become the default table, not the live one.
- WebView2 browser zoom keys must not fire on a bound chord (for example `Ctrl+=`): the handler calls `preventDefault`, or zoom keys are turned off in the window config.

### Default shortcuts

Existing chords not listed here stay as they are.

| Action id | Default | Change |
|---|---|---|
| `settings` (new, replaces `appearance`) | `Ctrl+,` | new |
| `toggle-sidebar` | `Ctrl+Alt+B` | was `Ctrl+\` (spec 0009), frees `Ctrl+\` for clear formatting later |
| `export-pdf` | `Ctrl+Shift+E` | new |
| `search-notes` | `Ctrl+Shift+F` | new |
| `view-split` | `Ctrl+Alt+D` | new |
| `view-page` | `Ctrl+Alt+R` | new |
| `format:bullet` | `Ctrl+Shift+8` | new |
| `format:numbered` | `Ctrl+Shift+7` | new |
| `save-as` | `Ctrl+Shift+S` | unchanged, the prototype's Symbol chord waits |
| subscript (when its action ships) | `Ctrl+=` | reserved, the prototype's `Ctrl+,` is Settings |
| superscript (when its action ships) | `Ctrl+.` | reserved, as in the prototype |

Actions with no feature (subscript, superscript, symbol, clear formatting) are not listed in the shortcut editor. Their defaults are recorded here for the slice that adds them.

### Settings that need Rust to act

- **PDF defaults.** Export compiles an in memory main file (a virtual file id beside the template buffer pattern, never on disk) that holds `#set page(paper: "<a4|a5|us-letter>", margin: <m>cm, numbering: <"1" or none>)` and then `#include` the note's path as an escaped Typst string. The note's own `#set page` rules come later in the document, so they win. Diagnostics keep the note's file id. A small reader `settings::pdf_defaults` returns only the four PDF keys. The guard test in `settings.rs` is changed to assert that export never reads `page_color`, `page_follow`, or any editor font or size key.
- **Offline packages.** The `SystemPackages` downloader is wrapped so that each download first checks `packages_online`. When it is off, the wrapper returns a network failure without touching the network.
- **Drafts move.** `choose_drafts_dir` asks the page to flush dirty draft tabs first (the page calls save on them before it calls the command), then opens the picker, checks for name clashes across every draft and `.assets` folder, then moves them using the existing move helpers in `access.rs` (the Save As draft move keeps the `.assets` stem). It rolls back on failure, saves `drafts_dir`, updates the access gate and the stored `session` tab paths, and returns the move list so the page retargets open tabs.

### Recorded differences from the prototype

- No "Asystent AI" section, no AI row in Prywatność, and the Pakiety Typst lead loses its AI clause: "Pobranie pakietu, gdy notatka pierwszy raz go importuje. To jedyne połączenie z siecią." / "A package downloads the first time a note imports it. This is the only network connection.".
- No "Prototyp" card.
- No controls yet for `preview_tabs`, `confirm_delete`, `spellcheck`, `toolbar`, `status_bar`, `ui_style`, and the autohide keys. The "Styl interfejsu" and "Układ" parts of Wygląd are hidden until slices 2 and 4. *(Układ is designed in spec 0011.)*
- `confirm_delete` waits because delete is permanent today, not a move to the Recycle Bin. The prototype's hint ("Plik i tak trafia do kosza systemu.") would be false, and turning the confirm off would make permanent loss one click away.
- The `restore_tabs` hint drops the scroll promise, because scroll is not stored across restarts: "Otworzymy te same notatki." / "The same notes open again.".
- The `render_font` hint about `#set text(font: …)` is dropped. The rendered page is a styled editor, and a note's own font rule does not decide it.
- "Kodowanie i końce wierszy" is dropped until line ending preservation is checked.
- "Licencje" and "Sprawdź teraz" buttons are dropped. There is no licence dialog yet, and checking for updates would need the network. The update row keeps its text.
- The About row reads the real app version and Typst version, not "0.4.0" and "Typst 0.13.1", and its subtitle names the real stack ("Tauri 2, Svelte 5, Typst 0.15.x").
- `pdf_paper` offers A5 as the prototype menu does, although the handoff table lists only A4 and Letter.
- `drafts_dir` defaults to the current app data `drafts` folder, not `~/Dokumenty/WYSITyp/Szkice`, so existing drafts are not stranded.
- The settings file viewer shows the raw file as it is on disk, not a filtered JSON.
- Prototype toasts become inline messages in the section (there is no toast system). *(Spec 0011 adds toasts for the shell; the modal keeps its inline messages.)*
- Font pickers keep the app's custom font input next to the list.
- `toggle-sidebar` is `Ctrl+Alt+B`, subscript is `Ctrl+=`. There is no source only view and no `view-source` action, so `Ctrl+Alt+K` is free ([spec 0027](../0027-typeset-page-editing.md)). A stored `view-source` entry under `keys` stays in the file.
- UI size scales the chrome, not the editor pane, so CodeMirror measurement stays exact.
- Only `.typ` files directly in the drafts folder are drafts. Notes in its subfolders are ordinary files the gate does not allow on the drafts rule.
- `choose_drafts_dir` refuses a folder that already holds a `.typ` file, a drive root, and the home folder, each with its own message. It also refuses an `.assets` folder that is or holds a folder link or junction, before anything moves. The move never replaces an existing file, and a rollback removes only what the move made. The default drafts folder behaves as before.
- With `restore_tabs` off, drafts that hold text still open at start (`restore_drafts`), because no other place in the app lists the drafts folder. Blank drafts do not open, and the stored session is neither read nor written.
- With `autosave` off, the save when the window loses focus is skipped too. `Ctrl+S`, the tab close prompt, and the window close flush still save.
- `split` is the source editor plus the preview pane. The decorated rendered editor shows only in the `page` view.
- The shortcut list takes its groups and labels from the app's own action table in `src/lib/actions.ts`, not from the prototype's `ACTIONS`. So the groups are PLIK, EDYCJA, WIDOK and so on, labels such as "Zapisz notatkę" and "Eksportuj PDF" follow the app menus, and prototype rows for actions the app does not have are absent.
- The page font hint "Czcionka zainstalowana na tym komputerze. Plik notatki się nie zmienia." (`font_other_hint`) is app text for the custom installed-font field, which the prototype does not have. It extends the font input difference above.
- The ligature hint is set in the code font, so with ligatures on it shows `=>` and `!=` as the joined glyph. The prototype shows plain characters. The hint is meant to show what the switch does.
- At 820 px and below, so at 760 px too, each row stacks its label above its control (AC-2). The prototype keeps them side by side there.
- The segmented control keeps its shared 28 px option height (`--control-sm`) inside the modal, not the prototype's 22 px, so rows with one are about 6 px taller. Shrinking it would drop the target under 24 px for the whole app. Other row spacing follows the prototype: a hint keeps a 1em bottom margin, the preview captions keep a 1em margin above and below, and the section scrollbar is the prototype's thin one.
- **AC-21** keeps the editor's rule from spec 0002 (AC-9): Enter on an empty list item removes its marker and leaves a blank line above the caret. The list ends there, and the blank line keeps the next sentence from becoming a continuation of the item, which Enter would turn back into a marker. This is on purpose, not a leftover.

### Assumptions

- The default view becomes `split` per the handoff. Today the app opens in the rendered view.
- A view switch made outside settings is a session choice and is not written.
- `autosave` off keeps every safety flush (`Ctrl+S`, tab close prompt, window close).
- Out of range numbers read as the default rather than being clamped, matching the existing rule for enums.
- The live preview is static markup styled by the same tokens and classes as the real chrome and editor, with no compile.
- The accent token values are copied from the prototype CSS.

### Key invariants

- Typst source is the truth. No setting is written into a note. Rendering settings never touch the file.
- The page never touches disk. The drafts picker, the settings file viewer, the package list, and the cache clear all run in Rust. The page sends no path to them.
- One settings file holds every setting. `keys` is the only home of shortcut overrides.
- PDF export never reads `page_color`.
- Offline first is unchanged. `packages_online` can only reduce network use.

### Security model

Local single user app. Rust picks every path in this feature itself (config folder, cache folder, picked drafts folder). `clear_package_cache` refuses to delete anything outside the resolved cache folder. The drafts move only moves `.typ` drafts and their `.assets` folders that the gate already allows.

### Critical test scenarios

- Settings file with `"source_size": 40`, `"accent": "pink"`, `"keys": {"save": "S", "toggle-sidebar": "Ctrl+Alt+J"}`: source size reads 13, accent reads blue, save keeps `Ctrl+S`, the sidebar uses `Ctrl+Alt+J`, and the file bytes are unchanged. Verifies **AC-7**, **AC-26**.
- `set_setting` with `line_height` 1.33 is refused, the file is unchanged. Verifies **AC-8**.
- A write of `accent` keeps an `ai_enabled` key and an unknown key. Verifies **AC-9**.
- Rebinding bold to `Ctrl+Alt+B` moves it away from the sidebar with the warning, and both take effect without restart. Verifies **AC-24**, **AC-25**.
- Recording `Ctrl+Alt+S` is refused. Verifies **AC-24**.
- Export with `pdf_paper` A5 and a note with `#set page(paper: "a4")`: the PDF is A4. Without the rule it is A5, numbered, and an error on note line 3 is reported on line 3. Verifies **AC-28**.
- `packages_online` off with an uncached import gives a diagnostic and no request. Verifies **AC-31**.
- Changing the drafts folder to one with a clashing name refuses and moves nothing. A clean change moves drafts and assets and open tabs keep working. Verifies **AC-33**, **AC-34**.
- `page_follow` on with theme system: switching Windows to dark turns the page graphite. Verifies **AC-14**.

## Build plan

Skateboard: step 1 and step 2 together give a usable whole (the new modal doing everything the old dialog did, plus accent and UI size). Each later step adds one section. Each step is one commit by one agent.

1. **Rust settings keys.** Add every key in the table to the readers, `Settings`, `set_setting` with `SettingChange`, `set_keys`, the errors, and unit tests for each check. Regenerate `src/bindings.ts`. Satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-26** (Rust side), **AC-39**.
2. **Modal shell, Ogólne, and Wygląd.** Turn `AppearanceDialog.svelte` into `SettingsModal.svelte` with the nav, scrim, grid, breakpoints, and focus handling. Add the `settings` action on `Ctrl+,` in place of `appearance`. Build Ogólne (language, `restore_tabs`) and Wygląd (theme, accent, UI size, page colour, `page_follow`) and the live preview. Add every string to both message files. Satisfies **AC-1** to **AC-5**, **AC-10** to **AC-15**, **AC-40**.
3. **Edytor źródła and Strona.** Wire fonts, sizes, ligatures, line height, alignment, startup view, line numbers, wrap, autopair, list continuation, autosave, and its delay. Satisfies **AC-16** to **AC-22**.
4. **Shortcut editor and effective bindings.** The new default table, the matcher over effective bindings, the CodeMirror keymap compartment, the recorder with its refusals and clash move, and the section. Satisfies **AC-23** to **AC-27**.
5. **PDF defaults.** The in memory wrapper main file, `pdf_defaults`, the opener after export, the updated guard test, and the Eksport PDF section. Satisfies **AC-28** to **AC-30**.
6. **Packages.** The downloader wrapper and `packages_online`, `list_packages`, `clear_package_cache`, and the Pakiety Typst section. Satisfies **AC-31**, **AC-32**.
7. **Files.** `drafts_dir` at start, `choose_drafts_dir` with the move and rollback, `read_settings_file`, and the Pliki i foldery section. Satisfies **AC-33** to **AC-36**.
8. **Prywatność and O programie.** Both sections, the version values, and a final copy check of both message files against the prototype. Satisfies **AC-37**, **AC-38**, **AC-3**, **AC-40**.

## Consequences

**Positive**:
- One settings surface, one file, and one validation rule for every key.
- Later slices only add a control for a key that already exists and is already checked.
- Shortcuts become data, so later actions just add a default.

**Negative / tradeoffs**:
- `Settings` and the bindings grow large, and every new key means a Rust reader, a variant, and a test.
- Rebuilding the CodeMirror keymap and replacing the fixed `chord` fields touches code from spec 0009.
- The default view changes from rendered to split, and the sidebar shortcut moves, both of which current users will notice.
- The drafts move is the riskiest step (files on disk), and it needs careful rollback tests.

**Neutral**:
- `AUTOSAVE_WAIT_MS` stops being a constant.
- The settings guard test changes shape but keeps its purpose.

## Follow-up

- [ ] Spec 0006 is stale: its settings field list and AC-12 ("Settings gain no new field") predate this spec.
- [ ] Spec 0009 is stale on the sidebar chord (`Ctrl+\` is now `Ctrl+Alt+B`) and on the fixed `chord` matching.
- [ ] The Symbol action needs a default other than `Ctrl+Shift+S` (Save As keeps it).
- [ ] Delete to the Recycle Bin, then ship the `confirm_delete` control with the prototype hint.
- [x] Check that saving keeps CRLF or LF as found. Fixed in `fix(files): keep a note's own line endings and never write a clean CRLF note`. A note you did not edit is never written (tab text is held with LF breaks, as CodeMirror holds it). A saved note or template keeps the line breaks of the file it replaces. A mixed file keeps the style it has more of, a tie or a file with no break counts as LF, and a new note is LF (spec 0006). So an edited mixed file comes out in one style.
- [ ] Bring back "Kodowanie i końce wierszy" now that line endings are kept.
- [ ] Store scroll in the session, then bring back the full `restore_tabs` hint.
- [ ] A licence dialog for the "Licencje" button.
- [ ] Product owner calls to confirm: `split` as the default view, `Ctrl+Alt+B`, A5 in `pdf_paper`, the drafts move behaviour, and holding back `confirm_delete`.

## Rationale

See [rationale.md](rationale.md).
