# Verify: settings modal and settings keys (feature 24)

Branch `feat/settings-modal`. Spec `docs/specs/0010-settings-modal-settings-keys/index.md`. Date 2026-11-11.

## Verdict: FAIL

One acceptance criterion is not met, and the cause is a bug that can lose a note. Closing the active tab while another tab is open does not close it, and a later save writes the closed tab's text into the neighbour's file (see F1). Everything else you can drive natively passed, with a few criteria proven only partly in the real app (listed under "Not proven natively"). Nothing was ticked in `docs/scope/scope.md`.

Next step: `/debug` on F1, then verify again.

## How it was run

- The real Tauri app, started with `bun run tauri dev` (with `--config '{"build":{"beforeDevCommand":""}}'` because port 1420 was already taken), and WebView2 driven over CDP on port 9222. Key events, JS reads, resizing to 1440 by 900, and screenshots all went through CDP. The native folder picker was driven with `SendKeys`.
- The prototype was served with `python -m http.server 5199 --bind 127.0.0.1 --directory design/prototype` and read in a headless Edge on port 9333.
- Notes used were a throwaway folder with two sample `.typ` files. The drafts folder was moved to throwaway temp folders for the risky steps.
- Rust and page tests: `cargo test --manifest-path src-tauri/Cargo.toml` gave 218 passed, 0 failed. `bun run test` gave 371 passed in 25 files. `bun run check` and `bun run lint` gave 0 errors and 0 warnings. `git status` shows `src/bindings.ts` untouched.
- Scratch folder (all screenshots and scripts, outside the repo): `C:\Users\Dominik\AppData\Local\Temp\claude\9d028a9012e8468c\33df217c-7abb-4f86-a7c4-84ead9dd2bc2\scratchpad`. Below it is called `S`.

## Data protection

The dev app uses the real app folders, so these were checked at the end:

| File | sha256 before and after |
|---|---|
| `%APPDATA%\app.wysityp\settings.json` | `8f1c04ee1f20e0b58db10947a4266c6097e51df0af5dbafc5739906ec9f95aa1` (restored from `S\backup\settings.json`, same hash) |
| `%APPDATA%\app.wysityp\drafts\untitled.typ` | `b6a2655c29c082d6b45e08f57aab50284c847950b3954c7b5b363a7dca818086` (same, see F1) |
| `%APPDATA%\app.wysityp\templates\CON.typ` | `2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881` (same) |

- `wysityp.log` grew by the app start lines. That is the app's own plain log.
- The real package cache folder did not exist and was never cleared. Two fake packages were put in it for the list check and removed again, and the empty `typst` folders were removed too.
- The drafts folder change was tested only on empty throwaway folders (the real drafts folder holds a `.typ` file, so the real one was never touched by that test).

## Failures

### F1: closing the active tab does not close it, and can overwrite another note (blocks AC-22)

Steps (reproduced many times, with autosave on and off, and with a click on the tab close button, a real mouse click, `Ctrl+W`, and a middle click):

1. Open the throwaway folder with two notes, `sample.typ` and `second.typ`, so there are two tabs.
2. Make `sample.typ` the active tab and type a few characters.
3. Close that active tab.

What happens: the file is saved, the active tab switches to the neighbour, but the tab you closed is not removed from the tab strip, and the editor keeps showing the old text. A later flush (autosave, blur, `Ctrl+S`) then writes that old text into the neighbour's file. Closing an inactive tab or the last tab works.

Real damage seen once: the app overwrote the real draft `untitled.typ`. It was restored byte for byte from the backup and the hash above confirms it.

Where to look (suspect, not confirmed): `src/lib/state/session.svelte.ts:227-235`. On `main`, `attachEditor` is `this.editorAttachment(node)` with no `untrack`. On this branch it reads `this.activeId` and then runs `untrack(() => this.editorAttachment(node))`. The close path itself (`closeTabNow` around line 1913, `removeTab` around line 1955, `flushActive` around line 1682) is the same logic as on `main`. I did not run `main` to compare, so the `untrack` change is only a lead.

Evidence: scripts `S\t60.mjs` to `S\t80.mjs`, screenshots `S\shots\83-close-prompt.png`, `S\shots\84-after-close.png`, `S\shots\85-state.png`, `S\shots\86-corruption.png`, `S\shots\87-closed.png`.

