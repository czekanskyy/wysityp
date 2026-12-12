# Desktop Verification: Palette modes, note icons and tags (Spec 0021)

- **Date**: 2026-12-12
- **Branch**: `feat/palette-modes-icons-tags` (head `c54a3f8`)
- **Target**: Real Tauri 2 Windows desktop app (`bun run tauri dev`, WebView2 CDP on `127.0.0.1:9222`, window 1280 x 821 CSS px)
- **Result**: FAIL. 14 of 17 criteria met. AC-7 and AC-17 failed. AC-8 is only partly verified. No console exceptions.

## How It Was Run
- The app was driven from Bun scripts over the Chrome DevTools Protocol: `Runtime.evaluate`, `Input.dispatchKeyEvent`/`insertText`/`dispatchMouseEvent` for real keys and clicks, and `Page.captureScreenshot`. Rust commands were called with `window.__TAURI_INTERNALS__.invoke` only for the AC-1/2/5 validation checks.
- Viewport tests used `Emulation.setDeviceMetricsOverride`. Theme and motion tests used `Emulation.setEmulatedMedia` (`prefers-color-scheme`, `prefers-reduced-motion`).
- Scripts, logs (`results.jsonl`, `console.jsonl`, `tauri-dev.log`) and screenshots (`shots\*.png`) are outside the repo, in the session scratch folder `verify-0021\`.
- Only throwaway data was used:
  - workspace `ws\` with `Analiza\wyklad-01.typ`, `Analiza\wyklad-02.typ`, `Ćwiczenia\zadania.typ` (CRLF, line 6 has an emoji before the hit), `Ćwiczenia\lista-2.typ` and `ogólne.typ`;
  - a second workspace `ws2\inne.typ`;
  - a loose file `loose\luzna.typ`;
  - a drafts folder `drafts\untitled.typ`.
  - The test `settings.json` pointed the session and the drafts folder at these files.
- Autosave was switched off in Settings so a dirty buffer could be tested. The AppData restore at the end undid this.

## Acceptance Criteria

| AC | Verdict | Evidence |
|---|---|---|
| AC-1 Storage and purity | met | `metadata.json` (`version: 1`) was created beside `settings.json`. Items are keyed by canonical absolute forward-slash paths. An unknown top-level key `x_future` survived a write (p25). With `version: 2` on disk, `get_metadata` returned `read_only: true`, writes were refused with `metadata-read-only: …`, the file hash was unchanged, and a toast appeared (`p25-v2-readonly-toast.png`, but see D3). Corrupt JSON was not touched on read; the first UI write moved it to `metadata.corrupt-1797041522.json` (content preserved), showed the info toast and started a clean file (`p25-quarantine-toast.png`). Every pre-existing `.typ` file was byte-identical at the end (SHA-256 table below). No extra files appeared in any notes folder. |
| AC-2 Path security | met | `get_metadata` returns workspace-relative keys (`Analiza Matematyczna/wyklad-01.typ`) and canonical paths only for the draft and loose file. It contains no workspace root and no config path. Refused calls: `""` (not open), a missing file (io error), `../ws2/inne.typ` (outside root), `C:/Windows/win.ini`, `set_note_tags` on a folder, `create_and_assign_tag` on `""`. |
| AC-3 Scope and continuity | met | The folder, note, draft and loose file each took a deco and tags. After `Zamknij folder`, the released `wyklad-01.typ` kept its red book icon and its tags as a loose file. Reopening `ws` re-adopted everything (`p19-ws-reopened-adopt.png`). Tagging `ws2/inne.typ` counted in the global count. Not exercised: template tabs carrying no tags. |
| AC-4 Lifecycle sync | met (one sub-check blocked) | Duplicate copied the deco and tags to `wyklad-01-kopia.typ`. Folder rename `Analiza` → `Analiza Matematyczna` moved the folder entry and its child entries. Delete removed the `-kopia` entry. The `.typ` bytes were unchanged. **Blocked**: the case-only rename `Ćwiczenia` → `ćwiczenia` is refused before any metadata hook runs (O3, pre-existing). Not exercised: `discard_draft`, `save_draft_as`. |
| AC-5 Validation | met | Refused: a 41-char tag, a blank tag, a control character, tag colour `pink`, item colour `magenta`/`gray`, note icon `package`/`folder`, folder icon `edit`, an unknown tag. After the refusal batch the file hash was the same as before. Accepted: a 40-char tag. `upsert_tag_def("ANALIZA")` recoloured the existing `Analiza` without creating a duplicate. `set_note_tags(["analiza","ANALIZA",…])` normalised and de-duplicated to `["Analiza", …]`. 21 duplicate names de-duplicated to 1 and were accepted. |
| AC-6 Mode switching | met | Ctrl+P opens universal mode. Ctrl+Shift+P and F1 open `>`. Ctrl+G opens `:`. Pressing another mode's key while open switches in place; pressing the same key closes. A typed prefix (`>?@#:`) becomes a chip with the prefix removed. Backspace at caret 0 and a chip click step back, including from `#` tag to tag list to universal. Screenshots: `p4-cmd-mode-prefix.png`, `p4-head-mode.png`, `p4-F1-cmd-mode.png`. |
| AC-7 Universal results and quick create | **failed** | Fuzzy search works (diacritic folding `cwiczenia`→`Ćwiczenia`; notes, headings, commands, tags, then the `?` and create actions). Quick create of `C# notatki` in the selected `Ćwiczenia` wrote `= C\# notatki\n` to `c-notatki.typ`; a second create made `c-notatki-1.typ`. Both opened focused (`p9-quick-create-row.png`, `p9-created-note.png`). With no tab open, `@` and `:` are hidden (p33). **Defect D1**: the empty-query "Ostatnie i otwarte" list includes notes that were never opened. |
| AC-8 Commands `>` | partly verified | 73 commands appear in groups Plik/Edycja/Widok/Format/Ustawienia with shortcut badges, including `Przejdź do wiersza… Ctrl G` and `Zarządzaj tagami notatki` (no shortcut). Filtering ranks correctly (`p5-cmd-filter-tag.png`). Not exercised: a badge updating live after a shortcut is rebound in Settings. |
| AC-9 Full text `?` | met (cosmetic D2) | One character shows the minimum hint; Enter searches at once. Results appeared about 400 ms after typing and none were present in the 0–120 ms samples. Hits group by note. Draft and loose files are searched in memory. `<mark>` highlighting is safe: a dirty line containing `<img onerror>` and `<b>` produced 0 elements. A dirty buffer replaces the disk hits for that note (the disk-only word gave no hit). Jumps land on the CRLF note at `Wr 6, kol 16` (UTF-16, after the emoji) and on the dirty note at `Wr 5, kol 62`. With no folder and no open notes, it shows "Otwórz folder lub notatkę, żeby przeszukiwać treść." (`p33-fulltext-noscope.png`). |
| AC-10 Headings `@` | met | H1–H3 are listed with indentation and line numbers. `twierdz` + Enter moved the caret to `Wr 13, kol 1` with the editor focused (`p4-head-mode.png`). |
| AC-11 Go to line `:` | met | `7:5` → `Wr 7, kol 5`. `999,0` is clamped to `16:1`. `abc` gives no row and a prompt. The status-bar caret button opens `:`, and `3,4` → `Wr 3, kol 4` (`p5-statusbar-goto.png`). |
| AC-12 Tags `#` | met | Tags show swatches and counts (`Analiza 2 not.`). Picking a tag shows the `#Analiza` chip, its notes, and "Pokaż na stronie startowej". That item is hidden for a tag used only by a loose file and hidden with no workspace open. Opening a note from here kept all tabs. Screenshots: `p14-tag-list.png`, `p14-tag-detail-analiza.png`. |
| AC-13 Deco picker | met (copy nit) | Folder, note, draft (compact menu) and loose rows all offer "Zmień ikonę i kolor…". The popover has the name, a Reset button (disabled when the item has no deco), 9 colours and 18 icons; both icon lists match the spec. The same colour and icon show live in the sidebar, tab strip, palette rows and start page cards (`p10-deco-folder-set.png`, `p11-sidebar-tabs-deco.png`, `p11-palette-deco.png`, `p15-start-filter-analiza.png`). Nit: the Reset label is "Domyślna", not "Domyślne" as the spec says. |
| AC-14 Tags dialog | met | Opened from the top-bar `+ Tag`, from the workspace, draft and loose row menus, and from the `manage-tags` command. Create and assign worked: the colour defaults to the first unused one (Niebieski, then Zielony) and can be overridden. Matching is case-insensitive (`analiza` offers no create). Toggling works and counts update. Inline recolour reached the chips. An unused tag (`Tymczasowy`) was deleted at once with no confirm. `Na egzamin`, used on 3 notes across `ws`, the draft and `ws2`, showed "przypisany do 3 notatek" (the global count; the in-scope count was 2). Cancel kept it; confirm removed it everywhere in `metadata.json` (`p19-delete-confirm-global.png`). |
| AC-15 Top bar chips | met | Coloured chips and `+ Tag` appear. Clicking a chip opens the palette at `# Na egzamin` (`p14-topchip-palette.png`). Chips are visible at 761 px and `display: none` at 760, 759 and 700 px. `+ Tag` stays and nothing overflows. Not exercised: template tabs. |
| AC-16 Start page filter | met | The filter row (Wszystkie plus the tags used in this workspace; a loose-only tag is excluded) filters to all tagged workspace notes (`Analiza` → `wyklad-01`, `zadania`). Wszystkie returns to the recent notes (`p15-start-all-recent.png`). The filter reset to Wszystkie after closing and reopening the workspace (p30/p32). |
| AC-17 Theme, float, motion, i18n | **failed** | Lowest `--ic-*` contrast in light is 4.85:1 (orange on `--color-bg`). In explicit dark and in system dark (`html:not([data-theme])` with emulated dark) the lowest is 6.72:1. In float, the deco popover and tag dialog use acrylic (`blur(30px) saturate(1.25)`, `glass-in`). With reduced motion their animations drop to 0.01 s. `pl.json` and `en.json` both have 821 keys with none missing. **Defect D4**: after a live switch to English, most TagDialog strings stay Polish. **D5**: English count says "1 notes". Screenshots: `p26-dark-*.png`, `p28-*-palette|deco|tagdlg.png`, `p29-en-*.png`. |

