# 0025. LaTeX import

**Date**: 2026-12-12
**Status**: Proposed

## Summary

This spec designs scope feature 16: you pick one or more `.tex` files, and each one becomes a plain Typst note in your folder, with a short report of anything that changed meaning or was left behind. The import runs fully offline inside the existing Rust crate, with no external program and no Typst package. It rides on the import pipeline shared with spec 0024 (the import dialog, file placement, copying pictures into `{stem}.assets/`, and the report), and it owns the LaTeX math translator that Markdown import also uses for its `$...$` math.

The central promise is trust in equations. An equation is either fully translated and checked by the bundled Typst engine, or it is kept as visible LaTeX source with a report line. It is never half translated and never silently wrong.

The owner was asleep and delegated every decision for tonight. Each owner level choice is listed below as an open question to ratify or override.

## Open questions for the owner

Each item is a call made on your behalf. The chosen answer is what this spec builds; say the word and the alternative replaces it.

1. **Build our own converter or adopt a crate.** Chosen: a new `latex` module inside `src-tauri/` with a hand written tokenizer, parser, and a data table of commands, every target compiled by the bundled Typst in tests. Main alternative: depend on the `tylax` crate (Apache 2.0, Rust, built on the MiTeX parser). Why: `tylax` returns one string with no record of what it changed or dropped, so it cannot feed the report the scope promises, and it pins `typst-syntax` 0.14 while the app runs 0.15. Our own module costs more code (roughly 4 to 6 thousand lines of Rust with tests) but every construct is classified on purpose.
2. **What happens to an equation the translator is unsure about.** Chosen: the whole equation stays as visible LaTeX (a raw `latex` block, or inline raw for inline math), with the attempted Typst kept in a `// import:` comment beside it and a report line. Main alternative: write the best effort Typst and let the Typst error show in the note. Why: a student must be able to trust every equation that renders; a broken or guessed one is worse than an honest leftover.
3. **Macros from `\newcommand` and friends.** Chosen: expand them at import, so every equation is standard Typst. Main alternative: turn each macro into a Typst `#let` function so your shorthands survive. Why: LaTeX macros are text substitution that can mix math and prose, Typst `#let` cannot always reproduce that, and single letter names such as `\R` would clash with Typst math letters. The report shows one line with the count of expanded macros.
4. **`\input` and `\include`.** Chosen: inline every included file into the one note, with a `// from: chapter1.tex` comment at each seam. Main alternative: write each included file as its own note joined by `#include`. Why: LaTeX inclusion is textual, so macros and counters cross files, while a Typst `#include` does not see the parent's `#let` and `#set` rules. One note per main file also matches how WYSITyp treats a note.
5. **Theorem environments (`amsthm`).** Chosen: each theorem becomes the same callout block the app's own `theorem` snippet writes, with the number LaTeX would print frozen into the bold header, and references to theorems written as plain numbers (one report line). Main alternative: emit a small `figure` kind with a show rule at the top of the note, so numbers and references stay live. Why: imported notes then look exactly like notes made in WYSITyp and carry no hidden machinery; problem sets rarely point at theorems.
6. **Equation and heading numbering.** Chosen: numbering appears only when something in the document refers to it. If any `\ref`, `\eqref`, `\cref`, or `\autoref` points at an equation, the note gets `#set math.equation(numbering: "(1)")`, which numbers every displayed equation (one report line says numbers may differ from your PDF). Headings follow the same rule with `#set heading(numbering: "1.1")`. Main alternative: always mirror LaTeX numbering with per equation `numbering: none` wrappers. Why: the wrappers clutter every equation in the source, and Typst cannot reference an unnumbered equation or heading anyway.
7. **TikZ, pgfplots, and other drawings.** Chosen: keep the drawing source as a visible raw `latex` block in the note plus a "left behind" report line, so nothing is lost and feature 14 (figures) can redraw it later. Main alternative: drop drawings and only list them in the report. Why: the source is often the only copy of the figure the student has.
8. **Which files Rust may read.** Chosen: the picked `.tex` files, plus files inside each picked file's own folder (canonical, no symbolic links, no climbing out, depth 8 at most), read only, for that one import run. Main alternative: ask the student to pick a folder and a main file inside it. Why: picking one file is the common case, and its folder is where `\input`, pictures, and `.bib` files live. Spec 0024 should apply the same rule to Markdown; if the two specs differ, the stricter rule wins until you choose.
9. **Bibliography.** Chosen: copy the `.bib` file into `{stem}.assets/` and write `#bibliography(...)`, so `\cite` becomes live Typst citations. A hand written `thebibliography` list becomes a plain numbered list with citations frozen as text (one report line). Main alternative: freeze every citation as text. Why: Typst reads BibTeX natively and offline, so live citations cost nothing.
10. **PDF, EPS, and SVG figures.** Chosen: copy only the picture types spec 0016 allows (`png`, `jpg`, `jpeg`, `gif`, `webp`); a figure that only exists as PDF, EPS, or SVG is left behind with a report line and a visible placeholder. Main alternative: also copy PDF and SVG, which Typst itself can embed. Why: the page view picture widget (spec 0016) draws only raster pictures, so a PDF figure would compile but show as a broken chip while you edit.
11. **Zip archives (an Overleaf download).** Chosen: not in this feature; you unzip first. Main alternative: accept a `.zip` and read inside it. Why: reading archives adds a new dependency and a new attack surface (zip bombs, odd paths) for a convenience.
12. **Pasting LaTeX math.** The brief assumed the app already converts LaTeX math on paste. It does not: the existing LaTeX support is the `\name` completion in math (spec 0014) and the LaTeX names in the symbol picker (spec 0013). Chosen: paste conversion stays out of this feature; the new translator makes it a small later step (see Follow-up). Main alternative: add "paste LaTeX as Typst math" now.

