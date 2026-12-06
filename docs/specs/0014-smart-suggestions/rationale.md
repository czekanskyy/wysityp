# 0014. Smart suggestions for Typst and math: rationale

## Context

Scope feature 13 (smart suggestions for Typst and math) is the second editor feature in Release 2, sitting right after feature 7 (math symbol entry, spec 0013). Students taking STEM lecture notes in Typst already have live rendered prose and math, a symbol picker dialog (`Ctrl+Alt+M`), and a full settings and shortcut system (spec 0010). What is missing is inline keyboard speed while typing: completing Typst `#` functions and lecture blocks without memorizing argument names, turning familiar LaTeX math names (`\alpha`, `\leq`, `\frac`) or partial Typst math names into valid Typst without opening a dialog, and citing earlier headings, labels, or figures across a lecture folder with `@`.

Four real constraints in the codebase shape the design:

- **Fast typing must never be hijacked.** A student typing `$x + y = n$` or `\\` inside aligned equations or writing ordinary Polish prose cannot afford a popup that steals `Enter`, `Tab`, or `Space` on single letters or line breaks.
- **Typst source is the truth and the page never touches disk.** Any workspace wide `@` reference scan must run in Rust behind `AccessGate` (`src-tauri/src/access.rs`), and other `.typ` files on disk must never be silently edited behind the student's back.
- **Bundled Typst `0.15.1` already holds the exact truth.** Spec 0013 proved that hand lists drift from Typst (`8` of `137` prototype symbol names failed to compile in Typst `0.15.1`). Both `typst-library 0.15.1` and `typst-syntax 0.15.1` are already compiled into `src-tauri`.
- **CodeMirror 6 `basicSetup` is already live across three views.** `src/lib/editor.ts` mounts one persistent CodeMirror 6 instance that reparents between `.pane-src` and `.pg-sheet` (`--pz` scaled A4 sheet in `page` view, spec 0012), already loads `basicSetup` (which silently includes `autocompletion()` and `completionKeymap`), and runs `Prec.highest` keymaps for list continuation and indentation (`runStructure`).

## Options considered

### Option 1: CodeMirror `@codemirror/autocomplete` with pure TypeScript ranking over Rust engine and AST data (chosen)

Use CodeMirror 6's native `@codemirror/autocomplete` tooltip, ARIA listbox, and snippet placeholder machinery, configured inside a reconfigurable `suggestCompartment`. Back it with two small Rust modules: `completions.rs` reading global and math scopes once from bundled `typst-library`, and `refs.rs` indexing the live buffer and open workspace `.typ` files with `typst-syntax`. Run all context detection, Polish folding, `recent_symbols` boosting, LaTeX matching, and `@` tier ranking in one pure TypeScript module (`src/lib/suggest.ts`) passing `filter: false` to CodeMirror.

**Pros**:
- Zero new third party crates or npm packages (`@codemirror/autocomplete` is already in `bun.lock` under `codemirror`, promoted to a direct dependency).
- Full WAI ARIA combobox and listbox semantics, viewport flipping, info pane positioning, and snippet tab stops come battle tested from CodeMirror 6.
- `src/lib/layers.ts` already yields `Esc` to `.cm-tooltip` inside `.cm-editor`, so overlay priority works cleanly out of the box.
- Every Typst function, operator, and symbol matches the exact bundled engine, and all ranking logic is unit testable in plain Node Vitest without a browser.

**Cons**:
- Requires careful keymap coordination with `basicSetup`'s built in `completionKeymap` and `editor.ts`'s existing `Prec.highest` `runStructure` keymap.
- Passing `filter: false` means maintaining our own `CompletionResult.update` and match highlight helper instead of using CodeMirror's default `FuzzyMatcher`.
- Inspecting `typst-library` scopes and `typst-syntax` CST/AST nodes relies on crate APIs that may need minor adjustments on a future Typst upgrade.

### Option 2: Hand curated static JSON catalogs in TypeScript with regex reference scanning

Maintain static JSON files of Typst functions and operators in `src/lib/`, and send file lists or run regex scans for `<label>` and headings without inspecting `typst-library` or `typst-syntax`.

**Pros**:
- Fewer Rust modules and no `typst-library` scope inspection code.
- Slightly smaller initial Rust surface.

**Cons**:
- Static function lists drift from the bundled Typst version just as the prototype symbol list did in spec 0013.
- Regex scanning misreads `<label>` and headings inside raw code blocks, comments, and strings, and cannot reliably locate the exact end offset of multi line `#figure(...)` calls for atomic `<slug>` insertion.
- Still needs Rust IPC anyway to read workspace files safely under the disk invariant.

### Option 3: Custom Svelte popup component instead of `@codemirror/autocomplete`

