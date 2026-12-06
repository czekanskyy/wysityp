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

## Re-review (2026-12-06)

**Reviewed by**: fable (claude-fable-5-2), run as the review sub-agent. The author model was not confirmed, so the cross model guarantee of `/check review` is not proven for this run either.
**Scope**: 17 files, `git diff 3ac9d5e..927ab07` (fix commits `d8fea1f` to `24ef799`, plus the resolution note `927ab07`), against this review, spec 0013 (`AC-1` to `AC-15`, D11, Build notes, Review fixes), and the `AGENTS.md` invariants
**Verdict**: Approve with nits

### Summary

The nine findings were worked through one commit each, with tests, and the major one (a markup glyph going into prose unescaped) is fixed well: the escape lists are checked against the real Typst parser in Rust for every listed glyph. Eight findings are resolved and one nit is resolved in part. Two of the fixes brought a new problem each, both minor: the code rule from `ac6df06` writes `sym.<name>` as visible text when the caret sits right after an embedded expression in prose, and the shared scanner change from `d8fea1f` makes the page view misread strings when its scan window starts inside a call or code block. Neither breaks a note or touches an `AGENTS.md` invariant, so they do not block the merge, but both are regressions and should be fixed soon. Counts: 0 blocking, 0 major, 2 minor, 3 nits.

How this was checked: the diff and every changed file were read in full. `symbolInsertion`, `contextAt`, and `classifySpans` were run on about 80 cases with throwaway scripts outside the repo, and `classifySpans` was compared with its `3ac9d5e` version on the same input. Every output quoted below comes from those runs. Six checks were run again at `927ab07` and pass: `bun run check` (0 errors, 0 warnings), `bun run lint`, `bun run format:check`, `bun run test` (52 files, 1052 tests), `bun run rust:fmt:check`, and `bun run rust:test` (265 tests). `bun run build` and `bun run rust:clippy` were not run again. What Typst does with the quoted sources was read from its parser rules, not run through the engine.

### Status of the nine findings

| Finding | Fix | Status |
|---|---|---|
| Major, markup glyph unescaped in prose | `5d3f5f4` | Resolved. `Cena: \|` with `dollar` gives `Cena: \$\|`. The contextual cases live in one JSON file that both the Vitest and the Rust parser tests read, so the page rule cannot drift from Typst unseen. |
| Minor 1, math after a `"` in prose | `d8fea1f`, `24ef799` | Resolved for both reported sentences. The fix changed the shared scanner, which the first review advised against, and that brought the second minor finding below. |
| Minor 2, LaTeX search ignores letter case | `373c690` | Resolved. `\Delta` and `\Rightarrow` rank the right symbol first, and the other case is still found. |
| Minor 3, results out of keyboard reach | `a8c323c` | Resolved, and recorded in AC-6. |
| Minor 4, roles the search box and tabs do not fulfil | `f860426` | Resolved. The grid is always in the DOM, so `aria-controls` never points at nothing, and the cells are not Tab stops. |
| Nit 1, undo joins typing | `ef2b061` | Resolved, with a test that types right before and right after. |
| Nit 2, `#`, raw, and content blocks inside math | `ac6df06` | Resolved for the three contexts. The new code rule brought the first minor finding below. |
| Nit 3, settings write when nothing changed | `40deb32` | Resolved. The command stays sync on purpose so the settings writers stay in one line, which is a sound reason. |
| Nit 4, block math turns inline | `5870824` | Resolved in part, see the first nit below. |

### Minor

#### 🟡 A caret right after an embedded expression writes `sym.<name>` as visible text, `src/lib/spans.ts:550` (used at `src/lib/insert.ts:208`)