## Requirements

**User stories**:
- As a student with a semester of LaTeX problem sets, I want to bring them into my WYSITyp folder as Typst notes so that I can keep studying and editing in one app.
- As a student who relies on equations, I want every equation that renders after import to mean exactly what it meant in LaTeX, and anything doubtful to stay visible as LaTeX, so that I never study from a silently wrong formula.
- As a student, I want a short list of what changed meaning or was left behind, with the line in my note, so that I can fix those few places by hand.
- As a student with Polish notes written years ago, I want old encodings and LaTeX accent commands to come across as proper Polish letters.

**Acceptance criteria** (tested with Rust unit and golden tests, Vitest for any page code, and in the native window, `bun run tauri dev`, in Polish and English):

*Picking, scope, and encoding*
- **AC-1**: The shared import dialog (spec 0024) accepts `.tex` and `.ltx` files beside Markdown. Each picked file becomes one note, named and placed by the shared pipeline. A file with `\begin{document}` imports only its body (the preamble is read for settings and macros); a file without it is treated as a body fragment.
- **AC-2**: Rust reads only the picked files and, for `\input`, `\include`, `\subfile`, `\includegraphics`, `\bibliography`, and `\addbibresource`, files inside the picked file's own folder: resolved canonically, no symbolic links, no `..` that climbs out, depth 8 at most. Limits per import run: 64 source files, 5 MB per `.tex` file, 20 MB of `.tex` in total. A reference outside the folder or past a limit is not read and gives a "left behind" line (`latex_file_outside` or `latex_limit`). Nothing in the source folder is ever written.
- **AC-3**: Text decoding: UTF-8 with or without a byte order mark is read as is. If the bytes are not valid UTF-8, a declared `\usepackage[cp1250]{inputenc}`, `[latin2]`, or `[latin1]` picks that decoding; with no declaration, Rust picks Windows 1250 or ISO 8859 2 by which yields more Polish letters and no control characters, and adds an info line (`latex_encoding_guessed`). LaTeX accent commands (`\'o`, `\'{z}`, `\.z`, `\k{a}`, `\l`, `\L`, `\"o`, `\c{c}`, `\v{s}` and the rest of the table) become Unicode letters. The note is written as UTF-8.

*Preamble and document settings*
- **AC-4**: `\documentclass`, `geometry`, `fontenc`, `inputenc`, font size options, and package loads that only change layout are dropped and summed up in one info line (`latex_layout_dropped`). `babel` or `polyglossia` with Polish, or the `polski` package, writes `#set text(lang: "pl")`; English writes `lang: "en"`. `\title`, `\author`, `\date`, and `\maketitle` become a first line `= Title` followed by author and date as a plain paragraph; when a title exists, `\section` maps to `==`, otherwise to `=`. The note never contains `#import "@preview/..."` or any other package import.

