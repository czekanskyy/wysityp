# 0023. Visual geometry and diagrams: rationale

Back to the decision: [index.md](index.md).

## Context

Scope feature 14 asks for diagrams built on the page (shapes, lines, angles, labels, grids and function plots) where the app writes the Typst drawing code, so a figure stays editable as plain Typst forever. It is done when a student can draw a labelled triangle or a plotted function without writing drawing code, reopen the note and adjust the figure on the page, and read the figure as ordinary Typst in source view.

Four facts of the app shape the problem:

- **Typst source is the truth** (spec 0001). Whatever the editor knows about a figure must come back out of the `.typ` file; there is no second store to keep in sync.
- **Offline first.** The only network use is fetching a Typst package the first time a note imports it, through the gate in `packages.rs`, and only while `packages_online` is on. A student in a lecture hall with no Wi Fi must still be able to draw.
- **The page already renders Typst in pieces.** Math formulas render through a batched Rust command (`render_math`, spec 0008) and show as sanitised SVG on the page. Tables (spec 0016) already prove the pattern of a strict parseable subset with a visual editor and raw source for everything else.
- **The prototype already drew the control.** The toolbar has a `shape` button drawn as disabled, and the prototype's shapes dialog (`design/prototype/js/popups.js`) shows a library, a stage, a property panel and a code box, with the subtitle saying shapes are Typst code, "built in functions or the cetz package".

The deferred list rules out two neighbours: living geometry with live constraints (GeoGebra style) and free pen drawing.

## Options considered

### Option 1: CeTZ and CeTZ Plot, embedded in the app, written and read back by the page (chosen)

The app writes ordinary CeTZ code; CeTZ Plot handles function plots. Both packages and their import closure ship inside the binary and are served by the Typst world, so no figure ever needs the network.

- **Pros**:
  - CeTZ is the standard drawing package of the Typst ecosystem; a student who searches "Typst drawing" finds its manual, and code written by the app looks like code written by hand.
  - Named points (`let A = (0, 0)`), anchored labels, `angle.angle`, `angle.right-angle`, and side labels at `(A, 50%, B)` keep the generated code short and readable, and keep a moved point to one changed line.
  - CeTZ Plot draws school style axes, ticks, legends and sampled functions from a plain `x => …` function, so a plot is a few lines.
  - Embedding works with `packages_online` off, on a fresh machine, and after "Clear cache", and does not touch the download gate.
  - A hand written CeTZ figure also renders on the page, so the feature helps students who already write CeTZ.
- **Cons**:
  - LGPL 3.0 files ship inside an MIT app, which needs licence notices and an owner check.
  - The binary grows by roughly a megabyte per bundled version, and old versions stay forever.
  - CeTZ compiles are slower than math, so figures need their own cache and debounce.
  - The app's parser must follow CeTZ argument names, so an upgrade needs the probe and round trip tests rerun.
  - CeTZ Plot `0.1.4` pins CeTZ `0.5.2`, one patch behind the newest CeTZ (`0.5.3`); the note uses the older one to avoid loading two copies.

### Option 2: plain Typst primitives, no package

The app writes `line`, `polygon`, `circle`, `curve` and `place` calls directly, and samples functions itself into a `curve` or polyline.

- **Pros**:
  - No package, no licence question, no bundling, no binary growth; the figure compiles in any Typst with no network ever.
  - Nothing to keep in step with an upstream package.
- **Cons**:
  - Typst's page coordinates grow downward and have no named points, so a triangle becomes absolute offsets inside a `box`, and a moved point changes several numbers.
  - Angle marks, arcs between two rays, and labels at a side's midpoint need trigonometry written into the note.
  - A plot either embeds hundreds of sampled numbers (unreadable, and the function is lost) or embeds a sampling loop the student must read; axes and ticks are another page of code.
  - The result fails the spirit of "read the figure as ordinary Typst": it is valid Typst, but not code a student would want to touch.

### Option 3: an app helper package (`@local/wysityp-geo` or similar)

The app ships its own small package with high level calls (`triangle(A, B, C, labels: true)`, `fplot("x^2")`) and writes those.

- **Pros**:
  - The shortest possible code in the note, shaped exactly around the editor's model.
  - The app owns the API, so upgrades never break its parser.
- **Cons**:
  - A note using it does not compile outside WYSITyp (the Typst web app and CLI do not know the package), which breaks "plain Typst forever".
  - A second drawing language to design, document and keep stable, with no ecosystem knowledge behind it.
  - Publishing to Typst Universe to fix portability adds a release process and a public API promise.

### Option 4: Lilaq for plots, CeTZ or primitives for drawings

Lilaq is an MIT licensed Typst plotting package with a modern API.

- **Pros**:
  - MIT licence, no copyleft file in the bundle.
  - Good default styling for data plots and active development.
- **Cons**:
  - Two drawing systems in one feature: drawings and plots would not share points, labels or styles, and the parser doubles.
  - Its defaults lean toward scientific data plots with framed axes; school style crossing axes are the common case in a lecture note.
  - It does not remove the CeTZ question for drawings, so the licence and bundling questions remain.