Next: `/debug` it, then a regression test.

Resolution (2026-11-11, `/debug`): fixed in a `fix(tabs)` commit on this branch. The cause was not the `untrack` change. When the active tab changes, Svelte reruns the editor attachment, and its teardown (`editorAttachment` in `src/lib/state/session.svelte.ts`) ran `snapshotActive()`. Svelte runs a teardown with the `$state` values from before the flush, so the teardown saw the old `activeId` and the old tab list. The snapshot then wrote the editor text (already the neighbour's) into the closed tab and assigned that stale list back to `tabs`, which brought the closed tab back. The same teardown also gave the previous tab the next tab's text on a plain tab switch. `origin/main` has the bug too: the same probe test run on an `origin/main` worktree brought the closed tab back with the neighbour's text. The fix records which tab the editor document belongs to in a plain field (`editorTabId`). The teardown only snapshots when the editor still holds its own tab, and a save, snapshot or Save As only takes editor text for the tab that text was loaded for. Regression tests: "closing the active tab" in `src/lib/state/session.svelte.test.ts` (close with autosave on and off, and a tab switch), mounted with the real `NoteStage`. They fail without the fix and pass with it. Not run again in the native app yet: verify again.

## Per criterion verdicts

Verdict words: met, specced but missing, specced but not applied, blocked. "Rust tests" means the Rust unit tests named in the cell passed in the `cargo test` run above.

### Modal and layout

| AC | Verdict | Evidence |
|---|---|---|
| AC-1 | met | `Ctrl+,` from the editor, welcome page and sidebar opens it. `Ctrl+,` again, `Esc`, the close button and the scrim close it, and focus returns. The palette entry opens it (`S\shots\01-modal-open.png`, `02-palette.png`, `03-welcome.png`, `04-folder.png`). `grep AppearanceDialog` finds nothing in `src`, and no `appearance` action exists in `src/lib/actions.ts`. |
| AC-2 | met | Layout seen at 1600, 1440, 1240, 1100, 1040, 900 (`S\shots\20-width-*.png`) and 760 (`S\shots\21-modal-760-dark.png`, `S\app\dark-760-appearance.png`). Rows stack at 760. |
| AC-3 | met, with notes | Nav order and names are right, there is no AI section and no Prototyp card. A line by line diff against the prototype text (`S\proto\*.txt` against `S\app\*.txt`) shows only the recorded differences, except the items under "Differences the spec does not record" (shortcut row labels and one new hint). |
| AC-4 | met, with notes | Tab order, names and keyboard use work. Notes: one empty Tab stop at the end of the focus cycle, and after `Esc` cancels a shortcut recording an older notice stays visible. |
| AC-5 | met | Each of theme, accent, UI size, page colour, source font, source size, ligatures, line numbers, page font, page size, line height and alignment changed the preview at once (`S\t99.mjs`, `S\t101.mjs`). `SettingsPreview.svelte` imports no API, so it runs no compile. |

### Storage and validation

| AC | Verdict | Evidence |
|---|---|---|
| AC-6 | met | Every control wrote at once and the values held after restarts (`S\shots\80-page-after-reload.png`, `81-after-restart1.png`). |
| AC-7 | met | Bad values in the file read as defaults and the file was not rewritten (restart snapshots `S\restart*-before.json`). Rust tests `each_keys_entry_is_checked_on_its_own` and the reader tests. |
| AC-8 | met | Illegal values through `set_setting` returned errors and left the file byte identical (hash compared). |
| AC-9 | met | A write changed only its key. Unknown keys, including `ai_*`, survived. Rust tests `set_keys_writes_only_keys_and_keeps_entries_the_page_never_saw` and `ai_keys_are_never_read_or_written`. |

### Ogólne and Wygląd

| AC | Verdict | Evidence |
|---|---|---|
| AC-10 | met | Language switched pl and en with no restart (`S\shots\50-en-general.png`, `S\shots\97-en-light-*.png`). |
| AC-11 | met | `system` leaves `data-theme` off `html`. `light` and `dark` set it (`S\shots\43-follow-system-*.png`). |
| AC-12 | met | `blue` leaves `data-accent` off. The other four set it and change the tokens in both themes. |
| AC-13 | met | UI size changed the chrome and not the note text (`S\shots\41-uisize-*.png`, `42-sheet-large.png`). Note: the app has no drag handles for sidebar width or split ratio, so that sentence could not be exercised. |
| AC-14 | met | `page_follow` gave white in light and graphite in dark, updated when `system` changed, swatches dimmed, `page_color` stayed stored. |
| AC-15 | met | With `restore_tabs` off the app started on the welcome page except for a draft with text, and the stored session stayed on disk (`S\shots\82-restore-tabs-off.png`). |

### Edytor źródła and Strona

| AC | Verdict | Evidence |
|---|---|---|
| AC-16 | met | Source font, size and ligatures applied at once to the source pane. |
| AC-17 | met | Page font, size, line height and alignment applied to the rendered page, and the note file did not change. |
| AC-18 | met | Starts in the stored `view`. Changing it in settings switched the view at once. The toolbar and shortcuts did not write `view`. |
| AC-19 | met | Line numbers and wrap behave as specced in source and split, never in the rendered view. |
| AC-20 | met | `$`, `(`, `[` and `"` insert their closers, and typing the closer steps over it. Off inserts nothing extra. |
| AC-21 | met, with note | Continuation of `-`, `+` and `N.` works. Enter on an empty item removes the marker but leaves a blank line. |
| AC-22 | not met (blocked by F1) | Proven: the timed save at the chosen delay, no timed save and no blur save with autosave off, and `Ctrl+S` still saving. Failing: the tab close flush saves the file but the tab does not close (F1). |

### Shortcuts

| AC | Verdict | Evidence |
|---|---|---|
| AC-23 | met | List, grouping, filter, recording, `Esc`, `Backspace`, "domyślnie X" with undo, the "Zmienione: N" count and "Przywróć domyślne" all worked (`S\shots\70-keys-clash.png`, `71-keys-changed.png`, `74-keys-removed.png`). |
| AC-24 | met | Combinations without Ctrl or Alt and the reserved ones are refused. A clash moved the combination and showed the warning naming the other action. |
| AC-25 | met | Overrides applied at once to window and editor chords, tooltips, the palette and the sheet (`S\shots\72-palette-newkeys.png`, `73-sheet-newkeys.png`). They live only in `keys`. |
| AC-26 | met | A bad id or bad combination was ignored on its own, the others applied, and unknown ids stayed in the file. Rust test `each_keys_entry_is_checked_on_its_own`. |
| AC-27 | met | Defaults match the table. Settings is `Ctrl+,` (checked in the shortcut list). |

### PDF and packages

| AC | Verdict | Evidence |
|---|---|---|
| AC-28 | met | With `pdf_paper` A5, margin 1.5 and numbers on, the PDF media box was 419.5 by 595.3 pt (A5), the left text edge at 42.5 pt (1.5 cm) and a page number was present (`S\pdf\untitled` outputs through Ghostscript, `S\gsinfo.sh`, `S\gsbbox.sh`). A note with `#set page(paper: "a4")` gave an A4 page (595.3 by 841.9). A note with its own `#set page(margin: 4cm)` kept 4 cm (113.4 pt) on that page. A `#panic("boom")` on note line 4 came back as `untitled.typ:26-39`, exactly the byte range of the call in the note. |
| AC-29 | not proven natively | I did not run it because it opens a PDF viewer on your machine. Rust tests `opens_the_written_pdf_when_pdf_open_is_on` and `a_failed_open_still_returns_the_written_pdf` pass. |
| AC-30 | met | With dark theme and beige page colour and Cascadia and Georgia set, the PDF had a white page with no background fill (the content box held only the text) and used the default Typst font (Libertinus Serif). Rust tests `export_pdf_reads_only_the_pdf_keys` and `pdf_defaults_read_only_the_pdf_keys_and_never_write`. |
| AC-31 | met (offline side) | With `packages_online` off, a package in the cache (a fake `@preview/zzcached:0.1.0`) rendered in the PDF, and a package not in the cache gave `failed to download package (package downloads are turned off in the settings)` at the import span, in `export_pdf` and in `render_note`. The online path and "no network request" were not observed natively. Rust tests `gated_downloader_refuses_while_off_and_passes_while_on` and `the_gate_is_the_only_way_to_a_downloader`. |
| AC-32 | met, clear only by Rust tests | Empty cache showed "Pamięć pakietów jest pusta." with the button disabled (`S\shots\93-packages-empty.png`). With two fake versions it listed `@preview/zzfake:0.1.0 (2 KB)` and `0.2.0 (3 B)` (`S\shots\95-packages-list.png`). The button asked "Wyczyścić pamięć pakietów?" with focus on "Anuluj", and `Esc` cancelled with nothing deleted (`S\shots\94-packages-confirm.png`). The delete and the freed size were not run on the real cache folder. Rust tests `clear_removes_only_the_cache_contents_and_reports_the_size`, `list_reads_the_cache_and_skips_hidden_folders` and `the_cache_folder_is_not_the_local_packages_folder`. |

### Files, privacy, about

| AC | Verdict | Evidence |
|---|---|---|
| AC-33 | met | Picking an empty folder moved the draft and its `.assets` folder, the open tab and the stored session followed, `drafts_dir` was updated, the old folder was empty, a save to the old path was refused ("not open for editing") and a new draft went to the new folder (`S\shots\92-drafts-move.png`, scripts `S\t83.mjs` to `S\t85.mjs`). The modal said "Folder szkiców zmieniony. Przeniesione szkice: 1." |
| AC-34 | met | Picking a folder that already holds `untitled.typ` was refused with "Wybierz pusty folder albo nowy... Nic nie przeniesiono.", nothing moved and `drafts_dir` stayed (`S\shots\91-drafts-conflict.png`). Rust tests in `drafts::tests`. |
| AC-35 | met | A stored bad `drafts_dir` fell back for the session and stayed on disk. Rust tests `start_up_uses_a_usable_stored_folder_and_falls_back_otherwise` and `start_up_falls_back_from_a_stored_drive_root_or_home_folder`. |
| AC-36 | met | "Pokaż zawartość" showed the path and a `<pre>` whose text equals the file byte for byte (1786 chars, `S\t103.mjs`). |
| AC-37 | met | Telemetria, Połączenia sieciowe and Twoje notatki, no AI row. The "Ustawienia pakietów" button opened Pakiety Typst. |
| AC-38 | met | Version 0.1.0 (matches `tauri.conf.json`), Typst 0.15.1, MIT row, updates row, and a button that opened the shortcut sheet showing `Ctrl /` (`S\shots\96-about-sheet.png`). |
| AC-39 | met | `get_settings` returned `preview_tabs`, `confirm_delete`, `spellcheck`, `toolbar`, `status_bar`, `ui_style` and the four autohide keys. No control shows them in any section text. |
| AC-40 | met | `messages/pl.json` and `messages/en.json` both hold 382 keys, none missing and none empty. The modal worked in pl and en, in light and dark (`S\app\light-1440-*.png`, `S\app\dark-1440-*.png`, `S\shots\97-en-light-*.png`). |

## Not proven natively

- AC-29: opening the PDF viewer (Rust tests only).
- AC-31: the online path and an actual "no network request" check (Rust tests only for the gate).
- AC-32: the actual cache delete and the freed size message (Rust tests only, by design).
- AC-13: the drag handles, which the app does not have yet.

## Other observations (not tied to a failed criterion)

- Reopening the modal on the Pakiety section shows the old package list. It reloads only when you enter the section again (`SettingsPackages.svelte` loads in an effect on mount). Switching to another section and back refreshes it.
- A rapid double click on a stepper (`+`) counts one step.
- A clean tab can show a dirty dot after you leave it.
- Source text on a dark theme with the beige page colour may have low contrast. I did not measure it.

## Differences the spec does not record (prototype against app)

Compared at 1440 by 900 in light and dark, and the modal at 760, after resetting the look to the defaults. The recorded differences (no AI section, hidden Styl and Układ, dropped rows and buttons, native selects, inline messages, real versions) were left out.

1. Shortcut list (Skróty klawiszowe): the groups and labels come from the app's own actions, not from `settings.js`. Groups are PLIK, EDYCJA, WIDOK and so on instead of APLIKACJA, PLIK, KARTY. Labels differ, for example "Otwórz notatkę" without the ellipsis, "Zapisz notatkę" for "Zapisz", "Eksportuj PDF" for "Eksportuj do PDF", "Pokaż lub ukryj pasek" for "Pokaż lub schowaj pasek boczny". Some prototype rows do not exist in the app. Screenshots: `S\app\dark-1440-keys.png` and `S\proto\dark-1440-keys.png`.
2. Strona, page font hint: the app shows new text, "Czcionka zainstalowana na tym komputerze. Plik notatki się nie zmienia.", which is not in the prototype. The spec records only dropping the old hint. `S\app\dark-1440-page.png` and `S\proto\dark-1440-page.png`.
3. Preview column: the preview card sits about 24 px higher in the app (card top at y 80 against 104) and the gap to "Źródło" is about 11 px smaller. `S\app\dark-1440-general.png` and `S\proto\dark-1440-general.png`.
4. Row spacing: rows are a few pixels tighter or looser than the prototype in Wygląd and Edytor źródła, and hints wrap earlier. `S\app\dark-1440-appearance.png` and `S\proto\dark-1440-appearance.png`.
5. Edytor źródła: the ligature hint ("Łączy np. => i !=") renders with the ligature glyph in the app and as plain characters in the prototype. `S\app\dark-1440-editor.png` and `S\proto\dark-1440-editor.png`.
6. Pliki i foldery: a long real path wraps inside a box (`settings.jso` then `n`), and "Zmień…" and "Pokaż zawartość" sit below the path. In the prototype they sit beside it. `S\shots\97-en-light-files.png` and `S\proto\light-1440-files.png`.
7. Scrollbar: the app section list shows a wider default scrollbar where the prototype has a thin one (Skróty). Same screenshots as item 1.
8. Nav focus ring: after the modal is reopened, the last nav item you used keeps a visible focus ring (`S\app\dark-1440-general.png`, `S\shots\97-en-light-appearance.png`). The prototype shows no ring.
9. At 760 px the prototype keeps labels beside controls while the app stacks them. This follows AC-2, so it is expected, but the prototype does not do it. `S\app\dark-760-appearance.png` and `S\proto\dark-760-appearance.png`.

## Clean up

The app, the dev command, the prototype server and the headless Edge were stopped. The Claude preview server on port 1420 was left alone. The fake package folders were removed. The settings file was restored byte for byte (hash above).

## Resolution of the observations and differences (2026-11-11)

F1 was fixed earlier (see its own resolution above). This pass handled "Other observations" and "Differences the spec does not record". Each fix has a jsdom test where the page can reach it. The look was compared with the prototype at 1440 by 900 in light and dark, on the Vite page with a mocked backend.

Fixed in code:

- Package list on reopen: `SettingsPackages.svelte` now takes an `active` prop (the modal's `open`) and reloads each time the modal opens on it, as well as when the section is entered.
- Stepper double click: a click now steps from the value last requested, not from the value still shown, so two quick clicks count two steps. The pending value is dropped once the saved value arrives or a write fails.
- Esc in a shortcut recording also clears an older notice or refusal.
- The extra empty Tab stop at the end of the focus cycle: Chromium made the preview box and the source `pre` focusable because they scroll and hold no control. Both have `tabindex="-1"` now.
- Nav focus ring: reopening the modal by mouse no longer shows a ring on the section. It shows when the last input was the keyboard, and as soon as a key is pressed.
- Differences 3, 4 and 7: preview captions keep a 1em margin above and below, as the prototype's paragraphs do (card top at 74 against 74.3, "Źródło" caption at 509 against 511.6). A hint keeps a 1em bottom margin. The modal's scrollbar is the prototype's thin one, which also gives the content its 10 px back, so hints wrap where the prototype's do.
- Difference 6: the path and its button stay in one row. A long path wraps inside its own box.

Recorded in the spec (`### Recorded differences from the prototype`) and not changed:

- Differences 1, 2, 5 and 9 (shortcut groups and labels, the page font hint, the ligature glyphs, the stacked rows at 760).
- The segmented control keeps its 28 px option height, so Wygląd rows with one stay about 6 px taller than the prototype's. The first row of Edytor źródła is taller for the custom font field.
- Enter on an empty list item (AC-21) removes the marker and leaves a blank line. That is the rule of spec 0002 (AC-9), so the code stays.

Not reproduced:

- "A clean tab can show a dirty dot after you leave it." This was the same teardown bug as F1. After the F1 fix, a jsdom session test that switches away from a clean tab and back finds every tab clean and saved, with no write. The test fails against the code before that fix.

Not touched:

- The low contrast of source text on the dark theme with the beige page colour (not measured).
- A related finding from the test above: switching away from a clean note that has CRLF line endings saves it with LF, with no edit. That is the existing line ending follow-up in the spec.
