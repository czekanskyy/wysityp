# 0024. Markdown import

**Date**: 2026-12-12
**Status**: Proposed

## Summary

This spec lets you bring Markdown notes (single files or a whole folder, Obsidian vaults included) into the open workspace as plain Typst notes. Rust converts each file inside the existing crate with the `pulldown-cmark` parser and a small Typst writer of our own, copies local images into each new note's `{stem}.assets/` folder, and sends `$…$` and `$$…$$` math through the LaTeX math translator that spec 0025 (LaTeX import) owns. Nothing is written until you have seen a plan, nothing on disk is ever overwritten, the Markdown files are only read, and everything that changed meaning or was left behind lands in one plain report, shown in the dialog and saved as a report note.

This spec also owns the **shared import pipeline**: the import dialog, source picking, the read scope, the destination folder, note names and clashes, copying assets into `{stem}.assets/`, the report shape and its view, cancelling, the two phase write and rollback. Spec 0025 plugs a LaTeX converter into it without changing it. The build lands in four Skateboard milestones, and the first one is already a usable import.

## Open questions for the owner

The owner handed tonight's design calls to the author of this spec. Every owner level choice below was made without you. Each row says what was chosen, the main alternative, and why. Confirm or overturn each one; the Decisions table marks them all `Proposed`.

