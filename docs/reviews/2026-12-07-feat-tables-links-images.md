# Code review: feat/tables-links-images (Spec 0016)

**Branch:** `feat/tables-links-images` (`feat/spell-checking..9e5d21e`, 8 commits, 40 files changed)  
**Spec:** [0016-tables-links-and-images](file:///C:/Users/Dominik/Dev/wysityp/docs/specs/0016-tables-links-and-images/index.md) (`AC-1` through `AC-20`)  
**Verdict:** Approve  
**Counts:** Blocker: 0, Major: 0, Minor: 2, Nit: 1

## Summary

The implementation covers links, images, and interactive on-page tables faithfully across Rust, TypeScript, Svelte, CSS, and PL/EN localization. Security boundaries around path resolution, symlink skipping, file size caps, URL validation, CSS width parsing, DOM text escaping, and undo history isolation are clean and well tested. Two minor UI issues and one small parser nit remain, none of which block merge.

## Minor

### 1. Missing async turn guard on `pickFromDisk` in `ImageDialog.svelte`

In [ImageDialog.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/ImageDialog.svelte#L38-L40), `loadList` uses `listTurn` and `loadPreview` uses `previewTurn`, checking stale async turns and resetting `loading` cleanly. By contrast, [`pickFromDisk`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/ImageDialog.svelte#L202-L231) tracks only a boolean `picking` and checks `!session.imageDialogOpen` after awaiting `session.pickNoteImage()`.

Two races follow if the native picker stays open or resolves out of order:

1. If the user closes the dialog and reopens it on another note before `pickNoteImage()` finishes, `!session.imageDialogOpen` is false on the newly opened dialog, so the stale result or error mutates `entries`, `selectedPath`, or `loadError` for the wrong note and resets `picking = false`.
2. If the user clicks the disk picker while `loadList()` is still pending and `loadList()` resolves afterwards at [ImageDialog.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/ImageDialog.svelte#L154), `entries = list` overwrites `entries = merged`.

**Fix:** Increment a `pickTurn` token on dialog open and `reset()`, capture `const turn = ++pickTurn;` inside `pickFromDisk()`, abort UI updates when `turn !== pickTurn`, guard `picking = false` with `if (turn === pickTurn)`, and either increment `listTurn` when merging a picked entry or update from the latest list.

### 2. Undefined CSS custom property `--color-surface-hover` in `shell.css`

In [shell.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L565-L567), `button.img-row:hover` sets `background: var(--color-surface-hover);`. That variable is not defined anywhere in [tokens.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/tokens.css), which defines `--color-hover` at [tokens.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/tokens.css#L10) and [tokens.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/tokens.css#L74). Other hovered rows such as `.tab:hover` and `.sb button.res:hover` in `shell.css` use `var(--color-hover)`. As a result, unselected image rows render with no hover highlight.

**Fix:** Replace `var(--color-surface-hover)` with `var(--color-hover)` at [shell.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L566).

## Nit

### 1. `isUrlSlashes` substring check in `tables.ts` lacks a word boundary

In [tables.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/tables.ts#L74-L88), `isUrlSlashes` slices the 5 or 6 characters before `//` and compares case insensitively to `"http:"` or `"https:"` without checking whether the preceding character is an identifier character (for example `xhttp://example.com`). Because both [`serializeContentText`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/tables.ts#L693) and `matchContentBlock` call `isUrlSlashes`, JavaScript roundtrip parsing stays consistent, though Typst itself would treat a prefixed token as an identifier followed by a `//` line comment. Checking a boundary before `http:` or `https:` aligns the scanner more closely with Typst tokenization.

## Strengths

### Rust security and media boundary

- [media.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/media.rs#L48-L110) resolves every note path through `AccessGate::resolve(&path)` under `state.access.lock()`, drops the mutex immediately, handles lock poison errors, and runs filesystem and native dialog work inside `tauri::async_runtime::spawn_blocking`. Both `list_note_images` and `pick_note_image` are registered in `specta_builder()` in `src-tauri/src/lib.rs` and reflected in `src/bindings.ts`.
- [`list_note_images`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L685-L734) scans `{stem}.assets/` first, skips symlinks (`ft.is_symlink()` and `meta.file_type().is_symlink()`), hidden entries, nonraster extensions, and files exceeding `IMAGE_CAP` (20 MB, safely within `byte_len: u32`) before reading bytes. When `in_workspace` is false (loose notes and drafts), workspace walking is skipped completely and only `{stem}.assets/` is listed. Workspace walks bound depth (`IMAGE_LIST_MAX_DEPTH = 6`) and entry count (`IMAGE_LIST_MAX_ENTRIES = 200`).
- [`resolve_or_copy_picked_image`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L778-L911) checks `is_file()`, raster extension, and `meta.len() <= IMAGE_CAP as u64` before `std::fs::read`, canonicalizes `picked_abs`, reuses `{stem}.assets/` (and nonhidden workspace files only when `in_workspace` is true), copies anything else into `{stem}.assets/`, and uses [`sanitize_picked_image_name`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L736-L770) and `is_reserved_device_name` to sanitize empty or reserved Windows device stems to `image.{ext}`.
- [`image_relative_to_root`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L478-L535) and [typst_engine.rs](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/typst_engine.rs#L154-L162) handle leading `/` consistently against the project root while still enforcing `resolve_inside_root`. [`rewrite_assets_prefix`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/files.rs#L1163-L1181) updates `#figure(image(...))` paths on note rename and Save As.

### Links

- [`isValidLinkUrl`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/links.ts#L23-L33) matches [`allowed_link`](file:///C:/Users/Dominik/Dev/wysityp/src-tauri/src/media.rs#L113-L126) with a 2000 byte UTF-8 cap via `TextEncoder`, rejects whitespace and C0/C1 control characters, allows case insensitive `https://`, `http://`, and `mailto:`, and requires a nonempty target. [`escapeContentBrackets`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/links.ts#L45-L66) and `unescapeContentBrackets` preserve escaped pairs cleanly.
- [`detectLinkContext`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/links.ts#L109-L186), `tryLink`, `planDecorations`, and [`clearFormatting`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/toolbarActions.ts#L446-L454) support both `#link("url")[text]` and label free `#link("url")`, bare URLs, caret reveal, and formatting cleanup without stripping URL arguments.
- [LinkDialog.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/LinkDialog.svelte#L15-L151), [`applyLinkEdit`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L3659-L3684), and [session.svelte.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.ts#L1751-L1779) mount `[role="alert"]` only after invalid submission, commit edits in a single `isolateHistory.of("full")` transaction, restore editor focus, and share one path across `Ctrl+K`, toolbar, overflow menu, selection toolbar, and command palette while honoring `canOpenInsertDialog`.

### Images

- [`parseTypstWidthCss`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/images.ts#L30-L62) uses a strict unit regex (`%`, `cm`, `mm`, `pt`, `in`, `em`), prevents CSS injection, scales physical units at 96 DPI by `var(--pz, 1)`, and caps percentages at `100%`.
- `tryFigureImage`, `scanListsAndHeadings`, `widenMultiLineBlocks`, and `PictureWidget` in [spans.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/spans.ts#L263-L325) and [editor.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1131-L1200) render `<figure>` and `<figcaption>` safely with `createTextNode`, leave nonimage `#figure(...)` blocks untouched, support click to reveal source, reuse the blob cache, and keep drag and drop and paste working.
- [ImageDialog.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/lib/shell/ImageDialog.svelte) handles unsaved template notes with `image_needs_note`, renders `[role="alert"]` only when `errorText` is nonempty, revokes preview blob URLs on reset and close, and guards `loadPreview` with `previewTurn`.

### Tables

- [`parseSimpleTable`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/tables.ts#L495-L998) and `serializeTable` handle 1 to 40 rows by 1 to 12 columns, tuple columns, `table.header`, `customStroke`, and `alignExpr` preservation while cleanly rejecting unsupported constructs (`table.cell`, `colspan`, `rowspan`, `table.hline`, closures, spreads, internal blank lines, and comments). [`serializeContentText`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/tables.ts#L693) escapes unmatched brackets, unclosed backticks, `//` comments, `/*`, internal blank lines, and trailing odd backslashes.
- [`TableGridWidget`](file:///C:/Users/Dominik/Dev/wysityp/src/lib/editor.ts#L1216-L1793) uses line aligned `block: true` replacement, refreshes mutable widget state in `updateDOM`, preserves focused dirty inputs while letting undo/redo overwrite clean inputs and clamp caret offsets, handles IME `isComposing` and `compositionend`, bridges custom undo/redo shortcuts, traps pointer selection inside `.cm-tbl-wrap`, respects `fieldTakesEscape` in [layers.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/layers.ts#L70-L86) at overlay sidebar widths, updates PL/EN labels live via `refreshTableLocale`, and preserves CRLF line endings.
- `flushActiveWidget()` runs across `setView`, `snapshotActive`, `focusTabNow`, `saveActiveNow`, and `exportPdfNow` in [session.svelte.ts](file:///C:/Users/Dominik/Dev/wysityp/src/lib/state/session.svelte.ts#L2441), ensuring no cell edit is lost before saving, switching, closing, or exporting PDF. Global `Ctrl+S` and `Ctrl+Shift+P` work from inside table inputs via window capture in [App.svelte](file:///C:/Users/Dominik/Dev/wysityp/src/App.svelte#L115), while `Ctrl+K` remains excluded inside cell inputs.

### CSS, accessibility, copy, and tests

- [shell.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/shell.css#L290-L292) scales `dialog.dlg` against `var(--ui-zoom, 1)` with `.dlg-body { min-height: 0; }` and narrow viewport rules at 640px. [editor.css](file:///C:/Users/Dominik/Dev/wysityp/src/styles/editor.css#L322-L474) maps all four page surfaces (`white`, `beige`, `graphite`, `oled`) cleanly with zero transitions or animations on table cells, buttons, and figure frames.
- Production `.ts` and `.svelte` files contain zero `innerHTML` or `{@html}` usage.
- `messages/pl.json` and `messages/en.json` match key for key with natural Polish and English copy.

## Verified checks

All repository checks ran and passed on `9e5d21e`:

- `bun run check`: 0 errors, 0 warnings
- `bun run lint`: 0 errors
- `bun run format:check`: passed (`All matched files use Prettier code style`)
- `bun run test`: 62 test files passed, 1217 tests passed (Vitest emits a pre-existing `[svelte] ownership_invalid_mutation` stderr warning on `EditorToolbar.svelte:484:4` inside `NoteStage.test.ts`; isolated runs of `LinkDialog.test.ts`, `ImageDialog.test.ts`, `TableDialog.test.ts`, and `EditorToolbar.test.ts` passed 61 tests across 4 files with 0 Svelte warnings)
- `bun run build`: built cleanly, 881 modules transformed
- `bun run rust:fmt:check`: passed
- `bun run rust:clippy`: 0 warnings
- `bun run rust:test`: 326 passed, 0 failed, 0 ignored in `wysityp_lib`