### Option 5: fletcher for diagrams

fletcher draws node and arrow diagrams (commutative diagrams, flow charts, state machines) on top of CeTZ.

- **Pros**:
  - MIT licence, a strong fit for computer science and algebra notes.
- **Cons**:
  - It answers a different question (nodes and edges, not geometry and plots), so it does not meet this feature's Done when.
  - Its newest release needs Typst `0.15` and CeTZ `0.5.3`, a second CeTZ version beside CeTZ Plot's `0.5.2`.
  - Kept as a follow-up once this feature lands.

### Option 6: CeTZ downloaded on first use through the existing gate

No bundling; the first figure imports CeTZ from Universe like any package.

- **Pros**:
  - No new Rust code, no binary growth, no licence files in the installer.
- **Cons**:
  - The first figure fails for a student offline, or with `packages_online` off, which is exactly the lecture hall case.
  - "Clear cache" in Settings › Packages would break every figure until the next online moment.
  - It makes a core editing feature depend on a network the app promises not to need.

### Sub choices inside Option 1

- **Editing in a dialog vs handles on the page.** A dialog gives room for tools, a grid, an element list, its own undo, and one undo step on save; handles on the rendered page fight CodeMirror's widget focus and would need CeTZ bounds mapped to pixels, which shift whenever a label changes the canvas size. Handles on the page fit better with living geometry, deferred.
- **Import per figure vs one top level import.** A per figure import makes each figure self contained, so copy, paste, delete and move never leave a missing or dangling import, and the app never edits text outside the figure it owns. The cost is one repeated line per figure.
- **School style function input vs raw Typst code.** Students already know `x^2 - 2x`; the app owns a small parser both ways and also uses it to evaluate samples before insert, so a figure that would fail to compile never reaches the note.
- **Cache first vs bundled first package resolution.** Serving the bundled copy first for an exact version match means the bundled bytes always win, whatever sits in the cache; that is predictable and testable. The LGPL's "replaceable" point is met by the app's public source, not by the cache.
- **Keep unknown statements vs refuse the figure.** Keeping a hand added CeTZ line word for word and still editing the rest makes "editable as plain Typst" true in both directions; refusing would punish the student for reading the source.

## Rationale

Option 1 is the only option that meets every part of the Done when while keeping the app's invariants. A labelled triangle and a plotted function are a few readable CeTZ lines, which satisfies "read the figure as ordinary Typst". The code compiles in any Typst setup with Universe access, which satisfies "plain Typst forever", where Option 3 fails. Embedding the packages keeps figures working offline and after a cache clear, where Option 6 fails the lecture hall case. Option 2 would avoid every package cost, but its output is code no student would want to edit, so the "plain Typst" promise would hold in letter only. Options 4 and 5 are good packages that answer narrower or different questions; fletcher stays a follow-up.

The biggest cost is the licence: CeTZ and CeTZ Plot are LGPL 3.0 or later. Shipping them unmodified, with their licence texts, a `THIRD-PARTY-NOTICES.md` section like the existing `spellbook` entry, a credit in Settings › About, and the app's own public MIT source, follows the usual reading of the LGPL for an embedded library. That reading is recorded as an open question (Q3) for the owner to confirm before the public release.

The editor sits in a dialog because the table grid of spec 0016 already showed how delicate in page widgets are, and because a drawing needs room. The page still shows the true Typst rendering, so what the student sees on the page is what the PDF contains.

## References

Package facts were checked on 2026-12-12 against these pages:

- CeTZ on Typst Universe, versions and licence: https://typst.app/universe/package/cetz
- CeTZ `0.5.3` manifest (licence `LGPL-3.0-or-later`, compiler `0.15.0`): https://raw.githubusercontent.com/typst/packages/main/packages/preview/cetz/0.5.3/typst.toml
- CeTZ `0.5.2` manifest (licence `LGPL-3.0-or-later`, compiler `0.14.0`): https://raw.githubusercontent.com/typst/packages/main/packages/preview/cetz/0.5.2/typst.toml
- CeTZ Plot on Typst Universe: https://typst.app/universe/package/cetz-plot
- CeTZ Plot source (licence and CeTZ dependency): https://github.com/cetz-package/cetz-plot
- CeTZ Plot `0.1.4` import of CeTZ `0.5.2`: https://raw.githubusercontent.com/typst/packages/main/packages/preview/cetz-plot/0.1.4/src/cetz.typ
- Lilaq on Typst Universe (MIT): https://typst.app/universe/package/lilaq
- fletcher on Typst Universe (MIT, CeTZ `0.5.3`): https://typst.app/universe/package/fletcher

Not confirmed from the web and pinned instead by the milestone 1 probe test: the exact CeTZ Plot argument names (`axis-style: "school-book"`, `samples`, `plot.annotate`), the CeTZ angle library signatures, and whether either package imports further packages.
