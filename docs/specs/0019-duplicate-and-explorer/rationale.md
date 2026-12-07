# 0019. Duplicate and Show in Explorer — Rationale

## Options considered

1. **`AccessGate::resolve_entry` + `duplicate_note_file` + `tauri-plugin-opener::reveal_item_in_dir` (chosen)**: Centralises all path authorization in `access.rs`, preserves CRLF/LF bytes exactly without mutating `.assets/`, and uses Win32 `SHOpenFolderAndSelectItems` through the already-bundled `tauri-plugin-opener`.
2. **Spawn `explorer.exe /select,<path>` directly via `std::process::Command`**: Rejected because `explorer.exe /select,` parses commas and quotes idiosyncratically on Windows and risks argument-splitting bugs on filenames containing commas, whereas `tauri-plugin-opener`'s `reveal_item_in_dir` calls the Win32 shell API directly.
3. **Copy `{stem}.assets/` and rewrite `#image(...)` paths on duplicate**: Rejected for Skateboard simplicity and disk safety — because the duplicate sits in the exact same parent folder, existing relative `#image("stem.assets/...")` references continue to render and export cleanly without duplicating potentially large screenshot folders.

## Key trade-offs

- **Locale-aware copy suffix (`-kopia` vs `-copy`)**: Matches the approved Polish prototype (`app.js` line 2351) while feeling native in English too; numbering starts at `-kopia-2` / `-copy-2` up to `100` to prevent unbounded loops while keeping names clean and readable.
- **Keep active tab untouched on duplicate**: Matches the prototype (`duplicateNote` refreshes the tree and shows an `ok` toast without switching away from the note the student is reading/editing), while focusing the new row in the tree so the student sees it immediately and can press `Enter` or `F2` right away.