## Defects

**D1 (AC-7, minor): the universal empty state lists notes that were never opened.**

Repro:
1. Open `ws`.
2. Open `wyklad-01` and `zadania` only.
3. Press Ctrl+P.

"Ostatnie i otwarte" also lists `lista-2.typ`, which was never opened.

After closing the folder and every tab, the list still shows the draft `untitled.typ (Szkice)`, which is not open.

The likely cause is that `paletteNotes` in `src/lib/state/session.svelte.ts` pads the list with workspace `tree` notes and drafts, and `CommandPalette.svelte` takes `u.notes.slice(0, 6)` without filtering to tabs, folderRecents and recentNotes.

**D2 (AC-9, cosmetic): wrong `?` messages.**

1. With an empty `?` query, the palette shows "Brak trafień dla „”." instead of the 2-character hint. `searchRanQuery === trimmed` is true for `""`.
2. During the 150 ms debounce, "Brak trafień dla „markerxyz”" flashes instead of a pending state. `searchPending` is only set when the timer fires.

Both are in the `emptyMessage` logic of `src/lib/ui/CommandPalette.svelte`.

**D3 (AC-1, copy): the read-only toast embeds the whole Rust message.**

Repro: put `"version": 2` in `metadata.json`, then change any deco.

The toast reads "Plik metadanych ma nowszy format (wersja unsupported metadata schema version 2) i jest otwarty tylko do odczytu."

