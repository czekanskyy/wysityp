# 0025. Rationale: LaTeX import

## Context

> Premise note: the brief for this spec said the app already converts some LaTeX math on paste. It does not. Today the only LaTeX in the app is name matching: typing `\alpha` inside math offers `alpha` (spec 0014, `latexAliases` in `src/lib/suggestSnippets.json`, checked in `src-tauri/src/completions.rs`), and the symbol picker searches by LaTeX name (spec 0013, the `latex` field of `src/lib/symbolCatalog.json`, 123 names). Those tables are the reusable part; there is no converter to extend. This spec therefore builds the converter and keeps paste conversion as a later step that reuses it.

Scope feature 16 (Release 6, "Bringing work in") asks that a student can bring a LaTeX problem set across "and trust its equations, with a short list of anything that changed meaning or was left behind." Feature 15 (Markdown import, spec 0024, written in parallel) carries the same promise and owns the shared pipeline: the dialog, placement, picture copying into `{stem}.assets/`, and the report. LaTeX adds two hard parts on top: math, where LaTeX and Typst differ in ways that silently change meaning, and the document layer (macros, packages, environments, cross references, included files).

The forces that shape the choice:
- **Silent wrongness is the main risk.** Several LaTeX habits compile in Typst with a different meaning. `ab` in LaTeX math is `a` times `b`; in Typst math it is a lookup of a variable named `ab`. `a/b` in LaTeX is a slash; in Typst it is a fraction. A `\label`ed equation numbered per line in `align` is numbered once in Typst. A converter that does not know it is unsure will produce notes a student studies from and gets wrong.
- **The report is part of the product.** "A short list of what changed meaning or was left behind" needs every construct to be classified while converting, not guessed afterwards from a diff.
- **Repository invariants** (`AGENTS.md`, spec 0001): offline first with no network except Typst packages a note imports; the page never touches disk and Rust checks every path; notes are plain Typst; the Rust crate holds the engine. A Windows MIT app with a small install.
- **Students' real files**: Polish problem sets and lecture notes from Overleaf or a local TeX install, often with a page of `\newcommand` shorthands, `amsmath`, `amsthm`, `enumitem` with `(a)` labels, `graphicx`, `hyperref`, sometimes TikZ, sometimes a cp1250 or latin2 file from years ago.

Not deciding means feature 16 cannot start, and spec 0024 has no math translator for Markdown `$...$`.

## Options considered

### Converter

#### Option 1: Own LaTeX module in the Rust crate (chosen)
A hand written lexer and parser for the LaTeX that notes actually use, a macro expander, a JSON command table, a math emitter, a text emitter, and a compile check on the bundled Typst engine.

**Pros**:
- Every construct is classified on purpose (exact, changed, left behind), which is exactly the report the scope asks for.
- The "never half translated" rule is easy to enforce because the emitter knows when it met something it does not know.
- No new dependency, no version clash with the app's Typst 0.15 crates, fully offline, deterministic.
- The table reuses and is checked against the app's existing LaTeX names.

**Cons**:
- A few thousand lines of Rust to write and own; coverage grows only as fast as the table.
- LaTeX parsing has dark corners (category codes, delimited `\def`) that we refuse rather than handle.

#### Option 2: Adopt the `tylax` crate
`tylax` (Apache 2.0, Rust, 0.3.8 from 2026-09-14) converts LaTeX to Typst in both directions, including math, macros, tables, lists, bibliographies, and experimental TikZ to CeTZ, built on the MiTeX parser.

**Pros**:
- Broad coverage on day one, including `\newcommand` and tables.
- Permissive licence compatible with MIT.

**Cons**:
- Returns a string: no structured record of what it approximated or dropped, so the report would need a second analysis of the input.
- Depends on `typst-syntax` 0.14 while the app is on 0.15, so two Typst syntax crates in one build, and its output targets may lag the bundled engine (renamed symbols).
- Young project, maintainers note uncovered edge cases; its failure behaviour on unknown commands decides whether a wrong equation appears, and we cannot shape it.
- TikZ to CeTZ output would need the CeTZ package, which is a network fetch the first time.

#### Option 3: MiTeX parser crates with our own emitter
Use `mitex-parser` (Apache 2.0, a `rowan` based LaTeX parser with error recovery, also behind the `@preview/mitex` Typst package) for parsing, and write only the emitter and report ourselves.

**Pros**:
- A tested parser with error recovery and command specifications.
- We still own classification and the report.

**Cons**:
- Its command specification model becomes our model; adding a construct means working inside another project's spec format.
- Adds `rowan` and the MiTeX crates for a parser whose hard part (math) we still write ourselves.
- Saves the easier half of the work.

#### Option 4: Pandoc as a bundled external program
Ship the `pandoc` binary, run its LaTeX reader and Typst writer.

**Pros**:
- The most mature general document converter, with a real LaTeX reader and macro support.

**Cons**:
- An external binary of well over 100 MB in a small MIT app, under the GPL (version 2 or later, from memory, not verified here), which brings source offer duties to a public release.
- Math goes through `texmath` with no per construct report; unknown commands can pass through or vanish without a trace.
- A second process to spawn, sandbox, and keep updated on Windows.

