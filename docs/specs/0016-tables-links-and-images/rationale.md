# 0016. Tables, links, and images: rationale

## Context

Scope feature 8 (tables, code, images, and links) already delivered its foundation in spec 0008: pasting and dropping images beside a note, rendering inline code and fenced code blocks, drawing `#link("url")[text]` and bare URLs with `Ctrl+click` opening, and basic insert helpers. Two user facing pieces remained unfinished: a real table grid editor (replacing the temporary 6 by 6 toolbar popover from feature 25) and proper link and image dialogs (replacing raw `#link("https://")[...]` skeleton insertion and a bare browser `<input type="file">` element).

Five concrete forces in WYSITyp shape this design:

- **Typst source is the truth.** Every note stays a plain `.typ` file with its original line endings (`\r\n` or `\n`). Visual editing on the page must produce clean, idiomatic Typst syntax (`#table(...)`, `#image(...)`, `#figure(...)`, `#link(...)`) and must never silently strip advanced Typst features (like `colspan`, `table.cell`, `fill` closures, or comments) that a visual editor does not model.
- **Strict Rust disk boundary.** The WebView page never reads directories or chooses allowed paths. Every file list, file read, or native file picker must pass through `AccessGate` (`src-tauri/src/access.rs`) and `resolve_inside_root` (`src-tauri/src/files.rs`), respecting open folders, loose notes, drafts, and `{stem}.assets/` isolation.
- **Single persistent CodeMirror 6 instance.** One CodeMirror view drives `source`, `split`, and `page` (`rendered`) views. An on page table editor lives inside CodeMirror's decoration layer (`WidgetType`) and must coexist cleanly with selection handling, `SelectionToolbar`, `spellField`, math batching, undo history (`isolateHistory`), and `layers.ts` Escape priority without focus fights or DOM thrash.
- **Offline first and zero bloat.** WYSITyp ships as a lean offline desktop app. Adding heavy external rich text table libraries or duplicate editor engines would multiply bundle size, introduce shadow state drift, and fight CodeMirror's undo stack.
- **Papier visual consistency and accessibility.** All dialogs share `Dialog.svelte`, `Button.svelte`, `SegmentedControl.svelte`, Papier tokens (`tokens.css`, `shell.css`), `--ui-zoom` scaling, `system`/`light`/`dark` themes, all four page colours, zero empty `[role="alert"]` nodes, and zero unwanted motion on page editing surfaces.

## Options considered

### Option 1: Centered Papier dialogs, Rust media commands, and an in place CodeMirror `TableGridWidget` (chosen)

Build `LinkDialog.svelte`, `ImageDialog.svelte`, and `TableDialog.svelte` on the shared `Dialog.svelte` component, add `list_note_images` and `pick_note_image` behind `AccessGate` in Rust, extend `spans.ts` and `PictureWidget` for `#link("url")` and `#figure(image(...), caption: [...])`, and render eligible flat `#table(...)` blocks in `page` view with a CodeMirror `TableGridWidget` that uses `ignoreEvent` isolation and `updateDOM` focus preservation.

**Pros**:
- Keeps CodeMirror 6 and the plain Typst buffer as the single source of truth with native `Ctrl+Z` / `Ctrl+Y` integration (`isolateHistory.of("full")`).
- Zero new npm or Rust dependencies; reuses `Dialog`, `Button`, `SegmentedControl`, `ImageLoader`, `tauri-plugin-dialog`, and `AccessGate`.
- Strict conservative table parser protects complex `#table(...)` blocks by leaving them untouched as plain Typst source.
- Works identically across `1440 × 900`, `760 px`, all themes, all four page colours, and `--ui-zoom`.

**Cons**:
- `TableGridWidget` requires disciplined CodeMirror `updateDOM` and flush handling so cell inputs never lose focus or drop uncommitted typing on save or tab switch.
- Cells inside the on page table grid edit raw inline Typst (`*bold*`, `$x^2$`) rather than nested WYSIWYG formatting inside each cell.
- Advanced Typst table constructs (`colspan`, `rowspan`, `table.cell`, loops, spreads, comments) fall back to raw source editing.

### Option 2: Dialog only editing for tables (keep `#table(...)` as raw source on the page)