Build a standalone Svelte floating listbox component (similar to `SelectionToolbar.svelte`), positioning it manually from `coordsAtPos` and implementing custom snippet placeholder tracking inside CodeMirror `StateField`s.

**Pros**:
- Full Svelte template control over popup markup without DOM helper functions.
- No interaction with `basicSetup`'s built in `autocompletion()`.

**Cons**:
- Reinvents tooltip positioning, viewport flipping, side info card placement, scroll into view, ARIA `aria-activedescendant` wiring on `contentDOM`, and snippet placeholder range mapping (`MapMode.TrackDel` across edits) that `@codemirror/autocomplete` already solves and tests thoroughly.
- Would still have to disable `basicSetup`'s `autocompletion()` and `completionKeymap` anyway to avoid competing `Ctrl+Space` handlers.

### Option 4: Embed a full Typst LSP (`tinymist`) as a sidecar process

Bundle or spawn a Typst language server for completions, diagnostics, and workspace indexing.

**Pros**:
- Gives deep semantic analysis (user `#let` types, package exports, cross file symbol resolution).

**Cons**:
- Massively heavier binary footprint, lifecycle management, and IPC complexity for a skateboard release.
- Does not solve WYSITyp's specific needs (Polish diacritic folding, LaTeX `\name` aliases, `recent_symbols` integration, atomic local auto labelling of unlabelled headings and figures) without a custom layer on top anyway.

## Rationale

Option 1 fits every force in Context with the smallest number of moving parts.

First, reusing `@codemirror/autocomplete` avoids reinventing snippet field mapping, fixed viewport positioning across `.pg-sheet` zoom levels, and WAI ARIA listbox attributes on `contentDOM`. Direct inspection of `node_modules/codemirror/dist/index.js` and `node_modules/@codemirror/state/dist/index.js` confirms that `basicSetup` calls `autocompletion()` with an empty config `{}`: passing our own `autocompletion({ defaultKeymap: false, ... })` inside `suggestCompartment` triggers zero `combineConfig` merge conflicts and cleanly reconfigures `activateOnTyping` whenever `Settings.autocomplete` toggles. Swallowing `"Ctrl+Space"` inside `keysExtension` (the exact pattern `HISTORY_DEFAULTS` already uses for `Ctrl+Z` and `Ctrl+Y`) ensures `basicSetup`'s lower precedence `completionKeymap` never leaks through when `trigger-suggest` is rebound or cleared.

Second, computing our own ranking in `src/lib/suggest.ts` with `filter: false` solves four requirements that CodeMirror's default `FuzzyMatcher` cannot express cleanly: Polish diacritic folding (`foldPolish`), case sensitive LaTeX aliases (`\Delta` versus `\delta`), strict `recent_symbols` ordering, and strict four tier `@` scoping (current note labels, current note unlabelled headings/figures, `#include`/`#import` files, other folder files).

Third, reading functions, math operators, and docs from `typst-library` in Rust mirrors `src-tauri/src/symbols.rs` (spec 0013) with `OnceLock` so it never blocks compiles, while `typst-syntax::parse` in `refs.rs` parses lossless CST nodes in under a millisecond to find exact UTF-8 byte offsets for headings (before trailing whitespace, comments, and CRLF) and multi line `#figure(...)` calls even while the note has syntax errors mid sentence. Keeping cross file workspace scanning read only (existing `<label>`s only) protects unopened notes on disk while giving instant one undo auto labelling inside the active note.

## Verified engine and CodeMirror facts

Facts verified directly against the installed crate sources and `node_modules` on 2026-12-06 so `/develop` does not have to rediscover them:

