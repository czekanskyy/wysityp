# Verify: settings modal and settings keys (feature 24)

Branch `feat/settings-modal`. Spec `docs/specs/0010-settings-modal-settings-keys/index.md`. Date 2026-11-11.

## Verdict: FAIL (first pass; superseded by "Re-verify (2026-11-11)" at the end, which is PASS)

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

## Re-verify (2026-11-11)

Branch `feat/settings-modal` at `4de9cd8`. This pass checked the F1 fix (`ba50e35`) and the polish pass (`217f5c6`, `79fe499`, `4de9cd8`) in the real native app. Scratch folder `S` is the same as above. Everything of this pass is in `S\rv\` (called `R` below).

### Verdict: PASS, with two open items that are not acceptance criteria

Every acceptance criterion now passes. AC-22 passes natively. AC-29, the online path of AC-31 and the real clear of AC-32 stay "proven by Rust tests" (see "Not proven natively" above, unchanged). Two things are still wrong and are not ACs:

1. The "no stale nav focus ring on mouse reopen" fix does not work in the real app (P5 below).
2. A clean CRLF note is rewritten with LF when you leave its tab or close it, with no edit (the line ending finding below). This is the follow up already listed in the spec at line 314. This pass adds exact numbers and shows it also happens on a plain open then close. Resolved after this pass by `fix(files): keep a note's own line endings and never write a clean CRLF note` (see the note at the end of section 2).

The Verify box in `docs/scope/scope.md` is ticked on this basis. If you treat either open item as a blocker, untick it.

### How it was run