Build `LinkDialog`, `ImageDialog`, and `TableDialog` (or a modal table editor dialog), while leaving `#table(...)` on the page as raw monospace Typst text or a non editable preview chip.

**Pros**:
- Eliminates all CodeMirror `WidgetType` focus, `updateDOM`, and event isolation complexity.
- Simplest interaction with spellcheck and selection decorations.

**Cons**:
- Fails the core feature 8 promise in `docs/scope/scope.md` ("tables you can edit on the page" and "build a small table without touching source").
- Forces students taking lecture notes in `page` view to stare at raw multi line `#table(...)` syntax or reopen a modal for every cell tweak.

### Option 3: Embed a separate rich table library or contenteditable grid synced to the buffer

Mount a third party spreadsheet/grid widget or a `contenteditable` HTML table overlay outside CodeMirror and synchronize edits back to the buffer.

**Pros**:
- Richer out of the box spreadsheet interactions (column drag resizing, multi cell drag selection).

**Cons**:
- Adds external runtime dependency weight and dual state synchronization bugs (scroll desync under `.pg-sheet` `--pz` zoom, broken native undo order, IME and clipboard conflicts with `contenteditable`).
- Overengineered for university lecture note tables (typically 2 to 8 columns and 3 to 15 rows).

### Option 4: Keep browser `<input type="file">` and toolbar popovers with incremental patches

Keep `EditorToolbar.svelte`'s `.table-pop` popover (expanded to 8 by 10) and `<input type="file">` for images, adding only a minimal prompt or popover for links.

**Pros**:
- Minimal new Rust code (no `list_note_images` or `pick_note_image`).

**Cons**:
- Cannot list existing images already sitting in `{stem}.assets/` or shared workspace folders, forcing students to re pick and duplicate files on disk.
- Cannot pick images cleanly via Tauri's native dialog without reading arbitrary bytes through the WebView, and popovers cramp at `760 px` wide when showing visual table previews, options, and Typst code previews.

## Rationale

Option 1 satisfies every force in Context cleanly and directly.

First, building `LinkDialog`, `ImageDialog`, and `TableDialog` on `Dialog.svelte` matches `SymbolDialog.svelte` (spec 0013) and the approved Papier design (`Table.dc.html` and `popups.js`). Centered native `<dialog>` elements automatically handle top layer stacking, backdrop inertness, `--ui-zoom` scaling, `760 px` responsive gutters, and `layers.ts` Escape order without fragile popover anchor positioning.

Second, adding `list_note_images` and `pick_note_image` in Rust (`media.rs` and `files.rs`) honours the disk security invariant while solving the real workflow problem: students frequently reuse diagrams across sections of a lecture note or from a shared `img/` folder. When `in_workspace == true`, checking whether a picked file already sits inside `{stem}.assets/` or a non `.assets` folder of `resolved.root` avoids creating duplicate copies, while loose notes and drafts (`in_workspace == false`) restrict both listing and picked path reuse strictly to the active note's `{stem}.assets/` directory so sibling files in a shared folder like Downloads or the drafts root are never leaked or linked accidentally. Checking `metadata().len() <= IMAGE_CAP` before calling `std::fs::read` avoids loading oversized files into memory, and sanitizing empty or reserved Windows device stems (`CON.png` etc.) to `image.{ext}` prevents OS write errors. Extending `image_relative_to_root` to accept leading `/` paths (still gated by `resolve_inside_root`) matches Typst 0.15's project root path semantics for nested workspace notes.

Third, the conservative `parseSimpleTable` grammar paired with `TableGridWidget` (`ignoreEvent`, line aligned `block: true` replace range, mutable controller refreshed by `updateDOM`, `dirty` gated focused input preservation, IME `isComposing` awareness, safe bracket/backslash escaping in `serializeTable`, and synchronous flush before save, snapshot, and PDF export) delivers genuine on page table editing without risking data corruption. Simple flat tables (with no internal blank lines, including every table created by `TableDialog`) edit smoothly with `Tab`, arrows, rebound undo/redo, and inline row/column/header/border controls, while any table with internal blank lines, `colspan`, `table.cell`, loops, spreads, or comments stays untouched as plain Typst source.

## Verified codebase and prototype facts

Facts verified directly against the repository on 2026-12-07 so `/develop` does not have to rediscover them:

- **Path resolution in `src-tauri/src/files.rs`**:
  - `resolve_inside_root` (lines 71 to 108) accepts only `Component::Normal` and `Component::CurDir`, rejecting `..` and symlinks escaping `root`.
  - `image_relative_to_root` (lines 466 to 473) currently prepends the note's directory unconditionally (`format!("{dir}/{image}")`). Updating it to strip a leading `/` and resolve from `root` (still passed into `resolve_inside_root`) allows nested workspace notes (`math/lec1.typ`) to read and preview shared workspace root images (`/img/graph.png`) cleanly while preserving `..` refusal.
  - `save_note_image` (lines 404 to 453) enforces `IMAGE_CAP = 20 * 1024 * 1024`, validates raster extensions (`png`, `jpg`, `jpeg`, `gif`, `webp`), and returns a path relative to `root`. `pick_note_image` must return `relative_path` relative to the note (`"{stem}.assets/{chosen}"`) for `#image("...")`, sanitize empty or reserved Windows device stems (`CON`, `PRN`, `AUX`, `NUL`, `COM1`..`COM9`, `LPT1`..`LPT9`) to `image.{ext}`, and check `metadata().len() <= IMAGE_CAP` before calling `std::fs::read` (matching `read_note_image`). For `in_workspace == false` (loose notes and drafts), `list_note_images` scans ONLY `{stem}.assets/` and `resolve_or_copy_picked_image` reuses ONLY paths already inside `{stem}.assets/`.
  - `NoteFingerprint` (line 22) uses `byte_len: u32` so `tauri-specta` exports standard TypeScript `number`; `NoteImageEntry` follows the same `u32` convention because `IMAGE_CAP` (`20_971_520`) fits in `u32`.
- **Link validation in `src-tauri/src/media.rs`**:
  - `allowed_link` (lines 44 to 57) checks trimmed non empty, `len() <= 2000` (UTF-8 bytes), no control or whitespace chars, and ASCII case insensitive prefix `https://`, `http://`, or `mailto:`. `src/lib/links.ts` `isValidLinkUrl` mirrors this check and additionally requires a non empty target after the scheme so bare `"https://"` is rejected in `LinkDialog`. `escapeContentBrackets` also escapes trailing odd `\` so `[text\]` never breaks the closing bracket.
- **Span scanning, page sizing, and decorations in `src/lib/spans.ts`, `src/lib/pageView.ts`, `src/lib/toolbarActions.ts`, and `src/lib/editor.ts`**:
  - `rangesOverlap` (`spans.ts:1554`) is strict (`left.from < right.to && left.to > right.from`), so a collapsed caret at `span.from` or `span.to` does NOT trigger `spanShownAsSource`, whereas a caret at `span.from + 1` DOES reveal raw source. `TableGridWidget`'s `Źródło` button and `Esc` handler use `from + 1` to reveal raw source cleanly.
  - `tryLink` (`spans.ts:1254`) currently returns `null` when `[` does not follow `)`. Extending it to accept `#link("url")` without `[text]` and adding `linkUrlRange` in `planDecorations` lets URL only links render cleanly on the page and open via `Ctrl+click`.
  - `tryImage` (`spans.ts:1236`) and `PictureWidget` (`editor.ts:1032`) currently ignore `width:` and do not match `#figure(image(...), caption: [...])`. Because `collectMath` (`editor.ts:2286`) loads images by `span.kind === "image" && span.marker`, recognizing `#figure(image(...), ...)` as `kind: "image"` with `marker: path` (and `block: true` when line aligned so it enters `blocks`) automatically reuses `ImageLoader` and `onMathMouseDown`. `parseTypstWidthCss` scales physical Typst units (`cm`, `mm`, `pt`, `in`, `em`) to CSS `px` at 96 DPI (matching `PAGE_W = 794` in `src/lib/pageView.ts`) multiplied by `var(--pz, 1)` while keeping `%` percentage based.
  - `scanListsAndHeadings` (`spans.ts:947`) currently receives only `protectedRanges` and not `blocks`; updating it to skip lines overlapping any `blocks` span stops table rows or figure lines starting with `-`, `+`, `/`, or `=` from being misclassified. Disallowing internal blank lines in flat `parseSimpleTable` and widening `dirtyWindow` / `integrateSpans` (`spans.ts:212`, `1403`) backward and forward across enclosing `#table(` and `#figure(` spans prevents mid block clipping on multi line edits.
  - `TableGridWidget` must replace `[lineStart(span.from), lineEnd(span.to)]` with `block: true` so CodeMirror's `TileUpdate.emit` never emits an empty `.cm-line` above the table, store a mutable controller on `dom` refreshed by `updateDOM` (skipping focused input overwrite only while `dirty === true`, matching `editorKeyTable` / `comboFromEvent` for undo/redo with `preventDefault()` + `stopPropagation()`, and guarding the `250 ms` timer and `Esc` with `isComposing`), dispatch a dedicated `StateEffect` in `pageField` (`refreshTableLocale()`) for live locale refresh, and skip setting `pointerDragging` inside `.cm-tbl-wrap` in `onPointerDown` while keeping `onContentBlur` clearing `SelectionToolbar`.
  - `blockInsert` (`src/lib/toolbarActions.ts:637`) is currently file private and must be exported so `editor.ts` can reuse it cleanly for `insertTableMarkup`.