- **`typst-library 0.15.1`**:
  - `Library::builder().build()` requires `use typst::LibraryExt;` (matching `src-tauri/src/symbols.rs`) and exposes `library.global.scope().iter()` and `library.math.scope().iter()`, yielding `(&EcoString, &Binding)`.
  - `Binding::deprecation()` identifies deprecated items to skip; `Binding::read()` returns `&Value`.
  - `Value::Func(func)` exposes `func.params()` (`ParamInfo` with `name()`, `positional()`, `named()`, `variadic()`, `required()`) and `func.docs() -> Option<&'static str>`.
  - `Value::Type(ty)` exposes `ty.constructor() -> StrResult<Func>`, `ty.docs() -> &'static str`, and `ty.scope()`.
  - `calc` module scope exposes both `Value::Func` math functions (`calc.sin`, `calc.abs`, and so on) and `Value::Float` constants (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf`, mapped as `kind: "constant"`).
  - `library.math.scope()` defines math functions (`frac`, `sqrt`, `root`, `binom`, `vec`, `mat`, `cases`, `abs`, `norm`, `lr`, `cancel`, `accent`, `cal`, `bb`, `bold`, `upright`, and so on) as `Value::Func`, math text operators (`sin`, `cos`, `lim`, `det`, `dif`, `log`, `ln`, `max`, `min`, `tg`, `ctg`, and so on) and the 5 spacings (`thin`, `med`, `thick`, `quad`, `wide`, classified explicitly as `"spacing"`, with all other `Value::Content` bindings classified as `"operator"`) as `Value::Content`, and symbols as `Value::Symbol` (skipped here because `list_symbols` already returns every symbol variant and glyph).
  - Raw `func.docs()` contains internal Typst doc markup (`@reference:...`, `#short-or-long[a][b]`, `= Example`, fenced example blocks) that `completions.rs` strips to produce clean single paragraph summaries.
- **`typst-syntax 0.15.1`**:
  - `typst_syntax::parse(source)` returns a lossless `SyntaxNode` tree where sibling `node.len()` values sum to exact UTF-8 byte offsets. For `= Heading @`, the caret sits at `caret_byte == end_byte`, so unlabelled caret exclusion checks `start_byte <= caret_byte && caret_byte <= end_byte` inclusively.
  - Typed AST casts via `node.cast::<T>()` provide `ast::Label::get()`, `ast::Heading::body()` and `depth()`, `ast::FuncCall::callee()` and `args()`, `ast::Named::name()` and `expr()`, `ast::ModuleImport::source()`, `ast::ModuleInclude::source()`, and `ast::Str::get()`.
  - `typst_syntax::is_valid_label_literal_id` accepts `is_id_continue(c) || matches!(c, ':' | '.')`, so ASCII lowercase `[a-z0-9-]+` slugs are always valid Typst label literals.
- **`codemirror 6.0.2` and `@codemirror/autocomplete`**:
  - `basicSetup` includes `autocompletion()` (with `{}`) and `keymap.of([..., ...completionKeymap, ...])`.
  - Returning `{ from, to, options: [], filter: false }` from `CompletionResult.update` (instead of `null`) when the trigger no longer matches or yields zero candidates lets `CompletionDialog.build` and `CompletionState.update` close the popup synchronously in the same transaction and reset the source to `State.Inactive`, avoiding the 50 ms pending/disabled state and preventing explicit `Ctrl+Space` from reopening stale completions.
  - CodeMirror's `baseTheme` injects `.ͼN.cm-tooltip { z-index: 500 }` at runtime with specificity `(0, 2, 0)`. Styling `.cm-editor .cm-tooltip.cm-tooltip-autocomplete` and `.cm-editor .cm-tooltip.cm-completionInfo` (specificity `(0, 3, 0)`) ensures `z-index: 66` reliably wins over `500` and stays below `--z-pop` (`70`), `--z-menu` (`80`), and `--z-toast` (`90`).
  - `Snippet.parse` matches `/[#$]\{(?:(\d+)(?::([^{}]*))?|((?:\\[{}]|[^{}])*))\}/`, meaning BOTH `${...}` and `#{...}` open snippet fields unless literal braces are escaped as `\{` and `\}`.
  - `nextSnippetField` clears `ActiveSnippet` when moving to the final tab stop; because snippet field navigation dispatches a non empty selection without `docChanged`, `editor.ts` uses public `@codemirror/autocomplete` APIs (`completionStatus(state) !== null || hasNextSnippetField(state) || hasPrevSnippetField(state)`) rather than internal `snippetState` in both `dispatchTransactions` and `emitSelectionNow`, clearing any already visible `SelectionToolbar` when completion opens. Custom `Completion.apply` handlers attach `pickedCompletion.of(completion)` alongside `Transaction.userEvent.of("input.complete")` (plus `isolateHistory.of("full")` on atomic two edit `@` reference transactions).
  - `src/lib/layers.ts` already checks `editor.querySelector(".cm-tooltip") !== null` in `fieldTakesEscape`, so keeping CodeMirror's tooltip inside `.cm-editor` gives correct `Esc` precedence automatically.
  - `ModeTracker` in `src/lib/spans.ts` flips `LINE_KEYWORDS` (`#se` → `#set`, `#if`, and so on) into `mode === "code"`, so `detectTrigger` checks for a leading `#` (after an even number of backslashes) in `"code"` too, keeping `#` keywords on `kind: "hash"` (`1+` chars) rather than flipping to `kind: "code"` (`2+` chars).
- **Shortcut validation gap**:
  - `src/lib/shortcuts.ts` (`keyOfCode`, `isShortcutKey`, `isReserved`) and `src-tauri/src/settings/keys.rs` (`is_shortcut_key`, `is_reserved_shortcut`) currently reject `"Space"` (in fact `keys.rs` test `shortcut_rules_follow_the_spec` explicitly lists `"Ctrl+Space"` in `bad`). Both files must add `"Space"` and reserve `Alt+Space`.