- Same method as above: `bun run tauri dev`, WebView2 over CDP on 9222, 1440 by 900, native folder picker driven with `SendKeys`. Prototype from `python -m http.server 5199` read in a headless Edge on 9333.
- Data protection, stricter this time. Before the app started, `settings.json` and the whole drafts and templates folders were copied to `R\backup\` with hashes in `R\backup\hashes.txt`. The drafts folder setting was pointed at an empty throwaway folder (`R\drafts`) and the stored session was removed, so the real draft never opened. All typing happened in throwaway notes in `R\notes\` (`a.typ`, `b.typ`, `crlf1.typ`, `crlf2.typ`, `plain.typ`). No real draft tab was ever opened, typed in or closed.
- The app and dev server, the prototype server and the headless Edge were killed, and no process of mine is left (checked with `Get-Process` and `netstat`).

### 1. F1 and AC-22: closing the active tab

Script `R\f1.mjs`, output `R\f1-out.txt`. Two notes open (`a.typ`, `b.typ`), type `zzz` in `a.typ`, close `a.typ`, then wait 3.5 s, blur, and press `Ctrl+S`.

| Close way | Autosave | Tab gone | Editor shows | `b.typ` bytes after timer, blur, `Ctrl+S` | `a.typ` on disk |
|---|---|---|---|---|---|
| close button | on | yes, tabs `["b.typ*"]` | `= Bravo\nbravo line\n\n` | unchanged (`b unchanged: true` three times) | `= Alpha\nalpha line\nzzz` |
| close button | off | yes | the neighbour | unchanged | same text, saved by the close |
| `Ctrl+W` | on | yes | the neighbour | unchanged | same |
| `Ctrl+W` | off | yes | the neighbour | unchanged | same |
| middle click | on | yes | the neighbour | unchanged | same |
| middle click | off | yes | the neighbour | unchanged | same |

With autosave off the tab showed a dirty dot before the close and the close still saved the text, as AC-22 asks. No dialog appeared (`dialogs: []`). The earlier symptom (closed tab stays, neighbour overwritten) did not occur in any of the six runs.

Tab switching, script `R\sw.mjs`, output `R\sw-out.txt`: type `AAA` in `a.typ` and `BBB` in `b.typ`, then switch back and forth five times, autosave on and off. Each switch showed the right tab's own text (`on a.typ editor: "= Alpha\nalpha line\nAAA"`, `on b.typ editor: "= Bravo\nbravo line\nBBB"`). On disk after more typing, `a.typ` held only `AAAa2` and `b.typ` only `BBBb2`. Closing `b.typ` (the right tab) and pressing `Ctrl+S` changed neither file's text. Result: AC-22 met.

### 2. Line endings (CRLF), exact finding

Script `R\le.mjs`, output `R\le-out.txt`. Files were written with CRLF by the script. Hashes are the first 12 characters of sha256, lengths in bytes.

| Step | `crlf1.typ` | `crlf2.typ` | `plain.typ` |
|---|---|---|---|
| at start (written by script) | `ea241312deab`, 37 B, 3 CRLF | `46da8ea5ee69`, 24 B, 2 CRLF | `04942afc7d11`, 30 B, 2 CRLF |
| open `crlf1.typ` | unchanged | unchanged | unchanged |
| open `crlf2.typ` (so `crlf1.typ` is left) | `b2ea40ff2ee0`, 34 B, 0 CRLF | unchanged | unchanged |
| switch to `crlf1.typ` (so `crlf2.typ` is left) | same | `3fa2c6fed892`, 22 B, 0 CRLF | unchanged |
| focus the editor, then blur | no change | no change | unchanged |
| close both tabs | no change | no change | unchanged |
| open `plain.typ` | | | unchanged |
| close `plain.typ`, no edit | | | `7ecd5329965c`, 28 B, 0 CRLF |

- Yes, a clean CRLF note is rewritten with LF when you switch away from its tab, with no edit and no dirty dot. Each rewrite drops one byte per line break (37 to 34, 24 to 22, 30 to 28).
- It also happens on a plain open then close of one note (`plain.typ`: `04942afc…` to `7ecd5329…`, mtime changes), so you do not need two tabs.
- It does not happen on open alone, focus, or blur.
- It happens with autosave on and with autosave off (the run was repeated, hashes identical).
- After typing `Q` and saving, `crlf1.typ` was `390b841d69ce`, 35 B, `"= Crlf one\nfirst line\nsecond line\nQ"`, so an edit also leaves LF only.
- Cause: CodeMirror reads the file with its line breaks as LF, and the leave or close flush writes the editor text back. This is the open item at spec line 314 ("Check that saving keeps CRLF or LF as found"). It is not a regression of F1, and it touches nothing outside the note you opened. It does break the invariant that the note on disk only changes when you change it, so it should be fixed soon.
- Resolution (2026-11-11, after this pass): the leave or close write came from `snapshotActive` in `src/lib/state/session.svelte.ts`, which compared the editor's LF text with the CRLF text read from disk and marked the clean tab unsaved. Tab text is now held with LF breaks, so a clean note is never written, and Rust saves with the file's own line breaks (dominant style for a mixed file, LF for a new note). Covered by session tests (clean CRLF leave and close make no write) and Rust tests in `files.rs` and `templates.rs`. Not re-run in the native app.

### 3. Polish items

| # | Item | Verdict | Evidence |
|---|---|---|---|
| P1 | Thin scrollbar | PASS | The modal scroller is 10 px wide in the app and in the prototype (`R\app\*.metrics.json` against `R\proto\*.metrics.json`, script `R\pm.mjs`). Shots `R\app\dark-1440-keys.png`, `R\proto\dark-1440-keys.png`. |
| P2 | Preview column position | PASS | Card top 104 against 104.4, "Źródło" caption 548 against 548.4, mini page 589.4 against 589.8 (app against prototype, `R\app\dark-general.metrics.json` and `R\proto\dark-general.metrics.json`). |
| P3 | Path row in Pliki i foldery | PARTLY | One row, and the long path wraps inside its own box, as the fix says. But the look still differs from the prototype (U1 below). `R\app\light-1440-files.png`, `R\proto\light-1440-files.png`. |
| P4 | Package list reload on reopen | PASS | Added a fake package while the modal was closed, reopened on Pakiety, and the new row showed with no section change. Shots `R\shots\pk-reopen-1.png`, `R\shots\pk-reopen-2.png`, script `R\pk.mjs`. The fake package folder was removed after. |
| P5 | No stale nav ring on mouse reopen | FAIL | After a mouse reopen the last used nav button still shows the blue ring: `R\shots\pl-nav-mouse-reopen.png` (compare `pl-nav-key-reopen.png`, `pl-nav-unfocused-current.png`; scripts `Rpl1.mjs`, `Rpl1b.mjs`). Cause: the ring is a `box-shadow` set in `src/app.css:67-73` (`button:focus-visible`). The new rule in `src/styles/settings.css:280-282` (`dialog.settings-modal.quiet .st-nav button:focus-visible { outline: none; }`) removes only the `outline`, not the `box-shadow`, so the ring stays. A jsdom test cannot see this because jsdom computes no cascade. Fix idea: also set `box-shadow: none` in that rule. |
| P6 | Esc clears the recorder notice | PASS | Triggered a refusal notice, started a recording, pressed `Esc`: the recording stopped and the notice was gone. `R\shots\pl-esc-notice.png`, script `R\pl2.mjs`. |
| P7 | No extra Tab stop | PARTLY | The preview box and the source `pre` are no longer stops (`tabindex="-1"`). One empty stop still sits at the wrap point of the cycle in every section, and the shortcut sheet shows the same, so it is the platform's own modal behaviour (WebView2 puts `BODY` in the cycle when the last control is passed). I count this as not an app bug. Scripts `R\pl3.mjs`, `R\pl3b.mjs`, `R\pl3c.mjs`. |
| P8 | Stepper double click | PASS | Source size 13 to 15 with two quick clicks, 13 to 16 with three. Script `R\pl4.mjs`. |

### 4. Fresh screenshot pass against the prototype

1440 by 900, light and dark, all ten sections, and the modal at 760 in light. Screenshots: `R\app\{light,dark}-1440-{general,appearance,keys,editor,page,pdf,packages,files,privacy,about}.png` and `R\app\light-760-appearance.png`. Prototype shots in `R\proto\` with the same names. Side by side composites: `R\comp-{light,dark}-{general-appearance,keys-editor,page-pdf,packages-files,privacy-about}.png`. Text was also diffed (`R\app\*.txt` against `R\proto\*.txt`): every text difference is on the spec's recorded list.

The ring on Ogólne seen in my app shots is my script (a JS click leaves focus there), not the app. P5 is the real ring finding.

Differences the spec's recorded list does not cover:

- U1: Pliki i foldery path styling. The app shows the path in a tinted box in regular weight with the "Zmień…" button pushed to the right edge. The prototype shows a bold plain path with the button right after it. `R\app\light-1440-files.png` and `R\proto\light-1440-files.png`.
- U2: Źródło preview markers. In the app the `=` and `*` markers are bright, the prototype's are muted, and the comment line is upright where the prototype's is italic. `R\z-source-dark.png`, `R\comp-dark-keys-editor.png`.
- U3: mini page preview. The text is a little larger and the heading lighter, so the callout wraps on a different line. `R\z-minipage-dark.png`.

The Pakiety section shows an empty list in the app and a sample list in the prototype. That is a data state, not a difference.

Still open from the recorded list and unchanged: shortcut groups and labels, the page font hint, ligature glyphs, rows stacked at 760.

### Not proven natively (unchanged)

- AC-29: opening the PDF viewer (Rust tests).
- AC-31: the online path and an actual "no network request" check (Rust tests for the gate).
- AC-32: the real cache delete and freed size message (Rust tests).
- AC-13: drag handles do not exist yet.

### Restore and clean up

`settings.json` was copied back from `R\backup\settings.json` after the app was stopped. Hashes after, compared with `R\backup\hashes.txt`:

| File | sha256 | Same as backup |
|---|---|---|
| `%APPDATA%\app.wysityp\settings.json` | `8f1c04ee1f20e0b58db10947a4266c6097e51df0af5dbafc5739906ec9f95aa1` | yes |
| `%APPDATA%\app.wysityp\drafts\untitled.typ` | `b6a2655c29c082d6b45e08f57aab50284c847950b3954c7b5b363a7dca818086` | yes |
| `%APPDATA%\app.wysityp\templates\CON.typ` | `2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881` | yes |

- `wysityp.log` gained app start lines (the app's own log, not in the backup).
- `%LOCALAPPDATA%\typst` does not exist, so the real package cache was never created or cleared.
- No real draft or note was opened, edited, moved or deleted.