Cause: `src/lib/state/session.svelte.ts:4646-4647` passes the text after `metadata-read-only:` as `{version}`.

**D4 (AC-17): TagDialog does not follow a live language switch.**

Repro:
1. Start the app in Polish.
2. Run `>` "English".
3. Open `+ Tag` on a note.
4. Delete any tag that is in use.

The title is English ("Note tags — …"). These stay Polish:
- the subtitle "Dodawaj, przełączaj i porządkuj tagi…";
- the "TAGI TEJ NOTATKI" and "WSZYSTKIE TAGI" labels;
- the input label "Filtruj lub utwórz tag";
- the confirm button "Usuń tag".

The palette, DecoPopover and Start page switch correctly.

`src/lib/shell/TagDialog.svelte` is mounted once in `App.svelte`, and its static `m.*()` calls do not depend on `session.locale`. `DecoPopover.svelte` reads `void session.locale` to stay reactive; TagDialog does not.

**D5 (AC-17, copy): English plural.**

`pal_tag_count` and `tag_dlg_delete_body` produce "1 notes" in the `#` list and in the delete confirm (`messages/en.json`).

**D6 (AC-13, copy nit): Reset label.**

The DecoPopover Reset label is "Domyślna", while spec AC-13 says "Domyślne" (`messages/pl.json`).

## Observations Outside Spec 0021 (likely pre-existing)
- **O1: ResizeObserver loop.** `tauri-dev.log` holds 57,331 "ResizeObserver loop completed with undelivered notifications" errors, about 90 per second, whenever a note or draft tab is open at this window size.
  - It is 0 on the welcome screen.
  - It drops to 0 when `.wt-toolbar` is hidden or when the sidebar is hidden.
  - It does not change when `.top-tags` is hidden.
  - This points at the overflow measuring in `EditorToolbar.svelte`, which this branch does not change. It never appeared in `console.jsonl` as an exception.
- **O2: unchanged note written.** With autosave off and `wyklad-02.typ` undone back to its original text, the note was rewritten with identical bytes when a new tab opened. This conflicts with the AGENTS.md rule "a note that has not changed is never written".
- **O3: case-only folder rename refused.** `Ćwiczenia` → `ćwiczenia` fails with "a folder cannot move into itself". `is_same_or_inside` in `src-tauri/src/files.rs` compares lowercased names; the function is unchanged from `main`. This blocks the spec's `Ćwiczenia`/`ćwiczenia` lifecycle case through the UI.
- **O4: path display.**
  - Start page card paths use backslashes (`ws\Analiza\wyklad-01.typ`).
  - `?` group headers for loose and draft files show the full absolute path trail (`C: / Users / …`).
