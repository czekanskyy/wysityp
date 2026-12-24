# 0024. Rationale: Markdown import

## Context

Feature 15 in `docs/scope/scope.md` (Release 6) asks for Markdown notes to come into a folder as Typst files, "as faithful as the design finds honestly possible", with a plain account of anything that could not come across. Feature 16 (LaTeX import, spec 0025) makes the same promise with extra care for math, and is being designed at the same time.

Five forces shape this design:
- **Typst source is the truth** (spec 0001, AGENTS.md). A converted note must be a plain `.typ` file, not Markdown wrapped in Typst, and it should use the forms the page editor already decorates (`#quote[…]`, `#link`, `#image`, `#figure`, flat `#table`), so an imported note feels like one written in the app.
- **The page never touches disk.** Picking, reading and writing must stay in Rust behind the access rules; the page holds a handle, never a path.
- **Offline first.** The only network use in the stack is the Typst package fetch gate. An import may not add another, and a converted note may not import a package.
- **Honesty over imitation.** Markdown, and Obsidian in particular, has things Typst or this app has no counterpart for (wiki links, note embeds, raw HTML, front matter). The design reports those instead of faking them, because the student keeps studying from the result.
- **Two imports, one pipeline.** Markdown and LaTeX imports share almost everything except the parser. Designing the shared part once, here, keeps the two from drifting.

> ⚠️ Premise note: the scope phrase "keeping headings, lists, links, images and math" assumes links survive. In this app only `https`, `http` and `mailto` links are allowed (`media::allowed_link`), and there are no note to note links, so links between Markdown notes cannot stay links. The spec turns them into text and counts them in the report (OQ9). If you want them kept, that is a note links feature first, then a small change here.

## Options considered

### How to convert

#### Option 1: `pulldown-cmark` in the Rust crate with our own Typst writer (chosen)

Parse with `pulldown-cmark` 0.13 (MIT), walk its event stream with byte offsets, and write Typst through a small writer that knows the editor's forms and the markup escaping rules already shared between Rust and the page (`markupEscapes.json`).

**Pros**:
- Every extension we need is built in: math, wiki links, YAML and TOML front matter blocks, footnotes, tables, task lists, GFM alerts, definition lists, super and subscript, heading attributes.
- The offset iterator gives a source line for every report line at no extra cost.
- Small, pure Rust, no `unsafe` needed in our code, widely used (about 241 million downloads), recently released.
- Output is ours, so it can match `serializeTable`, `#quote[…]` and the image forms exactly, and escaping is checked against the real Typst parser.

**Cons**:
- An event stream is less convenient than a tree for things like tables and footnote definitions; the converter keeps a small block stack.
- We own the Typst writer and its tests.

#### Option 2: `comrak` with its syntax tree

`comrak` 1.4 (BSD 2 clause) parses into an arena tree and supports GFM, front matter, math and wiki links.

**Pros**:
- A full tree makes look ahead (footnotes, table shapes) simpler.
- Very complete GFM coverage.

**Cons**:
- Heavier dependency for the same coverage; tree positions are less direct for report lines than an offset iterator.
- No gain on the part that matters most, which is the Typst writer we write either way.

#### Option 3: Bundle `pandoc` as a sidecar binary

`pandoc` reads Markdown and has a Typst writer.

**Pros**:
- Mature reader, broad syntax coverage, a Typst writer that exists today.

**Cons**:
- GPL 2 or later, against an MIT app shipped as one installer; distributing it changes the licence story.
- About 100 MB, many times the app's size.
- Its Typst output does not use the forms the page editor recognises, gives no record of what changed or was dropped, and knows nothing about `{stem}.assets/`, so the report and the asset rules would need a second pass anyway.
- An external process breaks the "no external binary" line of the stack.

#### Option 4: Keep Markdown and render it at compile time (a `cmarker` style package)

Write a `.typ` file that imports a Markdown rendering package and holds the original Markdown.

**Pros**:
- Near perfect visual fidelity with almost no code.

**Cons**:
- The note stays Markdown, not Typst, which breaks the first invariant; the page editor cannot edit it as Typst.
- Needs a package download on first open, against the offline promise.

### Math

#### Option A: Use spec 0025's translator and compile check (chosen)

