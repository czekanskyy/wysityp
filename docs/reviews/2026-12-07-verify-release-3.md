# Verification, Release 3 (Specs 0017, 0018, 0019), 2026-12-07

**App**: Live Tauri 2 desktop app (`bun run tauri dev` with WebView2 CDP on port `9222`)
**Environment**: Windows 11 (`win32`), Light & Dark themes, Polish (`pl`) & English (`en`) locales, desktop & narrow (`760 px`) viewports
**Verdict**: PASS (18/18 live checks passed, 0 console errors, 100% byte-for-byte AppData restore verified via SHA-256)

## Spec 0017 — Search screen (Feature #22)

- **Grouped hits & highlights**: Searching `"całk"` rendered 3 collapsible `.sp-file` note groups (`Analiza/wyklad.typ` with 2 hits, `Fizyka/lab1.typ` with 1 hit, root `lista.typ` with 1 hit and no parent dir), `<mark class="hit">` highlighting around `"całk"`, and `.sb-clear` clear button.
- **Summary bar & controls**: Displayed Polish plural summary (`"4 wyniki w 3 notatkach"`) and English plural summary (`"9 matches in 6 notes"` after duplicates), plus Previous (`chevronUp`), Next (`chevronDown`), and Collapse-all / Expand-all (`chevronUp` ↔ `chevronDown`) controls. Confirmed zero replace controls and zero file/folder filter UI.
- **Keyboard stepping & jump**: Pressing `Enter` activated hit `0`, opened `Analiza/wyklad.typ`, and switched view mode so `.cm-editor` became visible; `Enter` / `Shift+Enter` stepped cleanly `0 → 1 → 0`; `Esc` cleared the search and restored the normal file tree.
- **Narrow viewport & dark theme**: At `760 px` width in dark mode + English locale, `scrollWidth === innerWidth === 760` (`overflow: false`).

## Spec 0018 — Recent folders (Feature #26)

- **Welcome page**: Displayed `Semestr 3` and `Semestr 2` under **Ostatnie** (`Recent` in EN) with paths; clicking `Semestr 3` opened the workspace via `open_recent_folder(0)`.
- **Sidebar folder menu**: Showed `Ostatnie foldery` header at top, active checkmark (`aria-checked="true"`) on `Semestr 3`, and `Semestr 2` (`aria-checked="false"`). Switched cleanly `Semestr 3 → Semestr 2 → Semestr 3`.
- **Missing folder handling**: After deleting `Semestr 2` on disk and clicking it in the folder menu, the app kept `Semestr 3` open, showed warning toast `Folder „Semestr 2” nie istnieje i został usunięty z ostatnich.`, and dropped `Semestr 2` from `settings.json` (`recent_folders` reduced to `[".../Semestr 3"]`).
- **IPC boundary**: Direct `open_recent_folder(99)` rejected with `recent-folder-missing`.

## Spec 0019 — Duplicate and Show in Explorer (Feature #27)

- **Menus**:
  - Folder row menu (`Analiza`): `["Zmień nazwę", "Pokaż w Eksploratorze", "Usuń"]` (no `Duplikuj`).
  - Note row menu (`Analiza/wyklad.typ`): `["Zmień nazwę", "Duplikuj", "Pokaż w Eksploratorze", "Usuń"]`.
  - Workspace root `folderMenu`: `Pokaż w Eksploratorze` placed directly above `Zamknij folder`.
- **Duplicate numbering, locale & CRLF**:
  - First duplicate in PL created `Analiza/wyklad-kopia.typ` with toast `Utworzono wyklad-kopia.typ` and **byte-for-byte identical UTF-8 + CRLF (`\r\n`) content**.
  - Second duplicate in PL created `Analiza/wyklad-kopia-2.typ`.
  - Duplicate in EN created `Fizyka/lab1-copy.typ` with toast `Created lab1-copy.typ`.
- **Rust `AccessGate` IPC boundary**:
  - `duplicate_note("../escape.typ")` → refused (`path stays outside the open folder`).
  - `duplicate_note("notes.txt")` → refused (`that file is not open for editing`).
  - `reveal_in_explorer("C:/Windows/win.ini")` → refused (`that name is not allowed`).

## Data Safety & Cleanup

- Backed up `%APPDATA%\app.wysityp\` via `robocopy /MIR`, restored byte-for-byte after testing, and verified SHA-256 parity across all 3 files (`settings.json`, `wysityp.log`, and `templates\CON.typ` via `\\?\`).
- Deleted all temporary workspaces and scripts; confirmed `wysityp.exe` stopped and ports `1420` and `9222` have `0` listeners.