- **Escape layer registry and editor focus (`src/lib/layers.ts`, `src/lib/state/session.svelte.ts`)**:
  - `layers.ts` `fieldTakesEscape` (lines 70 to 86) already lets focused `<input>` elements inside `.cm-editor` handle `Escape` before closing page layers (`sidebar`, `start`), while higher layers (`menu`, `dialog`, `palette`, `settings`) still intercept `Escape` first.
  - `session.svelte.ts` `PAGE_FORMATS` (line 234) currently omits `"link"`. Adding `"link"` routes `Ctrl+K` (editor owned) through `live.onFormat` → `session.runEditorFormat("link")` → `session.openLinkDialog()`.
  - `session.svelte.ts` `perform` (lines 2683 to 2687) currently returns `this.colorMenuOpen` for format actions; it must return `this.colorMenuOpen || this.linkDialogOpen || this.tableDialogOpen` (and close `this.palette = "closed"` first) so Command Palette does not reclaim focus from newly opened dialogs.
  - `session.svelte.ts` `exportPdfNow()` (line 4639) compiles the active buffer directly; calling `this.editor?.flushActiveWidget()` inside `exportPdfNow()` as well as `snapshotActive()` guarantees uncommitted table cell edits reach PDF exports too.
- **Existing tests affected by intentional upgrades**:
  - `src/lib/shell/EditorToolbar.test.ts` lines 702 to 725 test the legacy `insertImageFromDialog` / `canInsertImage` path (updated in Milestone 2 to test `session.perform("insert-image")`), and lines 944 to 977 test the removed 6 by 6 `.table-pop` popover (updated in Milestone 3 to test `session.perform("format:table")`).
  - `src/lib/shellMessages.test.ts` checks full PL/EN key parity, placeholder parity, and non empty strings across `messages/pl.json` and `messages/en.json`.
- **Styling and prototype references**:
  - `src/app.css` lines 287 to 317 hold the temporary `.pop.table-pop`, `.table-grid`, `.table-cell`, and `.table-size` rules to remove in Milestone 3.
  - `src/styles/settings.css` (line 97) applies `zoom: var(--ui-zoom)` (`1.15` under `data-ui-size="l"`) to `dialog.dlg`, while `src/styles/shell.css` (lines 287 to 293, 374 to 379) caps `dialog.dlg` against raw `100vw` / `100vh` without dividing by `var(--ui-zoom, 1)` and omits `min-height: 0` on `.dlg-body`. Updating `dialog.dlg` `max-width` / `max-height`, `.dlg-body` `min-height: 0`, and `.ins-link` / `.ins-img` / `.tbl` widths prevents horizontal and vertical overflow at `760 × 900` with `data-ui-size="l"`.
  - `src/styles/tokens.css` keeps font families out of `tokens.css` (enforced by `tokens.test.ts`); font stacks live in `shell.css` and `editor.css`.
  - `design/claude-design/screens/Table.dc.html` and `design/prototype/css/app.css` (lines 603, 658 to 673, 745 to 751) supply exact dialog widths (`30rem`, `680px`), 8 by 10 grid cell dimensions (`20px × 20px`, `gap: 3px`), `.fs-list` / `.fs-row` image picker styling, and `.codebox` measurements.
