# 0023. Visual geometry and diagrams

**Date**: 2026-12-12
**Status**: Proposed

## Summary

This spec builds scope feature 14: a student draws a labelled triangle, a coordinate grid, or a function plot in a figure editor, and the app writes ordinary Typst drawing code for it. The code uses CeTZ (a TikZ style drawing package for Typst) and CeTZ Plot (its plotting add on), and both ship inside the app, so every figure renders and exports with no network and no download. On the page each figure shows as the real Typst rendering, a button opens it again in the editor, and the app reads the figure back from its own source, so nothing about a figure is ever stored outside the `.typ` file. The build lands in four Skateboard milestones: offline packages first, then a triangle you can draw and edit again, then function plots, then the rest of the shapes and polish.

## Open questions for the owner

The owner was asleep and delegated these calls. Each one is made and built into the spec below, so `/develop` can start from it, but please ratify or override each in the morning. A change to Q1, Q2, Q3 or Q4 reshapes the build plan; the rest are local.

| # | Question | What this spec chose | Main alternative | Why this choice |
|---|---|---|---|---|
| Q1 | Which drawing code does the app write? | CeTZ `0.5.2` for drawings and CeTZ Plot `0.1.4` for function plots. | Plain Typst primitives only (`line`, `polygon`, `circle`, `curve`, `place`), no package at all. | CeTZ gives named points, angle marks, anchored labels and a plot module with school style axes, so the code a student reads stays short (`let A = (0, 0)`, `line(A, B, C, close: true)`). Primitives would need hand written trigonometry and sampling code in every note. CeTZ Plot `0.1.4` imports CeTZ `0.5.2` itself, so the note pins `0.5.2` (not the newest `0.5.3`) to load one CeTZ copy. |
| Q2 | How does a figure work offline? | Both packages, plus anything they import, are vendored unchanged into `src-tauri/packages/`, embedded in the app binary, and served by the Typst world for exactly those versions before the disk cache and before any download. | Copy the bundled files into the Typst cache folder (`%LOCALAPPDATA%\typst\packages`) at startup, or let the first figure download them through the `packages_online` gate. | Embedded files cannot be cleared by Settings › Packages, cannot be half downloaded, and never touch the network, so the offline first invariant holds without changing the gate. The cache folder belongs to Typst and is clearable; downloading fails the first figure of a student who works offline. |
| Q3 | Licence of the bundled packages | Ship CeTZ and CeTZ Plot unmodified under their own `LGPL-3.0-or-later` licence, with their licence files, a section in `THIRD-PARTY-NOTICES.md` (as `spellbook` under MPL 2.0 already has), and a credit line in Settings › About. The app stays MIT. | Pick an MIT only stack (Typst primitives, or Lilaq for plots) to avoid any copyleft file in the bundle. | The LGPL allows shipping the library inside a differently licensed app when its licence travels with it and the user can swap in a changed copy. WYSITyp is public MIT source, so anyone can rebuild it with changed package files. This is a plain reading, not legal advice; please confirm you are comfortable before the public release (feature 17). |
| Q4 | Where does the student adjust a figure? | In a figure editor dialog (the prototype's shapes dialog grown into an editor) with a canvas, tools, drag to move points, and a property panel. On the page the figure is the Typst rendering with an "Edit figure" button. | Handles drawn directly on the rendered page, dragging points in place. | The page is a CodeMirror document where widget focus is already delicate (spec 0016 table grid). A dialog gives room for tools, a grid, undo, and one undo step on save. Dragging with live constraints stays deferred as "living geometry". |
| Q5 | What does one click on a rendered figure do? | One click reveals the source, as for every other rendered part (spec 0002). Double click, the widget's "Edit figure" button, or `Ctrl+Shift+G` with the caret inside opens the editor. | One click opens the editor. | It keeps the one rule the page already teaches: a click shows the source. A stray click never opens a modal mid lecture. |
| Q6 | Where does the `import` line go? | Inside each figure's own code block (`import "@preview/cetz:0.5.2": canvas, draw`), so a figure is one self contained block. | One `#import` line at the top of the note, added once. | A self contained block survives copy, paste, move and delete without leaving a dangling or missing import, and the app never edits text outside the figure it owns. The cost is one repeated line per figure. |
| Q7 | Wrapper | Every figure is `#figure(…)`, with an optional caption and an optional label such as `<fig:trojkat>`. | A bare canvas when there is no caption. | One shape is easier to recognise, centres the drawing, and makes every figure referable by feature 13's reference suggestions. |
| Q8 | How does a student type a function? | School style input (`x^2 - 2x + 1`, `sin(x)`, `sqrt(x)`, `e^(-x)`, `0,5x`, comma or point as decimal mark), translated to Typst `calc` code and read back from it. | The student types a Typst code expression (`calc.pow(x, 2) - 2 * x + 1`). | Students know the math form already, and it is close to Typst math, so the legend label comes from the same text. The app owns a small parser in both directions. |
| Q9 | A figure edited by hand in source view | Statements the editor does not know are kept word for word, in place, and the rest of the figure stays editable. A figure that does not parse at all still renders on the page, read only, with its source one click away. | Any hand edit turns the figure into plain source with no editor. | It keeps "editable as plain Typst forever" true in both directions: the student may add a CeTZ line by hand and still use the editor afterwards. |
| Q10 | Shape set for this feature | Points, segments, arrows (vectors), triangles and polygons, rectangles, circles, ellipses, arcs, angle marks, right angle marks, side labels, free text, grids, axes, and function plots with marked points. | The prototype's full list, which also has a regular polygon. | A regular polygon loses its regularity the moment one vertex is dragged without constraints, so it waits with living geometry. Node and arrow diagrams (fletcher), 3D, intersections and constructions also wait. |
| Q11 | Package versions over time | Bundled versions are append only: a version the app ever wrote into a note stays bundled forever. New figures use the newest bundled pair; saving an older figure from the editor moves it to that pair. | Bundle only the newest pair and let old imports download. | A note written last year must still render offline next year. Each extra version costs roughly a megabyte of binary. |
| Q12 | Dark page colours | On screen, pure black in a figure (`#000000`, the default ink) is drawn in the page text colour, so a figure stays visible on `graphite` and `oled` pages. PDF export stays black on white. | Write the page colour into the figure code. | Spec 0001 keeps page colour out of notes and out of PDFs; the swap touches only the on screen picture, as math already does. |
| Q13 | Names and keys | Action `insert-figure`, label "Rysunek lub wykres…" / "Figure or plot…", default `Ctrl+Shift+G` (the prototype's shape key), toolbar button `shape` (now live), dialog title "Rysunek" / "Figure". | Keep the prototype label "Kształt geometryczny…" / "Geometric shape…". | The dialog now makes whole figures and plots, not one shape. |

## Requirements

**User stories**:
- As a student in a geometry or physics lecture, I want to place points on a grid, join them into a triangle, label its vertices, sides and angles, and get a correct figure in my note without writing drawing code.
- As a student in a calculus lecture, I want to type `x^2 - 2x` or `sin(x)`, set the domain, and get a plotted function with school style axes.
- As a student revising, I want to reopen a note, open a figure again in the editor, move a point or change a label, and see the page update.
- As a student who knows Typst, I want every figure to be ordinary, readable CeTZ code in source view that I can change by hand and that compiles anywhere Typst runs.

**Acceptance criteria** (each is checked in the native window, `bun run tauri dev`, at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes, unless it names a unit test):

*Offline packages*
- **AC-1**: The app ships the exact files of `@preview/cetz:0.5.2`, `@preview/cetz-plot:0.1.4`, and every package they import (their full import closure), unmodified, under `src-tauri/packages/preview/<name>/<version>/`, embedded in the binary. With `packages_online` off and an empty Typst cache folder, a note importing either package renders on the page, in the preview, and in a PDF export, with zero network requests. A unit test compiles every canonical statement of this spec against the embedded files with a downloader that fails the test if called.
- **AC-2**: Embedded files are served only for an exact namespace, name and version match. Any other package version takes the existing path (cache, then the `packages_online` gate). `src-tauri/packages/manifest.json` lists each bundled package with its version, source URL, licence, and a SHA 256 of every file; a unit test recomputes the hashes and fails on any drift or any missing closure member.
- **AC-3**: Settings › Packages lists the bundled packages with a "Wbudowany" / "Built in" badge and no size count; "Clear cache" never removes them, and after a clear, figures still render offline. Settings › About credits CeTZ and CeTZ Plot with their licence (`LGPL-3.0-or-later`), and `THIRD-PARTY-NOTICES.md` gains a section for each, in the shape of its `spellbook` entry, with the licence files shipped beside the vendored packages.

*Insert a drawing*
- **AC-4**: The toolbar `shape` button (no longer drawn as disabled), its `⋯` overflow entry, the palette action `insert-figure`, and `Ctrl+Shift+G` (or its rebound key) open `FigureDialog` in `source`, `split`, and `page` views. On the start page, the welcome page, with no editor, or while another modal is open, the action does nothing. With the caret inside an editable figure, the same action opens that figure for editing instead.
- **AC-5**: `FigureDialog` has a kind switch ("Rysunek" / "Drawing", "Wykres" / "Plot", locked once the figure has content), a tool library grouped as in the prototype (`nav.lib`), a canvas with a grid in figure units, a property panel, an element list, a live Typst preview, a code box, and Cancel plus "Wstaw rysunek" / "Insert figure" (or "Zapisz rysunek" / "Save figure" when editing).
- **AC-6**: On the canvas the student can place points (snapped to the grid step, `0.5` units by default; holding `Alt` places freely at `0.01` precision), and build a segment, an arrow, a triangle, or a polygon of 3 to 12 points by clicking points, reusing an existing point when the click lands within 8 px of it. Points get the next free name `A`, `B`, `C`, … automatically.
- **AC-7**: With the select tool, dragging a point moves it and every element that uses it; arrow keys move the selected point by one grid step (`Shift` for ten). `Delete` removes the selected element; a point still used by an element cannot be deleted, and the panel says which elements use it. The dialog keeps its own undo and redo (`Ctrl+Z`, `Ctrl+Y`) for every change.
- **AC-8**: Everything the canvas can do is also reachable by keyboard: the element list selects any element, and the property panel edits a point's name, label, label position (8 directions), dot on or off, `x` and `y`; an element's stroke colour (ink, blue, red, green, purple), thickness (thin, normal, thick), line style (solid, dashed, dotted), and fill (none and four tints, closed shapes only); and the figure's caption, reference label, unit length (`0.5`, `1`, `1.5`, `2` cm), grid on or off and its step, and axes on or off.
- **AC-9**: Validation runs in the dialog: point names are unique Typst identifiers matching `^[A-Za-z][A-Za-z0-9]{0,7}$` and not one of the reserved names (the CeTZ `draw` exports and Typst keywords); coordinates lie in `−100..100`; labels contain no `$`, `#`, `"`, or line break and have balanced brackets; a reference label matches `^[a-z][a-z0-9:_.]{0,39}$`. A failing field shows an inline `[role="alert"]` and Insert is disabled. Insert is also disabled while the Typst preview of the exact current code reports an error; a preview still pending does not block Insert.
- **AC-10**: Insert writes the canonical code of *Figure code shape* on its own lines at the caret in one undo step (`isolateHistory.of("full")`), keeps the note's line endings (CRLF stays CRLF), and returns focus to the editor. Save in edit mode replaces exactly the original figure span in one undo step; if the text of that span changed while the dialog was open, nothing is written and the dialog shows an inline alert.

*The figure on the page*
- **AC-11**: In `page` view, every figure span renders as a `FigureWidget` (block widget replacing its lines, like spec 0016's table grid) showing the Typst rendering of the figure body at its physical size (`pt × 96 / 72 × var(--pz, 1)`), its caption below as text, and a small bar on hover or focus with "Edytuj rysunek" / "Edit figure" (only when the figure parses) and "Źródło" / "Source". One click on the picture reveals the source in place; double click opens the editor; moving the caret out restores the picture.
- **AC-12**: While a figure renders the widget keeps the last good size (or a 6 by 4 cm box the first time) and shows "Rysowanie…" / "Drawing…". A figure whose render fails, or whose span overlaps a Typst error diagnostic, shows as source with the error, like a broken formula. Rendering never runs on the keystroke path: it is debounced (300 ms), batched, cached by source, preamble and ink, and never re-sent for an unchanged figure.
- **AC-13**: On `graphite` and `oled` pages (and on any page colour), pure black in the figure picture is drawn in the page text colour, in the page widget and in the dialog preview. The PDF export and the code are unchanged by this.
- **AC-14**: A line aligned `#cetz.canvas(…)` block, or a `#figure(…)` whose body holds a `canvas(` call, that the parser cannot read still renders on the page as a read only `FigureWidget` with "Source" only, so hand written CeTZ figures also show as pictures.

*Read back and edit again*
- **AC-15**: `parseFigure(serializeFigure(model))` returns an equal model, and `serializeFigure(parseFigure(text))` returns `text` unchanged for any text the serializer wrote (unit tests, including a property test over random models). After closing and reopening the app, opening a figure in the editor shows the same points, elements, styles, caption and label.
- **AC-16**: The parser accepts whitespace, indentation, trailing commas, any order of named arguments, and integer or float literals. A statement inside the canvas body that it does not recognise is kept as a raw statement: shown in the element list as "Własny kod" / "Custom code" (read only, with its first line), written back word for word in its original place, and never reformatted. A figure stays editable as long as its outer shape (wrapper, import, canvas, `import draw: *`) is canonical and every statement is balanced.

*Function plots*
- **AC-17**: In "Wykres" / "Plot" kind the student adds up to 6 functions. Each has a school style expression, a domain `from < to` in `−1000..1000`, a colour, a line style, and an optional legend label that defaults to the expression as Typst math. The plot has a size (`4..16` by `3..12` cm), an axis style ("Szkolny" / "School", the default, or "Ramka" / "Box"), tick steps for `x` and `y`, optional fixed axis ranges, a grid switch, axis labels (default `$x$`, `$y$`), and up to 20 marked points with optional labels.
- **AC-18**: The expression grammar accepts numbers (point or comma as decimal mark), `x`, `pi` or `π`, `e`, `+ - * /`, `^`, implicit multiplication (`2x`, `3sin(x)`, `x(x - 1)`), parentheses, `|…|` for absolute value, and the one argument functions `sin cos tan cot arcsin arccos arctan sqrt ln log exp abs`. It translates to Typst `calc` code and back (unit tests for every function and for round trip stability). Input outside the grammar shows an inline alert naming the first bad position.
- **AC-19**: Before Insert the dialog evaluates each function at exactly the sample points CeTZ Plot will use (`samples` evenly spaced points including both ends, default 100) and blocks Insert with an inline alert naming the first `x` where the value is undefined or infinite (for example `sqrt(x)` on `−1..2`), so the note never gains a figure that fails to compile.

*Shell, themes, copy, security*
- **AC-20**: `FigureDialog` registers at `layers.ts` rank `"dialog"`, owns the keyboard while open, does not stack with other dialogs, closes on `Esc` (asking first when the figure has unsaved changes) and returns focus to the editor. It fits `1440 × 900` and `760 × 900` with `data-ui-size="l"`, works in fixed and float styles and every theme, and honours `prefers-reduced-motion: reduce`.
- **AC-21**: Every new string exists in `messages/pl.json` and `messages/en.json` with matching placeholders (checked by `shellMessages.test.ts`). Captions, labels, codes, errors and element names render only as text nodes, never `{@html}` or `innerHTML`; figure SVG is sanitised in Rust and shown as an `<img>` blob URL; function expressions are evaluated by the app's own evaluator, never `eval` or `new Function`. The page sends no disk root.

## Decision

**Chosen option**: Option 1: CeTZ and CeTZ Plot, embedded in the app and served offline, written and read back by a figure model in the page, edited in `FigureDialog`, and shown on the page as a Typst rendered `FigureWidget`.

The note holds ordinary CeTZ code that the app both writes and parses; no figure data lives anywhere but the `.typ` file.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.agents/skills/tauri-v2/`) · `typst` (`lucifer1004/claude-skill-typst`, `.agents/skills/typst/`)

### Decisions made here (implementation level, no owner call needed)

| # | Decision | Choice | Runner up |
|---|---|---|---|
| D1 | Embedding | The `include_dir` crate embeds `src-tauri/packages/`; one `bundled_packages.rs` module answers `file(spec, path)`. | A `build.rs` that writes an `include_bytes!` table. More code for the same result. |
| D2 | Where the lookup sits | `BufferLoader::load` checks the embedded set for a package `FileId` before `SystemFiles`, so the note render, the PDF export, the math batch and the figure batch all see the same files. | A wrapper around `SystemPackages`. The loader already intercepts ids, so this adds no new seam. |
| D3 | Parser language | Pure TypeScript in `src/lib/figures.ts` and `src/lib/figureExpr.ts`, synchronous, like `tables.ts`, so span recognition and widget building need no IPC. | A Rust parser on `typst-syntax`. More exact, but async on every widget build. |
| D4 | Dialog canvas drawing | The dialog draws the model itself in SVG (fast enough for dragging) and shows the true Typst rendering beside it in the preview pane. | Only the Typst rendering with handles laid over it. Mapping CeTZ bounds to pixels is fragile because labels change the canvas size. |
| D5 | Figure batch command | A new `figure_render.rs` with `render_figures`, reusing `compile_tiny`, `filter_preamble`, and `sanitize_svg` from the math path; math stays untouched. | Widening `render_math`. It would mix two caches and two size rules. |
| D6 | Point coordinates in code | Points are Typst variables (`let A = (1, 2)`) in the canvas body, so moving a point changes one line and a student can edit coordinates by hand. | Literal coordinates repeated in every call. |
| D7 | Number format in code | Up to 2 decimals, trailing zeros dropped, `-0` written as `0`, point as decimal mark. | Fixed 2 decimals. Noisier. |

## Rationale

Reasoning, options considered, and the package landscape check: see [rationale.md](rationale.md).

## Feature design

### Figure code shape

The serializer writes exactly this shape. Everything inside it is ordinary CeTZ. A figure is one block from the `#figure(` line to its closing `)` line, plus an optional label on that line.

A drawing:

```typst
#figure(
  {
    import "@preview/cetz:0.5.2": canvas, draw, angle
    canvas(length: 1cm, {
      import draw: *
      grid((-1, -1), (5, 4), step: 1, stroke: 0.4pt + luma(80%))
      let A = (0, 0)
      let B = (4, 0)
      let C = (1, 3)
      line(A, B, C, close: true, stroke: 1pt + black, fill: blue.lighten(80%))
      angle.angle(A, B, C, label: $alpha$, radius: 0.6)
      content((A, 50%, B), $c$, anchor: "north", padding: 0.15)
      circle(A, radius: 0.06, fill: black, stroke: none)
      content(A, $A$, anchor: "north-east", padding: 0.15)
    })
  },
  caption: [Trójkąt ABC],
) <fig:trojkat>
```

A plot:

```typst
#figure(
  {
    import "@preview/cetz:0.5.2": canvas, draw
    import "@preview/cetz-plot:0.1.4": plot
    canvas(length: 1cm, {
      plot.plot(
        size: (8, 5),
        axis-style: "school-book",
        x-tick-step: 1,
        y-tick-step: 1,
        x-label: $x$,
        y-label: $y$,
        {
          plot.add(domain: (-1, 3), samples: 100, x => calc.pow(x, 2) - 2 * x, style: (stroke: 1pt + blue), label: $x^2 - 2x$)
          plot.add(((1, -1),), mark: "o", style: (stroke: none))
          plot.annotate({ draw.content((1, -1), $P$, anchor: "north-west", padding: 0.1) })
        },
      )
    })
  },
  caption: [Wykres funkcji $f$],
)
```

Statement order inside a drawing body is fixed: grid, axes, points (`let`), closed shapes, open lines and arcs, angle marks, side labels, free text, point dots, point labels. Raw statements keep their own place relative to the statement before them. The exact argument names of CeTZ `0.5.2` and CeTZ Plot `0.1.4` (`angle.angle`, `angle.right-angle`, `plot.add`, `axis-style`, `samples`, `plot.annotate`) are pinned by the milestone 1 probe test; if the probe shows a different spelling, the probe's spelling wins and this section is updated in the same pull request.

| Element | Canonical statement |
|---|---|
| Point | `let A = (x, y)`; dot `circle(A, radius: 0.06, fill: black, stroke: none)`; label `content(A, $A'$, anchor: "<dir>", padding: 0.15)` |
| Segment, arrow | `line(A, B, <style>)`, arrow adds `mark: (end: ">")` or `mark: (start: ">", end: ">")` |
| Triangle, polygon | `line(A, B, C, …, close: true, <style>, fill: <fill>)` |
| Rectangle | `rect(A, B, <style>, fill: <fill>)` |
| Circle, ellipse | `circle(O, radius: r, …)`, `circle(O, radius: (rx, ry), …)` |
| Arc | `arc(O, start: <deg>deg, stop: <deg>deg, radius: r, anchor: "origin", <style>)` |
| Angle mark | `angle.angle(V, A, B, label: $alpha$, radius: 0.6)`; right angle `angle.right-angle(V, A, B)` |
| Side label | `content((A, 50%, B), $a$, anchor: "<dir>", padding: 0.15)` |
| Free text | `content((x, y), [text], anchor: "<dir>")` |
| Grid | `grid((x0, y0), (x1, y1), step: <s>, stroke: 0.4pt + luma(80%))` |
| Axes | `line((x0, 0), (x1, 0), mark: (end: ">"))`, `line((0, y0), (0, y1), mark: (end: ">"))`, `content((x1, 0), $x$, anchor: "north-east", padding: 0.1)`, `content((0, y1), $y$, anchor: "north-east", padding: 0.1)` |

`<style>` is `stroke: <t> + <c>` for solid lines and `stroke: (paint: <c>, thickness: <t>, dash: "dashed")` otherwise, with `<c>` in `black`, `blue`, `red`, `green`, `purple` and `<t>` in `0.5pt`, `1pt`, `2pt`. `<fill>` is `none`, `blue.lighten(80%)`, `red.lighten(80%)`, `green.lighten(80%)`, or `yellow.lighten(70%)`. A colour or argument outside these sets makes that statement raw (kept, not editable).

### Components and what changes

| File | Change |
|---|---|
| `src-tauri/packages/` (new) | Vendored, unmodified package files per AC-1, each with its `LICENSE`, plus `manifest.json` (name, version, source URL, licence, SHA 256 per file). Not formatted or linted by any tool. |
| `src-tauri/src/bundled_packages.rs` (new) | `include_dir!` over `src-tauri/packages/`; `lookup(spec, path) -> Option<&'static [u8]>`; `list() -> Vec<BundledPackage>`; tests for exact version matching, the hash check, and the import closure. |
| `src-tauri/src/typst_engine.rs` | `BufferLoader::load` serves a package file from `bundled_packages` before `SystemFiles`. Offline probe test (AC-1) compiles every canonical statement with a downloader that panics. |
| `src-tauri/src/packages.rs`, `src-tauri/src/commands.rs` | `PackageInfo` gains `bundled: bool`; `list` merges bundled entries (size `0`, not shown); `clear` stays cache only. The test `the_gate_is_the_only_way_to_a_downloader` still holds. |
| `src-tauri/src/figure_render.rs` (new), `src-tauri/src/lib.rs` | `render_figures` command (see API surface), registered in `specta_builder()`, regenerating `src/bindings.ts`. |
| `src/lib/figures.ts` (new, pure) | `FigureModel` types, `serializeFigure`, `parseFigure`, `matchFigureEnd`, `nextPointName`, `validateFigure`, number formatting, statement splitter (bracket and string aware). Tests in `figures.test.ts`. |
| `src/lib/figureExpr.ts` (new, pure) | Expression tokenizer and parser to an AST, `toTypstCode`, `fromTypstCode`, `toTypstMath`, `toSchoolText`, `evaluate(ast, x)`, `firstUndefinedSample(ast, domain, samples)`. Tests in `figureExpr.test.ts`. |
| `src/lib/figureCanvas.ts` (new, pure) | Model to SVG drawing for the dialog canvas, hit testing (8 px), snapping, view fit. Tests in `figureCanvas.test.ts`. |
| `src/lib/spans.ts` | `SpanKind` gains `"figure"`. `tryFigure` (after `tryFigureImage`) recognises line aligned `#figure(` blocks whose body holds `canvas(` and line aligned `#cetz.canvas(` blocks via `matchFigureEnd`, marks them `block: true`, and `dirtyWindow` / `integrateSpans` widen across them. `planDecorations` emits the figure decoration when the caret is outside the span and no error diagnostic overlaps it. |
| `src/lib/editor.ts` | `FigureWidget` (`WidgetType`, block, replaces `[lineStart(from), lineEnd(to)]`, `ignoreEvent` for its bar, `eq` on source plus paint key). `EditorHandle` gains `figureAt(pos)`, `insertFigureMarkup(markup)`, `replaceFigure(from, to, expected, markup): boolean`. Figure paints use a shared cache owned by the session, like math. |
| `src/lib/editorServices.ts`, `src/lib/api.ts` | `renderFigures(notePath, preamble, figures)` service and wrapper. |
| `src/lib/actions.ts`, `src/lib/shell/EditorToolbar.svelte` | Action `insert-figure` (group `format`, icon `shape`, key `Ctrl+Shift+G`); remove `"shape"` from `SOON_TOOLS`; route the button and the `⋯` entry to the action. |
| `src/lib/state/session.svelte.ts`, `src/App.svelte` | `figureDialogOpen`, `figureContext` (`{ mode: "insert" \| "edit"; from; to; original; model }`), `openFigureDialog()`, `closeFigureDialog()`, `applyFigure(markup)`; include it in `canOpenInsertDialog`; mount `FigureDialog`. |
| `src/lib/shell/FigureDialog.svelte` (new) | The editor of AC-5 to AC-10 and AC-17 to AC-20, on `Dialog.svelte` with `cls="fig"`, following the prototype's `.shapes-body` layout (`nav.lib`, `.stage`, `.props`, `.codebox`). Tests in `FigureDialog.test.ts`. |
| `src/lib/ui/SettingsPackages.svelte`, `src/lib/ui/SettingsAbout.svelte` | Built in badge (AC-3) and the credits line. |
| `THIRD-PARTY-NOTICES.md` | One section each for CeTZ and CeTZ Plot (and any closure member), with version, licence, upstream source, and the unmodified use notice. |
| `src/styles/shell.css`, `src/styles/editor.css` | `dialog.dlg.fig` and its parts (ported from the prototype's "shapes" CSS section), `.cm-fig-wrap`, `.cm-fig-bar`, `.cm-fig-pending`, no motion on page figures. |
| `messages/pl.json`, `messages/en.json`, `src/lib/shellMessages.test.ts` | Every string of AC-21 plus a spec 0023 parity block. |

### Data model sketch

Nothing is persisted outside the note. No settings key, no `metadata.json` entry, no file in the app config folder. The model below lives in memory and is derived from the source every time.

| Type | Fields | Rules |
|---|---|---|
| `FigureModel` | `kind: "drawing" \| "plot"`, `caption: string \| null`, `label: string \| null`, `unitCm: 0.5 \| 1 \| 1.5 \| 2`, `drawing: Drawing \| null`, `plot: Plot \| null`, `packages: { cetz: string; cetzPlot: string \| null }` | exactly one of `drawing` and `plot` is set; `packages` holds the versions read from the source and is replaced by the newest bundled pair on save |
| `Drawing` | `points: FigPoint[]`, `elements: FigElement[]`, `grid: FigGrid \| null`, `axes: FigAxes \| null`, `raw: RawStatement[]` | at most 40 points, 60 elements |
| `FigPoint` | `name`, `x`, `y`, `label: string \| null`, `labelDir: Dir8`, `dot: boolean` | name unique; `x`, `y` in `−100..100` |
| `FigElement` | `id` (memory only), `type: "segment" \| "arrow" \| "arrow2" \| "polygon" \| "rect" \| "circle" \| "ellipse" \| "arc" \| "angle" \| "right" \| "side" \| "text"`, `points: string[]` (point names), plus per type `radius`, `rx`, `ry`, `start`, `stop`, `label`, `at`, `text`, `dir`, and `style: { color, thickness, dash, fill }` | every name in `points` exists; polygon has 3 to 12 points |
| `FigGrid`, `FigAxes` | `from`, `to`, `step: 0.5 \| 1 \| 2`; `x0, x1, y0, y1`, `xLabel`, `yLabel` | `from < to` on both axes |
| `Plot` | `size: [w, h]`, `axisStyle: "school-book" \| "scientific"`, `xTick`, `yTick`, `xRange`, `yRange` (optional), `grid: boolean`, `xLabel`, `yLabel`, `functions: PlotFn[]`, `marks: PlotMark[]`, `raw: RawStatement[]` | up to 6 functions, 20 marks |
| `PlotFn` | `expr` (school text), `ast`, `domain: [a, b]`, `samples` (default 100, `10..500`), `style`, `legend: string \| null` | `a < b`; no undefined sample (AC-19) |
| `RawStatement` | `text`, `afterIndex` | kept byte for byte |

**State transitions** (`FigureDialog`): closed → open insert (`insert-figure` with caret outside a figure) or open edit (`insert-figure` inside an editable figure, double click, or "Edit figure"). Open → dirty on any change. Open or dirty → closed on Insert or Save (one write) or Cancel and `Esc` (dirty asks first through `ConfirmDialog`). The kind switch moves between drawing and plot only while the model is empty.

### API surface

| Command | Inputs | Outputs | Gate | Key errors |
|---|---|---|---|---|
| `render_figures` (new) | `path: String`, `preamble: String`, `figures: Vec<FigureRequest { id, source, ink }>` | `Vec<FigureSvg { id, svg, width_px, height_px, error }>` | `AccessGate::resolve(&path)` like `render_math`; empty path uses the temp folder | more than 16 figures (the rest get an error), `source` over 40 000 characters, `ink` not `#rrggbb`, compile error (message in `error`), panic (caught, message in `error`) |
| `list_packages` (changed) | none | `Vec<PackageInfo>` with `bundled` | none | as today |

`render_figures` builds each document as `#set page(width: auto, height: auto, margin: 0pt, fill: none)`, the note preamble through `filter_preamble`, then `#` plus the figure body (the first argument of `#figure(`, or the whole `#cetz.canvas(…)` call). It retries without the preamble when the first compile fails, like math. After `sanitize_svg` it replaces exactly the values `#000000` of `fill` and `stroke` attributes with `ink`. Work runs on `spawn_blocking` and calls `comemo::evict(30)` after a batch.

**Key TypeScript surface**: `parseFigure(text): FigureModel | null`, `serializeFigure(model, eol): string`, `figureBodyRange(text)`, `parseExpr(text): { ast } | { error, at }`, `EditorHandle.figureAt(pos): { from, to, text, model: FigureModel | null } | null`, `EditorHandle.replaceFigure(from, to, expected, markup): boolean`.

### Value sourcing

| Action | Value produced or shown | Source |
|---|---|---|
| Insert or Save | The figure text | `serializeFigure(model, eol)`; `eol` from the buffer's line ending detection already used by `insertTableMarkup` |
| Insert | Where it goes | The caret line; a non empty line gets a line break before and after, as `blockInsert` does |
| Save | The span replaced | `figureContext.from`, `to`, `original` captured on open; checked against the buffer before writing |
| New point | Its name | `nextPointName(model)`: first free of `A..Z`, then `A1..Z9` |
| New point | Its position | Pointer position in figure units, snapped to `grid.step` or `0.5` when there is no grid, unless `Alt` |
| Dialog canvas | Scale | Fit of the model bounds plus one unit margin into the stage; the grid and axes extend the bounds |
| Package versions written | `cetz`, `cetz-plot` versions | The newest pair in `manifest.json`, exposed to the page as constants generated into `src/lib/figurePackages.ts` from the manifest by the vendoring script (checked by a test that reads the manifest) |
| Page widget | Picture | `render_figures` SVG through the shared figure paint cache (key: body source, preamble, ink) |
| Page widget | Size on screen | `width_px` and `height_px` from Rust (points times 96 / 72) times `var(--pz, 1)` |
| Page widget | Ink colour | The page text token of the current `page_color` (`--pg-text`), resolved to `#rrggbb` |
| Page widget | Preamble | The same top level `#let`, `#import`, `#set`, `#show` extraction the math batch already sends |
| Page widget | Caption text | `parseFigure(…).caption`, or the raw caption argument text for a read only figure |
| Plot function | Typst code and legend | `toTypstCode(ast)` and `toTypstMath(ast)` from `figureExpr.ts` |
| Plot check | Sample points | `samples` evenly spaced over `domain` including both ends, the same rule the probe test pins for CeTZ Plot |
| Dialog preview | Typst picture and error | `render_figures` for the current serialized body, debounced 300 ms, latest request wins by sequence number |
| Settings › Packages | Built in rows | `bundled_packages::list()` |

### Key invariants

- The `.typ` file is the only home of a figure. Opening, rendering, or viewing a figure never writes the note; only Insert or Save writes, once, as one undo step.
- `parseFigure` and `serializeFigure` round trip exactly for serializer output; raw statements come back byte for byte.
- Embedded package files are served only for an exact version match and are never written to disk. The `packages_online` gate stays the only road to the network.
- A bundled version, once released, is never removed (append only manifest).
- Figure rendering never runs on the keystroke path and never blocks typing.
- The PDF export and the note text never contain page colour or ink swaps.

### Security model

Desktop, single user, no accounts, no network for this feature. `render_figures` resolves the note path through `AccessGate` and compiles inside the note's own root, exactly as `render_math` does. Figure SVG is sanitised in Rust and shown as an `<img>` blob URL. Point names, labels, captions and reference labels are validated before they reach code, and the serializer escapes captions with the existing content bracket escaping, so dialog input can never break out of its argument. Function input is parsed into an AST and evaluated by the app's own evaluator.

### Configuration required

No settings key, environment variable, or secret. One new Rust dependency, `include_dir` (MIT or Apache 2.0), pinned in `src-tauri/Cargo.lock`. `src-tauri/packages/` is added to the Prettier and ESLint ignore lists and is never formatted. The vendoring script needs network once, on the developer's machine, when the pinned versions change; the built app never does.

### Copy (main strings, PL / EN)

| Key | Polish | English |
|---|---|---|
| `insert_figure` | Rysunek lub wykres… | Figure or plot… |
| `fig_title` | Rysunek | Figure |
| `fig_kind_drawing`, `fig_kind_plot` | Rysunek, Wykres | Drawing, Plot |
| `fig_insert`, `fig_save` | Wstaw rysunek, Zapisz rysunek | Insert figure, Save figure |
| `fig_edit`, `fig_source` | Edytuj rysunek, Źródło | Edit figure, Source |
| `fig_drawing_pending` | Rysowanie… | Drawing… |
| `fig_raw` | Własny kod | Custom code |
| `fig_point_in_use` | Punkt {name} jest używany przez: {list} | Point {name} is used by: {list} |
| `fig_fn_undefined` | Funkcja nie jest określona dla x = {x} | The function is undefined at x = {x} |
| `fig_changed` | Rysunek zmienił się w notatce. Zamknij i otwórz go ponownie. | The figure changed in the note. Close and open it again. |
| `pkg_builtin` | Wbudowany | Built in |
| `fig_footer_hint` | Rysunek to zwykły kod Typst (CeTZ). Zmienisz go tutaj albo w źródle. | The figure is ordinary Typst code (CeTZ). Change it here or in the source. |

Tool names follow the prototype's Polish copy (`Odcinek`, `Strzałka / wektor`, `Łuk`, `Prostokąt`, `Trójkąt`, `Wielokąt`, `Okrąg`, `Elipsa`, `Kąt`, `Układ współrzędnych`, `Wykres funkcji`) with English twins; the full list goes in the messages files.

### Critical test scenarios

- Offline: with `packages_online` off and an empty cache, a new note gets a triangle and a plot, renders both on the page, exports a PDF, and the network log stays empty; a different CeTZ version in the same note still goes through the gate, verifies **AC-1**, **AC-2**, **AC-3**.
- Happy path drawing: `Ctrl+Shift+G`, click three grid points, label the angle at `A` as `alpha`, add a caption, Insert; the page shows the triangle; close and reopen the app; double click the figure, drag `C`, Save; one `Ctrl+Z` restores the old figure, verifies **AC-4** to **AC-11**, **AC-15**.
- Happy path plot: type `x^2 - 2x` on `−1..3`, add point `P(1, −1)`, Insert, read the plot code in source view, verifies **AC-17**, **AC-18**, **AC-10**.
- Failure: `sqrt(x)` on `−1..2` blocks Insert with the `x = −1` message; a hand typed syntax error in the figure source shows the source with the Typst error on the page, verifies **AC-19**, **AC-12**.
- Hand edits: add `bezier(A, B, (2, 5))` by hand in source view; the figure still opens in the editor, the line shows as custom code, saving after moving `B` keeps it word for word; a fully hand written `#cetz.canvas` renders read only, verifies **AC-14**, **AC-16**.
- Round trip: property test over random models (`serialize`, `parse`, `serialize` equal) and every expression function both ways, verifies **AC-15**, **AC-18**.
- Concurrent change: an external edit reloads the note while the dialog is open; Save refuses with the inline alert and writes nothing, verifies **AC-10**.
- Themes and shell: `oled` page shows a black stroke triangle in the page text colour while its PDF is black; dialog fits `760 × 900` at UI size large; `Esc` with changes asks first; PL and EN parity passes, verifies **AC-13**, **AC-20**, **AC-21**.

## Build plan

Four Skateboard milestones. Each ships something a student can use and leaves the app whole.

1. **Offline packages** (no visible figure editor yet). Write a vendoring script (`scripts/vendor-typst-packages.ts`, run by hand, never by CI) that downloads the pinned pair from Universe once, resolves the full import closure, writes `src-tauri/packages/` and `manifest.json`, and generates `src/lib/figurePackages.ts`; commit its output. Add `bundled_packages.rs`, the `BufferLoader` lookup, the hash and closure tests, and the offline probe test that compiles every canonical statement and pins the CeTZ and CeTZ Plot argument names. Add the `bundled` flag to Settings › Packages and the credits and licence files. A hand written CeTZ note now renders and exports offline. Satisfies **AC-1**, **AC-2**, **AC-3**.
2. **A triangle you can draw and edit again** (the thinnest usable whole). `figures.ts` with the drawing kind limited to points, segments, polygons, point labels, angle marks and the grid; `figureCanvas.ts`; `render_figures`; `tryFigure` and `FigureWidget` on the page with Edit and Source; `FigureDialog` with the drawing kind, select, point, segment, triangle, polygon and angle tools, the property panel, element list, Typst preview, code box, insert and edit in one undo step; the live toolbar button, the `insert-figure` action and `Ctrl+Shift+G`; copy for this slice. A figure the parser cannot read is shown as source until milestone 4. Satisfies **AC-4** to **AC-13**, **AC-15**, **AC-20**, **AC-21** (for this element set). The scope's "labelled triangle" half of Done when holds here.
3. **Function plots**. `figureExpr.ts` (grammar, translation both ways, evaluator, sample check), the plot kind in `figures.ts`, the plot panel in `FigureDialog` (functions, domain, axes, ticks, ranges, grid, marked points, legend). Satisfies **AC-17**, **AC-18**, **AC-19**, and extends **AC-15**, **AC-21**. The scope's "plotted function" half of Done when holds here.
4. **The rest of the shapes and polish**. Arrows, rectangles, circles, ellipses, arcs, right angle marks, side labels, free text and axes; raw statement preservation; read only rendering of hand written canvases; ink swap checks on all four page colours; narrow window, UI size, float style and reduced motion checks; the remaining copy. Satisfies **AC-14**, **AC-16**, and completes **AC-6**, **AC-8**, **AC-13**, **AC-20**, **AC-21**.

## Consequences

**Positive**:
- A figure is plain Typst that compiles anywhere Typst runs with network access to Universe, and inside the app with none at all.
- The editor reads figures back from the source, so there is no second copy to drift, sync, or lose.
- Hand written CeTZ figures also show as pictures on the page, which helps students who already write CeTZ.
- Bundling also fixes the first use of CeTZ for students who write it by hand while offline.

**Negative / tradeoffs**:
- Two LGPL packages ship inside an MIT app. Their licence files must travel with every release, and the owner should confirm the reading before feature 17.
- The binary grows by roughly a megabyte per bundled version, and the append only policy means it only grows.
- Each figure repeats its import line, and CeTZ compiles are slow next to math (expected a few hundred milliseconds for a plot), so a note with many figures fills in over a second or two after opening. The cache keeps later edits fast.
- The app owns three parsers (figure statements, plot settings, function expressions) that must track CeTZ argument names. A CeTZ upgrade means rerunning the vendoring script, the probe test, and the round trip tests.
- The dialog canvas is the app's own SVG drawing, so fonts and line joins can differ slightly from the Typst preview beside it.
- A figure moved to the newest bundled pair on Save changes its import line, which shows as a diff in a student's Git history.

**Neutral**:
- `AGENTS.md` gains an invariant: CeTZ and CeTZ Plot ship inside the app and resolve without network; the package gate stays the only road to it.
- Feature 13's reference suggestions see figure labels with no extra work, because figures are ordinary `#figure` with labels.

## Follow-up

- [ ] Main session: update `docs/scope/scope.md` feature 14 with this spec pointer and the four milestones, and move "shapes" out of the Deferred toolbar items once milestone 2 ships.
- [ ] After shipping, `/sync` adds the bundled packages invariant to root `AGENTS.md` and notes `src-tauri/packages/` as vendored (never hand edited, formatted, or linted).
- [ ] Owner: ratify Q1 to Q13 above, Q3 (licence) before the public release.
- [ ] Later features, kept out on purpose: node and arrow diagrams with fletcher (MIT, builds on CeTZ), regular polygons, intersections and constructions, and living geometry with constraints (already Deferred).
- [ ] When the Typst crate version moves, rerun the vendoring script and probe test before the release that carries it.