**Problem**: `contextAt` stops at the caret without asking whether the character there still carries the `#` expression on, so the position right after a call or a variable reads as code. `symbolInsertion` then writes the `sym` path with a space before it. Run results: `Zobacz #strong[uwaga]| dalej` with `arrow.r` gives `Zobacz #strong[uwaga] sym.arrow.r| dalej`, `Zobacz #link("https://a.pl")[stronę]|` gives `…[stronę] sym.arrow.r|`, `#image("a.png")|` gives `#image("a.png") sym.arrow.r|`, and `Wartość #x| jest` gives `Wartość #x sym.arrow.r| jest`. Typst ends the expression at that space, so the note shows the words `sym.arrow.r`. With one space before the caret the glyph goes in as it should. The same root cause keeps a line statement in code up to the line end where Typst has already gone back to markup: `#let x = 1; Kąt |` gives `Kąt sym.alpha`, `#if true [tak] else [nie] i potem |` gives `i potem sym.alpha`, and `#box[#set text(red)] a potem |` gives `a potem sym.alpha`, because `step` does not end a `line` expression at `;` or at the `]` that closes its block (`src/lib/spans.ts:420`).
**Why it matters**: Before `ac6df06` each of these positions wrote the glyph, which was correct after `)` and `]`. Now the student gets a Typst path as literal text in the middle of a sentence. The note still compiles and one undo removes it, and the caret has to sit flush against the expression, so this is minor. It is still a regression that came in with a fix for a rarer case (`$#|$`).
**Suggested fix**: At the end of `contextAt`, when the top frame is in the `inline` state and the character at the caret does not continue the expression (`(`, `[`, or `.` before a name), report the frame's own mode (markup or math) instead of code. Keep the `start` state as it is, so `#|` still gives the path. Decide what to write when the glyph itself would continue the expression (a letter after `#x`, or `(`, `[`, `.` after a call): a `;` first, as the after hash rule already does, is one answer. End a `line` expression at a `;` on its own level and at the `]` that closes the block it sits in, and consider keeping `if`, `for`, `while`, and `context` out of the line set, since Typst ends them with their body. Add the cases above to `spans.test.ts` and `insert.test.ts`, where today only `#strong[a] |` (with the space) is covered.

#### 🟡 The page view misreads strings when its scan window starts inside code, and after a quoted URL, `src/lib/spans.ts:561` and `:570`

**Problem**: `scanProtected` now protects a `"…"` only when its own `ModeTracker` says code, and that tracker starts in markup at the start of every scan window. A window starts at a paragraph, so in a call or code block that holds blank lines it can start inside the code, and every string from there on is read as prose. Run results, new against `3ac9d5e`, with the edit in the last paragraph of the block: in `#let f(x) = {` … blank lines … `let s = x.replace("_", " ") + "_"` the new scan returns an emphasis span over `_", " ") + "_` (the old scan returned none, and so does the new scan over the whole document), and in a `#figure(` … `kind: "Cena $5 i $6",` call the new scan returns a math span `$5 i $` (old: none). So the same text is decorated differently depending on which paragraph was edited last. A second effect in plain prose: `Zobacz "https://a.pl" i wzór $x$ dalej` had a math span before and has none now, because the quote no longer guards the `//`, which `scanProtected` takes as a comment to the line end. `contextAt` got an `http://` and `https://` exception for exactly this (`src/lib/spans.ts:505`) and `scanProtected` did not, so the two scanners disagree, and the picker writes the glyph there (`$xα|$`) instead of the name.
**Why it matters**: `scanProtected` feeds every decoration in the page view, not only the picker. Templates with a multi line `#show: project.with(…)` and script blocks with blank lines are ordinary Typst, and a string holding `_`, `*`, or `$` inside them can now show as italics, bold, or a math chip until the next full scan. The source is never changed, so this is a display fault, not data loss. A bare URL before a formula on one line was already unread before this branch. The quoted form is the part that got worse.
**Suggested fix**: Give `scanProtected` the mode at the window start instead of assuming markup. Options are to widen the dirty window back to the line that opens the enclosing call or block, or to keep the tracker state at each paragraph start from the last scan and seed from it. A walk from the top on every keystroke would defeat the window. Add the `http://` and `https://` exception to `scanProtected` so both scanners agree, which also repairs the bare URL case. Add a windowed test (`classifySpans(source, pos, pos)` inside a call with blank lines), since every new test in `spans.test.ts` scans the whole source.

### Nits

