# 0017. Search screen — Rationale

## Options considered

1. **Inline sidebar search panel matching `design/prototype/` (chosen)**: Keep search in the sidebar (`.sb-find` + `.sp-body`), upgrading results to collapsible note groups (`.fileh`), highlighted `<mark class="hit">` snippets, a summary bar with Previous/Next/Collapse-all buttons, keyboard stepping (`Enter` / `Shift+Enter` / `Esc`), and direct editor line/match jumping while keeping the existing Rust `search_notes(query)` backend unchanged.
2. **Separate full-window search screen (`Search.dc.html`)**: Replace the sidebar with a dedicated 360 px search aside and standalone preview pane. Rejected because `design/prototype/` superseded `Search.dc.html` (approved 2026-11-11, `HANDOFF.md` section 9) by integrating search directly into the sidebar so the live editor, tabs, and A4 page view remain usable alongside search hits.
3. **Full search-and-replace engine with regex/case/word/accent toggles**: Rejected because scope feature 22 explicitly defers replace and separate name/folder search ("Search still finds text inside notes, with the path, line, and snippet it already returns. Replace, and a separate search of folder names or file names, wait"). Shipping toggles without a matching Rust search engine would violate the no-dead-controls rule.

## Key trade-offs

- **Keeping `search_notes(query)` unchanged**: Zero risk to Rust file-safety invariants or `AccessGate`, fast delivery, and full compatibility with existing `files::search_notes` tests. Match highlighting in snippets and editor line selection run client-side against `query.trim()` case-insensitively, matching Rust's `line.to_lowercase().contains(&needle)`.
- **Keeping focus in the search input on `Enter` / `Shift+Enter`**: Lets students rapidly step through hits with repeated `Enter` presses while seeing each match highlighted in the editor, whereas clicking a hit transfers focus straight to the editor for immediate editing.
- **Switching `rendered` view to `split` on hit jump**: Mirrors `jumpToTabDiagnostic` (spec 0012) and the prototype (`popups.js` line 1547), ensuring the selected match range is visibly highlighted in CodeMirror while keeping the rendered A4 sheet visible beside it.