*Math translation (owned here, reused by spec 0024)*
- **AC-5**: Inline math (`$...$`, `\(...\)`, `\ensuremath`) becomes Typst inline math with no space just inside the dollars. Display math (`\[...\]`, `$$...$$`, `displaymath`, `equation`, `equation*`) becomes `$ ... $` on its own lines.
- **AC-6**: The translator follows *Math translation rules* below: adjacent letters are separated by spaces (`xy` becomes `x y`), braces become Typst grouping, characters with a different meaning in Typst math (`/`, `"`, `#`, `$`, `@`, `\`) are escaped, symbol and command names come from one table whose every target is compiled by the bundled Typst 0.15 in a test, and every LaTeX name in `src/lib/symbolCatalog.json` maps to that catalog's Typst name. A golden set of at least 300 LaTeX inputs with expected Typst outputs passes, and every expected output compiles.
- **AC-7**: The `amsmath` environments `align`, `align*`, `gather`, `gather*`, `multline`, `multline*`, `flalign`, `alignat`, `split`, `aligned`, `gathered`, `alignedat`, `cases`, `dcases`, `matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix`, `smallmatrix`, `array`, and `subequations` translate to the forms in *Environment rules*. `\left` and `\right` pairs (including `\left.` and `\right.`), `\middle`, `\big` sizes, `\substack`, `\overset`, `\underset`, `\stackrel`, `\overbrace`, `\underbrace`, `\boxed`, `\cancel`, `\text`, `\mathrm`, `\operatorname`, and `\DeclareMathOperator` operators translate per the rules.
- **AC-8**: Never half translated. If an equation contains any command or environment with no table entry, an unsupported construct, or a macro that could not be expanded, or if its translation fails the compile check (AC-9), the whole equation is kept as LaTeX: a fenced raw block with language `latex` for display math, inline raw for inline math. A `// import: <attempted Typst or reason>` comment sits on the line above, and the report gets a "left behind" line (`latex_equation_kept`) with the source line and the note line. Surrounding text and other equations are not affected.
- **AC-9**: Before the note is written, every translated equation is compiled offline by the bundled engine (the tiny page document of spec 0008, no preamble from the note, no package access). Checks run in batches that release the engine gate between batches, so an open note keeps rendering. Cancelling the import from the shared dialog stops the check and writes nothing.
- **AC-10**: Translations that are exact never appear in the report. Translations that may change meaning add a "changed" line naming the construct: `\tag` and `\tag*` (custom tag dropped), numbered `align` or `gather` lines (LaTeX numbers each line, Typst numbers the block once), `\nonumber` inside a numbered block, `\color` or `\textcolor` with a colour outside the named set, `\not` before a symbol with no negated Typst form, `siunitx` units outside the unit table, and `\intertext`. The full list of codes is in *Report codes*.

*Macros*
- **AC-11**: `\newcommand`, `\renewcommand`, `\providecommand` (with up to 9 parameters and an optional first argument default), `\def` with undelimited `#1` to `#9` parameters, `\let\a\b` and `\let\a=\b`, `\DeclareMathOperator` and its starred form, `\newenvironment`, and `\renewenvironment` are collected from the preamble and the body and expanded at import in both text and math. Expansion stops at a depth of 32 nested calls or 100 thousand expansion steps or an output 10 times the input; past that, the affected equation or paragraph is kept as LaTeX (`latex_macro_limit`). A `\def` with delimited parameters, `\makeatletter` blocks, `\if` constructs, `\csname`, `\expandafter`, and `\catcode` are not interpreted: their uses are kept as LaTeX with `latex_macro_unsupported`. One info line counts the expanded macros (`latex_macros_expanded`).

*Document structure and text*
- **AC-12**: `\part`, `\chapter`, `\section`, `\subsection`, `\subsubsection` and their starred forms become headings at the level offset from AC-4; `\paragraph` and `\subparagraph` become a bold run in (`*Name.* text`). `\textbf`, `\bfseries`, `\textit`, `\itshape`, `\emph`, `\underline`, `\textsc`, `\texttt`, `\textsuperscript`, `\textsubscript`, `\footnote`, `\\`, `\newline`, `\newpage`, `\clearpage`, `\vspace`, `\hspace`, `~`, `--`, `---`, ` `` `, `''`, `,,`, and the Polish `babel` shorthands `"-`, `"<`, `">` translate per *Text rules*. LaTeX escapes (`\%`, `\&`, `\_`, `\#`, `\$`, `\{`, `\}`) become plain characters, and every character special in Typst markup is escaped by the rules of `src/lib/markupEscapes.json`. `%` comments are kept as `//` comments; `\iffalse ... \fi` and the `comment` environment become `/* */` blocks.
- **AC-13**: `itemize` becomes `- ` items, `enumerate` becomes `+ ` items, `description` becomes `/ Term: text` items, nested to any depth with two spaces per level. `enumitem` options `label=` with `\arabic*`, `\alph*`, `\Alph*`, `\roman*`, `\Roman*` and literal text around them (so `(\alph*)` gives `(a)`), and `start=`, become a scoped `#[ #set enum(numbering: "...", start: n) ... ]`. `\item[x]` inside `itemize` or `enumerate` becomes a term item `/ x: ...`. `resume` adds a "changed" line (`latex_enum_resume`).
- **AC-14**: `\newtheorem{env}{Name}`, `\newtheorem{env}[shared]{Name}`, `\newtheorem{env}{Name}[section]`, and `\newtheorem*` are read; `\theoremstyle` is ignored. Each `\begin{env}[Title]` becomes the callout block in *Theorem rule* with the header `*Name n (Title).*`, where `n` is the number LaTeX would print, counted at import (shared counters honoured; numbering within sections written as `s.n`). `proof` becomes `_Dowód._` or `_Proof._` (from the document language) with the body and a right aligned `$square$`; `\qedhere` is dropped. One "changed" line (`latex_theorem_numbers_frozen`) says the numbers are now text.
- **AC-15**: `\label{x}` becomes a Typst label `<x>` on the heading, equation, figure, or table it belongs to; label names outside Typst's label characters are rewritten to a safe form, and a collision gets a numeric suffix. `\ref` and `\eqref` become `#ref(<x>, supplement: none)`; `\cref`, `\Cref`, and `\autoref` become `@x`; a reference to a theorem becomes its frozen number as text; `\pageref` becomes the referenced label's number with a "changed" line (`latex_pageref`); a reference to an unknown label stays as `??` with a "left behind" line (`latex_label_unknown`). Numbering is switched on only as AC-4 and open question 6 say.

*Files, pictures, tables, bibliography, and leftovers*
- **AC-16**: `\input`, `\include`, and `\subfile` are inlined (`.tex` appended when no extension is given), each seam marked `// from: <relative path>`. `\includeonly` is honoured. An include cycle, a missing file, or a file outside the folder gives a "left behind" line (`latex_file_missing` or `latex_file_outside`) and the import goes on.
- **AC-17**: `\includegraphics[opts]{path}` resolves `\graphicspath` and the graphicx extension order (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, then `.pdf`, `.eps`, `.svg`). A raster picture is handed to the shared pipeline to copy into `{stem}.assets/` and becomes `#image("...")`; inside a `figure` environment with `\caption` and `\label` it becomes `#figure(image("...", width: ...), caption: [...]) <label>`, the form spec 0016 renders. `width=0.6\textwidth` or `\linewidth` becomes `60%`; lengths in `cm`, `mm`, `pt`, `in`, `em` are kept; `scale`, `angle`, `trim`, and `clip` are dropped with a "changed" line. A picture that is missing, or exists only as PDF, EPS, or SVG, leaves a visible `[Obraz: name]` or `[Image: name]` placeholder in the note language and a "left behind" line.
- **AC-18**: `tabular`, `tabular*`, and `tabularx` become `#table(columns: ..., align: ..., ...)`; `l`, `c`, `r` set alignment, `p{w}` and `X` become `1fr`; `\multicolumn` and `\multirow` become `table.cell(colspan: ...)` and `table.cell(rowspan: ...)`; `\hline`, `\toprule`, `\midrule`, `\bottomrule` become `table.hline()`; vertical rules from `|` add a "changed" line (`latex_table_borders`). A `table` float with `\caption` becomes `#figure(table(...), caption: [...]) <label>`.
- **AC-19**: `\bibliography{refs}` or `\addbibresource{refs.bib}` with a readable `.bib` file copies it into `{stem}.assets/` (through the shared pipeline's asset copy) and writes `#bibliography("{stem}.assets/refs.bib", style: ...)` where `\printbibliography` or `\bibliography` stood. `\cite`, `\citep`, `\citet`, `\parencite`, `\textcite` with one or more keys and an optional note become `@key` or `@key[note]`, or `#cite(label("key"))` when the key is not a valid Typst label. Styles `plain`, `abbrv`, `unsrt`, `ieeetr` map to `"ieee"`, `alpha` and author year styles to `"apa"`, with a "changed" line (`latex_bib_style`) when the match is not exact. A `thebibliography` list becomes a numbered list and its citations become frozen `[n]` text, with one "changed" line (`latex_manual_bibliography`). A missing `.bib` gives `latex_bib_missing`.
- **AC-20**: `\href{url}{text}` and `\url{url}` become `#link("url")[text]` and `#link("url")` when the URL passes the same rule as Rust `media::allowed_link`; any other scheme becomes plain text with `latex_link_scheme`. `verbatim`, `lstlisting`, `minted`, and `\verb` become raw blocks or inline raw with the listing language when given. `tikzpicture`, `pgfplots` `axis`, `tikzcd`, `picture`, `xy`, and `pspicture` are kept as fenced `latex` raw blocks with `latex_drawing_kept`. Any other unknown environment keeps its body as text with `latex_environment_unknown`; any other unknown text command keeps its last argument's text with `latex_command_dropped`, grouped per command name.

*Report, invariants, and proof on real documents*
- **AC-21**: The report stays short: lines are grouped by code and subject (one line per command name or construct, with a count and up to 5 source line numbers), sorted "changed" first, then "left behind", then info. Every line names the source file and line, and the note line when one exists. All LaTeX codes in *Report codes* have Polish and English copy in `messages/pl.json` and `messages/en.json`, rendered by the shared report view as text only.
- **AC-22**: The import makes no network request, runs the conversion on a blocking thread, and never makes the page send a disk root. The written note contains only plain Typst: no package import, no raw HTML, and no `#eval`.
- **AC-23**: A corpus of at least 8 fixture documents under `src-tauri/tests/latex/` (a Polish analysis problem set, a linear algebra set with matrices and `array`, a physics set with `siunitx` and `align`, lecture notes with `amsthm` and cross references, a document split over `\input` files, a cp1250 encoded file, a document with TikZ and a bibliography, and an English problem set with heavy `\newcommand` use) imports with zero Typst errors in the written note, and its report matches a stored expected report.

## Decision

**Chosen option**: Option 1, a new offline LaTeX module in the Rust crate (`src-tauri/src/latex/`) with its own tokenizer, document parser, macro expander, data driven math translator, and compile check, plugged into the import pipeline shared with spec 0024.

Every LaTeX construct is classified on purpose as exact, changed, or left behind, every equation is either fully translated and compiled or kept as visible LaTeX, and nothing leaves the machine.

### Decisions

| # | Decision | Status | Choice |
|---|---|---|---|
| D1 | Converter source | Chosen for the owner (open question 1) | Own Rust module, no new crate dependency, no external binary. |
| D2 | Doubtful equations | Chosen for the owner (open question 2) | Kept whole as visible LaTeX, attempt in a comment, report line. |
| D3 | Macros | Chosen for the owner (open question 3) | Expanded at import. |
| D4 | `\input` and `\include` | Chosen for the owner (open question 4) | Inlined into one note per main file. |
| D5 | Theorems | Chosen for the owner (open question 5) | App callout block, frozen numbers. |
| D6 | Numbering | Chosen for the owner (open question 6) | On only when referenced. |
| D7 | Drawings | Chosen for the owner (open question 7) | Kept as raw LaTeX blocks. |
| D8 | Source read scope | Chosen for the owner (open question 8) | Picked file plus its own folder, read only, one run. |
| D9 | Bibliography | Chosen for the owner (open question 9) | Native Typst bibliography from the copied `.bib`. |
| D10 | Vector figures | Chosen for the owner (open question 10) | Left behind with a placeholder. |
| D11 | Zip and paste | Chosen for the owner (open questions 11 and 12) | Out of this feature. |
| D12 | Command table storage | Recommended | One JSON table `src-tauri/src/latex/commands.json`, read with `include_str!`, each entry `{ latex, kind, target, fidelity }`. Runner up: a Rust `static` array (harder to review and diff). The table may be seeded from the Apache 2.0 `tex2typst` symbol map with a notice in `THIRD-PARTY-NOTICES.md`; each entry is still checked by our compile test. |
| D13 | Decoding | Recommended | Three hand written single byte tables (Windows 1250, ISO 8859 2, ISO 8859 1) in `latex/decode.rs`. Runner up: the `encoding_rs` crate, which is proven but brings many unused tables. |
| D14 | Compile check engine | Recommended | Reuse `Engine::render_math_source` with `math_render::formula_document("", typst, block, ...)`, through a new `check_math_source` that compiles without SVG export. Runner up: one whole note compile after writing, which cannot point at a single equation as cleanly. |
| D15 | Fraction form | Recommended | `\frac{a}{b}` becomes `a/b` when both sides are a single atom (a letter, number, or symbol), otherwise `frac(a, b)`. Runner up: always `frac(a, b)`, which is safe but reads heavier in notes. |
| D16 | Theorem block style | Recommended | Use exactly the block style of the `theorem` snippet in `src/lib/suggestSnippets.json`; a Rust test asserts the two style strings match so they never drift. |

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Contract with spec 0024 (shared import pipeline)

Spec 0024 owns the import dialog, source picking, the destination folder, note file names and clashes, copying assets into `{stem}.assets/`, the report shape and its view, cancelling, writing, and opening the result. This spec adds no Tauri command of its own. Where this spec names a shared type below (`ImportReportItem`, the converter interface, the asset copy request), spec 0024's final name wins; only the fields this spec relies on are listed.

What LaTeX import needs from the pipeline:
- Dispatch on extension: `.tex` and `.ltx` go to `latex::import::convert`.
- A converter result made of the note text, a list of asset copy requests (`source` path inside the read scope, `target` name inside `{stem}.assets/`), and report items, so the pipeline copies `.bib` files the same way it copies pictures.
- Report items with `kind` (`changed`, `left_behind`, `info`), a stable `code`, a `subject` string, `source_file`, `source_line`, optional `note_line`, and `count`.
- The note stem before conversion, so asset paths and the `{stem}.assets/` folder name in `#image` and `#bibliography` are right.

What this spec provides to Markdown import:
- `latex::math::translate(src: &str, mode: MathMode, macros: &MacroTable) -> MathTranslation`, a pure function with no disk and no engine access, and `latex::check::check_equations(engine, items)` for the compile check. Markdown math calls `translate` with an empty `MacroTable` and applies AC-8 the same way.

### Components and what changes

| File | Change |
|---|---|
| `src-tauri/src/latex/mod.rs` (new) | Module root, `MathMode`, `MacroTable`, `MathTranslation`, report code constants. |
| `src-tauri/src/latex/lexer.rs` (new) | Tokens: control word, control symbol, group open and close, math shift, alignment `&`, parameter `#n`, superscript, subscript, active `~`, comment, text, whitespace, paragraph break, each with a byte offset for line mapping. |
| `src-tauri/src/latex/parse.rs` (new) | Tree of `Node::{Text, Command { name, opt, args }, Group, Env { name, opt, args, body }, Math { mode, body }, Comment, ParBreak}` with argument counts read from the command table; unknown commands take no arguments unless followed directly by a group. |
| `src-tauri/src/latex/macros.rs` (new) | Collects definitions (AC-11), expands with the limits, records counts and refusals. |
| `src-tauri/src/latex/math.rs` (new) | `translate`: math tree to Typst per *Math translation rules* and *Environment rules*. |
| `src-tauri/src/latex/commands.json` (new) | The command table (D12). |
| `src-tauri/src/latex/text.rs` (new) | Text tree to Typst markup per *Text rules*, lists, theorems, labels, references, figures, tables, bibliography, raw blocks. |
| `src-tauri/src/latex/decode.rs` (new) | AC-3 decoding and accent table. |
| `src-tauri/src/latex/scope.rs` (new) | Read scope for one import run (AC-2), reusing `files::resolve_inside_root` against the picked file's canonical folder. |
| `src-tauri/src/latex/check.rs` (new) | Compile check (AC-9) and the fallback to kept LaTeX (AC-8). |
| `src-tauri/src/latex/import.rs` (new) | `convert`: decode, inline files, collect preamble settings and macros, two passes (first collects labels, theorem counts, and what is referenced; second emits), then check. |
| `src-tauri/src/math_render.rs`, `src-tauri/src/typst_engine.rs` | Add `check_math_source`, a compile without SVG export, sharing the engine gate rules of spec 0008. |
| `src-tauri/src/lib.rs` | `mod latex;`. |
| `src-tauri/tests/latex/` (new) | Golden math cases (AC-6), corpus fixtures with expected notes and reports (AC-23). |
| `messages/pl.json`, `messages/en.json` | Copy for every code in *Report codes*, the image placeholder words, and the proof word, with a parity test in `src/lib/shellMessages.test.ts`. |
| `THIRD-PARTY-NOTICES.md` | Notice for any table data taken from `tex2typst` (D12). |

### Data model sketch

Nothing is stored. No settings key, no `metadata.json` entry, no file in the app config folder. All types live in memory for one import run.

| Type | Fields | Notes |
|---|---|---|
| `MathMode` | `Inline` or `Display` | |
| `MacroDef` | `name: String`, `params: u8` (0 to 9), `default: Option<String>`, `body: Vec<Token>`, `is_env: bool`, `end_body: Option<Vec<Token>>`, `source_line: u32` | Later definitions replace earlier ones, as `\renewcommand` does. |
| `MacroTable` | map from name to `MacroDef`, plus operator names from `\DeclareMathOperator` with a `limits` flag | Empty for Markdown math. |
| `MathTranslation` | `typst: String`, `outcome: Translated \| Kept { reason_code }`, `items: Vec<ReportItem>` | `Kept` means the caller writes the LaTeX raw form (AC-8). |
| `CommandEntry` (JSON) | `latex: String`, `kind: symbol \| operator \| func1 \| func2 \| accent \| font \| spacing \| delimiter \| textcmd \| ignore`, `target: String`, `fidelity: exact \| changed`, `code: Option<String>` | `changed` entries add their `code` to the report when used. |
| `DocState` | `lang: Option<"pl" \| "en">`, `title`, `author`, `date`, `labels: map name to (kind, number)`, `referenced: set of label kinds`, `theorems: map env to (Name, counter, within_section)`, `heading_offset: u8` | Built by the first pass. |

### Math translation rules

Base rules, applied in this order:
1. Macros expand first (AC-11).
2. Each LaTeX letter is its own atom. Two adjacent atoms that are both letters, digits after letters, or names are separated by one space (`xy` gives `x y`, `\alpha x` gives `alpha x`, `x2` gives `x 2`). Numbers stay whole (`3.14`).
3. A brace group becomes the group's content when it is one atom, otherwise parentheses that Typst drops as grouping: `x^{2n}` gives `x^(2 n)`, `x_{i,j}` gives `x_(i, j)`.
4. Characters that mean something else in Typst math are escaped: `/` gives `\/`, `"` gives `\"`, `#` gives `\#`, `$` gives `\$`, `@` gives `\@`, a lone `\` cannot occur. `\{` and `\}` give `{` and `}`; `\|` gives `||`; `\,` `\:` `\;` `\!` give `thin`, `med`, `thick`, `#h(-1em/6)`; `\quad`, `\qquad` give `quad`, `wide`; `~` gives `space.nobreak`.
5. Symbol names come from the table, whose symbol targets are taken from the bundled Typst symbol list (spec 0013), so renamed symbols use the 0.15 names. `\to` gives `->`, `\le` gives `<=`, `\ne` gives `!=`, `\infty` gives `infinity`, `\partial` gives `diff`, `\cdots` gives `dots.c`, `\ldots` gives `dots.h`.
6. Functions: `\frac`, `\dfrac`, `\tfrac` give `a/b` or `frac(a, b)` (D15) wrapped in `display(...)` or `inline(...)` for the d and t forms; `\binom` gives `binom(a, b)`; `\sqrt{x}` gives `sqrt(x)`; `\sqrt[n]{x}` gives `root(n, x)`; `\over`, `\choose`, `\atop` are rewritten to the same forms.
7. Fonts: `\mathbf` gives `bold`, `\boldsymbol` and `\bm` give `bold`, `\mathit` gives `italic`, `\mathrm` gives `upright` (with a string for more than one letter: `upright("abc")`), `\mathcal` gives `cal`, `\mathfrak` gives `frak`, `\mathsf` gives `sans`, `\mathtt` gives `mono`, `\mathbb` gives `bb` except `\mathbb{R}`, `N`, `Z`, `Q`, `C` which give `RR`, `NN`, `ZZ`, `QQ`, `CC`.
8. Accents follow the aliases already in `src/lib/suggestSnippets.json` where they exist: `\hat` and `\widehat` give `hat`, `\tilde` and `\widetilde` give `tilde`, `\bar` gives `macron`, `\overline` gives `overline`, `\underline` gives `underline`, `\dot` gives `dot`, `\ddot` gives `dot.double`; `\vec` gives `arrow`. A test asserts the shared names agree with that file.
9. Operators: `\sin` and the other known operators give their Typst names; `\operatorname{rank}` and declared operators give `op("rank")`, the starred forms `op("rank", limits: #true)`; `\limits` and `\nolimits` give `limits(...)` and `scripts(...)`; `\lim_{x\to 0}` gives `lim_(x -> 0)`.
10. Delimiters: `\left( ... \right)` gives `lr(( ... ))`, matched plain parentheses stay plain; `\left.` and `\right.` give a one sided `lr(...)`, in the exact form pinned by a golden test; `\big`, `\Big`, `\bigg`, `\Bigg` give `lr(..., size: #120%)` up to `#240%`; `\lvert x \rvert` gives `abs(x)`, `\lVert x \rVert` gives `norm(x)`, `\lfloor`/`\rfloor` give `floor(...)`, `\lceil`/`\rceil` give `ceil(...)`.
11. Text inside math: `\text{if } x` gives `"if " x`; math inside `\text{...$y$...}` is spliced back as math; `\mbox`, `\textrm`, `\textnormal` behave like `\text`.
12. Stacking: `\overset{a}{b}` and `\stackrel{a}{b}` give `limits(b)^a`, `\underset{a}{b}` gives `limits(b)_a`, `\substack{a \\ b}` gives `a \ b` inside the attachment, `\overbrace{x}^{t}` gives `overbrace(x, t)`.
13. Colour: `\color{red}` and `\textcolor{red}{x}` with a named Typst colour (`red`, `blue`, `green`, `black`, `gray`, `orange`, `purple`) give `#text(fill: red, $x$)`; other colours are dropped with `latex_color_dropped`.
14. `siunitx`: `\num{x}` gives the number, `\si{u}` and `\SI{v}{u}` give `v thin upright("u")` with units from a table of the SI base and common derived units and prefixes; anything else keeps the equation as LaTeX.

### Environment rules

| LaTeX | Typst |
|---|---|
| `equation`, `equation*`, `\[ \]`, `displaymath` | `$ ... $` on its own lines, label after the closing `$` |
| `align`, `align*`, `flalign`, `alignat{n}`, `split` and `aligned` inside a display | `$ a &= b \ c &= d $`, `&` and `\\` map one to one, `\nonumber` and `\notag` dropped |
| `gather`, `gather*`, `gathered` | `$ a \ b $` |
| `multline`, `multline*` | `$ a \ b $` with a "changed" line (`latex_multline`) |
| `\intertext{t}` | splits the block into two displays with the text between, "changed" line |
| `cases`, `dcases` | `cases(a & "if " x > 0, b & "otherwise")` |
| `matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix` | `mat(delim: #none, ...)`, then `"("`, `"["`, `"{"`, `"|"`, `"||"`, rows split by `;`, cells by `,`, a comma inside a cell escaped as pinned by a golden test |
| `smallmatrix` | `inline(mat(...))` |
| `array{cc\|c}` | `mat(delim: #none, align: ..., augment: #2, ...)`, outer `\left( \right)` folded into `delim` |
| `subequations` | contents translated, grouping dropped silently |

### Text rules

| LaTeX | Typst |
|---|---|
| `\section{T}` | `= T`, `== T`, and so on, by level and offset |
| `\textbf{x}`, `{\bfseries x}` | `*x*` |
| `\textit{x}`, `\emph{x}`, `{\itshape x}` | `_x_` |
| `\underline{x}` | `#underline[x]` |
| `\textsc{x}` | `#smallcaps[x]` |
| `\texttt{x}` | `` `x` `` (raw, longer fence if `x` holds backticks) |
| `\textsuperscript{x}`, `\textsubscript{x}` | `#super[x]`, `#sub[x]` |
| `\footnote{x}` | `#footnote[x]` |
| `\\`, `\newline` | `\` at line end |
| `\newpage`, `\clearpage` | `#pagebreak()` |
| `\vspace{1cm}`, `\hspace{2em}` | `#v(1cm)`, `#h(2em)`; `\fill` gives `1fr` |
| `--`, `---` | `–`, `—` (written as the characters) |
| ` ``x'' `, `,,x''` | `“x”`, `„x”` |
| `"-` (Polish babel) | dropped (soft hyphen point) |
| `\noindent`, `\par`, `\centering`, `\small` and other size switches | dropped, counted in `latex_layout_dropped` |
| `% note` | `// note` |

### Theorem rule

A theorem of env `thm` declared as `\newtheorem{thm}{Twierdzenie}` and used as `\begin{thm}[Rolle] ... \end{thm}` writes:

```typst
#block(width: 100%, inset: 10pt, radius: 4pt, stroke: (left: 2.5pt + rgb("#2a4fbf")), fill: rgb("#f6f4ef"))[
  *Twierdzenie 3 (Rolle).* body
]
```

The style string is the one in the `theorem` snippet (D16). Without a title the header is `*Twierdzenie 3.*`; a starred theorem has no number.

### Report codes

| Kind | Codes |
|---|---|
| `changed` | `latex_numbering_all_equations`, `latex_align_numbered_once`, `latex_tag_dropped`, `latex_multline`, `latex_intertext`, `latex_not_approx`, `latex_color_dropped`, `latex_units_approx`, `latex_theorem_numbers_frozen`, `latex_pageref`, `latex_enum_resume`, `latex_image_options`, `latex_table_borders`, `latex_bib_style`, `latex_manual_bibliography`, `latex_link_scheme` |
| `left_behind` | `latex_equation_kept`, `latex_macro_unsupported`, `latex_macro_limit`, `latex_command_dropped`, `latex_environment_unknown`, `latex_drawing_kept`, `latex_file_missing`, `latex_file_outside`, `latex_limit`, `latex_image_missing`, `latex_image_unsupported`, `latex_bib_missing`, `latex_label_unknown` |
| `info` | `latex_layout_dropped`, `latex_macros_expanded`, `latex_encoding_guessed` |

### API surface

No new Tauri command (the shared commands of spec 0024 dispatch to this module). Rust functions:

| Function | Inputs | Output | Errors and edge cases |
|---|---|---|---|
| `latex::import::convert` | picked file path (already allowed by the shared picker), note stem, cancel flag | converter result (note text, asset copy requests, report items) | `AppError::Io` on an unreadable main file; every other problem becomes a report item, never an error; returns early when cancelled |
| `latex::math::translate` | `src: &str`, `MathMode`, `&MacroTable` | `MathTranslation` | never panics; unknown input gives `Kept` |
| `latex::check::check_equations` | `&Engine`, translated equations | per equation `Ok` or the Typst error text | runs in batches of 32 and releases the engine gate between batches; a panic becomes an error text, as in spec 0008 |
| `latex::decode::decode_tex` | bytes, declared encoding if any | `(String, EncodingUsed)` | strips a byte order mark |
| `latex::scope::ReadScope::open` | canonical main file | scope rooted at its folder | refuses symbolic links, climbing out, depth over 8, files over 5 MB |

### Value sourcing

| Action | Value produced or displayed | Source |
|---|---|---|
| Note name and place | File name and folder | Shared pipeline of spec 0024, from the main `.tex` file stem |
| Note language | `#set text(lang: ...)` | `babel`, `polyglossia`, or `polski` in the preamble; absent means no line |
| Proof word, picture placeholder word | `Dowód` or `Proof`, `Obraz` or `Image` | Document language from the preamble, else the app `locale` from settings |
| Title heading | `= Title` | `\title` in the preamble; heading offset derived from its presence |
| Each translated symbol or function | Typst name | `commands.json`, checked against `symbolCatalog.json` and the bundled Typst symbol list |
| Expanded macro bodies | Text substituted at each use | `\newcommand` and friends in the source files, in document order |
| Theorem header | Name and number | `\newtheorem` name argument; number counted by the first pass with shared counters and section prefixes |
| Equation and heading numbering lines | `#set ... numbering` | First pass: set of label kinds that any reference points at |
| Label names | `<label>` | `\label` argument, rewritten to Typst label characters with a collision suffix |
| Picture path | `{stem}.assets/name.ext` | `\includegraphics` path resolved in the read scope, final name from the shared asset copy |
| Picture width | `60%` or a length | `width=` option; `\textwidth` and `\linewidth` fractions as percent |
| Bibliography path and style | `#bibliography("...", style: "...")` | `.bib` resolved in the read scope, copied by the shared pipeline; style from `\bibliographystyle` or `biblatex` `style=` through the mapping in AC-19 |
| Report line locations | Source file and line, note line | Byte offsets kept by the lexer, mapped through inlined files; note line from the emitter |
| Compile check verdict | Pass, or the Typst error text | `check_math_source` on the bundled engine |

### Key invariants

- An equation in the written note is either fully translated and passed the compile check, or kept as LaTeX raw with a report line. Never anything in between.
- Exact translations produce no report line; every approximation produces exactly one grouped line.
- The written note contains no package import and makes no network request; the import itself reads only inside the read scope and writes only through the shared pipeline.
- Conversion is deterministic: the same input bytes give the same note and the same report.
- The page never sees a disk root; report items carry paths relative to the picked file's folder.

### Security model

Single user, local, offline. The page sends only what the shared picker returned; Rust derives the read scope from the canonical picked path and refuses symbolic links, climbing out, oversized files, and too many files. LaTeX is never executed: there is no `\write18`, no shell escape, no package loading, and macro expansion is capped against expansion bombs. Typst output is plain markup and math (no `#eval`, no raw HTML). Report text is rendered by the shared view as text nodes only.

### Critical test scenarios

- Happy path: the Polish analysis problem set imports with all equations translated, `lang: "pl"`, `(a)` enumerations, and an empty "changed" section, verifies **AC-1**, **AC-4**, **AC-5**, **AC-13**, **AC-23**.
- Equation trust: an equation using an unknown `\foo`, one that expands past the limit, and one whose translation fails to compile each become LaTeX raw with a comment and a report line, while the rest of the note is untouched, verifies **AC-8**, **AC-9**, **AC-11**.
- Golden math: 300 or more cases including adjacent letters, `/` in text fractions, `\left.`, matrices with commas, `cases` with `\text`, every catalog LaTeX name, verifies **AC-6**, **AC-7**.
- Numbering: a document with `\eqref` gets equation numbering and one changed line; one without references gets none, verifies **AC-15**, **AC-10**.
- Read scope: `\input{../secret}`, a symbolic link, a 6 MB file, and a missing include each give their report line and nothing outside the folder is read, verifies **AC-2**, **AC-16**.
- Encoding: a cp1250 file with no declaration decodes to correct Polish letters with the guessed info line, verifies **AC-3**.
- Leftovers: TikZ kept as raw, PDF figure placeholder, manual bibliography frozen, verifies **AC-17**, **AC-19**, **AC-20**.
- Report copy parity and grouping: 40 uses of one unknown command give one line with count 40, in both languages, verifies **AC-21**.

## Build plan

Skateboard: each milestone leaves something a student can use. Milestone 1 is useful on its own to spec 0024 and can be built before or beside its pipeline.

1. **M1: Math translator core.** Add `latex/lexer.rs`, `parse.rs` (math part), `macros.rs`, `math.rs`, `commands.json`, `check.rs`, and `check_math_source`; golden math cases and a test that compiles every table target and checks every `symbolCatalog.json` LaTeX name, satisfies **AC-5**, **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-10**, **AC-11**.
2. **M2: Thinnest whole LaTeX import.** Add `decode.rs`, `scope.rs`, `text.rs` (sections, paragraphs, formatting, escapes, comments, lists), `import.rs` with the preamble pass, plug `.tex` into the shared pipeline of spec 0024, emit report codes, add PL and EN copy; one `.tex` problem set imports end to end, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-12**, **AC-13**, **AC-21**, **AC-22**.
3. **M3: Structure across the document.** `\input`, `\include`, `\subfile`, `\includeonly`; the first pass for labels, references, and numbering; theorems and proofs; environment macros, satisfies **AC-14**, **AC-15**, **AC-16**, rest of **AC-11**.
4. **M4: Pictures, tables, sources, and leftovers, then the corpus.** `\includegraphics` and figures through the shared asset copy, `tabular` to `#table`, bibliography, links, verbatim, kept drawings, unknown environment handling; the 8 document corpus with expected notes and reports, and a native window check in both languages, satisfies **AC-17**, **AC-18**, **AC-19**, **AC-20**, **AC-23**.

## Consequences

**Positive**:
- Students can trust every rendered equation; doubtful ones stay visible as LaTeX instead of becoming silent errors.
- One math translator serves LaTeX import, Markdown import, and later paste, built and tested once.
- No new crate, no external program, no network; the app size and the offline promise stay as they are.

**Negative / tradeoffs**:
- A hand written converter is a few thousand lines to own; uncommon packages will keep producing report lines until the table grows.
- Expanded macros and frozen theorem numbers mean imported notes lose the student's shorthands and live theorem numbering.
- Numbering on every display equation (when any is referenced) can make equation numbers differ from the old PDF.
- PDF and EPS figures, TikZ drawings, and zip archives need manual work.

**Neutral**:
- The command table becomes a second home for LaTeX names next to `symbolCatalog.json` and `suggestSnippets.json`; a test keeps them consistent.
- The spec depends on spec 0024's pipeline names; small renames there flow into the contract section here.

## Follow-up

- [ ] Ratify or override open questions 1 to 12 above.
- [ ] Align the contract section with spec 0024's final names once both specs are written (shared types, report item fields, asset copy request).
- [ ] Later: "paste LaTeX math as Typst" in the editor, calling `latex::math::translate` (open question 12).
- [ ] Later: redraw kept TikZ blocks when feature 14 (visual geometry and diagrams) lands.
- [ ] Later: accept `.zip` archives if students ask (open question 11).
- [ ] After shipping, `/sync` should add the `latex` module and the "never half translated" rule to `AGENTS.md`.