- **O5: palette in float.** In float style the palette is solid (no backdrop filter), the same as on `main`. The deco popover and tag dialog are acrylic.

## AppData Integrity
- `%APPDATA%\app.wysityp\` was hashed and copied with robocopy before launch.
- During the test the app wrote `settings.json`, created `metadata.json`, and created `metadata.corrupt-1797041522.json`.
- Every process started for the test was stopped afterwards: `bun run tauri dev`, the Vite node process, the tauri CLI node processes, cargo and `wysityp.exe`. Ports 1420 and 9222 were confirmed free.
- The folder was restored with `robocopy <backup> %APPDATA%\app.wysityp /MIR` (exit 3: copied and removed extras). Both metadata files are gone.

| File | SHA-256 before | SHA-256 after restore | Bytes |
|---|---|---|---|
| `dictionary.txt` | `489FA317E088D6EBB08F143CDA59164B110C367759AE6DD1324D1538BC2084D5` | identical | 16 |
| `settings.json` | `D118BB7FF2E2F61BDCBB6A5E5CFB2CC52C75EAEA5BE853BBCEF8202632678493` | identical | 934 |
| `wysityp.log` | `D0BC3B38CCAF040BB3B0A8874E065408FF9785B71E123D904C4CE4820E185167` | identical | 1479 |
| `drafts\untitled.typ` | `184C2C38203D0FA581327041EA9746FBB6D7ABB2938E3C78A0E780FD07753F8E` | identical | 368 |
| `templates\CON.typ` | `2D711642B726B04401627CA9FBAC32F5C8530FB1903CC4DB02258717921A4881` | identical | 1 |

The throwaway `.typ` files ended byte-identical to their seeded hashes: `wyklad-01` `7db77f67…`, `wyklad-02` `bb1ab396…`, `ogólne` `4e4ada08…`, `lista-2` `6bc64390…`, `zadania` `e491a804…`, `inne` `8a977d59…`, `luzna` `1e3bb9ae…`, `untitled` `7b501585…`.

`git status` is unchanged from the start apart from this report. `src/bindings.ts` was not modified.

## Resolution

Every defect above was fixed on the branch, each with a unit test that fails without the fix (`fix(palette): resolve verify findings in recents, search, tags and copy`):

- **D1**: the empty universal query lists only opened tabs and recent notes, never the rest of the folder or the drafts list.
- **D2**: an empty `?` query asks for two characters, and the pause before a search says it is searching instead of "no matches".
- **D3**: the read only toast names only the version number.
- **D4**: the tags dialog follows a language switch while open and keeps the typed name.
- **D5**: English says "1 note" in the tag counts and in the delete confirmation.
- **D6**: the Polish Reset label reads "Domyślne".

A later fix lists the global recent notes when no folder is open (AC-7 names `session.recentNotes`), and each such row names its parent folder so two notes of one name stay apart.

## Follow up desktop run

After the fixes, the same procedure ran again on `fix/palette-review-2` with a fresh throwaway workspace and a fresh AppData backup. **Result: PASS.** Every check below was met, with no console exceptions.

| Check | Verdict | Evidence |
|---|---|---|
| D1 / AC-7, folder open | met | The empty Ctrl+P list showed only the open tab and the recently opened note, never an unopened workspace note or a draft. |
| D1, folder and every tab closed | met | The list matched the welcome page recent notes, with no draft. |
| AC-7 fuzzy search and quick create | met | Workspace notes and drafts were found with the folder open and closed. Quick create wrote `= Nowa testowa\n` and opened the note focused. |
| D2 / AC-9 | met | The empty `?` query showed the two character hint. While typing, "Szukamy…" showed until results arrived; "Brak trafień" appeared only after a search that found nothing. |
| D3 / AC-1 | met | With `version: 2`, one toast named "wersja 2", and the file was unchanged. |
| D4 / AC-17 | met | After switching to English, the tags dialog showed English strings everywhere. The dialog is modal, so a switch while it is open cannot be reached from the app; a unit test covers that remount. |
| D5 | met | English showed "1 note" in `#` mode and in the delete confirmation. |
| D6 / AC-13 | met | The Polish Reset button read "Domyślne". |
| Nested note, tree and palette | met | With a root `notatka.typ` active, the tree and the palette both opened `Analiza/notatka.typ`, and back. |
| Colour then icon 20 ms apart | met | `metadata.json` kept both. |

Every AppData file hashed identical after the restore, every started process was stopped, and the worktree ended clean. Two smaller notes from this run stay open: an open draft tab named "Bez tytułu" hides the draft's file name from the palette search, and `>` has no "close all tabs" command.

