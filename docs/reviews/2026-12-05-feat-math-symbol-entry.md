# Review, feat/math-symbol-entry, 2026-12-05

**Reviewed by**: fable (claude-fable-5-2), run inline as an independent reviewer. The author model was not confirmed, so the cross model guarantee of `/check review` is not proven for this run.
**Scope**: 30 files, `git diff 24c5942..e34c563` (three milestone commits), against spec 0013 (`index.md` with its Build notes, `rationale.md`) and the `AGENTS.md` invariants
**Verdict**: Changes requested

## Summary

The change adds the symbol picker, the engine symbol list, the insertion rule, and the `recent_symbols` settings key. The Rust side, the settings rules, the keyboard ownership, and the stale answer counter hold up under reading. One major problem remains in the insertion rule: outside math the glyph goes in raw, and about ten listed glyphs are Typst markup characters, so the picker can break a note. Four minor problems and four nits follow. Counts: 0 blocking, 1 major, 4 minor, 4 nits.

How this was checked: the diff and each changed file were read in full. `symbolInsertion` was run against real `classifySpans` output for 34 cases with a throwaway script (the outputs quoted below come from that run). The glyphs were read from the bundled `codex-0.3.0` `sym.txt`. The Vitest and cargo suites were not run in this review, because another agent is changing test files in parallel.

## Major

### 🟠 A glyph that is Typst markup goes into prose unescaped, `src/lib/insert.ts:118`

**Problem**: When the caret is not in math, `symbolInsertion` writes `symbol.glyph` as is. The engine list holds glyphs that mean something in Typst markup: `dollar` (`$`), `hash` (`#` plus a variation selector), `ast.basic` (`*` plus a variation selector), `underscore` (`_`), `backslash` (`\`), `grave` (`` ` ``), `tilde.basic` (`~`), `at` (`@`), and at a line start `equals`, `plus`, `hyph.minus`, `slash`. Run result: `Cena: |` with `dollar` gives `Cena: $|`.
**Why it matters**: A student who wants a literal `$` in prose is the most likely user of this path, because typing `$` in the editor makes a math pair. The picker then writes an opening math delimiter. The rest of the paragraph turns into math, or the `$` pairs with the next formula and turns every later formula inside out. `*`, `_`, and `` ` `` give an "unclosed delimiter" error, `#` starts code, `~` silently becomes a non breaking space. The spec summary promises that every name the picker offers compiles, and D11 assumes "a glyph is valid everywhere". That assumption is wrong for these glyphs, so this is a spec gap as much as a code gap.
**Suggested fix**: In the non math branch, when the caret is in plain markup (not in a raw span, not in a math string, not in an unclosed `$`), write a backslash before a glyph whose first character is one of `\ $ # * _ ` ~ @ <`, and before `= + - /` when the insertion starts a line. Keep the raw glyph inside raw spans and strings. Add the cases to `insert.test.ts` and correct D11 in spec 0013. A smaller stopgap is to drop these few names from `list()`, but then search for "dollar" finds nothing.

## Minor

### 🟡 Math after a `"` on the same line is not seen as math, `src/lib/insert.ts:110` (root cause `src/lib/spans.ts:344`)

**Problem**: `scanProtected` treats a `"` in prose as a string opener and protects the text up to the closing `"` or the line end. A formula in that range gets no math span. Run results: `Powiedzial "cena $x|$" ok` gives `$xα|$`, and `Ekran 5" i wzor $x|$ dalej` gives `$xα|$`. In Typst markup a `"` is only a smart quote, so both formulas are real math.
**Why it matters**: AC-8 says the name goes in with its spacing inside closed math. Here the glyph goes in with no space. The output still compiles (a glyph is fine in math), so the harm is an inconsistent result, not a broken note. Quoted sentences with a formula are common in lecture notes.
**Suggested fix**: Do not rely on the shared protected ranges for this decision. In `symbolInsertion`, or in a small helper in `spans.ts`, find the enclosing `$ … $` pair on its own, honouring only raw spans, comments, and backslash escapes in markup. Strings should count only inside math or code. Add both cases above as tests.

### 🟡 LaTeX search ignores letter case, so Enter inserts the wrong symbol, `src/lib/symbols.ts:99`