#### Option 5: Keep LaTeX math as LaTeX through the `mitex` Typst package
Write `#mitex(...)` calls so Typst renders LaTeX math directly.

**Pros**:
- Near perfect fidelity for math with little work.

**Cons**:
- Needs `@preview/mitex` from the network the first time, against the offline promise.
- The student's notes stay LaTeX inside Typst, so the math is not editable as Typst and the symbol picker, suggestions, and page view math do not help.

### Doubtful equations

- **Kept whole as LaTeX (chosen).** Honest and visible; the student fixes a few equations by hand with the attempt in a comment beside them.
- **Best effort Typst with the error showing.** Keeps more text as Typst, but a translation that compiles yet means something else would look trustworthy. Rejected for the trust promise.
- **Per command placeholders inside an otherwise translated equation.** Hides the gap inside a rendered formula. Rejected.

### Macros

- **Expand at import (chosen).** Faithful to LaTeX's text substitution and keeps equations standard Typst.
- **Translate to `#let`.** Keeps shorthands, but a macro used in both text and math, or named with one letter, has no clean Typst equivalent.

### Theorems

- **App callout block with frozen numbers (chosen).** Matches the `theorem` snippet students already insert in WYSITyp; no show rules in the note.
- **`figure` of a custom kind with a show rule.** Live numbers and `@` references, at the cost of machinery at the top of every imported note that no other note has.
- **A theorem package such as `ctheorems`.** Needs a network fetch. Rejected.

## Rationale

Option 1 is the only one that makes the scope's two promises checkable: trust in equations, and a short honest list. Because the emitter itself decides exact, changed, or left behind for each construct, the report is a by product rather than a guess, and the "never half translated" rule falls out naturally (any unknown construct flips the whole equation to kept LaTeX). The compile check on the bundled engine closes the remaining gap: a translation that the table thinks is right but Typst rejects never reaches the note as broken math.

The other options each fail a specific force. `tylax` and pandoc cannot say what they approximated, which is the heart of the report; pandoc also breaks the small, MIT, single crate shape of the app; the `mitex` package breaks the offline promise and leaves math uneditable as Typst. MiTeX's parser is good, but it saves only the easier half, and its specification model would leak into ours. The cost of Option 1 is real (a few thousand lines), but the scope is bounded by what lecture notes and problem sets use, the table grows by data rather than code, and the golden tests plus the compile test on every table target keep it honest as the Typst engine moves.

The document level choices follow the same line. Expanding macros, inlining included files, and freezing theorem numbers all trade some editability for fidelity to what the student's PDF said, and each trade is listed once in the report. Numbering only when referenced avoids cluttering every equation with wrappers, and Typst cannot reference an unnumbered equation anyway. Reading only the picked file's own folder keeps the access rule of spec 0001 (the student picked it, Rust checks every path) without asking for a second folder pick.

## Landscape scan (December 2026)

| Tool | What it does | Language | Licence | Fit |
|---|---|---|---|---|
| `tylax` 0.3.8 (2026-09-14) | LaTeX to Typst and back: math, macros, tables, lists, bibliographies, experimental TikZ to CeTZ | Rust crate, CLI, WebAssembly | Apache 2.0 | Runner up; no change record, `typst-syntax` 0.14 |
| MiTeX (`@preview/mitex` 0.2.8, `mitex` crates) | LaTeX math and basic text into Typst content, `\newcommand` support, aligned, matrix, cases | Rust and WebAssembly | Apache 2.0 | Parser candidate (Option 3); package form needs network |
| `tex2typst` | LaTeX math to Typst math and back | JavaScript | Apache 2.0 since 0.3.15 (GPL 3 before) | Symbol map may seed our table with a notice; page side JavaScript would break "Rust holds the engine" |
| `tex2typst-rs` | Rust port of `tex2typst` | Rust | not verified | Not evaluated further |
| pandoc | General converter with LaTeX reader and Typst writer | Haskell binary | GPL (version not verified here) | Rejected (Option 4) |

## References

**Project sources**:
- `AGENTS.md` invariants (offline, Rust checks every path, plain Typst notes)
- Spec 0001 (stack, file access, offline), spec 0008 (tiny page math compile, engine gate), spec 0013 (symbol catalog and LaTeX names), spec 0014 (LaTeX completion aliases), spec 0016 (`#figure(image(...))`, allowed picture types, `allowed_link`), spec 0024 (shared import pipeline)
- `src/lib/symbolCatalog.json`, `src/lib/suggestSnippets.json` (`latexAliases`, `theorem` snippet), `src/lib/markupEscapes.json`, `src-tauri/src/math_render.rs`, `src-tauri/src/files.rs` (`resolve_inside_root`, `create_new_note`), `src-tauri/src/access.rs`

**Practices & standards**:
- Fail visibly rather than silently for lossy conversion
- Golden tests with an oracle (the bundled Typst compiler) for translation tables
- Expansion limits against macro bombs

**Links** (checked during this design):
- MiTeX: https://github.com/mitex-rs/mitex
- tex2typst: https://github.com/qwinsi/tex2typst
- tylax on docs.rs: https://docs.rs/crate/tylax/latest
- tylax README: https://raw.githubusercontent.com/scipenai/tylax/v0.3.7/README.md
- Pandoc manual: https://pandoc.org/MANUAL.html
