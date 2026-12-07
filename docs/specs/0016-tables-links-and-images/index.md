# 0016. Tables, links, and images

**Date**: 2026-12-07
**Status**: Proposed

## Summary

This spec completes the remaining deliverables of scope feature 8 (tables, code, images, and links): a full link dialog with edit mode, an image dialog backed by Rust file listing and native picking with figure rendering on the page, a table insert dialog replacing the minimal 6 by 6 toolbar popover, and an interactive on page grid editor for standard `#table(...)` blocks. Every dialog sits on the shared `Dialog` component (`dialog.dlg`), shows a live Typst code preview, and writes plain Typst source in a single undo step so notes remain ordinary `.typ` files on disk. Complex `#table(...)` calls stay safely as raw Typst source, and every image path is checked by Rust through `AccessGate` so the page never reads disk directly or sends disk roots.

The owner ratified all four design decisions (D1 to D4) on 2026-12-07: a full `TableDialog` plus an interactive on page `#table(...)` grid editor, a full `ImageDialog` with Rust listing/picking and `#figure(image(...), caption: [...])` rendering, a full `LinkDialog` with smart prefill and edit mode plus `#link("url")` support, and a clean directory spec with no references section.

## Requirements

**User stories**:
- As a student adding a reference URL to lecture notes, I want a link dialog that validates the address, prefills my selection or lets me edit an existing link in place, and writes valid `#link(...)` source in one undo step.
- As a student reusing lecture diagrams or screenshots, I want an image dialog that lists pictures already in my note or folder, lets me pick a new image from disk via a native dialog, sets width and an optional caption, and renders both `#image(...)` and `#figure(image(...), caption: [...])` cleanly on the page.
- As a student creating a measurements or comparison table during a lecture, I want a table dialog with a visual grid, header toggles, border styles, and live preview instead of a tiny 6 by 6 popover.
- As a student editing a table in page view, I want to click cells, move with `Tab` and arrows, add or remove rows and columns, toggle the header or border style, and jump to raw Typst source whenever I need advanced layout, while complex tables stay untouched as plain source.

**Acceptance criteria** (each criterion is tested in the native window, `bun run tauri dev`, at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes):

*Link dialog and `#link("url")` support*
- **AC-1**: Opening `LinkDialog` works from the toolbar Link button, its `⋯` overflow entry, `SelectionToolbar` Link button, Command Palette (`format:link`), and `Ctrl+K` (or its rebound shortcut in Settings) across `source`, `split`, and `page` views. On the start page, on the welcome page, with no editor, or while another modal is open, the action does nothing.
- **AC-2**: `LinkDialog` uses `Dialog.svelte` (`cls="ins-link"`, `icon="link"`), showing `Adres` (`data-autofocus`) and `Tekst (opcjonalnie)` fields, a live `<pre class="codebox">` Typst preview (`#link("url")[tekst]` when text is present or `#link("url")` when text is empty), `Anuluj`, and the primary submit button. URL validation matches Rust `media::allowed_link`: requires `https://`, `http://`, or `mailto:` (case insensitive) with a non empty target after the scheme, UTF-8 byte length `<= 2000`, and no whitespace or control characters. An inline `[role="alert"]` error renders only when invalid; zero empty `[role="alert"]` nodes exist in the DOM.
- **AC-3**: Smart prefill and edit mode: when the caret or selection sits inside an existing `#link("url")[text]`, `#link("url")`, or bare URL, `LinkDialog` opens in Edit link mode (`Edytuj odnośnik` / `Edit link`, button `Zapisz odnośnik` / `Save link`) prefilled with that URL and text and replaces that exact span on submit. Otherwise it opens in Insert mode: a selection starting with `https://`, `http://`, or `mailto:` prefills `Adres`, ordinary selected text prefills `Tekst`, and an empty selection starts blank. Submitting applies one undo step (`isolateHistory.of("full")`) and returns focus to the editor.
- **AC-4**: `spans.ts` `tryLink` and `planDecorations` recognize both `#link("url")[text]` and `#link("url")` (without `[text]`). In `page` view, `#link("url")` displays the URL underlined with `.cm-link`, reveals `#link("url")` source when clicked or when the caret enters it, and opens via `Ctrl+click` through `open_link`.