Markdown math is LaTeX math. Spec 0025 builds `latex::math::translate` with a command table and checks every translated formula with the bundled engine. Markdown calls it with an empty macro table.

**Pros**:
- One translator, one table, one compile check, one rule for doubtful formulas ("never half translated").
- The math care lives where scope feature 16 asks for it.

**Cons**:
- Markdown math waits for spec 0025 milestone 1; until then formulas are kept as LaTeX (honest, but less useful).

#### Option B: A small Markdown only translator here

Seed a translator from `symbolCatalog.json` and `suggestSnippets.json` and ship it with this spec.

**Pros**:
- No dependency on spec 0025's schedule.

**Cons**:
- Two translators for the same language, sure to drift; spec 0025 would replace it.

#### Option C: The `mitex` parser crates

**Pros**:
- An existing LaTeX math parser in Rust (Apache 2.0).

**Cons**:
- Its output calls helpers from its own Typst package scope, so it is not stand alone Typst; the crates have not been released since mid 2024; it does not say what it changed or dropped.

### Where the report lives

#### Option I: Dialog plus a report note (chosen)

**Pros**: the done criterion asks for a list the student keeps; a note is searchable, opens in the app and survives a restart.
**Cons**: one extra file in the destination folder, which the student deletes when done.

#### Option II: Dialog only

**Pros**: nothing extra on disk.
**Cons**: closes and is gone; a 300 file vault's report cannot be read in a dialog later.

#### Option III: Inline comments at each spot

**Pros**: the note says where it changed.
**Cons**: comments are invisible on the rendered page, and they clutter the source forever. Spec 0025 still uses one `// import:` comment above a kept equation, which this spec keeps for math only, because there the raw block itself is visible.

## Rationale

Option 1 keeps every invariant and gives the most control over the one part no library can do for us: writing Typst the page editor already understands, with escaping that is checked against the real parser and a report line for every loss. The parser choice is close between `pulldown-cmark` and `comrak`; `pulldown-cmark` wins on direct offsets for report lines, a lighter footprint and built in wiki links and front matter blocks. `pandoc` and the compile time package were ruled out by licence, size, the offline promise and "Typst source is the truth", not by quality.

Sharing the math with spec 0025 trades a scheduling dependency for a single source of truth about LaTeX, which is the right trade: a student should get the same answer for `\frac{1}{2}` whether it came from a `.md` or a `.tex` file. The pipeline split (this spec owns everything that touches disk and the report, spec 0025 owns the math) matches what each format needs most and lets milestones 1, 2 and 4 ship without waiting.

The open questions in index.md record the owner level calls made along the way (read scope, collisions, front matter, links, embeds, images, HTML, encodings, quotes). Each was settled toward the same two rules: never lose or overwrite the student's data, and never write something that looks right but means something else.

### Evidence (checked 2026-12-12)

| Candidate | Licence | State | Notes |
|---|---|---|---|
| `pulldown-cmark` 0.13.6 | MIT | Released 2026-10-30, about 241 million downloads | Options for math, wiki links, YAML and `+++` metadata blocks, footnotes, tables, task lists, GFM alerts, definition lists, super and subscript, heading attributes; offset iterator. |
| `comrak` 1.4.0 | BSD 2 clause | Released 2026-12-09 | Arena tree, GFM, front matter, math, wiki links. |
| `markdown` (markdown-rs) 1.0.0 | MIT | Released 2025-04-23 | mdast tree; no wiki links. |
| `mitex` crates 0.2.4 | Apache 2.0 | Last released 2024-06-17 | Output calls `mitex*` helpers from its own Typst scope. |
| `encoding_rs` 0.8.44 | (Apache 2.0 or MIT) and BSD 3 clause | Current | Not chosen: two hand written single byte tables cover the need, shared with spec 0025. |
| `pandoc` | GPL 2 or later | Current | External binary, about 100 MB. |
| `cmarker` (Typst package) | MIT | Current | Renders Markdown at compile time through a wasm plugin; the note stays Markdown. |

`toml` and `unicode-normalization` are already in `src-tauri/Cargo.lock` through Tauri. The lock also carries `serde_yaml` 0.9 (marked deprecated by its author) and `yaml-rust` 0.4 (unmaintained), which is why the spec names `yaml-rust2` for front matter; confirm its version and licence (MIT or Apache 2.0) when adding it.