- ⚪ `src/lib/insert.ts:223`, the edge space rule for nit 4 keys on `math.block`, which is the page's layout flag and also wants whitespace outside both `$` (`isBlockMath`, `src/lib/spans.ts:675`). Typst decides display mode by the spaces inside only, so `Wzór $ x $.` and `($ x $)` are display math that the rule skips. Run results: `Wzór $ «x »$.` gives `$ alpha|$.`, `Wzór $ x |$.` gives `$ x alpha|$.`, and `Wzór $| x $.` gives `$alpha| x $.`, all three now inline, which AC-10 rules out. Decide from the source instead: whitespace right after the opening `$` and right before the closing one.
- ⚪ `docs/specs/0013-math-symbol-entry/index.md:34` and `:70`, AC-9 and D11 still say code keeps the glyph as is, while `ac6df06` writes `sym.<name>` there (only the Review fixes note says so). AC-10 (`:35`) and the comment at `src/lib/insert.ts:196` still say no space is ever added next to a `$`, while the block rule from `5870824` writes one in `$| x $`. The behaviour is right, the wording is stale. Bring the criteria in line during `/sync`, and add a code row to the insertion example table.
- ⚪ `src/lib/shell/SymbolDialog.svelte:179`, after up or down, left and right stay with the grid until a character is typed. Clicking into the search box, or Home and End, moves the text caret but does not hand left and right back. This follows AC-6 as written. Resetting `inGrid` on a click in the box would match what the student just did.

### Checked and found sound

- No `AGENTS.md` invariant is touched. The page still writes nothing to disk, `record_recent_symbol` still refuses an unknown name before the file is read and keeps unknown keys, and the skipped write compares against the stored value, so a list that needs cleaning (a retired name, a duplicate) is still written. No new app string was needed, and `src/bindings.ts` and the message files are unchanged in this range.
- `isolateHistory.of("full")` is the right annotation for "never joined before or after".
- The escape rule errs on the safe side (a few cases wider than Typst's lexer, noted in the spec), honours a backslash the student already typed, and leaves raw text, strings, comments, and an unclosed `$` alone.
- The combobox, listbox, and option roles match what the keys do. The toggle buttons say which tab is shown and say "none" during a search, which a tablist could not.
- `contextAt` runs once per insertion, not per keystroke, so the walk from the top of the note costs nothing that matters.

### Test coverage

Signal: `configured`. Every fix came with tests, and the escape rule is covered from both sides (Vitest for the page rule, Rust for what Typst reads). Three gaps match the findings above: no test puts the caret flush after an embedded expression or after a `;` or a closed block on a statement line, no span test scans a window that starts inside code, and no insertion test has display math with punctuation right after the closing `$`.

### Not done

No app code, test, spec, or `docs/scope/scope.md` was changed in this run. The `Review it` box in the scope stays for the main session.

### Re-review resolution

Both Minor regressions and Nits 1–2 from the re-review are fixed on `feat/math-symbol-entry`:

- **Minor 1 (`src/lib/spans.ts:550`, caret right after embedded expression / ended statement line)** → fixed in `1da28da` (`fix(spans): settle embedded expressions and statement lines at caret`). `ModeTracker.caretMode()` settles `"inline"` and `"after-block"` to the enclosing frame's mode (keeping `"start"` and `"line"` in code), `line` statements end at `;` or `\n`, and `content` blocks inside `line` pop cleanly while `}` / `]` transition parent `line` frames through `"after-block"`. Covered by 14 regression assertions in `src/lib/insert.test.ts`.
- **Minor 2 (`src/lib/spans.ts:561,570`, dirty windows starting in code & URLs before math)** → fixed in `dee79b9` (`fix(spans): seed code mode for dirty windows and skip markup URLs`). Extracted shared `walkModes`, seeded `scanProtected` when `[from, to)` contains `"` or `http://`/`https://` (zero pre-window overhead on normal prose notes), protected open strings/raw/comments crossing `from`, and matched `contextAt`'s markup `http://`/`https://` skip. Covered by windowed code/call/URL regression tests in `src/lib/spans.test.ts`.
- **Nit 1 (`src/lib/insert.ts:223`, display math followed by punctuation)** → fixed in `b32cbf9` (`fix(math): detect display math delimiters from inner spaces`). `symbolInsertion` detects display math from whitespace immediately inside both `$` delimiters (`/\s/u`) instead of `math.block`.
- **Nit 2 (`docs/specs/0013-math-symbol-entry/index.md:34,35,70`)** → updated `AC-9`, `AC-10`, `D11`, the insertion examples table, and `insert.ts` doc comments in `b32cbf9`.
- **Nit 3 (`src/lib/shell/SymbolDialog.svelte:179`)** → kept as written per `AC-6`.

All 8 checks pass after `b32cbf9`: `bun run check` (0 errors, 0 warnings), `bun run lint`, `bun run format:check`, `bun run test` (52 files, 1055 tests), `bun run build`, `bun run rust:fmt:check`, `bun run rust:clippy`, and `bun run rust:test` (265 tests).