*Image dialog, Rust image commands, and `#figure` rendering*
- **AC-5**: Clicking the toolbar Image button, its `⋯` overflow entry, Command Palette (`insert-image`), or a bound shortcut opens `ImageDialog` (`Dialog.svelte`, `cls="ins-img"`, `icon="image"`), replacing the bare `<input type="file">` picker. When the active tab has no disk note path (such as a template tab), `ImageDialog` displays a clear `image_needs_note` state with the file picker and Insert button disabled. Existing drag and drop and clipboard paste of images keep working unchanged.
- **AC-6**: New Rust command `list_note_images(path)` resolves `path` through `AccessGate` and runs on `spawn_blocking` (never accepting disk roots from the page). It lists allowed raster images (`png`, `jpg`, `jpeg`, `gif`, `webp`, `<= 20 MB`, skipping symlinks and hidden directories) from the active note's `{stem}.assets/` first (`in_note_assets: true`) and then from plain non `.assets` folders inside the note's allowed root (skipping all other notes' `*.assets/` folders, bounded to recursion depth 6 and 200 entries). `files::image_relative_to_root` also resolves leading `/` paths inside `root` (still validated by `resolve_inside_root`) so nested workspace notes can reference shared workspace folders cleanly.
- **AC-7**: New Rust command `pick_note_image(path)` resolves `path` through `AccessGate`, drops the lock, and opens a native file dialog (`tauri-plugin-dialog` on `spawn_blocking`) filtered to `png`, `jpg`, `jpeg`, `gif`, and `webp`. Cancelling returns `null` with no error. Choosing a file validates regular file type, allowed extension, and size `<= 20 MB`; if the file already sits inside `{stem}.assets/` or a non `.assets` folder of the note's allowed root, Rust reuses its note or workspace relative path without copying; otherwise Rust sanitizes the file name, copies the bytes into `{stem}.assets/` via `files::save_note_image`, and returns the new `NoteImageEntry`.
- **AC-8**: `ImageDialog` lists entries from `list_note_images` (with `{stem}.assets/` first and formatted byte sizes), includes a `"Wybierz z dysku…"` / `"Choose from disk…"` button wired to `pick_note_image`, shows a preview thumbnail loaded via `read_note_image` (revoking blob URLs when the selection changes or the dialog closes), provides a width selector (`100%`, `70%` default, `50%`, `8cm`, plus a custom Typst width input validated against positive `%|cm|mm|pt|in|em` values with inline `[role="alert"]` only when invalid), an optional caption input, and a live `<pre class="codebox">` preview (`#image("path", width: ...)` or `#figure(image("path", width: ...), caption: [...])`). Submitting inserts the markup on its own line in one undo step (`isolateHistory.of("full")`) and returns focus to the editor.
- **AC-9**: `spans.ts` and `editor.ts` (`PictureWidget`) render both `#image("path", width: ...)` (honoring percentage and physical Typst `width:` values scaled inside the page) and `#figure(image("path", width: ...), caption: [...])` (rendering the image inside `<figure class="cm-image-frame cm-figure-frame">` with `<figcaption class="cm-image-caption">` below it in `page` view, reusing `read_note_image` and `ImageLoader`). Clicking the image or caption places the caret inside the span to reveal its raw Typst source. Non image `#figure(...)` blocks (such as `#figure(rect(...))`) remain untouched.

*Table insert dialog*
- **AC-10**: Opening `TableDialog` (`Dialog.svelte`, `cls="tbl"`, `icon="table"`) works from the toolbar Table button, its `⋯` overflow entry, Command Palette (`format:table`), and any bound shortcut across `source`, `split`, and `page` views. The previous 6 by 6 toolbar popover (`.table-pop`) in `EditorToolbar.svelte` and `src/app.css` is removed.
- **AC-11**: `TableDialog` renders an 8 by 10 interactive hover and keyboard grid (`Arrow` keys change dimensions, pointer hover previews dimensions, click locks dimensions, double click or `Enter` inserts), synced numeric inputs (`1..40` rows, `1..12` columns), checkboxes (`Wiersz nagłówka` / `Header row` default on, `Pierwsza kolumna jako nagłówek` / `First column as header` default off), a `SegmentedControl` for border style (`Siatka` / `Grid`, `Poziome` / `Horizontal`, `Brak` / `None`), a visual page preview capped at 6 by 6 cells with an overflow note when rows or columns exceed 6, a live `<pre class="codebox">` Typst preview, and `Anuluj` + `Wstaw tabelę {rows} × {cols}` / `Insert table {rows} × {cols}` buttons.
- **AC-12**: Inserting a table writes valid, indented Typst `#table(...)` in one undo step (`isolateHistory.of("full")`) without corrupting surrounding lines or CRLF. Every combination of rows (`1..40`), columns (`1..12`), header row, first column header, and border style compiles cleanly in Typst and parses cleanly in the on page grid editor.

*Interactive on page `#table(...)` grid editor*
- **AC-13**: `parseSimpleTable` in `src/lib/tables.ts` parses standard flat `#table(...)` blocks standing on their own lines with `1..12` columns (integer `columns: N` or flat tuple `(1fr, ...)` / `(auto, ...)` / length tuples), `1..40` total rows, optional `stroke:` and `align:`, optional single `table.header(...)` matching `cols`, and `[...]` or `"..."` cells with exact column multiples (`bodyCells.length % cols === 0`). Tables with `table.cell`, `colspan`, `rowspan`, `table.hline`, `table.vline`, `table.footer`, loops, spreads (`..`), inline comments inside `#table(...)`, closures, or unsupported named arguments return `null` and remain safely as plain Typst source.
- **AC-14**: In `page` (`rendered`) view, every eligible `#table(...)` block renders as an interactive `TableGridWidget` (`WidgetType` with `ignoreEvent` isolation and in place `updateDOM` focus preservation). Clicking any cell focuses its input to edit Typst markup without CodeMirror stealing focus or exploding the widget into raw source. `Tab` moves to the next cell (and pressing `Tab` in the last cell appends a new row up to 40 rows and focuses its first cell), `Shift+Tab` moves to the previous cell, `ArrowUp` and `ArrowDown` move across rows in the same column, and `Enter` moves to the cell directly below.
- **AC-15**: The table widget toolbar provides buttons to add/remove row (remove disabled at 1 total row, add disabled at 40 rows), add/remove column (remove disabled at 1 column, add disabled at 12 columns), toggle header row (promoting row 0 to `table.header(...)` or demoting `table.header(...)` to body row 0 with zero lost text), switch border style (`Siatka` / `Poziome` / `Brak`), and reveal raw Typst source via `Źródło` / `Source` (or pressing `Esc` inside any cell), which moves the CodeMirror caret inside the `#table(...)` span to show raw source; moving the caret back outside restores the interactive grid.
- **AC-16**: Every grid mutation (committed cell edit or structural button click) dispatches valid serialized `#table(...)` in one isolated undo step (`isolateHistory.of("full")`), flushes pending cell edits synchronously on blur, cell navigation, structural actions, `Esc`, `Źródło`, `Ctrl+S`, tab switch, and view switch so zero keystrokes are lost, preserves surrounding lines and CRLF on disk, and keeps `source` view, `split` preview, math rendering, and spell checking intact. Any `#table(...)` span overlapped by a Typst error diagnostic automatically reveals as raw source in `page` view.

*Overlays, layout, themes, security, and copy*
- **AC-17**: Keyboard ownership and Esc layer order: `LinkDialog`, `ImageDialog`, and `TableDialog` register at `layers.ts` rank `"dialog"`, own the keyboard in `onWindowKey` (swallowing `Ctrl+J` and blocking window shortcuts while open), prevent modal stacking across all app dialogs (`NewNoteDialog`, `SymbolDialog`, `SettingsModal`, `ConfirmDialog`, `LinkDialog`, `ImageDialog`, `TableDialog`), close on `Esc` returning focus to the editor, and dismiss `SelectionToolbar`, `spellMenu`, and autocomplete on open. Pressing `Esc` inside a `TableGridWidget` cell reveals raw source before page layers (`sidebar`, `start`) close.
- **AC-18**: Responsive, themes, page colours, zoom, and motion: all three dialogs fit cleanly inside `1440 × 900` and `760 px` wide windows, scale with `--ui-zoom` (`s`, `m`, `l`), follow `system` (leaving `data-theme` off `html`), `light`, and `dark` themes, render table grid and figure widgets legibly across all four page colours (`white`, `beige`, `graphite`, `oled`) and `.pg-sheet` zoom (`25%` to `300%`), keep zero transition or animation on page table cells and figure widgets, and honour `prefers-reduced-motion: reduce`.
- **AC-19**: Security and offline invariants: all user controlled strings (URLs, link text, captions, file names, code previews, table cell values) render exclusively through Svelte text nodes or `document.createTextNode` (never `{@html}` or `innerHTML`); the page sends no disk roots; `list_note_images` and `pick_note_image` enforce `AccessGate` and the `20 MB` raster cap; zero network traffic occurs.
- **AC-20**: Complete Polish and English copy parity: every new message key in *Copy* exists in both `messages/pl.json` and `messages/en.json` with matching placeholders, updates live on locale change, and passes `shellMessages.test.ts` and `bun run check`.

## Decision

**Chosen option**: Option 1, centered Papier dialogs on `Dialog.svelte` (`LinkDialog`, `ImageDialog`, `TableDialog`), Rust media commands (`list_note_images`, `pick_note_image`) behind `AccessGate`, extended `spans.ts` recognition (`#link("url")`, `#figure(image(...))`, simple `#table(...)`), and an in place CodeMirror 6 `TableGridWidget` with `updateDOM` focus preservation and `ignoreEvent` isolation (owner, 2026-12-07).

This keeps Typst source as the single truth, preserves the disk security boundary in Rust, reuses existing shell chrome (`Dialog`, `Button`, `SegmentedControl`, `layers.ts`, `ImageLoader`), and delivers full on page table editing without replacing CodeMirror or putting complex tables at risk.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.agents/skills/tauri-v2/`) · `typst` (`lucifer1004/claude-skill-typst`, `.agents/skills/typst/`)

### Decisions

| # | Decision | Status | Choice |
|---|---|---|---|
| D1 | Table dialog and on page grid editor | Decided (owner, 2026-12-07) | Replace the 6 by 6 toolbar popover with centered `TableDialog.svelte` (8 by 10 grid + 1..40 by 1..12 numeric inputs, header row and first column checkboxes, 3 border styles, 6 by 6 capped preview, live Typst preview) and add an interactive on page `TableGridWidget` for standard flat `#table(...)` blocks in `page` view; complex tables stay plain source. |
| D2 | Image dialog, Rust listing/picking, and `#figure` rendering | Decided (owner, 2026-12-07) | Replace bare `<input type="file">` with `ImageDialog.svelte`, add `list_note_images(path)` and `pick_note_image(path)` behind `AccessGate`, support width presets plus validated custom width and optional caption, show `image_needs_note` when no disk note path exists, and upgrade `spans.ts` + `PictureWidget` to render `width:` and `#figure(image(...), caption: [...])`. |
| D3 | Link dialog insert/edit mode and `#link("url")` | Decided (owner, 2026-12-07) | Add `LinkDialog.svelte` on `Dialog.svelte` with strict `allowed_link` validation, inline `[role="alert"]` only on error, smart selection prefill, edit mode for existing links and bare URLs, live Typst preview, and `#link("url")` recognition in `spans.ts`. |
| D4 | Spec structure, prose style, and scope sync | Decided (owner, 2026-12-07) | Directory spec `0016-tables-links-and-images/` (`index.md` + `rationale.md`), `REFERENCES_LEVEL: none`, plain prose with zero em/en dashes or hyphenated prose compounds, Skateboard milestones M1 to M4, synced into `docs/scope/scope.md` under Feature 8. |
| D5 | Table first column header serialization | Recommended | Serialize `headerCol` as bold content cells (`[*W. 1*]` / `[*Row 1*]`) inside standard flat `[...]` cells instead of a `fill: (x, y) => ...` closure, so every table generated by `TableDialog` stays 100% editable in the on page grid editor. |
| D6 | `TableGridWidget` focus and undo discipline | Recommended | Implement `updateDOM(dom, view)` returning `true` to patch DOM in place without destroying focused cell inputs, flush pending cell text edits on `250 ms` pause, blur, cell navigation, structural clicks, `Esc`, `Źródło`, and `flushActiveWidget()` before save/tab/view switches, and dispatch every cell commit and structural edit with `isolateHistory.of("full")`. |
| D7 | Leading `/` workspace image paths for nested notes | Recommended | Update `files::image_relative_to_root` so a leading `/` resolves from `resolved.root` (still checked by `resolve_inside_root`), allowing nested workspace notes (`math/lec1.typ`) to list, preview, and compile shared workspace images (`/img/graph.png`) cleanly while keeping relative paths (`lec1.assets/a.png`) for note local assets. |
| D8 | `NoteImageEntry.byte_len` type | Recommended | Use `u32` (matching `NoteFingerprint.byte_len`) so `tauri-specta` exports plain TypeScript `number` without BigInt configuration; `IMAGE_CAP` (`20 MB`) fits easily in `u32`. |
| D9 | Preserving `stroke:` and `align:` on existing simple tables | Recommended | Preserve simple custom `stroke:` and `align:` expressions verbatim when editing cells or rows/columns in `TableGridWidget`, clearing `customStroke` only when the student explicitly picks `Siatka`, `Poziome`, or `Brak`; reject comments and unsupported named arguments (`fill:`, `inset:`, `rows:`) so user styling is never silently lost. |
| D10 | `EditorToolbar` overflow and palette focus handoff | Recommended | Add `"link"` to `PAGE_FORMATS` in `session.svelte.ts`, return `true` from `perform` when opening any insert dialog (closing palette first), guard `EditorToolbar` `⋯` `onClose` against all open insert dialogs, and keep the Image button enabled whenever an editor is active (showing `image_needs_note` inside `ImageDialog` on template tabs). |

## Rationale

Reasoning, options considered, and verified codebase facts: see [rationale.md](rationale.md).

## Feature design

### Components and what changes

| File | Change |
|---|---|
| `src-tauri/src/files.rs` | Export `NoteImageEntry` (`relative_path`, `file_name`, `byte_len: u32`, `in_note_assets: bool`). Update `image_relative_to_root` so a leading `/` resolves directly from `root` (still checked by `resolve_inside_root`). Add `list_note_images(root, note_path, in_workspace)` (scans `{stem}.assets/` first, then non `.assets` folders inside `root`, skips symlinks, hidden dirs, and other `*.assets/` dirs, caps depth at 6, count at 200, and file size at `IMAGE_CAP`). Add `resolve_or_copy_picked_image(root, note_path, in_workspace, picked_abs)` (validates regular file, allowed raster ext, `<= 20 MB`; reuses path if already inside `{stem}.assets/` or allowed non `.assets` scope; else sanitizes filename and copies via `save_note_image`). Unit tests. |
| `src-tauri/src/media.rs`, `src-tauri/src/lib.rs` | Add `list_note_images(state, path)` and `pick_note_image(app, state, path)` commands in `media.rs`, resolving `path` through `AppState.access`, dropping the lock, and running disk/dialog work on `tauri::async_runtime::spawn_blocking`. Register both in `specta_builder()` in `lib.rs`, regenerating `src/bindings.ts`. |
| `src/lib/api.ts` | Add `listNoteImages(path: string)` and `pickNoteImage(path: string)` wrappers. |
| `src/lib/links.ts` (new, pure) | `LinkContext`, `isValidLinkUrl(raw)` (strict parity with Rust `media::allowed_link` plus non empty target after scheme and UTF-8 byte cap `<= 2000`), `escapeTypstString`, `escapeContentBrackets`, `unescapeContentBrackets`, `formatLinkMarkup(url, text)`, and `detectLinkContext(source, from, to, spans)` for smart prefill and edit mode. Covered by `src/lib/links.test.ts`. |
| `src/lib/images.ts` (new, pure) | `IMAGE_WIDTH_PRESETS` (`["100%", "70%", "50%", "8cm"]`), `isValidTypstWidth(raw)`, `formatImageMarkup(relativePath, width, caption)`, `formatByteSize(bytes, labels)`, and `parseTypstWidthCss(width)` (maps `%` and `cm`/`mm`/`pt`/`in`/`em` to CSS width values for `PictureWidget`). Covered by `src/lib/images.test.ts`. |
| `src/lib/tables.ts` (new, pure) | `TableBorderStyle`, `TableCell`, `ParsedTable`, `TableBuildOptions`, `buildTableMarkup(options)` (with `firstCellOffset`), `parseSimpleTable(source, from, to)`, `serializeTable(table)`, `updateTableCell`, `addTableRow`, `removeTableRow`, `addTableCol`, `removeTableCol`, `toggleTableHeader`, `setTableBorder`. Covered by `src/lib/tables.test.ts`. |
| `src/lib/spans.ts` | Add `"table"` to `SpanKind`. Upgrade `tryLink` and `planDecorations` to support `#link("url")` without `[text]` (`linkUrlRange`). Add `tryFigureImage` and `parseImageSpan(source, span)` returning `{ path, width, caption, isFigure }`. Add `tryTable` scanning eligible flat `#table(...)` blocks via `parseSimpleTable` and include tables in `blocks` so `scanBodies` does not mark them as prose. Add `table` decoration emission in `planDecorations`. |
| `src/lib/editor.ts` | Upgrade `PictureWidget` to accept `widthCss` and `caption` (`<figure class="cm-image-frame cm-figure-frame">` + `<figcaption class="cm-image-caption">` via `createTextNode`). Add `TableGridWidget` (`WidgetType` with `ignoreEvent`, in place `updateDOM`, cell keyboard navigation, inline toolbar, debounced/flushed single undo commits, and `Źródło` / `Esc` source reveal). Add `EditorHandle` methods: `getLinkContext()`, `applyLinkEdit(from, to, markup)`, `insertImageMarkup(markup)`, `insertTableMarkup(markup, caretOffset)`, and `flushActiveWidget()`. Add `EditorShared.onTableLocale?` / localized labels bag for `TableGridWidget` controls so table buttons switch live on locale change. Guard `onPointerDown` / `onContentBlur` when interacting inside `.cm-tbl-wrap`. |
| `src/lib/shell/LinkDialog.svelte` (new) | Centered link insert and edit dialog on `Dialog.svelte` (`cls="ins-link"`). Covered by `src/lib/shell/LinkDialog.test.ts`. |
| `src/lib/shell/ImageDialog.svelte` (new) | Centered image chooser, thumbnail preview, width/caption options, native picker trigger, and `image_needs_note` state on `Dialog.svelte` (`cls="ins-img"`). Covered by `src/lib/shell/ImageDialog.test.ts`. |
| `src/lib/shell/TableDialog.svelte` (new) | Centered table creator on `Dialog.svelte` (`cls="tbl"`) with 8 by 10 grid, numeric inputs, checkboxes, border `SegmentedControl`, 6 by 6 capped preview, and live Typst code preview. Covered by `src/lib/shell/TableDialog.test.ts`. |
| `src/lib/shell/EditorToolbar.svelte`, `src/lib/shell/EditorToolbar.test.ts` | Remove the 6 by 6 `Popover` (`tableOpen`, `tableCells`, `tableWrap`, `pickTable`). Route Table button to `session.perform("format:table")`, Image button to `session.perform("insert-image")` (disabled only when `!session.editor`), and Link button to `session.perform("format:link")`. Add `…` suffix to `table`, `image`, and `link` entries in `⋯` overflow menu and guard `moreMenu` `onClose` against all open insert dialogs. Update `EditorToolbar.test.ts`. |
| `src/lib/state/session.svelte.ts`, `src/App.svelte` | Add `linkDialogOpen`, `linkContext`, `imageDialogOpen`, `tableDialogOpen`, unified `canOpenInsertDialog` guard (also respected by `canOpenSymbols` and `canTriggerSuggest`), `openLinkDialog()`, `closeLinkDialog()`, `applyLink(url, text)`, `openImageDialog()`, `closeImageDialog()`, `insertImage(markup)`, `openTableDialog()`, `closeTableDialog()`, `insertTable(markup, caretOffset)`, `canAttachImage`, and `listNoteImages()` / `pickNoteImage()` / `readNoteImage()` helpers. Add `"link"` to `PAGE_FORMATS`. Flush active table widget in `snapshotActive()`, `saveActiveNow()`, `focusTabNow()`, and `setView()`. Handle keyboard ownership in `onWindowKey` for all three dialogs. Mount `LinkDialog`, `ImageDialog`, and `TableDialog` in `App.svelte` beside `SymbolDialog`. |
| `src/styles/shell.css`, `src/styles/editor.css`, `src/app.css` | Remove `.pop.table-pop`, `.table-grid`, `.table-cell`, `.table-size` from `src/app.css`. Add shared `.codebox`, `.dlg-field`, `.dlg-err`, `dialog.dlg.ins-link`, `dialog.dlg.ins-img`, `.img-list`, `.img-row`, `.img-prev`, `dialog.dlg.tbl`, `.tbl-body`, `.tgrid`, `.tc`, `.tbl-prev` rules to `src/styles/shell.css`. Add `.cm-figure-frame`, `.cm-image-caption`, `.cm-tbl-wrap`, `.cm-tbl-bar`, `.cm-tbl-grid`, `.cm-tbl-cell`, and zero motion rules to `src/styles/editor.css`. |
| `messages/pl.json`, `messages/en.json`, `src/lib/shellMessages.test.ts` | Add every new string listed under *Copy* in both Polish and English and add a `spec 0016` parity assertion block in `src/lib/shellMessages.test.ts`. |

### Data model sketch

**Rust type** (`src-tauri/src/files.rs`, exported to `src/bindings.ts` via `tauri-specta`):

| Type | Fields | Constraints and notes |
|---|---|---|
| `NoteImageEntry` | `relative_path: String`, `file_name: String`, `byte_len: u32`, `in_note_assets: bool` | `relative_path` uses `/` separators, ready for `#image("...")` and `read_note_image`. `byte_len <= 20_971_520`. `in_note_assets` is `true` only for files inside the active note's `{stem}.assets/`. |

**Frontend pure types** (memory only, never persisted):
- `LinkContext` (`src/lib/links.ts`): `{ mode: "insert" | "edit"; replaceFrom: number; replaceTo: number; initialUrl: string; initialText: string }`.
- `ImageMeta` (`src/lib/spans.ts`): `{ path: string; width: string | null; caption: string | null; isFigure: boolean }`.
- `ParsedTable` (`src/lib/tables.ts`): `{ from: number; to: number; indent: string; cols: number; columnsExpr: string | null; columnSpecs: string[] | null; border: TableBorderStyle; customStroke: string | null; alignExpr: string | null; header: TableCell[] | null; rows: TableCell[][] }`.
- `TableBuildOptions` (`src/lib/tables.ts`): `{ rows: number; cols: number; headerRow: boolean; headerCol: boolean; border: TableBorderStyle; colLabel: (n: number) => string; rowLabel: (n: number) => string }`.
- `Session` dialog state (`src/lib/state/session.svelte.ts`): `linkDialogOpen: boolean`, `linkContext: LinkContext | null`, `imageDialogOpen: boolean`, `tableDialogOpen: boolean` (all default `false` / `null`).

No new settings keys and no new files written to the app config folder.

### API surface

**Tauri commands** (checked in Rust):

| Command | Location | Inputs | Outputs | Auth / gate | Key errors and edge cases |
|---|---|---|---|---|---|
| `list_note_images` | `media.rs` → `files::list_note_images` | `path: String` | `Vec<NoteImageEntry>` | `AccessGate::resolve(&path)` | Runs on `spawn_blocking`. Refuses empty or template path (`NotAllowed`). Skips symlinks, hidden dirs, files `> 20 MB`, non raster extensions, and all other notes' `*.assets/` dirs. Capped at depth 6 and 200 entries. Sorted by `in_note_assets` desc, then `relative_path` case insensitive. |
| `pick_note_image` | `media.rs` → `files::resolve_or_copy_picked_image` | `path: String` | `Option<NoteImageEntry>` | `AccessGate::resolve(&path)` | Runs native dialog + I/O on `spawn_blocking` after dropping `AccessGate` lock. Cancelled dialog returns `Ok(None)`. Rejects non file, disallowed extension, or `> 20 MB` with `AppError::ImageRefused`. Reuses existing path if inside `{stem}.assets/` or allowed non `.assets` scope; otherwise sanitizes basename and copies via `files::save_note_image`. |
| `read_note_image` (updated) | `media.rs` → `files::read_note_image` | `path: String`, `image_path: String` | `NoteImageBytes` | `AccessGate::resolve(&path)` + `resolve_inside_root` | `image_relative_to_root` now maps leading `/` to `root` relative (still checked by `resolve_inside_root`, rejecting `..` and symlinks outside `root`). |

**Key TypeScript functions and `EditorHandle` additions**:

| Function / method | Location | Inputs | Outputs | Edge cases |
|---|---|---|---|---|
| `isValidLinkUrl(raw)` | `src/lib/links.ts` | `raw: string` | `boolean` | Trims; checks `https://`, `http://`, `mailto:` (case insensitive) with non empty target, UTF-8 bytes `<= 2000`, no whitespace or control chars. |
| `detectLinkContext(source, from, to, spans)` | `src/lib/links.ts` | doc text, selection, spans | `LinkContext` | Prefers enclosing `#link` span, then enclosing bare URL, then selection URL/text prefill, then empty insert. |
| `formatLinkMarkup(url, text)` | `src/lib/links.ts` | `url`, `text` | `string` | Escapes `\` and `"` in URL, escapes `[` and `]` in text, omits `[...]` when trimmed text is empty. |
| `isValidTypstWidth(raw)` | `src/lib/images.ts` | `raw: string` | `boolean` | Accepts trimmed positive number with unit `%`, `cm`, `mm`, `pt`, `in`, or `em` (`> 0`, finite; `%` clamped `<= 100` in preview). |
| `formatImageMarkup(relativePath, width, caption)` | `src/lib/images.ts` | path, width, caption | `string` | Emits `#image("path", width: W)` when caption is empty, `#figure(image("path", width: W), caption: [...])` when caption is non empty. |
| `parseSimpleTable(source, from, to)` | `src/lib/tables.ts` | doc text, range | `ParsedTable \| null` | Returns `null` on unsupported named args, comments inside `#table(...)`, `table.cell`, `colspan`, `rowspan`, `table.hline`, `table.vline`, `table.footer`, spreads, loops, closures, `cols` outside `1..12`, rows outside `1..40`, or ragged body cells. |
| `serializeTable(table)` | `src/lib/tables.ts` | `ParsedTable` | `string` | Emits deterministic indented `\n` Typst `#table(...)`, preserving `indent`, tuple `columnSpecs`, `alignExpr`, and `customStroke` (when untouched). |
| `buildTableMarkup(options)` | `src/lib/tables.ts` | `TableBuildOptions` | `{ text: string; firstCellOffset: number }` | Clamps rows `1..40` and cols `1..12`; `firstCellOffset` points inside the first editable cell. |
| `parseImageSpan(source, span)` | `src/lib/spans.ts` | doc text, `Span` | `ImageMeta \| null` | Parses `#image(...)` and `#figure(image(...), caption: ...)` spans for `width:` and `caption:`. |
| `EditorHandle.applyLinkEdit(from, to, markup)` | `src/lib/editor.ts` | range + markup | `void` | Single transaction with `isolateHistory.of("full")` and `Transaction.userEvent.of("input.link")`, caret at `from + markup.length`. |
| `EditorHandle.insertImageMarkup(markup)` | `src/lib/editor.ts` | `markup: string` | `void` | Uses `imageInsertion`, single transaction with `isolateHistory.of("full")` and `Transaction.userEvent.of("input.image")`. |
| `EditorHandle.insertTableMarkup(markup, caretOffset)` | `src/lib/editor.ts` | markup + relative caret | `void` | Uses `blockInsert`, single transaction with `isolateHistory.of("full")` and `Transaction.userEvent.of("input.table")`. |
| `EditorHandle.flushActiveWidget()` | `src/lib/editor.ts` | none | `void` | Synchronously commits any pending text edit in the active `TableGridWidget` before save, tab switch, or view switch. |

### Value sourcing

| Action or surface | Value produced or displayed | Source |
|---|---|---|
| `LinkDialog` mode, initial URL, initial text, replace range | `LinkContext` | `editor.getLinkContext()` calling `detectLinkContext(doc, sel.from, sel.to, pageField.spans)` |
| `LinkDialog` URL validation error | Localized error string or `""` | `isValidLinkUrl(url)` mapped to `m.link_err_empty()` / `m.link_err_invalid()` |
| `LinkDialog` code preview | `#link("url")[text]` or `#link("url")` | `formatLinkMarkup(url.trim() || "https://", text)` |
| `ImageDialog` availability (`image_needs_note`) | `boolean` | `session.canAttachImage` (`active !== undefined && active.kind !== "template" && active.key.trim() !== ""`) |
| `ImageDialog` existing images list | `NoteImageEntry[]` | `api.listNoteImages(activeNotePath)` from Rust `files::list_note_images` |
| `ImageDialog` picked disk image | `NoteImageEntry \| null` | `api.pickNoteImage(activeNotePath)` from Rust native dialog + `resolve_or_copy_picked_image` |
| `ImageDialog` preview thumbnail | Object blob URL | `api.readNoteImage(activeNotePath, selected.relative_path)` wrapped in `URL.createObjectURL(new Blob(...))`, revoked on change and close |
| `ImageDialog` file size label | Formatted size (`184 KB`, `2.1 MB`) | `formatByteSize(entry.byte_len)` using existing `m.settings_size_b/kb/mb` keys |
| `ImageDialog` effective width & validation error | Typst width string or error | Preset select (`"100%"`, `"70%"`, `"50%"`, `"8cm"`) or custom input validated by `isValidTypstWidth` (`m.img_err_width()`) |
| `ImageDialog` code preview | `#image(...)` or `#figure(...)` | `formatImageMarkup(selectedPath, effectiveWidth, caption)` |
| Page `PictureWidget` size & caption | CSS width + `<figcaption>` text | `parseImageSpan(source, span)` + `parseTypstWidthCss(meta.width)` + `ImageLoader` cache (`read_note_image`) |
| `TableDialog` starter header/row labels | Localized `"Kol. 1"` / `"Col. 1"` and `"W. 1"` / `"Row 1"` | `m.tbl_col_label({ n })` and `m.tbl_row_label({ n })` |
| `TableDialog` preview grid & overflow note | Up to 6 by 6 HTML table + note when `rows > 6 \|\| cols > 6` | Dialog state `(rows, cols, headerRow, headerCol, border)` + `m.tbl_preview_more()` |
| `TableDialog` code preview & insert text | Indented `#table(...)` + `firstCellOffset` | `buildTableMarkup(...)` |
| On page `TableGridWidget` cells & controls | Parsed table structure & localized button labels | `parseSimpleTable(source, span.from, span.to)` + `EditorShared.tableCopy` (derived from `m.tbl_*` keys on locale change) |
| Toolbar tooltips & palette chords | Canonical shortcut badges | `session.shortcutFor("format:link")`, `session.shortcutFor("format:table")`, `session.shortcutFor("insert-image")` |
| All dialog titles, hints, labels, alerts, ARIA names | Polish and English copy | `messages/pl.json` and `messages/en.json` (*Copy*) |

### Measurements and tokens

From `design/prototype/css/app.css` and `design/claude-design/screens/Table.dc.html`, mapped to Papier tokens in `src/styles/tokens.css` and `src/styles/shell.css`:

| Element | Rule | Token or value |
|---|---|---|
| `dialog.dlg.ins-link` | width | `min(30rem, calc(100vw - 32px))` |
| `dialog.dlg.ins-img` | width | `min(34rem, calc(100vw - 32px))` |
| `dialog.dlg.tbl` | width | `min(680px, calc(100vw - 32px))` |
| `.codebox` (shared across all 3 dialogs) | box & font | `margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--color-surface-sunken); border: 1px solid var(--color-border); color: var(--color-code-text); font: 11.5px/1.5 "JetBrains Mono", Consolas, monospace; white-space: pre; overflow: auto; max-height: 150px;` |
| `.dlg-err` (inline alert) | style | `margin: 0; color: var(--color-danger); font-size: 12px; line-height: 1.4;` (mounted strictly inside `{#if error}`) |
| `.img-list` | container | `border: 1px solid var(--color-border); border-radius: 8px; max-height: 180px; overflow: auto; background: var(--color-surface);` |
| `.img-row` | row | `display: flex; align-items: center; gap: 10px; width: 100%; min-height: 34px; padding: 4px 10px; border: 0; border-bottom: 1px solid var(--color-border);` selected uses `--color-accent-soft` / `--color-accent-soft-text` |
| `.img-prev` | thumbnail frame | `height: 112px; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-surface-sunken); display: grid; place-items: center; overflow: hidden;` with `img { max-width: 100%; max-height: 100%; object-fit: contain; }` |
| `.tbl-body` | two column layout | `display: grid; grid-template-columns: 248px minmax(0, 1fr); gap: 18px;` collapsing to `grid-template-columns: minmax(0, 1fr);` at `@media (max-width: 640px)` |
| `.tgrid` / `.tc` | 8 by 10 grid | `grid-template-columns: repeat(10, 20px); gap: 3px;`; `.tc` `20px × 20px`, `border-radius: 3px`, border `--color-border-strong`, selected `--color-accent-soft` + border `--color-accent` |
| `.tbl-prev-paper` | preview box | `background: var(--page-bg); color: var(--page-text); border: 1px solid var(--color-border); border-radius: 8px; padding: 12px; min-height: 156px; max-height: 200px; overflow: auto; display: grid; place-items: center;` |
| `.cm-figure-frame` / `.cm-image-caption` | page figure | `margin: calc(var(--space-2) * var(--pz, 1)) 0; display: flex; flex-direction: column; align-items: center; gap: calc(6px * var(--pz, 1));` caption uses `--page-muted`, `calc(var(--editor-render-size, 17px) * 14 / 17 * var(--pz, 1))`, `text-align: center` |
| `.cm-tbl-wrap` | page table container | `margin: calc(var(--space-3) * var(--pz, 1)) 0; border: 1px solid var(--page-border); border-radius: var(--radius-md); background: var(--page-bg); color: var(--page-text); transition: none; animation: none;` |
| `.cm-tbl-bar` | inline controls bar | `display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 6px; border-bottom: 1px solid var(--page-border); background: var(--page-code-bg); font-family: Inter, "Segoe UI", system-ui, sans-serif; font-size: calc(11.5px * var(--ui-zoom, 1));` |
| `.cm-tbl-grid` / `.cm-tbl-cell` | editable grid | `width: 100%; border-collapse: collapse; table-layout: fixed; font-family: var(--editor-render-font, Inter, "Segoe UI", sans-serif); font-size: calc(var(--editor-render-size, 17px) * 15 / 17 * var(--pz, 1));` header cells shaded with `var(--page-code-bg)` and `font-weight: 700`; inputs `width: 100%; min-width: 0; border: 0; background: transparent; color: inherit; font: inherit; padding: calc(5px * var(--pz, 1)) calc(8px * var(--pz, 1));` with `box-shadow: inset 0 0 0 2px var(--color-focus-ring)` on focus and zero transition/animation |

### Table grammar and grid widget rules

1. **Eligibility (`parseSimpleTable`)**:
   - `#table(` must start on a line whose leading text is only spaces or tabs, and `)` must end on a line whose trailing text is only spaces or tabs.
   - Top level arguments inside `#table(...)` are parsed by matching balanced `(...)`, `[...]`, `{...}`, `"..."`, and backtick spans while rejecting `//` and `/*` comments anywhere inside `#table(...)`.
   - Supported named arguments (at most once each): `columns:` (integer `1..12` or flat tuple of `1..12` simple dimension atoms such as `1fr`, `auto`, `2.5cm`, `40%`, `80pt`), `stroke:` (`none`, `(x: none)`, or simple non closure value preserved in `customStroke`), and `align:` (simple non closure value preserved in `alignExpr`). Any other named argument (`fill:`, `inset:`, `gutter:`, `rows:`, etc.) disqualifies the table.
   - Supported positional arguments: optional single `table.header(...)` as the first positional item (containing exactly `cols` cells, each `[...]` or `"..."`), followed by `0` or more `[...]` or `"..."` body cells whose count is a multiple of `cols`, with total rows (`(header ? 1 : 0) + bodyRows`) in `1..40`. Any `table.cell`, `colspan`, `rowspan`, `table.hline`, `table.vline`, `table.footer`, spread `..`, loop, or non cell expression disqualifies the table so it stays plain Typst source.
2. **Focus preservation (`updateDOM`) and `ignoreEvent`**:
   - `TableGridWidget.ignoreEvent` returns `true` for every DOM event inside `.cm-tbl-wrap`, preventing CodeMirror from moving document selection into `(span.from, span.to)` or fighting cell inputs.
   - `TableGridWidget.updateDOM(dom, view)` updates the existing DOM in place and returns `true`: when `(rows, cols, hasHeader)` are unchanged, it updates `.cm-tbl-bar` button states, border class, and any non focused `<input>` whose value differs (such as after `Ctrl+Z` / `Ctrl+Y`), leaving the focused cell's caret and selection untouched. When row/column counts or header state change, it reconciles the `<thead>`/`<tbody>` DOM and restores focus to the pending `(row, col)` target recorded before the structural edit.
3. **Commit, flush, and undo**:
   - Cell typing marks the widget dirty and schedules a `250 ms` commit timer. Any blur, cell navigation (`Tab`, `Shift+Tab`, `ArrowUp`, `ArrowDown`, `Enter`), structural toolbar action, `Esc`, `Źródło`, or `EditorHandle.flushActiveWidget()` (called on `Ctrl+S`, tab switch, view switch, and snapshot) flushes immediately before proceeding.
   - Flushing dispatches one transaction replacing `[from, to]` with `serializeTable(nextTable)` using `annotations: [isolateHistory.of("full"), Transaction.userEvent.of("input.table")]`, keeping CodeMirror's selection outside `(from, to)` so the widget stays mounted.
   - `Ctrl+Z` / `Ctrl+Y` pressed inside a cell flushes pending edits if dirty and invokes CodeMirror `undoCommand(view)` / `redoCommand(view)`.
   - `Źródło` button and `Esc` inside a cell flush pending edits, move CodeMirror's selection to `from + 1` (strictly inside `[from, to]`), and focus `view`, revealing raw Typst source in place.

### Actions and shortcuts

No new action IDs are added; the existing three actions in `src/lib/actions.ts` now open their full dialogs:

| Action id | Owner | Default chord | Group | Icon | Label key | Behaviour change |
|---|---|---|---|---|---|---|
| `format:link` | editor | `Ctrl+K` | `format` | `link` | `insert_link` | Routed via `PAGE_FORMATS` → `session.openLinkDialog()` (insert or edit mode). |
| `format:table` | editor | none (bindable) | `format` | `table` | `insert_table` | Routed via `PAGE_FORMATS` → `session.openTableDialog()` (replaces 6 by 6 popover). |
| `insert-image` | window | none (bindable) | `format` | `image` | `insert_image` | Calls `session.openImageDialog()` (replaces bare `<input type="file">`). |

### Copy

Every new string for `messages/pl.json` and `messages/en.json`. Existing keys reused: `cancel`, `dlg_close`, `insert_link`, `insert_image`, `insert_table`, `image_needs_note`, `image_refused`, `settings_size_b`, `settings_size_kb`, `settings_size_mb`, `view_source`.

| Key | Polish | English |
|---|---|---|
| `link_title_insert` | Wstaw odnośnik | Insert link |
| `link_title_edit` | Edytuj odnośnik | Edit link |
| `link_sub` | Adres internetowy lub pocztowy (https://, http://, mailto:). | Web or email address (https://, http://, mailto:). |
| `link_url_label` | Adres | Address |
| `link_url_placeholder` | https://example.com | https://example.com |
| `link_text_label` | Tekst (opcjonalnie) | Text (optional) |
| `link_text_placeholder` | Bez tekstu pokażemy sam adres | Without text, the address itself is shown |
| `link_code_label` | Kod Typst | Typst code |
| `link_hint` | Odnośniki otwierają się w domyślnej przeglądarce po Ctrl+klik. | Links open in your default browser on Ctrl+click. |
| `link_insert` | Wstaw odnośnik | Insert link |
| `link_save` | Zapisz odnośnik | Save link |
| `link_err_empty` | Wpisz adres odnośnika. | Enter a link address. |
| `link_err_invalid` | Podaj poprawny adres zaczynający się od https://, http:// albo mailto:, bez spacji. | Enter a valid address starting with https://, http://, or mailto:, with no spaces. |
| `img_title` | Wstaw obraz | Insert image |
| `img_sub` | Wybierz obraz z notatki lub folderu, albo wskaż plik na dysku. | Choose an image from this note or folder, or pick a file from disk. |
| `img_list_label` | Dostępne obrazy | Available images |
| `img_loading` | Wczytujemy obrazy… | Loading images… |
| `img_empty` | W tej notatce i folderze nie ma jeszcze obrazów. Wybierz plik z dysku lub wklej zrzut ekranu. | No images in this note or folder yet. Choose a file from disk or paste a screenshot. |
| `img_pick_disk` | Wybierz z dysku… | Choose from disk… |
| `img_badge_assets` | Ta notatka | This note |
| `img_width_label` | Szerokość | Width |
| `img_width_custom` | Własna… | Custom… |
| `img_width_custom_label` | Własna szerokość Typst | Custom Typst width |
| `img_width_custom_placeholder` | np. 12cm, 65% | e.g. 12cm, 65% |
| `img_caption_label` | Podpis (opcjonalnie) | Caption (optional) |
| `img_caption_placeholder` | np. Wykres zbieżności szeregu | e.g. Series convergence plot |
| `img_preview_label` | Podgląd obrazu | Image preview |
| `img_preview_empty` | Wybierz obraz z listy, żeby zobaczyć podgląd. | Pick an image from the list to see a preview. |
| `img_err_width` | Podaj dodatnią szerokość z jednostką: %, cm, mm, pt, in lub em. | Enter a positive width with a unit: %, cm, mm, pt, in, or em. |
| `img_err_select` | Najpierw wybierz obraz. | Choose an image first. |
| `img_hint` | Plik spoza folderu skopiujemy do zasobów tej notatki. | A file from outside the folder is copied into this note's assets. |
| `img_insert` | Wstaw obraz | Insert image |
| `tbl_title` | Wstaw tabelę | Insert table |
| `tbl_sub` | Wybierz rozmiar na siatce lub wpisz dokładną liczbę wierszy i kolumn. | Pick a size on the grid or enter exact rows and columns. |
| `tbl_size_heading` | Rozmiar | Size |
| `tbl_grid_label` | Wiersze × kolumny | Rows × columns |
| `tbl_size_readout` | {rows} × {cols} (wiersze × kolumny) | {rows} × {cols} (rows × columns) |
| `tbl_rows_label` | Wiersze | Rows |
| `tbl_cols_label` | Kolumny | Columns |
| `tbl_header_row` | Wiersz nagłówka | Header row |
| `tbl_header_col` | Pierwsza kolumna jako nagłówek | First column as header |
| `tbl_borders_heading` | Linie | Borders |
| `tbl_border_grid` | Siatka | Grid |
| `tbl_border_horizontal` | Poziome | Horizontal |
| `tbl_border_none` | Brak | None |
| `tbl_preview_heading` | Podgląd na stronie | Page preview |
| `tbl_preview_more` | Podgląd pokazuje do 6 × 6 komórek. | Preview shows up to 6 × 6 cells. |
| `tbl_col_label` | Kol. {n} | Col. {n} |
| `tbl_row_label` | W. {n} | Row {n} |
| `tbl_hint` | Tabela to zwykły #table(…) w źródle. | A table is plain #table(…) in source. |
| `tbl_insert` | Wstaw tabelę {rows} × {cols} | Insert table {rows} × {cols} |
| `tbl_bar_label` | Edycja tabeli | Table controls |
| `tbl_add_row` | Dodaj wiersz | Add row |
| `tbl_remove_row` | Usuń wiersz | Remove row |
| `tbl_add_col` | Dodaj kolumnę | Add column |
| `tbl_remove_col` | Usuń kolumnę | Remove column |
| `tbl_toggle_header` | Nagłówek | Header |
| `tbl_show_source` | Źródło | Source |
| `tbl_cell_label` | Wiersz {row}, kolumna {col} | Row {row}, column {col} |

### Key invariants

- Typst source is the truth. Dialogs and the on page table grid only dispatch plain Typst edits through CodeMirror; rendering never rewrites source on its own.
- Every note keeps its original line endings (`\r\n` stays `\r\n` on disk via `session.svelte.ts` save normalization; CodeMirror transactions emit `\n` only).
- The page never touches disk and never sends a disk root. `list_note_images` and `pick_note_image` resolve paths strictly through `AccessGate` and `resolve_inside_root`.
- Every dialog insertion and every on page table grid mutation is one atomic undo step (`isolateHistory.of("full")`).
- Complex `#table(...)` blocks and non image `#figure(...)` blocks are never rewritten or hidden by widgets.
- Zero network traffic; every feature works fully offline.
- No empty `[role="alert"]` nodes exist in any dialog when there is no validation error.
- Page widgets (`.cm-tbl-wrap`, `.cm-tbl-cell`, `.cm-figure-frame`) have zero transition or animation while editing.

### Security model

Local single user desktop app with zero new network surface. `list_note_images` and `pick_note_image` check the note path against `AccessGate`, skip symlinks during directory traversal, reject `..` components through `resolve_inside_root`, skip other notes' `*.assets/` directories, restrict extensions to `png`/`jpg`/`jpeg`/`gif`/`webp`, and enforce the `20 MB` `IMAGE_CAP`. `LinkDialog` validates schemes against the same `https://`, `http://`, and `mailto:` rules enforced by Rust `media::open_link`, refusing `javascript:`, `file:`, and whitespace/control characters. All text in dialogs, previews, captions, and table cells renders exclusively via Svelte text bindings or `document.createTextNode` (never `{@html}` or `innerHTML`).

### Critical test scenarios

- **Links (`src/lib/links.test.ts`, `LinkDialog.test.ts`)**: `isValidLinkUrl` accepts `https://typst.app`, `http://localhost:8080`, `mailto:jan@pwr.edu.pl` and rejects `javascript:alert(1)`, `file:///c:/a.typ`, bare `https://`, spaces, control chars, and `> 2000` UTF-8 bytes; `detectLinkContext` detects `#link("u")[t]`, `#link("u")`, bare URL, URL selection, and prose selection; `spans.ts` parses `#link("https://typst.app")` without `[text]`; submitting replaces the exact span in one `Ctrl+Z` step; zero `[role="alert"]` nodes when valid. Verifies **AC-1** to **AC-4**, **AC-19**.
- **Rust image listing and picking (`src-tauri/src/files.rs` tests)**: `list_note_images` returns active `{stem}.assets/` first, includes workspace non `.assets` folders (with leading `/` for nested notes), skips other notes' `*.assets/`, skips symlinks, hidden folders, `.svg`/`.txt` files, and files `> 20 MB`, and respects depth 6 / 200 entry caps; `read_note_image` reads `/img/a.png` inside root and refuses `/../secret.png`; `resolve_or_copy_picked_image` reuses in scope images without duplicating and copies external files into `{stem}.assets/` with sanitized names while refusing `> 20 MB` or invalid extensions. Verifies **AC-6**, **AC-7**, **AC-19**.
- **ImageDialog and `#figure` rendering (`src/lib/images.test.ts`, `ImageDialog.test.ts`, `spans.test.ts`, `editor.test.ts`)**: `formatImageMarkup` emits `#image` without caption and `#figure(image(...), caption: [...])` with caption; custom width validation accepts `12cm`/`65%` and rejects `-5cm`/`0%`/`foo`; template tab shows `image_needs_note`; `PictureWidget` applies `width:` and renders `<figcaption>` via text node; clicking the figure reveals source. Verifies **AC-5**, **AC-8**, **AC-9**, **AC-19**.
- **TableDialog (`src/lib/tables.test.ts`, `TableDialog.test.ts`, `EditorToolbar.test.ts`)**: 8 by 10 grid hover/click/arrow keys sync with `1..40` / `1..12` numeric inputs; preview caps at 6 by 6 with overflow note; header row, header first column, and all 3 border styles generate valid Typst `#table(...)` that compiles in Rust Typst tests and round trips through `parseSimpleTable`; `.table-pop` is gone from `EditorToolbar`. Verifies **AC-10** to **AC-12**.
- **On page `#table(...)` grid editor (`src/lib/tables.test.ts`, `editor.test.ts`)**: `parseSimpleTable` parses flat integer and tuple column tables with `table.header`, `stroke`, `align`, `[...]`, and `"..."` cells, and returns `null` for `colspan`, `rowspan`, `table.cell`, `table.hline`, loops, spreads, and comments; `TableGridWidget` edits cells in place without losing focus (`updateDOM`), supports `Tab` (appending a row on last cell up to 40), `Shift+Tab`, `ArrowUp`/`ArrowDown`, `Enter`, row/col add/remove (disabled at 1 by 1 and 40 by 12), header toggle (zero lost text), border switches, `Źródło`/`Esc` source reveal, single `Ctrl+Z` undo, synchronous flush before `Ctrl+S`, and automatic source reveal on Typst error diagnostics. Verifies **AC-13** to **AC-16**.
- **Shell, overlays, responsive, themes, and copy (`shellMessages.test.ts`, native `bun run tauri dev`)**: `1440 × 900` and `760 px` checks in PL and EN, `system`/`light`/`dark` themes, all four page colours, `--ui-zoom` (`s`, `m`, `l`), reduced motion, `Esc` layer priority, no modal stacking, and `Ctrl+J` swallowing. Verifies **AC-17**, **AC-18**, **AC-20**.

## Build plan

Skateboard: each milestone ships a complete, tested, usable increment as one logical commit.

1. **M1: Link dialog and `#link("url")` support.** Add `src/lib/links.ts` + unit tests, upgrade `spans.ts` `tryLink` and `planDecorations` for `#link("url")` without `[text]`, add `EditorHandle.getLinkContext()` and `applyLinkEdit()`, build `src/lib/shell/LinkDialog.svelte` + `.ins-link` / `.codebox` CSS + PL/EN link copy, wire `session.svelte.ts` (`PAGE_FORMATS`, `perform`, `onWindowKey`, modal exclusion), `EditorToolbar.svelte`, `SelectionToolbar.svelte`, and `App.svelte`, plus component tests. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, part of **AC-17** to **AC-20**.
2. **M2: Image dialog, Rust image commands, and `#figure` rendering.** Add `NoteImageEntry`, `list_note_images`, `resolve_or_copy_picked_image`, and leading `/` support in `files.rs` + Rust unit tests; expose `list_note_images` and `pick_note_image` in `media.rs` / `lib.rs` and regenerate `src/bindings.ts`; add `src/lib/api.ts` wrappers and `src/lib/images.ts` + tests; upgrade `spans.ts` (`tryFigureImage`, `parseImageSpan`) and `editor.ts` (`PictureWidget` width + `<figcaption>`, `insertImageMarkup`); build `src/lib/shell/ImageDialog.svelte` + `.ins-img` CSS + PL/EN image copy; wire `session.svelte.ts`, `EditorToolbar.svelte` (updating `EditorToolbar.test.ts`), and `App.svelte`, plus component tests. Satisfies **AC-5**, **AC-6**, **AC-7**, **AC-8**, **AC-9**, part of **AC-17** to **AC-20**.
3. **M3: Table insert dialog replacing the 6 by 6 popover.** Add `src/lib/tables.ts` (builder, `parseSimpleTable`, `serializeTable`, and mutation helpers + comprehensive unit tests and Rust Typst compile check); add `EditorHandle.insertTableMarkup()`; build `src/lib/shell/TableDialog.svelte` + `.tbl` CSS + PL/EN table copy; remove `.table-pop` from `EditorToolbar.svelte` and `src/app.css`, update `EditorToolbar.test.ts`, and wire `session.svelte.ts` and `App.svelte`, plus `TableDialog.test.ts`. Satisfies **AC-10**, **AC-11**, **AC-12**, **AC-13** (parser foundation), part of **AC-17** to **AC-20**.
4. **M4: Interactive on page `#table(...)` grid editor and cross view polish.** Add `"table"` span scanning in `spans.ts`; implement `TableGridWidget` (`ignoreEvent`, in place `updateDOM`, cell keyboard navigation, inline controls, `Źródło` / `Esc` reveal, debounced and synchronous `flushActiveWidget`) in `editor.ts` + `.cm-tbl-*` zero motion styles in `editor.css`; wire `flushActiveWidget()` into `session.svelte.ts` save/tab/view paths and live locale updates; complete `shellMessages.test.ts` parity tests and verify all three dialogs plus the table grid across `1440 × 900`, `760 px`, PL/EN, themes, page colours, `--ui-zoom`, and reduced motion. Satisfies **AC-13**, **AC-14**, **AC-15**, **AC-16**, **AC-17**, **AC-18**, **AC-19**, **AC-20**.

## Consequences

**Positive**:
- Students can insert and edit links, browse or pick images with width and captions, create configured tables, and edit standard tables directly on the rendered page without writing boilerplate Typst by hand.
- Every note stays a clean, human readable `.typ` file with zero proprietary metadata, and complex tables remain untouched as plain source.
- Removing the bare `<input type="file">` picker and the 6 by 6 popover brings the Insert toolbar section fully into the Papier visual system.

**Negative / tradeoffs**:
- Tables using advanced Typst features (`colspan`, `rowspan`, `table.cell`, loops, spreads, `table.hline`, `fill`, or internal comments) edit as plain Typst source rather than through the visual grid.
- Cell inputs inside `TableGridWidget` show raw inline Typst markup (`*bold*`, `$x^2$`) rather than nested live rich rendering; students see fully typeset cells in `split` view and PDF export.
- `list_note_images` scans directories on dialog open, which adds a bounded `spawn_blocking` traversal (capped at depth 6 and 200 entries) on large workspaces.

**Neutral**:
- Existing `tableSkeleton` and `linkSkeleton` exports in `src/lib/insert.ts` and `src/lib/toolbarActions.ts` remain intact so existing unit tests stay green, while live UI paths use `src/lib/links.ts`, `src/lib/images.ts`, and `src/lib/tables.ts`.
- `EditorToolbar.test.ts` assertions for the removed 6 by 6 popover and legacy `insertImageFromDialog` hook are updated to match the new dialog actions.

## Deferred to later slices

| Slice | Left out here |
|---|---|
| Future table enhancements | Merged cells (`colspan` / `rowspan`), per column alignment pickers in the grid bar, CSV paste into tables, inline math rendering inside table cells |
| Feature 14, visual geometry and diagrams | Shapes dialog (`shape` toolbar button), SVG/CeTZ vector figure editor |
| Later media work | SVG raster/vector picking inside `ImageDialog`, drag resizing image width handles on page, automatic unused image cleanup |

## Follow-up

- [ ] After milestone 4, run `/check verify tables, code, images and links` in the native window at `1440 × 900` and `760 px` across PL/EN, `system`/`light`/`dark`, all four page colours, `--ui-zoom`, and reduced motion.
- [ ] Run `/test tables, code, images and links` to confirm full unit, component, and Rust test coverage before marking Feature 8 `done`.
- [ ] During `/sync`, update root `AGENTS.md` if any new invariants (such as leading `/` workspace image resolution) should be recorded there, and mark spec 0008 and spec 0016 `Accepted` once Feature 8 ships.