| # | Question | Chosen | Main alternative | Why |
|---|---|---|---|---|
| OQ1 | Which converter? | `pulldown-cmark` 0.13 (MIT) inside the Rust crate, with our own Typst writer. No network, no extra binary. | `comrak` (BSD 2 clause, full syntax tree), or bundling `pandoc` as a sidecar. | `pulldown-cmark` already parses every extension we need (math, wiki links, front matter, footnotes, tables, task lists, GFM alerts, definition lists) and gives byte offsets for report line numbers. `pandoc` is GPL and about 100 MB, and its Typst output does not use the forms our page editor recognises. See rationale.md. |
| OQ2 | Who translates LaTeX math? | Spec 0025's `latex::math::translate` and `latex::check::check_equations`, called with an empty macro table. This spec builds no translator of its own, and its math milestone waits for spec 0025 milestone 1. | Build a small Markdown only translator here first (or adopt the `mitex` parser). | One translator, one command table, one compile check, tested once. Until it lands, Markdown math is kept as LaTeX with a report line, which is honest, so nothing else waits. |
| OQ3 | What happens to a formula the translator is unsure about? | The rule of spec 0025 AC-8, applied the same way: the whole formula stays as LaTeX (inline raw, or a ```` ```latex ```` fence for display), a `// import: …` comment above it holds the attempt or the reason, and the report gets a `latex_equation_kept` line. | Write the best effort Typst and let the Typst error show. | A half translated formula can look right and mean something else. A raw block is visibly unfinished. |
| OQ4 | Where does import start, and does it need a folder? | Palette action `import-notes` (group `file`, no default shortcut) plus `Importuj notatki tutaj…` in the sidebar folder and root menus. Import needs an open workspace; without one the action is disabled with a hint. | Also allow importing single files into the drafts folder with no workspace open. | A folder import makes subfolders, and the drafts folder only treats top level files as drafts (AGENTS.md). One rule is simpler to explain. |
| OQ5 | What may Rust read, and what does a folder import bring? | The read scope is the picked folder, or for picked files each file's own folder (the rule spec 0025 OQ8 chose): canonical paths, no symlinks, no climbing out, depth 8 at most. A folder import mirrors the source tree under the destination. Only Markdown files become notes; other files are copied only when a note uses them as an image. Hidden folders (`.obsidian`, `.git`, `.trash`), symlinks and `*.assets` folders are skipped. | Copy every file of the source folder (PDFs, attachments) as well. | The app opens only `.typ` notes and images. Copying unrelated files would fill the workspace with things the app cannot show. The report counts the files not copied. One read scope rule for both imports. |
| OQ6 | Name clashes | Never overwrite. A taken `{stem}.typ` (or a taken `{stem}.assets`) gets `-1` to `-99`; past that the file is skipped and reported. Importing into the folder that holds the Markdown files is allowed and puts each `.typ` beside its `.md`. | Ask per file (overwrite, skip, rename). | An import that can overwrite needs a conflict dialog and an undo story. Suffixes keep every existing byte safe, and the plan shows each new name before anything is written. |
| OQ7 | Form of the report | Shown in the dialog after the import, and saved as a note `raport-importu.typ` / `import-report.typ` (in the interface language) in the destination folder when there is at least one changed or left behind line. The save is a checkbox, on by default. | Dialog only, or inline Typst comments at each spot. | The done criterion asks for a list you keep while studying. A dialog closes and is gone, and comments are invisible on the rendered page. |
| OQ8 | Front matter | Kept as Typst line comments (`// `) at the top of the note, so nothing is lost. `title` becomes the first heading only when the body has no level 1 heading. `tags` and `tag` become spec 0021 subject tags in `metadata.json`, new tags in `gray`; a checkbox, on by default. | Drop front matter and only report it. | Comments keep the data at no visual cost, and tags map one to one onto a feature the app already has. |
| OQ9 | Wiki links and links to local files | `[[Note]]`, `[[Note\|alias]]`, `[text](other.md)` and `#heading` anchors become plain text (the alias, or the note name). The report counts them per note. | Emit `#link("other.typ")`. | The app has no note to note links yet, `media::allowed_link` refuses anything but `https`, `http` and `mailto`, and a relative link is dead in a PDF. A link that does not work is worse than honest text. |
| OQ10 | Obsidian note embeds (`![[Note]]`) | An italic line with the note name, plus a left behind line. | Emit `#include "Note.typ"` when that note is imported in the same run. | `#include` drags a whole note (with its own headings) into another, can loop, and shows as raw code on the page. A later spec can revisit it. |
| OQ11 | Remote images (`https://…/x.png`) | Not downloaded. They become `#link("url")[alt]` and a changed line. | Download while online, through a gate like `packages.rs`. | The offline promise says the only network use is the Typst package fetch. Adding a second network path is an owner call, not a spec detail. |
| OQ12 | Image types | Only `png`, `jpg`, `jpeg`, `gif`, `webp` are copied, the same list as specs 0006, 0016 and 0025. SVG, PDF and others leave a visible placeholder and a report line. | Also copy SVG, which Typst renders. | The page picture widget reads images through `read_note_image`, which serves raster types only, so an SVG would compile but show as a broken chip while you edit. |
| OQ13 | Raw HTML | A short list of inline tags maps to Typst (`<br>`, `<sub>`, `<sup>`, `<u>`, `<mark>`, `<kbd>`, `<img>`, comments). Any other tag is removed and its text kept (changed line). `<script>`, `<style>`, `<iframe>` and their content are dropped (left behind line). | Keep every HTML block verbatim in a raw block. | Students rarely mean to keep markup; they mean to keep the words. Raw HTML in a raw block is noise on the page. |
| OQ14 | Non UTF-8 files | UTF-8 with or without BOM, UTF-16 by BOM; anything else is decoded as Windows-1250 or ISO-8859-2, whichever yields more Polish letters and no control characters, with an `encoding_guessed` line. The tables are hand written in the shared `import/decode.rs`, the same rule and tables spec 0025 uses. | The `encoding_rs` crate, or a detector such as `chardetng`. | Polish notes saved by old editors are almost always one of those two code pages. Two small tables cost less than a crate full of unused ones, and both imports behave the same. |
| OQ15 | Blockquotes and callouts | `#quote[…]`, the exact form the app's own Quote button writes. A callout `> [!note] Title` becomes `#quote[*Title:* …]` with the callout's own words (type and fold state are dropped and reported). | `#quote(block: true)[…]` or a custom box. | The page editor only decorates `#quote[…]` and `#quote(attribution: […])[…]` (`spans.ts`). |
| OQ16 | Who owns what between 0024 and 0025? | This spec owns the pipeline, the dialog, the read scope, decoding, the asset copy and the report, and builds them in milestone 1. Spec 0025 owns the LaTeX math translator and the equation compile check, and adds its LaTeX converter through the contract below. Neither forks the other's part. | A separate prerequisite spec for the pipeline. | Markdown is the simpler format, so it proves the pipeline first, and LaTeX is where the math care belongs. |

## Requirements

**User stories**:
- As a student with years of Markdown or Obsidian notes, I want to point the app at a file or a folder and get Typst notes in my workspace, so that I can keep studying in WYSITyp without retyping anything.
- As a student, I want to see what will be created before anything is written, and I want my Markdown files and my existing notes left exactly as they were.
- As a student, I want headings, lists, links, images, tables, footnotes and math to come across as faithfully as possible, and I want a short plain list of everything that changed meaning or was left behind, with the note and line, so that I know what to check.
- As a student whose notes are full of LaTeX math, I want `$…$` and `$$…$$` to become real Typst formulas, and any formula the app cannot translate to stay visibly as LaTeX instead of turning silently wrong.

**Acceptance criteria**:

- **AC-1 (Entry points)**: A bindable action `import-notes` (group `file`, icon `import`, no default shortcut, label `Importuj notatki…` / `Import notes…`) appears in the `>` palette. Every workspace folder row menu and the workspace root menu in `Sidebar.svelte` offer `Importuj notatki tutaj…` / `Import notes here…`, which opens the same dialog with that folder chosen as destination. With no workspace open the action is listed but disabled with the hint `Najpierw otwórz folder z notatkami.` / `Open a notes folder first.`
- **AC-2 (Source picking stays in Rust)**: `ImportDialog.svelte` (on `Dialog.svelte`, `cls="imp"`, `icon="import"`) offers `Wybierz pliki…` and `Wybierz folder…`. Each calls Rust `pick_import_source(kind)`, which opens the native dialog on a blocking thread (files filtered to the extensions of every registered converter: `.md`, `.markdown`, `.mdown`, `.mkd` here, `.tex` and `.ltx` once spec 0025 lands; multiple selection allowed; or one folder). Rust keeps the picked absolute paths in an in memory `ImportSession` and returns only a numeric session id, a display label (folder or file name), the source relative file list and a skipped count. The page never sends or receives a source path. A cancelled picker returns `null` and changes nothing.
- **AC-3 (Read scope and destination)**: Rust reads only inside the read scope (OQ5): the picked folder, or each picked file's own folder; canonical paths, no symlinks, no `..` that climbs out, depth 8 at most. A folder walk skips hidden entries (name starts with `.`), `*.assets` folders and `node_modules`, stops at 2000 Markdown files (the rest reported as one `skipped_file` line), and never walks into the destination when the destination is inside the source. The destination is a workspace relative folder (default: the folder the menu was opened on, else `session.selectedFolder`, else the root), shown as a breadcrumb with a `Zmień…` / `Change…` folder list built from `session.tree`. Rust resolves it with `files::resolve_place` and refuses anything outside the root, a symlink, or a `*.assets` folder. A folder import mirrors the source tree beneath the destination, creating subfolders by the rules of `create_folder`.
- **AC-4 (Plan before write, cancel)**: After a source is picked, Rust `plan_import(session, destination, options)` reads and converts every file in memory on a blocking thread and returns an `ImportPlan`: each source file with its target path, a `renamed` flag, and its counts of changed and left behind lines, plus totals (notes, assets, lines) and the full `ImportReport`. Nothing is written to disk during planning. Changing the destination or an option plans again and bumps the plan `revision`. `Anuluj` / `Cancel`, `Esc` or closing the dialog calls `discard_import(session)`, which sets the session's cancel flag (a running plan or compile check stops at its next check point) and drops the session. A plan with zero convertible files shows `Nie znaleziono plików do importu.` / `No files to import found.` and disables `Importuj`.
- **AC-5 (Never overwrite, names)**: A target name is the source stem in Unicode NFC, trimmed, with each character refused by `files::invalid_segment` (`< > : " | ? *`, control characters) replaced by `-`, a leading dot dropped, and a reserved Windows device name (`CON`, `NUL`, `COM1`…) given the suffix `-note`, then `.typ` appended. A name taken in the target folder (compared without case), a name whose `{stem}.assets` is taken (`files::name_is_taken(…, block_assets: true)`), or a name already claimed earlier in the same plan gets `-1` to `-99`, with a `renamed` info line; past `-99` the file is skipped with a `skipped_file` line. Sources and their images are opened read only and never modified, moved or deleted.
- **AC-6 (Write, rollback, refresh)**: `run_import(session, revision)` refuses a stale revision or a workspace that changed since planning, then writes every planned note with `create_new` (an existing file aborts that write and is never truncated), in UTF-8 without BOM, ending with one line break, with the line ending of its own source (`files::line_ending_of` on the source bytes, then `files::with_line_ending`). Assets are copied in the same pass. If any write fails, Rust deletes every file and folder this run created, in reverse order, and returns the error with the report; files it did not create are never touched. On success the page reloads the tree, opens the note when exactly one note was imported, otherwise selects the destination folder, and shows the report step.
- **AC-7 (Encodings)**: The shared decoder strips a UTF-8 BOM and decodes UTF-16 LE or BE by BOM. Bytes that are not valid UTF-8 are decoded as Windows-1250 or ISO-8859-2, whichever gives more Polish letters and no control characters, with one `encoding_guessed` info line naming the code page. A file containing NUL after decoding, or larger than 5 MB, is skipped with a `skipped_file` line. CRLF, LF and lone CR all parse as line breaks.
- **AC-8 (Structure mapping)**: The Markdown to Typst table in Feature design is the contract. In short: ATX and setext headings become `=` to `======`, and a heading `{#id}` becomes a trailing `<id>` label when it is a legal Typst label; emphasis `_…_`, strong `*…*`, strike `#strike[…]`, `^sup^` `#super[…]`, `~sub~` `#sub[…]`, Obsidian `==mark==` `#highlight[…]`; bullet lists `- `, ordered lists `+ ` (a list starting at `n` other than 1 writes its first item as `n. `), nesting by two spaces per level; task items `- ☐ ` and `- ☑ `; definition lists `/ Term: …`; blockquotes `#quote[…]`; hard breaks ` \`; thematic breaks `#line(length: 100%)`; inline code `` `…` `` (or `#raw("…")` when the code holds a backtick); fenced and indented code as a raw fence longer than any backtick run inside, with the info string's first word as language when it matches `[A-Za-z0-9_+#.-]{1,32}`.
- **AC-9 (Images)**: A local image reference (Markdown `![alt](path "title")`, HTML `<img src>`, or Obsidian `![[file.png]]` / `![[file.png|300]]`) is resolved, after percent decoding, relative to the Markdown file, then relative to the read scope root, then (Obsidian style) by unique file name anywhere in the read scope; with several matches the shortest path wins and an `md_ambiguous_embed` changed line is added. The file must be inside the read scope, not a symlink, of an allowed type (`png`, `jpg`, `jpeg`, `gif`, `webp`) and at most 20 MB. The shared asset copy reserves its name in `{stem}.assets/` (spec 0006 rules: `-1` to `-99` on clash, reserved stems become `image.{ext}`, one copy per source file per note), and the note gets `#image("{stem}.assets/name.png")`, `#image("…", width: Npt)` for an Obsidian pixel width (`N = px × 0.75`), or `#figure(image("…"), caption: […])` when the Markdown title is non empty. Alt text that differs from the file name is kept as `alt: "…"`. `data:` URIs with an allowed raster type are decoded and saved as `image.{ext}`. Remote `http(s)` images become `#link("url")[alt]` with an `image_remote` changed line. A missing, outside, wrong type or oversized image leaves the visible placeholder `[Obraz: name]` / `[Image: name]` (interface language, brackets escaped), the same words spec 0025 uses, and a left behind line (`image_missing`, `image_outside`, `image_unsupported`, `image_too_large`).
- **AC-10 (Math)**: Inline math `$…$` and display math `$$…$$` (from `pulldown-cmark` math events) go through `latex::math::translate(src, MathMode, &MacroTable::default())` and then `latex::check::check_equations` from spec 0025, in batches that release the engine gate. A translated and checked formula becomes `$…$` inline (no space after the opening or before the closing `$`) or `$ … $` as its own paragraph for display. Anything else follows spec 0025 AC-8 exactly: inline raw or a ```` ```latex ```` fence, a `// import: …` comment above it, and a `latex_equation_kept` left behind line. Until spec 0025 milestone 1 is merged, every formula takes that kept path with the reason `translator not available yet`, so milestones 1 and 2 ship honest output.
- **AC-11 (Tables)**: A GFM table becomes a flat `#table(…)` in exactly the layout `serializeTable` in `src/lib/tables.ts` writes: `columns: n`, `align: (left, center, right, auto)` when any column has an explicit alignment, one `table.header(…)` for the header row, then each row's cells as `[…]` with inline markup inside. Tables up to 12 columns and 40 rows therefore open in the spec 0016 grid editor; larger ones are valid Typst edited as source. A short row is padded with `[]`, and a long row is cut with an `md_table_cells_dropped` left behind line.
- **AC-12 (Footnotes)**: A reference `[^x]` with a definition becomes `#footnote[…]` at the reference, holding the definition's content (blocks inside a definition are kept, paragraphs separated by a blank line). The first reference also gets the label `<fn-x>` (`x` sanitised to label characters, made unique) when the footnote is referenced again, and later references become `#footnote(<fn-x>)`. A reference with no definition stays as escaped text with an `md_footnote_missing` changed line. A definition nobody references is dropped with an `md_footnote_unused` left behind line.
- **AC-13 (Front matter)**: A YAML block (`---` … `---`) or TOML block (`+++` … `+++`) at the very start is written as `// ` comment lines at the top of the note (each original line, so `*/` inside cannot break anything), followed by one blank line, with one `md_front_matter_kept` info line. `title` (a string) becomes `= {title}` only when the body has no level 1 heading. With `Przenieś tagi` / `Carry tags` on (default), `tags` and `tag` (a list, or a comma or space separated string, a leading `#` removed) become spec 0021 tags for that note through the same checks as `upsert_tag_def` and `set_note_tags` (trimmed, 1 to 40 characters, no control characters, at most 20 per note, at most 200 definitions overall). New tags use colour `gray`; existing tags keep theirs under case folding. A tag that fails a check gets a `tag_not_added` line. Front matter that does not parse is still kept as comments, with an `md_front_matter_unreadable` changed line. Tag writes are best effort: a `metadata.json` failure adds a line and never aborts the import.
- **AC-14 (HTML)**: Inline `<br>` becomes ` \`, `<sub>` `#sub[…]`, `<sup>` `#super[…]`, `<u>` `#underline[…]`, `<mark>` `#highlight[…]`, `<kbd>` and `<code>` raw, `<img src alt>` follows AC-9, and `<!-- … -->` becomes a `/* … */` comment (inner `*/` broken as `* /`). Any other tag is removed and its text kept, with one `md_html_stripped` changed line per tag name. `<script>`, `<style>`, `<iframe>`, `<object>` and `<embed>` are dropped with their content, with an `md_html_dropped` left behind line. Entities are decoded by the parser.
- **AC-15 (Text can never become code)**: Every run of Markdown text goes through one escaping function in `import::typst_out` that follows `src/lib/markupEscapes.json` and the same context rules as `markupNeedsEscape` in `src/lib/insert.ts`, and string literals go through `typst_string` style escaping. A Rust test parses every converted fixture with `typst_syntax::parse` and asserts no syntax errors and that every function call in markup is on the emitter's allow list (`link`, `image`, `figure`, `table`, `table.header`, `footnote`, `quote`, `strike`, `super`, `sub`, `underline`, `highlight`, `line`, `raw`). The Markdown emitter never writes `#import`, `#include`, `#read`, `#eval`, `#set` or `#show`. At run time each produced note is parsed the same way; a syntax error adds a `typst_syntax` changed line with its note line (a converter bug guard), and the note is still written.
- **AC-16 (Report)**: The report is a list of `ImportReportItem`s (fields in Feature design): kind (`changed`, `left_behind`, `info`), a stable `code`, an optional `subject` (a command, tag or file name, at most 80 characters), the source file, up to 5 source lines, up to 5 note lines and a count. Items with the same file, code and subject are merged. The dialog's report step groups items by file, sorts changed first, then left behind, then info, and renders every string as text only (never `{@html}`). With `Zapisz raport jako notatkę` / `Save the report as a note` on (default) and at least one changed or left behind item, Rust also writes `raport-importu.typ` or `import-report.typ` (by `locale`, `-1` to `-99` on clash) into the destination: a level 1 heading with the date, a summary line, then a level 2 heading per note with a list of plain sentences (`Wiersz 12: wzór zostawiony jako LaTeX (\mathfrak).`). Its path is returned and offered as `Otwórz raport` / `Open report`.
- **AC-17 (Pipeline contract for spec 0025)**: The pipeline dispatches each source file by lowercase extension to a registered `Converter` and contains no format specific code. A converter receives the scoped source path, the reserved note stem, the read scope, the asset reserver and a cancel flag, and returns note text (LF only), report items, and tags. It may read further files only through `ReadScope::read_text` and `ReadScope::read_bytes`, and copies files only by reserving them through `AssetReserver::reserve(source, AssetKind)` (`Image`, or `Bibliography` for `.bib`), which returns the final `{stem}.assets/…` path to write. A Rust test registers a stub converter for a fake extension and runs it through plan, write, rollback and report unchanged.
- **AC-18 (Offline and safe)**: Import opens no network connection and never calls the package gate in `packages.rs`; the emitter never writes `#import "@…"`, so opening a converted note never triggers a package download. Source reads are capped (5 MB a file, 2000 files, depth 8), asset copies at 20 MB each, and a plan holds at most 200 MB of converted text and asset bytes in memory; past that, planning stops with `Zbyt duży import. Wybierz mniejszy folder.` / `This import is too large. Pick a smaller folder.`
- **AC-19 (Interface quality)**: The dialog has three steps (source, plan, report) inside one `Dialog.svelte`, full keyboard use (`Enter` on `Importuj`, `Esc` cancels while not writing), a busy state with `aria-busy` and a disabled primary button while planning or writing, an inline `[role="alert"]` only when there is an error, and works in `fixed` and `float` styles, light and dark, all page colours, `--ui-zoom`, the `760 px` width, and `prefers-reduced-motion: reduce`. Every string exists in `messages/pl.json` and `messages/en.json`, report sentences included.

## Decision

**Chosen option**: Option 1: Rust side conversion with `pulldown-cmark` and our own Typst writer, behind a format neutral import pipeline that spec 0025 shares.

Add an `import` module to the Rust crate. Its pipeline owns picking, the read scope, decoding, destination, naming, the asset copy, the report and the two phase write. Its Markdown converter walks `pulldown-cmark` events and writes Typst in the exact forms the page editor already recognises. Math goes through spec 0025's translator and compile check.

**Implementation skills**: `tauri-v2` (`local`, `.agents/skills/tauri-v2/`) · `svelte-core-bestpractices` (`local`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`local`, `.agents/skills/vitest/`) · `typst` (`local`, `.agents/skills/typst/`)

| # | Decision | Status | Summary |
|---|---|---|---|
| D1 | Converter | Proposed (OQ1) | `pulldown-cmark` 0.13, default features off, with `ENABLE_TABLES`, `ENABLE_FOOTNOTES`, `ENABLE_STRIKETHROUGH`, `ENABLE_TASKLISTS`, `ENABLE_MATH`, `ENABLE_WIKILINKS`, `ENABLE_YAML_STYLE_METADATA_BLOCKS`, `ENABLE_PLUSES_DELIMITED_METADATA_BLOCKS`, `ENABLE_GFM`, `ENABLE_DEFINITION_LIST`, `ENABLE_SUPERSCRIPT`, `ENABLE_SUBSCRIPT`, `ENABLE_HEADING_ATTRIBUTES`; smart punctuation off. |
| D2 | Shared pipeline | Proposed (OQ16) | `src-tauri/src/import/` with a `Converter` trait, `ReadScope`, `AssetReserver` and `ImportReportItem`; Markdown is the first converter, LaTeX (0025) the second. |
| D3 | Math | Proposed (OQ2, OQ3) | Spec 0025's translator and compile check; its AC-8 rule for anything doubtful. |
| D4 | Entry and destination | Proposed (OQ4) | Palette action plus sidebar folder menu; open workspace required. |
| D5 | Read scope, folder shape and names | Proposed (OQ5, OQ6) | Picked folder or each file's folder, depth 8; mirror the tree, Markdown only, never overwrite, `-1` to `-99`. |
| D6 | Report | Proposed (OQ7) | Dialog plus a report note by default. |
| D7 | Front matter | Proposed (OQ8) | Comments at the top, `title` as heading when needed, tags into `metadata.json`. |
| D8 | Links and embeds | Proposed (OQ9, OQ10) | Only `https`, `http`, `mailto` stay links; note links and embeds become text. |
| D9 | Images | Proposed (OQ11, OQ12) | Raster only, copied into `{stem}.assets/`; remote images become links. |
| D10 | HTML | Proposed (OQ13) | Small tag map, strip the rest, drop active content. |
| D11 | Encodings and line endings | Proposed (OQ14) | Shared hand written decoder; output line ending follows the source. |
| D12 | Quotes and callouts | Proposed (OQ15) | `#quote[…]`. |

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Shared import pipeline (the contract spec 0025 builds on)

The pipeline knows nothing about Markdown or LaTeX. A converter turns one source file into Typst text, report items and tags; the pipeline does everything that touches disk. Spec 0025 adds `latex::import::convert` behind the same trait, registers `.tex` and `.ltx`, and changes nothing else. Where spec 0025 names a shared type (`ImportReportItem`, the converter interface, the asset copy request), the names below are the final ones.

```rust
// src-tauri/src/import/mod.rs (sketch)
pub trait Converter: Send + Sync {
    /// Lowercase extensions without the dot, e.g. ["md", "markdown", "mdown", "mkd"].
    fn extensions(&self) -> &'static [&'static str];
    fn convert(&self, input: ConvertInput<'_>) -> AppResult<ConvertOutput>;
}

pub struct ConvertInput<'a> {
    pub source: &'a ScopedPath,        // the file to convert, already inside the scope
    pub stem: &'a str,                 // reserved note stem, for "{stem}.assets/…" paths
    pub scope: &'a ReadScope,          // read_text, read_bytes, resolve, find_by_name
    pub assets: &'a mut AssetReserver, // reserve(source, AssetKind) -> Result<String, &'static str>
    pub engine: &'a Engine,            // for latex::check::check_equations
    pub locale: &'a str,               // "pl" or "en", for placeholder words
    pub cancel: &'a AtomicBool,
}

pub struct ConvertOutput {
    pub typst: String,                 // LF only; the pipeline applies the source line ending
    pub items: Vec<ImportReportItem>,
    pub tags: Vec<String>,             // raw tag names, checked by the pipeline
}
```

`ReadScope` (in `import/scope.rs`) is the one place that reads source disk: it is opened on the canonical picked folder or picked file's folder, joins references with `files::resolve_inside_root`, refuses symlinks, depth over 8 and files over 5 MB, and decodes text through `import/decode.rs`. `AssetReserver` checks type and size, picks the final name in `{stem}.assets/` once per source file per note, and records a copy request the pipeline carries out at write time. A failed reservation returns the report code (`image_missing`, `image_outside`, `image_unsupported`, `image_too_large`) for the converter to place its own placeholder.

Flow:

```text
idle
  └─ pick_import_source ──▶ picked (session id, file list)
        └─ plan_import(destination, options) ──▶ planned (revision r)
              ├─ change destination or option ──▶ planned (revision r + 1)
              ├─ discard_import (sets cancel) ──▶ idle
              └─ run_import(r) ──▶ writing ──┬─▶ done (ImportResult, report step)
                                            └─▶ failed (own files rolled back, error and report)
```

Sessions live in `AppState.imports: Mutex<ImportSessions>`, at most 4 at once (the oldest is dropped), each dropped on `discard_import`, after `run_import`, on `close_workspace` and on `open_workspace`. A session stores the read scope, the picked file list, the cancel flag, the last plan (converted text per file, asset copy list, tag list, report) and its revision. `run_import` writes exactly what the plan holds and does not convert again.

Write order inside `run_import`: create missing folders; for each note create `{stem}.assets/` when it has assets and copy them with `create_new`; write the note with `create_new`; record tags (best effort); write the report note. Every created path is pushed onto a list, and on the first error the list is undone in reverse (`remove_file`, and `remove_dir` only when empty).

### Components

| Path | Change |
|---|---|
| `src-tauri/src/import/mod.rs` (new) | `Converter`, `ConvertInput`, `ConvertOutput`, converter registry by extension, `ImportSessions`, plan, write and rollback, naming (`target_name`), folder walk, caps. |
| `src-tauri/src/import/scope.rs` (new, shared) | `ReadScope`, `ScopedPath`: canonical root, depth and size checks, symlink refusal, `read_text`, `read_bytes`, `resolve(base, reference)`, `find_by_name(name)` (a lazy file name index for Obsidian embeds). |
| `src-tauri/src/import/decode.rs` (new, shared) | BOM handling, UTF-16, hand written Windows-1250 and ISO-8859-2 tables, the Polish letter score, NUL check, line ending detection through `files::line_ending_of`. Spec 0025's `latex/decode.rs` adds its `inputenc` hints and accent table on top. |
| `src-tauri/src/import/assets.rs` (new, shared) | `AssetReserver`, `AssetKind`, type and size checks, `data:` URI decoding, per note dedupe, names through `pick_image_name` / `validate_image_name` (made `pub(crate)` in `files.rs`). |
| `src-tauri/src/import/report.rs` (new, shared) | `ImportReportItem`, `ReportKind`, merging, sorting, report note rendering in PL and EN (sentences from a Rust table checked against `messages/*.json` by a test). |
| `src-tauri/src/import/typst_out.rs` (new, shared) | Markup text escaping (rules from `src/lib/markupEscapes.json`, cases from `markupEscapeCases.json`), string literal and content bracket escaping, raw fence choice, label sanitising, the `#table` layout mirroring `serializeTable`, the call allow list check used by tests and the run time guard. |
| `src-tauri/src/import/markdown.rs` (new) | Markdown converter: `pulldown-cmark` options (D1), offset iterator for source lines, block stack (lists, quotes, footnote definitions, tables), front matter (`yaml-rust2` for YAML, `toml` for TOML), wiki links, embeds, callouts, HTML handling, math handed to spec 0025. |
| `src-tauri/src/import/commands.rs` (new) | Tauri commands with `specta` types; picking and planning run on `spawn_blocking`. |
| `src-tauri/src/lib.rs` | Register the four commands, add `imports` to `AppState`, drop sessions in `open_workspace` and `close_workspace`. |
| `src-tauri/src/files.rs` | Make `invalid_segment`, `pick_image_name`, `validate_image_name`, `IMAGE_CAP` and `write_new_bytes` `pub(crate)`. No behaviour change. |
| `src-tauri/src/metadata.rs` (from spec 0021) | Add `pub(crate) fn import_note_tags(path, tags) -> Vec<TagRefusal>` that runs the existing checks and creates missing tags in `gray`. |
| `src-tauri/Cargo.toml` | Add `pulldown-cmark = { version = "0.13", default-features = false }`, `yaml-rust2`, and direct entries for `toml` and `unicode-normalization` (both already in `Cargo.lock` through Tauri). |
| `src-tauri/tests/fixtures/import/markdown/` (new) | Golden corpus: each `name.md` with its expected `name.typ` and `name.report.json`, plus an Obsidian style vault folder. |
| `src/lib/api.ts` | Wrappers `pickImportSource`, `planImport`, `runImport`, `discardImport`. |
| `src/lib/importReport.ts` (new, pure) | Grouping, ordering and sentence building for the report step; `src/lib/importReport.test.ts`. |
| `src/lib/shell/ImportDialog.svelte` (new) | Three step dialog (source, plan, report), destination picker from `session.tree`, two option checkboxes, busy and error states; `ImportDialog.test.ts` (jsdom). |
| `src/lib/actions.ts` | Action `import-notes` (group `file`, icon `import`, enabled only with an open workspace). |
| `src/lib/ui/icons.ts` | New `import` glyph (the `export` glyph with the arrow pointing in). |
| `src/lib/session.svelte.ts` | `importDialog: { destination: string } \| null`, `openImport(destination?)`, modal exclusion, tree reload and open or select after a run. |
| `src/lib/ui/Sidebar.svelte` | `Importuj notatki tutaj…` in folder and root row menus. |
| `src/App.svelte` | Mount `ImportDialog`. |
| `src/lib/spans.ts` | Accept a named `alt: "…"` argument after the path in `#image(…)` and in `image(…)` inside `#figure`, so imported images keep their page widget. |
| `src/shell.css` | `.imp` dialog styles (file list, counts, report groups). |
| `messages/pl.json`, `messages/en.json` | All copy below, plus `import_code_{code}` for every shared and Markdown code. |

### Markdown to Typst mapping

| Markdown | Typst written | Report code |
|---|---|---|
| `# H1` … `###### H6`, setext | `= H1` … `====== H6` | none |
| `## Title {#intro}` | `== Title <intro>` (label characters `[A-Za-z0-9_\-:.]`, otherwise the id is dropped) | `md_heading_id_dropped` (changed) when dropped |
| paragraph, soft break | text with the line break kept | none |
| hard break (two spaces or `\`) | ` \` at the line end | none |
| `*em*`, `_em_` | `_em_` | none |
| `**strong**`, `__strong__` | `*strong*` | none |
| `~~strike~~` | `#strike[strike]` | none |
| `^sup^`, `~sub~` | `#super[sup]`, `#sub[sub]` | none |
| `==mark==` (Obsidian) | `#highlight[mark]` | none |
| `- item`, `* item`, `+ item` | `- item`, two spaces per nesting level | none |
| `1. item` (start 1), `3. item` (start 3) | `+ item`; `3. item` then `+ item` | none |
| `- [ ] task`, `- [x] task` | `- ☐ task`, `- ☑ task` | none |
| `Term` and `: definition` | `/ Term: definition` | none |
| `> quote` | `#quote[quote]` (paragraphs inside separated by a blank line) | none |
| `> [!note] Title` (GFM and Obsidian callouts) | `#quote[*Title:* body]` (title as written, else the type word as written) | `md_callout_flattened` (changed) |
| `---`, `***` | `#line(length: 100%)` | none |
| `` `code` `` | `` `code` ``, or `` #raw("co`de") `` | none |
| fenced or indented code | raw fence of `max(3, longest backtick run + 1)` backticks, language from the info string | none |
| `[text](https://…)`, `<https://…>`, `mailto:` | `#link("url")[text]`, `#link("url")` | none |
| `[text](other.md)`, `[text](#anchor)`, `[[Note]]`, `[[Note\|alias]]`, `[[Note#Heading]]` | `text`, `alias` or `Note` as plain text | `md_link_to_note` (changed), counted per note |
| `[text](ftp://…)`, `javascript:`, `file:` | `text` | `md_link_scheme` (changed) |
| `![alt](img.png "title")`, `![[img.png\|300]]`, `<img>` | AC-9 | AC-9 codes |
| `![[Note]]`, `![[Note#^block]]` | `_Note_` on its own line | `md_note_embed` (left behind) |
| `$x^2$`, `$$\int f$$` | `$x^2$`, `$ integral f $` | `latex_equation_kept` (left behind) on the kept path |
| GFM table | flat `#table(…)` (AC-11) | `md_table_cells_dropped` (left behind) when cut |
| `[^1]` and `[^1]: text` | `#footnote[text]`, then `#footnote(<fn-1>)` | `md_footnote_missing`, `md_footnote_unused` |
| front matter | `// ` comment lines, `= title`, tags | `md_front_matter_kept`, `md_front_matter_unreadable`, `tag_not_added` |
| HTML | AC-14 | `md_html_stripped`, `md_html_dropped` |
| `%% Obsidian comment %%` | `/* … */` | none |
| inline `#tag` (Obsidian) | `\#tag` as text | none (tags in the body are not carried, see Deferred) |

### Math (from spec 0025)

The Markdown converter collects every math event with its source offset, calls `latex::math::translate` with `MathMode::Inline` or `MathMode::Display` and an empty `MacroTable`, then sends all `Translated` results of the note to `latex::check::check_equations` in one call (batches of 32, engine gate released between batches, cancel flag honoured). It writes each formula only after the check: a passed formula as Typst math, anything `Kept` or failed in the raw form with the `// import:` comment. The `MathTranslation.items` of each formula are copied into the report with the Markdown source line. Coverage, the command table, the fraction form and the environment rules are spec 0025's; this spec only adds golden cases taken from real Markdown notes (`$\mathbb{R}^n$`, `$$\begin{aligned} … \end{aligned}$$`, `$\frac{1}{2}$`, `\text{dla }`) to its corpus.

### Data model and API

```rust
#[derive(Serialize, Deserialize, Type)] #[serde(rename_all = "snake_case")]
pub enum ImportSourceKind { Files, Folder }

#[derive(Serialize, Type)]
pub struct ImportSource { pub session: u32, pub label: String, pub files: Vec<String>, pub skipped: u32 }

#[derive(Serialize, Deserialize, Type)]
pub struct ImportOptions { pub carry_tags: bool, pub write_report_note: bool }

#[derive(Serialize, Type)]
pub struct ImportPlan { pub revision: u32, pub notes: Vec<PlannedNote>, pub assets: u32, pub report: Vec<ImportReportItem> }

#[derive(Serialize, Type)]
pub struct PlannedNote { pub source: String, pub target: String, pub renamed: bool, pub changed: u32, pub left_behind: u32 }

#[derive(Serialize, Type)] #[serde(rename_all = "snake_case")]
pub enum ReportKind { Changed, LeftBehind, Info }

#[derive(Serialize, Type)]
pub struct ImportReportItem {
    pub kind: ReportKind,
    pub code: String,             // stable snake_case; message key import_code_{code}
    pub subject: Option<String>,  // command, tag or file name; at most 80 characters; text only
    pub source_file: String,      // scope relative; "" for import wide lines
    pub source_lines: Vec<u32>,   // up to 5, 1 based
    pub note_lines: Vec<u32>,     // up to 5, 1 based, when known
    pub count: u32,
}

#[derive(Serialize, Type)]
pub struct ImportResult {
    pub created: Vec<String>,     // workspace relative notes
    pub open: Option<String>,     // the note to open when exactly one was imported
    pub report_note: Option<String>,
    pub report: Vec<ImportReportItem>,
}
```

Report codes. Shared codes have no prefix, Markdown codes start with `md_`, LaTeX codes with `latex_` (listed in spec 0025):

| Kind | Codes |
|---|---|
| `changed` | `image_remote`, `typst_syntax`, `md_link_to_note`, `md_link_scheme`, `md_ambiguous_embed`, `md_footnote_missing`, `md_callout_flattened`, `md_heading_id_dropped`, `md_html_stripped`, `md_front_matter_unreadable` |
| `left_behind` | `skipped_file`, `image_missing`, `image_outside`, `image_unsupported`, `image_too_large`, `tag_not_added`, `md_note_embed`, `md_table_cells_dropped`, `md_footnote_unused`, `md_html_dropped`, and `latex_equation_kept` (from spec 0025) |
| `info` | `renamed`, `encoding_guessed`, `files_not_copied`, `md_front_matter_kept` |

**API surface**:

| Command | Arguments | Returns | Notes |
|---|---|---|---|
| `pick_import_source` | `kind: ImportSourceKind` | `Result<Option<ImportSource>, String>` | Native dialog on `spawn_blocking`; refuses with no open workspace; opens the read scope and walks it within the caps. |
| `plan_import` | `session: u32, destination: String, options: ImportOptions` | `Result<ImportPlan, String>` | `spawn_blocking`; `destination` is workspace relative, resolved with `files::resolve_place`; writes nothing; `Err("cancelled")` after `discard_import`. |
| `run_import` | `session: u32, revision: u32` | `Result<ImportResult, String>` | `spawn_blocking`; refuses a stale revision or a changed workspace root; rollback on failure; drops the session. |
| `discard_import` | `session: u32` | `Result<(), String>` | Sets the cancel flag and drops the session; an unknown id is not an error. |

**Value sourcing**:

| Value | Source of truth | Used by |
|---|---|---|
| Markup escape rules | `src/lib/markupEscapes.json`, `markupEscapeCases.json` | `typst_out` (Rust `include_str!`), `insert.ts` |
| Allowed link schemes | `media::allowed_link` | `markdown.rs` |
| Image types, 20 MB cap, asset names | `files.rs` (`IMAGE_CAP`, `validate_image_name`, `pick_image_name`) | `assets.rs` |
| Note and folder name rules | `files::invalid_segment`, `files::name_is_taken`, `is_reserved_device_name` | `mod.rs` naming |
| Table layout | `serializeTable` in `src/lib/tables.ts` | `typst_out` (mirrored, checked by a shared fixture parsed by `parseSimpleTable` in Vitest) |
| Math translation and check | `latex::math::translate`, `latex::check::check_equations`, `src-tauri/src/latex/commands.json` (spec 0025) | `markdown.rs` |
| Tag rules and colours | `metadata.rs` (spec 0021) | `import_note_tags` |
| Placeholder words, report note language | `settings.json` `locale` | `markdown.rs`, `report.rs` |
| Caps (5 MB, 2000 files, depth 8, 200 MB) | constants in `import/mod.rs` and `import/scope.rs` | walk and plan |

### Copy

| Key | Polish | English |
|---|---|---|
| `action_import_notes` | Importuj notatki… | Import notes… |
| `sidebar_import_here` | Importuj notatki tutaj… | Import notes here… |
| `import_needs_folder` | Najpierw otwórz folder z notatkami. | Open a notes folder first. |
| `import_title` | Import notatek | Import notes |
| `import_pick_files` | Wybierz pliki… | Choose files… |
| `import_pick_folder` | Wybierz folder… | Choose a folder… |
| `import_formats` | Pliki Markdown (.md) | Markdown files (.md) |
| `import_destination` | Gdzie zapisać | Save to |
| `import_change` | Zmień… | Change… |
| `import_opt_tags` | Przenieś tagi | Carry tags |
| `import_opt_report` | Zapisz raport jako notatkę | Save the report as a note |
| `import_plan_summary` | Notatki: {notes}, obrazy: {assets}, uwagi: {lines} | Notes: {notes}, images: {assets}, remarks: {lines} |
| `import_renamed_badge` | nowa nazwa | renamed |
| `import_none_found` | Nie znaleziono plików do importu. | No files to import found. |
| `import_too_large` | Zbyt duży import. Wybierz mniejszy folder. | This import is too large. Pick a smaller folder. |
| `import_run` | Importuj | Import |
| `import_busy_plan` | Przygotowuję podgląd… | Preparing the preview… |
| `import_busy_write` | Zapisuję notatki… | Writing notes… |
| `import_done` | Zaimportowane notatki: {notes}. | Notes imported: {notes}. |
| `import_clean` | Wszystko przeszło bez zmian. | Everything came across unchanged. |
| `import_group_changed` | Zmieniło znaczenie | Changed meaning |
| `import_group_left` | Zostało pominięte | Left behind |
| `import_group_info` | Dla informacji | For your information |
| `import_open_report` | Otwórz raport | Open report |
| `import_failed` | Import przerwany. Nic nie zostało zapisane. | Import stopped. Nothing was saved. |
| `import_report_file` | raport-importu | import-report |
| `import_line` | Wiersz {line} | Line {line} |
| `import_placeholder_image` | Obraz | Image |
| `import_code_md_link_to_note` | link do notatki zamieniony na zwykły tekst | link to a note turned into plain text |
| `import_code_image_remote` | obraz z internetu zamieniony na link | web image turned into a link |
| `import_code_latex_equation_kept` | wzór zostawiony jako LaTeX | formula kept as LaTeX |
| `import_code_*` (every other code above) | one short sentence per code, same pattern | one short sentence per code, same pattern |

### Key invariants

- Typst source is the truth: every converted note is a plain `.typ` file using only forms the editor already knows, and the app never rewrites it after import.
- The page never touches disk and never sends a source path or a root. It holds a session id and a workspace relative destination.
- Import never overwrites, never modifies a source file, reads only inside the read scope, and on failure removes only what it created.
- Text from a Markdown file can never become Typst code (AC-15).
- Every formula in a written note either passed the spec 0025 compile check or is visibly kept as LaTeX with a report line.
- No network. The emitter writes no package imports.
- Every report string is untrusted text and is rendered as text only.
- The pipeline is format neutral: no Markdown or LaTeX type appears in `import/mod.rs`, `scope.rs`, `decode.rs`, `assets.rs`, `report.rs` or `typst_out.rs`.

### Security model

Single user, local, offline. The source is chosen in a native dialog by the student, like `open_loose_file`, so Rust trusts that choice but confines every derived read to the read scope: references are canonicalised and must stay inside it (stops `![](../../../Windows/…)` from pulling arbitrary files into the workspace), symlinks are refused, sizes are capped before reading. Writes go only to the open workspace through `resolve_place` and `resolve_inside_root`, with `create_new`. Markdown text, HTML, front matter values, file names and LaTeX are untrusted input: text is escaped (AC-15), active HTML is dropped, tag names go through spec 0021 checks, file names through `invalid_segment`, and report strings are capped and rendered as text. No capability is added to `capabilities/default.json` beyond the existing dialog plugin.

### Critical test scenarios

| Scenario | Covers |
|---|---|
| Golden corpus: each fixture `.md` converts to its expected `.typ` and `.report.json` byte for byte | AC-8 to AC-14 |
| Every produced fixture parses with `typst_syntax::parse` without errors and uses only allow listed calls; a hostile fixture with `#import`, `#eval("…")`, `$`, `@ref`, `<label>`, `*/` and backtick runs in text stays plain text | AC-15 |
| A tables fixture's output is accepted by `parseSimpleTable` in Vitest and round trips through `serializeTable` unchanged | AC-11 |
| Markdown math cases: translated and checked formulas written as Typst; an unknown command and a check failure both give the raw form, the `// import:` comment and `latex_equation_kept`; with the translator stubbed out every formula is kept | AC-10 |
| A stub converter for a fake extension runs through plan, write, rollback and report with no pipeline change | AC-17 |
| Plan writes nothing (temp dir snapshot before and after); `discard_import` during planning returns `cancelled` | AC-4 |
| Existing `a.typ` and `b.assets/` make targets `a-1.typ` and `b-1.typ`; `-99` exhaustion skips with a report line | AC-5 |
| A forced failure on the third note removes the first two notes, their assets and new folders, and leaves older files untouched | AC-6 |
| CRLF source gives a CRLF note, LF gives LF; UTF-16 LE with BOM, Windows-1250 and ISO-8859-2 Polish text decode correctly | AC-6, AC-7 |
| Image outside the scope, symlinked image, SVG, 21 MB PNG, missing file, remote URL, `data:` PNG, Obsidian by name with two matches | AC-9 |
| Vault fixture: `.obsidian/` skipped, nested folders mirrored, attachments copied only when referenced, `files_not_copied` count, depth 9 folder refused | AC-3, AC-5 |
| Front matter with title, list tags, string tags, an illegal 50 character tag, broken YAML | AC-13 |
| A stale `revision` and a workspace switched between plan and run are refused | AC-4, AC-6 |
| `ImportDialog.test.ts`: three steps, busy states, disabled primary without files, no empty `[role="alert"]`, report strings rendered as text | AC-2, AC-16, AC-19 |
| `shellMessages.test.ts` parity covers every `import_*` key; a Rust test checks every shared and `md_` code has PL and EN copy | AC-16, AC-19 |

## Build plan

Skateboard: each milestone ships a complete, tested, usable increment as one logical commit.

1. **M1: Shared pipeline and core Markdown.** Add `src-tauri/src/import/` (`mod.rs`, `scope.rs`, `decode.rs`, `report.rs`, `typst_out.rs`, `markdown.rs`, `commands.rs`) with sessions, picking, the read scope, the folder walk, caps, naming, decoding, line endings, plan, cancel, write and rollback, and the report in the dialog. Convert headings, paragraphs, emphasis, strike, sub and super, highlights, lists, tasks, definition lists, quotes, callouts, breaks, rules, inline and block code, links and wiki links. Images, tables, footnotes, front matter and HTML are not converted yet: each becomes escaped text with its report line, and math takes the kept path (AC-10), so the import is already honest. Add `ImportDialog.svelte`, the `import-notes` action and icon, `api.ts` wrappers, `importReport.ts`, copy, CSS, the stub converter test and the golden corpus harness. Satisfies **AC-1** to **AC-8**, **AC-15**, **AC-16** (dialog part), **AC-17**, **AC-18**, **AC-19**.
2. **M2: Images, tables and footnotes.** Add `assets.rs` (reservation, Obsidian name index, scope checks, `data:` URIs, dedupe, copy inside the write pass), the `alt:` tolerance in `spans.ts`, GFM tables in the `serializeTable` layout with the Vitest cross check, and footnotes with labels. Satisfies **AC-9**, **AC-11**, **AC-12**.
3. **M3: Math through the shared translator.** Needs spec 0025 milestone 1 merged. Wire `latex::math::translate` and `latex::check::check_equations` into `markdown.rs`, add the Markdown math golden cases, and confirm cancel stops the check. Satisfies **AC-10**.
4. **M4: Front matter, HTML, report note and sidebar entry.** Front matter as comments, `title`, tags through `metadata::import_note_tags` (needs spec 0021 merged), the HTML tag map and stripping, the report note in PL and EN, the `Importuj notatki tutaj…` sidebar entries, and a full corpus run over a real Obsidian style vault. Satisfies **AC-13**, **AC-14**, **AC-16** (report note), and completes **AC-1**.

M1, M2 and M4 do not depend on spec 0025. M3 can land in either order relative to M4.

## Consequences

**Positive**:
- Students can move a whole Markdown or Obsidian folder into WYSITyp in one step and keep studying from plain Typst notes that open in the page editor's own forms (lists, quotes, links, images, tables).
- Nothing is overwritten, sources are untouched, and every loss is written down in a note the student keeps.
- Spec 0025 gets a ready pipeline, dialog, read scope, decoder, asset copy and report, so LaTeX import only adds a converter; Markdown gets the same trusted math as LaTeX import.

**Negative / tradeoffs**:
- Wiki links and note embeds lose their link; a vault that leans on them becomes a set of separate notes until note links exist.
- Markdown math depends on spec 0025's first milestone; before it lands, every formula comes across as LaTeX source.
- Two new direct Rust dependencies (`pulldown-cmark`, `yaml-rust2`) and a hand written Typst writer to maintain.
- A large vault is planned fully in memory (capped at 200 MB) before anything is written, and the math compile check adds time to big imports.

**Neutral**:
- Obsidian inline `#tags`, block references (`^id`) and Dataview blocks come across as text or code, not as features.
- The report note is an ordinary note; the student deletes it when done.

## Deferred to later slices

| Slice | Left out here |
|---|---|
| Spec 0025, LaTeX import | `.tex` converter, the math translator and its coverage, the compile check |
| Note links | Turning wiki links into working links once the app has note to note links |
| Media | SVG and PDF images, downloading remote images |
| Later import work | Inline Obsidian `#tags` as subject tags, drag and drop of `.md` files onto the window, importing into drafts with no workspace, importing a changed Markdown file again over its earlier result |

## Follow-up

- [ ] Owner: answer OQ1 to OQ16, then set this spec to `Accepted`.
- [ ] Spec 0025: align its contract section with the final names here (`Converter`, `ConvertInput`, `ConvertOutput`, `ReadScope`, `AssetReserver::reserve`, `ImportReportItem` with `source_lines` and `note_lines`, `ReportKind`), move its byte tables into the shared `import/decode.rs`, use the shared `encoding_guessed` code instead of `latex_encoding_guessed`, and read files through the shared `ReadScope` instead of its own `latex/scope.rs`.
- [ ] After M4, run `/check verify markdown import` with a real Obsidian vault and a folder of plain `.md` notes at `1440 × 900` and `760 px`, PL and EN, light and dark.
- [ ] Run `/test markdown import` before marking feature 15 `done`.
- [ ] During `/sync`, add to AGENTS.md: import never overwrites, only reads inside its read scope, and adds no network use.
