# 0013. Math symbol entry: rationale

## Context

Scope feature 7 (Math editing) shipped typeset math, the live preview, and `$` pairing under spec 0008. Symbol entry was left open. The approved prototype has a symbol dialog (`symbolsDlg` in `design/prototype/js/popups.js`, HANDOFF section 9) with search, category tabs, recent symbols, and Typst names. Its data is a hand list of 137 entries in `design/prototype/js/data.js` (`SYMBOLS`), and its insert rule is in `design/prototype/js/app.js` (`insertSymbol`): the Typst name inside math, the glyph outside.

Three facts shape the design:

- **The prototype list is already wrong in places.** Checked against Typst 0.15.1 (codex 0.3.0), 8 of the 137 names do not exist: `plus.circle`, `times.circle`, `diff`, `sqrt`, `sect`, `planck.reduce`, `angle.l`, `angle.r`. A hand list drifts as Typst renames symbols.
- **The engine already holds the full list.** The app bundles `typst-library`, whose `sym` module has about 1,200 named variants with their glyphs and deprecation marks. All of it is reachable through public types (`Library`, `Scope`, `Binding`, `Symbol::variants`).
- **Feature 13 builds on this.** The scope says smart suggestions come after math because they build on its symbol list. The data and search here must work without the dialog.

The app also has constraints the prototype does not: `Ctrl+Shift+S` is Save as (specs 0009 and 0010), the page never touches disk, and the settings file is written only by Rust.

## Options considered

### Option 1: Engine generated list plus a hand catalog (chosen)

Rust reads the bundled library's `sym` module once and returns every visible, non deprecated symbol. A small JSON catalog keyed by Typst name adds the six tabs, Polish and English words, and LaTeX names. A Rust test checks every catalog name against the engine.

**Pros**:
- Every name offered compiles, by construction.
- Search reaches every Typst symbol, not only the tab ones.
- A Typst bump that renames a catalog symbol fails CI, not a student's note.
- One shared data module for feature 13.

**Cons**:
- Depends on library internals that are public but not promised stable.
- Two sources to keep in step (the catalog test enforces it).
- Symbols outside the catalog have only their Typst name to be found by.

### Option 2: Hand catalog only (the prototype approach)

Ship a corrected version of the prototype list, with glyphs, in a JSON file, and search only that.

**Pros**:
- No Rust work and no IPC call.
- Every entry is chosen and worded by hand.

**Cons**:
- Searching for any symbol outside about 130 entries finds nothing.
- Drift goes unnoticed unless a test compiles every entry, which needs the engine anyway.
- Feature 13 would inherit the same small list.

### Option 3: Engine list only, tabs derived from names

Generate everything and group tabs by name prefix (`arrow.*`, `lt.*`), with no hand catalog.

**Pros**:
- Zero hand data.

**Cons**:
- Prefix groups do not match how students think (`in`, `forall`, and `RR` share no prefix but belong in one "sets and logic" tab).
- No Polish or English words, so `całka` finds nothing. That breaks a prototype behaviour and the bilingual promise.

### Smaller choices

- **Insert rule**: always the name, always the glyph, or name in math and glyph elsewhere. The context rule is the prototype's and the only one that is correct in both places. A glyph is valid Typst in math too, so it is the fallback when the context is unsure (raw, math strings, an unclosed `$`).
- **Spacing**: the prototype adds a space after every name. In Typst 0.15 `$ x $` with spaces inside both delimiters is block math, so a blind trailing space can turn `$alpha$` into display math once text follows it. The AC-8 rules add a space only where the name would otherwise merge with a neighbour or become a function call, and never next to `$`.
- **Recent symbols**: memory only is simpler, but the prototype handoff marks recents as state "the real app decides where" (section 12), and a student's set of symbols is stable across a semester. The settings file already holds a capped recent list (`recent_files`), so the pattern exists.
- **Shortcut**: spec 0010 records that the Symbol action needs a default other than `Ctrl+Shift+S`. `Ctrl+Alt+M` is free, sits next to the math chords (`Ctrl+M`, `Ctrl+Shift+M`), and is not an AltGr letter in the Polish layout.
- **LaTeX**: many students arrive knowing `\alpha` and `\leq`. Matching those in the picker search costs one catalog field. Converting typed `\alpha` as you type is suggestion behaviour and belongs to feature 13.

## Rationale

The owner confirmed Option 1 and the three smaller choices above (LaTeX in search only, recent symbols in settings, `Ctrl+Alt+M`) on 2026-12-04.

Option 1 is the only option that guarantees correct names, reaches every symbol, keeps the prototype's Polish search, and gives feature 13 a full data set. The prototype's own list already shows the drift that Option 2 invites. Option 3 loses the tabs and the Polish words the approved design depends on.

The insertion logic is one pure function next to `dollarEdit` in `src/lib/insert.ts`, so the rules are tested without a browser. The context check reuses the `pageField` spans the editor already keeps, so no new parser is needed. The dialog reuses the shared `Dialog` component and the keyboard ownership pattern of the New note dialog, so window chords cannot fire behind it.

## Inventory

How every symbol item in `design/prototype/` maps to spec 0013 or a later slice:

| Prototype item | Spec 0013 | Later |
|---|---|---|
| `symbolsDlg` head, subtitle, search box, tabs, grid, detail, foot | AC-2 to AC-4 | |
| `SYMBOL_SECTIONS` tabs (Ostatnie and six categories) | AC-3 | |
| `SYMBOLS` data, 137 entries | AC-12 (catalog, 8 names corrected or dropped) | |
| Polish synonyms `SYN` | AC-5 (catalog words, folded, plus English) | |
| Search by name, glyph, synonym | AC-5 (whole engine list, plus LaTeX) | |
| Arrow keys, Enter, double click, hover selects | AC-6 | |
| Empty search state | AC-5 | |
| `insertSymbol`: name in math, glyph elsewhere | AC-8, AC-9 | |
| Trailing space after every name | AC-8 (replaced by context rules) | |
| `recentSyms`, 14 newest first | AC-13 | |
| Seeded recent list | dropped (a new student starts empty) | |
| Toolbar Insert section Symbol button | AC-1 | |
| Palette action "Symbol…" | AC-1, AC-14 | |
| Shortcut `Ctrl+Shift+S` | AC-14 (`Ctrl+Alt+M`, Save as keeps `Ctrl+Shift+S`) | |
| `--font-math` with New Computer Modern Math | D12 (Cambria Math stack) | |
| `sqrt` as a symbol | dropped | function templates, later math work |
| Typed name completion | | feature 13 |
| Prototype names checked: `plus.circle` → `plus.o`, `times.circle` → `times.o`, `diff` → `partial`, `sect` → `inter`, `planck.reduce` → `planck`, `angle.l` → `chevron.l`, `angle.r` → `chevron.r`, `sqrt` dropped | AC-12 | |