**Problem**: `latexMatches` lower cases both sides, and the query is folded to lower case first. `\Delta` and `\delta` therefore match the same two entries at the same rank, and ties keep engine order, where the lower case letters come first (`delta` is line 1153 of `sym.txt`, `Delta` line 1189). The same holds for `\Rightarrow` against `\rightarrow`.
**Why it matters**: A student types `\Delta` and presses Enter (AC-6 selects the first cell) and gets `delta`. `\Rightarrow` plus Enter gives `arrow.r` instead of `arrow.r.double`. LaTeX names are case sensitive, and D2 exists for students who think in LaTeX.
**Suggested fix**: Compare the LaTeX name with the query as typed (trimmed, leading `\` dropped). Rank a case exact LaTeX match (full or prefix) above a case folded one, the way an exact name already ranks above its folded twin. Add `\Delta` and `\Rightarrow` to `symbols.test.ts`.

### 🟡 Most search results cannot be reached from the keyboard, `src/lib/shell/SymbolDialog.svelte:171`

**Problem**: While the search box holds text, left and right return early (they move the text caret), and up and down step by 7 with a clamp. From cell 0 the keyboard reaches only cells 0, 7, 14, and so on, plus the last cell through the clamp. Cells 1 to 6 of every row are out of reach. This follows AC-6 as written, so it is a spec level gap.
**Why it matters**: Search is the main way to find a symbol. For "arrow" (140 results) a keyboard only student can pick about one result in seven, and must refine the query until the wanted symbol lands in the first column. The mouse is the only other way.
**Suggested fix**: Let left and right move the grid selection once the student has moved into the grid with up or down (and go back to caret movement after the next typed character), or add Tab into the grid with real roving focus. Record the choice in the spec.

### 🟡 The search box and tabs announce roles they do not fulfil, `src/lib/shell/SymbolDialog.svelte:222` and `:232`

**Problem**: The `<input type="text">` carries `aria-activedescendant` and `aria-controls` but keeps the implicit `textbox` role. `aria-activedescendant` is only supported on a textbox when it is a `combobox` (with `aria-expanded` and `aria-controls`), so screen readers are not told which cell is selected as the arrows move. The tab buttons have `role="tab"` but there is no `tabpanel`, no `aria-controls`, every tab is its own Tab stop, and the arrow keys do nothing on them (`onKey` returns early for buttons and nothing else handles them).
**Why it matters**: With NVDA or Narrator the picker reads as a plain text field, and the grid selection is silent. A `tablist` that ignores arrow keys breaks the pattern its role promises.
**Suggested fix**: Give the input `role="combobox"`, `aria-expanded="true"`, `aria-autocomplete="list"`, and keep `aria-controls` and `aria-activedescendant`. For the tabs, either add roving `tabindex` with left and right arrows and point `aria-controls` at the grid (marked as `tabpanel` wrapper), or drop the tab roles and use plain toggle buttons with `aria-pressed`.

## Nits

- ⚪ `src/lib/editor.ts:1810`, the transaction is one history event, but CodeMirror joins a following `input.type` event into it when the student types within the 500 ms group delay, so one undo can remove the typed text and the symbol together (AC-10 says an insertion is one undo step). Add `isolateHistory.of("full")` to the transaction.
- ⚪ `src/lib/insert.ts:110`, three more context gaps inside a math span put the name where the glyph was the safe choice: `$#|$` gives `$#alpha$` (an unknown variable error), `` $`x|`$ `` writes the name into a raw span inside math, and a content block in math (`$#box[|]$`) shows the literal word. Check for a `#` right before the caret and for raw and content brackets inside the span, and fall back to the glyph.
- ⚪ `src-tauri/src/commands.rs:1015` and `:1025`, both recent symbol commands are sync, so they run on the main thread. The first `is_known` call builds the Typst `Library` there (at boot, whenever the stored list is not empty), and every insertion does an atomic settings write there even when the name is already first and the list would not change. Skip the write when the new list equals the stored one, and consider `spawn_blocking` as `list_symbols` uses.
- ⚪ `src/lib/insert.ts:127`, replacing a selection that includes the space next to a `$` changes the display mode: `$ |x |$` becomes `$ alpha$`, so block math turns inline, which AC-10 says an insertion never does. Keep one space when the replaced text touched a delimiter of a block span.

## Checked and found sound

- `src-tauri/src/settings.rs`: the writer refuses an unknown name before the file is read, unknown keys are kept, a bad shape reads as `[]` and stays on disk, and reading a missing file does not create it. All settings writers are sync commands, so they run one after another on the main thread and cannot lose each other's update.
- `src/lib/state/session.svelte.ts`: the `symbolsOpen` branch returns before any action runs, browser accelerator keys are off (`src-tauri/src/lib.rs:222`), the palette and the shortcut sheet exclude each other and are closed or blocked before the dialog opens, and the turn counter lets only the newest recent symbols answer land.
- `src-tauri/src/symbols.rs`: no panic path, `OnceLock` guards the single build, deprecated bindings and variants and invisible glyphs are filtered, and a test compiles every listed name.
- CRLF: the editor buffer is LF only, so the insertion never sees `\r`, and the note keeps its own line endings on save.
- Messages: `messages/pl.json` and `messages/en.json` hold the same key set. `src/bindings.ts` changed only in the two commits that added commands, in the generator's own format.

## Test coverage

Tests exist for every new module (`insert.test.ts`, `symbols.test.ts`, `SymbolDialog.test.ts`, the session tests, and the Rust tests in `symbols.rs` and `settings.rs`). They were read, not run, in this review. No test covers a markup glyph in prose, math after a `"`, or a case sensitive LaTeX query, which is why the first three findings passed.

## Not done

The `Review it` box in `docs/scope/scope.md` was not ticked, because this run was told to change nothing except this report.

## Resolution

Every finding above is resolved on `feat/math-symbol-entry`:

- **Major (`src/lib/insert.ts:118` — unescaped markup glyph in prose)** → fixed in `5d3f5f4` (`fix(math): escape markup glyphs inserted outside math`) using `markupEscapes.json` / `markupEscapeCases.json` verified against Typst in `symbols.rs`, and D11 / AC-9 updated in spec 0013.
- **Minor 1 (`src/lib/spans.ts:344` — math after `"` in prose)** → fixed in `d8fea1f` (`fix(spans): read a straight quote in prose as a smart quote`) via `ModeTracker` and `24ef799` (`fix(spans): narrow ModeFrame before reading expr`).
- **Minor 2 (`src/lib/symbols.ts:99` — case-insensitive LaTeX ranking)** → fixed in `373c690` (`fix(math): rank a case exact LaTeX match first`).
- **Minor 3 (`src/lib/shell/SymbolDialog.svelte:171` — keyboard reachability in search grid)** → fixed in `a8c323c` (`fix(math): reach every search result from the keyboard`) and recorded in AC-6.
- **Minor 4 (`src/lib/shell/SymbolDialog.svelte:222,232` — ARIA combobox & tab toggle roles)** → fixed in `f860426` (`fix(math): give the symbol search and tabs the roles they fulfil`) and recorded in AC-3 / AC-6.
- **Nit 1 (`src/lib/editor.ts:1810` — undo isolation)** → fixed in `ef2b061` (`fix(math): keep a symbol insertion its own undo step`) with `isolateHistory.of("full")`.
- **Nit 2 (`src/lib/insert.ts:110` — `#`, content block `[|]`, and math backtick contexts)** → fixed in `ac6df06` (`fix(math): write sym paths in code and glyphs in math content`) and updated in spec 0013.
- **Nit 3 (`src-tauri/src/commands.rs:1015,1025` — unchanged `recent_symbols` write)** → fixed in `40deb32` (`fix(settings): skip writing recent symbols when unchanged`). `record_recent_symbol` intentionally stays synchronous on the main thread so all settings writers remain serialized and cannot overwrite each other's updates (matching `settings.rs` invariant).
- **Nit 4 (`src/lib/insert.ts:127` — block math edge delimiter spaces)** → fixed in `5870824` (`fix(math): keep block math delimiters when replacing edge spaces`) and recorded in spec 0013.

All 8 checks pass after the final code edit (`24ef799`): `bun run check` (0 errors, 0 warnings), `bun run lint`, `bun run format:check`, `bun run test` (52 files, 1052 tests), `bun run build`, `bun run rust:fmt:check`, `bun run rust:clippy`, and `bun run rust:test` (265 tests).
