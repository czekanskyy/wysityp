# 0013. Math symbol entry

**Date**: 2026-12-04
**Status**: In Progress

## Summary

This spec finishes scope feature 7 (Math editing) with symbol entry. A student opens a symbol picker from the toolbar, the command palette, or a shortcut. The student finds a symbol by its Typst name, its character, a Polish or English word, or a LaTeX name, and inserts it with Enter. Inside math the Typst name goes in (`alpha`). Everywhere else the character goes in (`α`). The full symbol list is read from the Typst engine the app bundles, so every name the picker offers compiles. A small hand made catalog adds the tabs, the Polish and English search words, and the LaTeX names on top. Recently used symbols get their own tab. Completion popups and typed name conversion stay with feature 13 (smart suggestions), which reuses the symbol data built here.

The owner settled the four open questions on 2026-12-04 (D1 to D4 in the decision table): the engine list plus a catalog, LaTeX names in search only, recent symbols kept in settings, and `Ctrl+Alt+M`.

## Requirements

**User stories**:
- As a student writing an equation in a lecture, I want to find a symbol by a word I know (Polish, English, or LaTeX) and drop it in with one key, so that I do not have to remember the exact Typst name.
- As a student writing prose, I want the same picker to put the plain character into my text, so that `→` or `≈` reads correctly outside math.
- As a student who uses the same few symbols all semester, I want my recent symbols one click away, so that the picker gets faster the more I use it.

**Acceptance criteria** (each criterion is tested in the native window, `bun run tauri dev`, at `1440 × 900` and at `760 px` wide, in Polish and English, in light and dark themes):

*Opening the picker*
- **AC-1**: The toolbar Symbol button (Insert section), its entry in the toolbar ⋯ overflow menu, the palette command "Wstaw symbol…" / "Insert symbol…", and the `insert-symbol` shortcut each open the symbol dialog when a note is open in the editor, in `source`, `split`, and `page` view. The toolbar button is enabled and no longer shows the "Wkrótce" / "Coming soon" tooltip. On the start page, on the welcome page, or with no editor, the action does nothing.
- **AC-2**: The dialog uses the shared `Dialog` component with the class `sym`. It shows the omega `symbol` icon, the title "Wstaw symbol" / "Insert symbol", the subtitle from *Copy*, a search box that has focus on open, a row of tabs, a body with a 7 column symbol grid and a 184 px detail panel, and a foot with the key hint, a Cancel button, and a primary Insert button. Sizes follow *Measurements and tokens*.
- **AC-3**: The tabs are Ostatnie / Recent, then the six catalog categories in this order: Greckie / Greek, Operatory / Operators, Relacje / Relations, Strzałki / Arrows, Zbiory i logika / Sets and logic, Analiza i inne / Analysis and more. The dialog opens on Ostatnie when the recent list has at least one symbol, otherwise on Greckie. Clicking a tab clears the search and shows that tab. An empty Ostatnie tab shows the `sym_recent_empty` hint instead of a grid. The tabs are toggle buttons in a `group` named by `sym_tabs_label`, with `aria-pressed` on the shown tab, so each is a Tab stop and a query presses none.
- **AC-4**: Each grid cell shows the glyph above its Typst name, with the name as the cell's `title`. Hovering a cell or moving to it with the keyboard selects it. The detail panel shows the selected symbol: a large glyph, the Typst name, and rows for Matematyka / Math (`$name$`), Tekst / Text (the glyph), Unicode (`U+XXXX`, code points joined by a space), and LaTeX (`\name`, only when the catalog knows one). With nothing selected it shows `sym_detail_empty`.

*Finding a symbol*
- **AC-5**: Typing in the search box searches the whole engine symbol list, not only the catalog. A symbol matches when the folded query (lower case, Polish letters folded by `foldPolish`) is part of its Typst name, equals its glyph, is the start of one of its Polish or English catalog words, or is the start of its LaTeX name with or without a leading `\`. Results rank exact name first, then name prefix, then catalog word or LaTeX match, then a LaTeX match only in another letter case, then name substring. LaTeX names are case sensitive, so `\Delta` ranks `Delta` first and `\delta` ranks `delta` first. At most 140 results show (20 rows). While a query is present no tab is selected. No match shows `sym_empty` with the query. Examples: `calka` and `całka` find `integral`, `strzalka` finds the arrows, `\leq` and `leq` find `lt.eq`, `α` finds `alpha`, `RR` finds `RR`.
- **AC-6**: The first cell is selected each time the visible list changes. Arrow keys move the selection by one cell (left and right) or one row of 7 (up and down) and keep it in view. While the search box holds text, left and right move the text caret instead, until up or down moves into the results. From then on left and right move the selection too, until the next typed key, a tab click, or the next open. Enter, a double click on a cell, or the Insert button inserts the selected symbol and closes the dialog. Esc, Cancel, the close button, or the `insert-symbol` shortcut closes it without inserting. Closing either way returns focus to the editor with its selection unchanged. The search box keeps focus while arrows move the selection: it is a `combobox` (`aria-expanded="true"`, `aria-autocomplete="list"`) and carries `aria-controls` for the grid (`role="listbox"`) and `aria-activedescendant` for the selected cell (`role="option"`, `aria-selected`).
- **AC-7**: While the dialog is open it owns the keyboard. Window shortcuts such as `Ctrl+S`, `Ctrl+P`, `Ctrl+N`, and the format chords do nothing. `insert-symbol` closes the dialog. `Ctrl+J` is swallowed (`preventDefault`) so WebView2 never opens its downloads view, matching spec 0012 AC-19.

*Inserting*
- **AC-8**: When the main selection sits inside one closed math span (inline or block, `span.kind === "math" && span.closed`, both ends strictly between the span's `$` delimiters) and not inside a math string, the Typst name replaces the selection. A space goes before the name when the character before it is a letter, a digit, `.`, `)`, `]`, or `}`. A space goes after the name unless the character after it is whitespace, `$`, the end of the document, `_`, `^`, `'`, `,`, `;`, `)`, `]`, or `}`. The caret lands after the inserted text. See the examples in *Critical test scenarios*.
- **AC-9**: In a code expression (`at.mode === "code" && end.mode === "code"`, such as `#let x = |`, `#{|}`, `#box(|)`, or right after `#`), `sym.<name>` goes in instead of the glyph, with the AC-8 spacing rules (or no leading space right after `#`, plus `;` after the name when the next character continues a `#` expression). Everywhere else the glyph replaces the selection with no added spaces: in prose, headings, lists, content blocks inside math (`$#box[|]$`), raw (code) spans, an unclosed `$`, a math string (an odd number of unescaped `"` between the span start and the caret), and a selection that leaves the math span. In plain markup (prose, headings, lists, a `[…]` content block) a glyph that Typst would read as markup gets a backslash before it, so the note shows that character and nothing else changes: always for `` \ $ # * _ ` ~ @ < [ ] " ' ``, and for `= + - / . ?` only where Typst reads them as a marker or shorthand (a line start before a space for `=`, `+`, `-`, and `/`, `--`, `-?`, `-` before a digit, `//`, `/*`, `*/`, `...`, and `1.` at a line start). A backslash the student already typed right before the caret escapes the glyph by itself. Raw text, strings, comments, and an unclosed `$` keep the glyph as is.
- **AC-10**: An insertion is one undo step (`isolateHistory.of("full")`), never flips inline math into block math or back (inline math never gets added whitespace next to `$`; display math with whitespace inside both `$` delimiters preserves a boundary space next to a replaced or adjacent `$` and keeps the caret before a preserved closing space), leaves the rest of the source untouched, and returns focus to the editor. The live render and math preview update the way they do for typing.

*Symbol data*
- **AC-11**: The Rust command `list_symbols` returns every symbol variant of the Typst version the app bundles, in Typst's own order, as `{ name, glyph }` with the full dotted name (`arrow.r.long`). It leaves out deprecated symbols and variants, and glyphs that are invisible (whitespace, control, or format characters such as `zwj`, `wj`, and the `space` family). Emoji are not part of the list. Every listed name compiles inside math.
- **AC-12**: The catalog `src/lib/symbolCatalog.json` lists each tab symbol once, in tab order, with its category, its Polish words, its English words, and its LaTeX name when one exists. Every catalog name exists in `list_symbols` and is not deprecated, which a Rust test checks on every build. The eight prototype names that are not valid in Typst 0.15 are corrected or dropped (see *Recorded differences from the prototype*). `src/lib/symbols.ts` loads the engine list once per app run, joins the catalog onto it, and exports the joined list and a pure search function for feature 13 to reuse.

*Recent symbols*
- **AC-13**: Each insertion records the symbol's Typst name in the settings file under `recent_symbols`: newest first, no duplicates, at most 14. The list survives a restart. The key follows spec 0010's settings rules. The writer refuses a name that is not in Rust's symbol list, returns an error, and leaves the file byte for byte unchanged (spec 0010 AC-8). Every write keeps the keys it does not know (spec 0010 AC-9). Reading never writes. A missing key, a value that is not an array, or an array holding anything other than strings reads as the default `[]` and stays on disk. A string that is not a known name is skipped on read and the rest of the list is kept, the way `recent_files` drops a missing file, because a Typst upgrade can retire a name. The next insertion writes a fresh list built from what was read. The key has no control in the settings modal.

*Shortcut*
- **AC-14**: `insert-symbol` is an ordinary window action in `ACTION_SPECS` with the default chord `Ctrl+Alt+M`. It shows in the palette, the shortcut sheet, and Settings › Skróty klawiszowe, where it can be changed or cleared like any other action. `Ctrl+Shift+S` stays Save as. When the chord is cleared, the toolbar tooltip shows the label alone.

*Responsive, themes, size, motion, copy*
- **AC-15**: In light and dark themes (with `system` still leaving `data-theme` off `html`), at UI sizes `s`, `m`, and `l` (the dialog already scales with `--ui-zoom` through `dialog.dlg`), at `760 px` wide (the 640 px dialog fits with its 16 px gutters), and with `prefers-reduced-motion: reduce`, every surface matches *Measurements and tokens*. Every new string exists in both `messages/pl.json` and `messages/en.json` and switches live on a locale change.

## Decision

**Chosen option**: Option 1, an engine generated symbol list with a hand made catalog on top (owner, 2026-12-04). Rust reads the bundled Typst library's `sym` module once and sends the page every visible, non deprecated symbol. The page joins a small JSON catalog onto that list for tabs, Polish and English words, and LaTeX names. One pure function decides what an insertion writes (name in math, glyph elsewhere). The picker is a new dialog on the shared `Dialog` component. Recent symbols are a capped list in the settings file, written by Rust.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.agents/skills/tauri-v2/`) · `typst` (`lucifer1004/claude-skill-typst`, `.agents/skills/typst/`)

### Decisions

| # | Decision | Status | Choice and basis |
|---|---|---|---|
| D1 | Where the symbol list comes from | Decided (owner, 2026-12-04) | The full list is read from the bundled Typst library, with a small hand catalog on top for tabs and search words. A hand list only was rejected: 8 of the prototype's 137 names are wrong in Typst 0.15, and a generated list cannot drift from the engine. |
| D2 | LaTeX names | Decided (owner, 2026-12-04) | The picker search also matches LaTeX names (`\alpha`, `leq`), and the detail panel shows them. Turning typed `\alpha` into `alpha` waits for feature 13, which owns suggestions as you type. |
| D3 | Where recent symbols live | Decided (owner, 2026-12-04) | The settings file key `recent_symbols`, 14 names, kept across restarts and governed by spec 0010's read and write rules. Memory only was rejected because a student reuses the same symbols all semester. |
| D4 | Default shortcut | Decided (owner, 2026-12-04) | `Ctrl+Alt+M`. It sits next to `Ctrl+M` (inline math), is not an AltGr letter in the Polish layout, so spec 0010 does not reserve it, and no other default uses it. |
| D5 | What an insertion writes | Decided | The Typst name inside math, the glyph elsewhere. The prototype dialog subtitle says so (`design/prototype/js/popups.js`, `symbolsDlg`). |
| D6 | `Ctrl+Shift+S` | Decided | It stays Save as (spec 0009 line 19, spec 0010 line 203 and Follow-up). |
| D7 | Polish and English search words | Decided | The prototype searches Polish words (`SYN` in `symbolsDlg`). The app speaks both languages (AGENTS.md), so the catalog carries both. |
| D8 | No completion popup and no typed name conversion | Decided | Feature 13 owns suggestions as you type (scope, Release 2 intro). This spec only exports the data and the search. |
| D9 | Recent list shape | Decided | Newest first, no duplicates, 14 names, from `insertSymbol` in `design/prototype/js/app.js`. |
| D10 | Spacing around an inserted name | Assumed | The AC-8 rules. They keep the name a separate Typst identifier, stop it from becoming a function call before `(`, keep `_` and `^` attachments, and never touch the `$` delimiters, which decide inline or block display in the Typst 0.15 parser. |
| D11 | Raw spans, math strings, unclosed `$`, code, markup | Assumed, corrected after review (2026-12-05, 2026-12-06) | In code expressions (`#let x = |`, `#{|}`, `$#|$`), `symbolInsertion` writes `sym.<name>` (adding `;` right after `#` when the next character continues the expression). Elsewhere the glyph goes in. About ten listed glyphs (`$`, `#`, `*`, `_`, `` ` ``, `\`, `~`, `@`, `<`, quotes, and `= + - /` at a line start) are Typst markup, so in plain markup they get a backslash where Typst would read them as markup (AC-9), which Typst accepts for every character. In raw text, strings, comments, and an unclosed `$` the glyph goes in as is, since a backslash would be visible text there or a syntax error. `src/lib/markupEscapes.json` lists the characters, `src/lib/markupEscapeCases.json` the contextual cases, and Rust tests check both, and every listed glyph, against the Typst parser. |
| D12 | Glyph font | Assumed | A new `--font-math` token: `"Cambria Math", "Segoe UI Symbol", math, serif`. The prototype's New Computer Modern Math is not installed on Windows and the webview cannot see the fonts bundled for Typst. |
| D13 | One category per catalog symbol | Assumed | The prototype lists `infinity`, `diff`, and `nabla` in two tabs. Each now sits once, in Analiza i inne. |
| D14 | Opening tab | Assumed | Ostatnie when it has symbols (prototype), Greckie when it is empty, so a first open never shows an empty grid. |
| D15 | Keyboard ownership while open | Assumed | The dialog owns the keyboard the way the New note dialog does (`newNoteOpen` in `onWindowKey`), so `Ctrl+S` cannot save behind it. |
| D16 | Which Typst library instance lists symbols | Assumed | `symbols.rs` builds its own `Library` once and caches the list. Listing never waits for the engine lock that compiles use. Both come from the same pinned crate, so the lists match. |
| D17 | Emoji | Assumed | Left out. Typst's `emoji` module is a different feature and would double the list. |

## Feature design

### Components and what changes

| File | Change |
|---|---|
| `src-tauri/src/symbols.rs` (new) | Builds the symbol list from `typst_library::Library` once (`OnceLock`): reads the `sym` module scope in order, walks each `Symbol`'s variants, joins modifiers with `.`, drops deprecated bindings and variants, and drops invisible glyphs. Exposes `list()` and `is_known(name)`. Unit tests, plus the catalog test that reads `src/lib/symbolCatalog.json` with `include_str!`. No new crate. |
| `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` | Registers `list_symbols`, `list_recent_symbols`, and `record_recent_symbol` with `tauri-specta`, which regenerates `src/bindings.ts`. |
| `src-tauri/src/settings.rs` | Adds `RECENT_SYMBOLS_KEY = "recent_symbols"` and `RECENT_SYMBOLS_LIMIT = 14`, with `record_recent_symbol` and `list_recent_symbols` built on the `record_global_recent` and `list_global_recent` pattern (`string_list`, `strings_value`, `load_file`, `save_file`). Every other key in the file is kept. |
| `src/lib/symbolCatalog.json` (new) | The hand catalog: categories in tab order and one entry per tab symbol (see *Data model sketch*). |
| `src/lib/symbols.ts` (new) | `SymbolEntry`, `SymbolCategory`, `loadSymbols()` (one cached promise that calls `list_symbols` and joins the catalog), `searchSymbols(entries, query, limit)`, `categorySymbols(entries, category)`, `codePointLabel(glyph)`. Pure apart from `loadSymbols`. Covered by `src/lib/symbols.test.ts`. |
| `src/lib/insert.ts` | Adds the pure `symbolInsertion(doc, from, to, spans, entry)` next to `dollarEdit`. Covered in `src/lib/insert.test.ts`. |
| `src/lib/editor.ts` | Adds `insertSymbol(entry)` to `EditorHandle`. It reads `pageField` spans, calls `symbolInsertion`, dispatches one transaction with `userEvent: "input.symbol"`, and focuses the view. |
| `src/lib/shell/SymbolDialog.svelte` (new) | The picker: search box, tabs, grid, detail panel, foot. Owns its arrow, Enter, and double click handling. Calls `session.insertSymbol(entry)` and `session.closeSymbols()`. |
| `src/App.svelte` | Mounts `SymbolDialog` next to `NewNoteDialog`. |
| `src/lib/state/session.svelte.ts` | Adds `symbolsOpen`, `recentSymbols`, `openSymbols()`, `closeSymbols()`, `toggleSymbols()`, and `insertSymbol(entry)` (editor insert, then `record_recent_symbol`, then update `recentSymbols` from its result). Adds `case "insert-symbol"` to `perform`. Adds a `symbolsOpen` branch to `onWindowKey` before the general action path, like `newNoteOpen`. Loads `recentSymbols` once at boot with `list_recent_symbols`. |
| `src/lib/actions.ts`, `src/lib/actionLabels.ts` | Adds `insert-symbol` (`labelKey: "insert_symbol"`, `group: "format"`, `icon: "symbol"`, `key: "Ctrl+Alt+M"`, window owned) and the `insert_symbol` label key. |
| `src/lib/shell/EditorToolbar.svelte` | Removes `"symbol"` from `SOON_TOOLS`. The Symbol tool and its ⋯ entry call `session.perform("insert-symbol")` with the tooltip `tip(m.symbol(), session.shortcutFor("insert-symbol"))`. |
| `src/styles/tokens.css`, `src/styles/shell.css` | Adds `--font-math`. Adds `dialog.dlg.sym` and the `.sym-*` and `.sym-cell` rules from *Measurements and tokens*. |
| `messages/pl.json`, `messages/en.json` | The strings in *Copy*. |

### Data model sketch

**Settings file** (written only by Rust, spec 0006 and spec 0010):

| Key | Type | Default | Constraints |
|---|---|---|---|
| `recent_symbols` | array of strings | `[]` | Check: a JSON array whose entries are all strings. Anything else reads as `[]` and stays on disk (reading never writes). On read, strings that are not known names are skipped, duplicates dropped, and the list cut to 14. The writer accepts only a known name, refuses anything else with the file byte for byte unchanged, and keeps every key it does not know. Not shown in the settings modal. |

**Rust type** (exported to `src/bindings.ts`):

| Type | Fields | Notes |
|---|---|---|
| `SymbolInfo` | `name: String`, `glyph: String` | `name` is the full dotted Typst name. `glyph` is one or more code points (some variants add a variation selector). |

**Catalog file** `src/lib/symbolCatalog.json`:

```json
{
  "categories": ["greek", "ops", "rel", "arr", "sets", "misc"],
  "symbols": [
    { "name": "alpha", "category": "greek", "pl": ["alfa"], "en": ["alpha"], "latex": "alpha" },
    { "name": "integral", "category": "ops", "pl": ["całka"], "en": ["integral"], "latex": "int" },
    { "name": "lt.eq", "category": "rel", "pl": ["mniejsze lub równe"], "en": ["less or equal"], "latex": "leq" }
  ]
}
```

Words are lower case. `latex` is the command without `\`, or absent. The array order is the tab order.

**Page type** `SymbolEntry`: `{ name, glyph, category: SymbolCategory | null, pl: string[], en: string[], latex: string | null }`. A symbol not in the catalog has `category: null` and empty word lists. It shows only in search results.

**Session state** (memory only): `symbolsOpen: boolean` (default `false`), `recentSymbols: string[]` (loaded at boot, replaced by each `record_recent_symbol` result).

### API surface

| Function / command | Location | Inputs | Outputs | Errors and edge cases |
|---|---|---|---|---|
| `list_symbols` (Tauri) | `commands.rs` → `symbols::list()` | none | `Vec<SymbolInfo>` in Typst order, about 1,200 entries | Cannot fail at run time. The list is built once and cloned. |
| `list_recent_symbols` (Tauri) | `commands.rs` → `settings::list_recent_symbols` | none | `Vec<String>`, newest first | Missing key, a non array, or an array with a non string entry returns `[]`. Unknown names are skipped. Never writes. |
| `record_recent_symbol` (Tauri) | `commands.rs` → `settings::record_recent_symbol` | `name: String` | the updated `Vec<String>` | Unknown name returns an error and leaves the file byte for byte unchanged. Unknown keys are kept. The page ignores the error (the symbol is already inserted). |
| `loadSymbols()` | `src/lib/symbols.ts` | none | `Promise<SymbolEntry[]>`, cached | A failed call clears the cache so the next open retries. The dialog shows `sym_load_failed`. |
| `searchSymbols(entries, query, limit = 140)` | `src/lib/symbols.ts` | joined list, raw query | ranked `SymbolEntry[]` | Blank query returns `[]`. A leading `\` is dropped for the LaTeX match. |
| `categorySymbols(entries, category)` | `src/lib/symbols.ts` | joined list, category | catalog order | Unknown category returns `[]`. |
| `codePointLabel(glyph)` | `src/lib/symbols.ts` | glyph | `"U+03B1"`, or code points joined by a space | Upper case hex, at least 4 digits. |
| `symbolInsertion(doc, from, to, spans, entry)` | `src/lib/insert.ts` | document text, selection, `PageState.spans`, entry | `{ from, to, insert, caret }` | Applies AC-8 and AC-9. Never reads outside `doc`. |
| `EditorHandle.insertSymbol(entry)` | `src/lib/editor.ts` | `SymbolEntry` | `void` | One transaction on the main selection, then `focus()`. |

### Value sourcing

| Action / surface | Value produced or displayed | Source |
|---|---|---|
| Symbol grid and search results | name and glyph of every symbol | `list_symbols`, read from the bundled `typst-library` `sym` module |
| Tabs and their contents | category, order | `symbolCatalog.json` `categories` and `symbols` order |
| Tab labels, all copy | text | `messages/*.json` keys in *Copy* |
| Search by word | Polish and English words | catalog `pl` and `en` |
| Search and detail by LaTeX | LaTeX name | catalog `latex` |
| Ostatnie tab, opening tab | recent names | `session.recentSymbols`, from `list_recent_symbols` at boot and `record_recent_symbol` results |
| Detail Unicode row | `U+XXXX` | derived from the glyph by `codePointLabel` |
| Detail Math row | `$name$` | derived from the name |
| Name or glyph decision | inside math or not, and markup, code, string, raw, or comment | `pageField` spans in the editor state (`PageState.spans`), plus `contextAt` in `src/lib/spans.ts`, which walks the document from the top |
| Spaces around the name | neighbour characters | the document text either side of the selection |
| Toolbar tooltip, palette and sheet chord | shortcut text | `session.shortcutFor("insert-symbol")`, from `ACTION_SPECS` default and settings `keys` overrides (spec 0010) |
| Glyph font | font stack | `--font-math` in `tokens.css` |
| Glyph colour | colour | existing `--color-math` |

### Measurements and tokens

From `design/prototype/css/app.css` (Symbols block), mapped to app tokens:

| Element | Rule | Token or value |
|---|---|---|
| `dialog.dlg.sym` | width | `min(640px, calc(100vw - 32px))` |
| `.sym-top` | layout | flex, `gap: 8px`, `padding: 0 16px 8px` |
| `.sym-tabs` | layout | flex, `gap: 2px`, `padding: 0 14px 8px`, `overflow-x: auto`, no scrollbar, bottom border `--color-border` |
| `.sym-tabs button` | size and type | `height: 26px`, `padding: 0 9px`, `border-radius: 5px`, `500 12px var(--font-ui)`, muted text |
| tab hover / selected | background | `--color-hover` / `--color-accent-soft` with `--color-accent-soft-text` |
| `.sym-body` | grid | `grid-template-columns: minmax(0, 1fr) 184px`, `height: 330px` |
| `.sym-grid` | grid | `repeat(7, minmax(0, 1fr))`, `gap: 4px`, `padding: 10px`, `overflow: auto`, `align-content: start` |
| `.sym-cell` | box | `height: 54px`, `padding: 4px 2px`, `1px solid transparent`, `border-radius: 7px` |
| `.sym-cell` hover / selected | background, border | `--color-hover` / `--color-accent-soft` with border `color-mix(in srgb, var(--color-accent) 45%, transparent)` |
| `.sym-cell .g` | glyph | `21px/1 var(--font-math)`, `--color-math` |
| `.sym-cell .n` | name | `10px var(--font-mono)`, `--color-text-faint`, one line with ellipsis |
| `.sym-det` | panel | left border `--color-border`, background `--color-bg`, `padding: 14px`, column, `gap: 8px` |
| `.sym-det .big` | glyph box | `height: 84px`, `border-radius: 8px`, `--color-surface-raised`, border `--color-border`, `44px/1 var(--font-math)`, `--color-math` |
| `.sym-det .nm` | name | weight 600 |
| `.sym-det dl` | rows | grid `auto 1fr`, `gap: 4px 8px`, `12px`; `dt` muted; `dd` `11.5px var(--font-mono)`, `word-break: break-all` |
| `.sym-empty` | empty states | `grid-column: 1 / -1`, `padding: 30px`, centred, muted |
| `--font-math` (new) | font stack | `"Cambria Math", "Segoe UI Symbol", math, serif` |

Open and close motion is the existing `dialog.dlg` motion, which already honours reduced motion.

### Actions and shortcuts

| Action id | Owner | Default chord | Group | Icon | Label key | Palette | Shortcut sheet | Shortcut editor |
|---|---|---|---|---|---|---|---|---|
| `insert-symbol` | window | `Ctrl+Alt+M` (D4) | `format` | `symbol` | `insert_symbol` | yes | yes | yes |

`Ctrl+Alt+M` collides with no default. The window and editor defaults in `src/lib/actions.ts` use `Ctrl+Alt` with B, D, K, and R, and the format defaults in `formatShortcut` (`src/lib/toolbarActions.ts`) use `Ctrl+Alt` with 0 to 3 and F. It is not on the reserved list in `isReserved` (`src/lib/shortcuts.ts`) or spec 0010 (the reserved `Ctrl+Alt` letters are A, C, E, L, N, O, S, X, Z). `is_action_id` in `src-tauri/src/settings/keys.rs` checks the pattern only, so no Rust change is needed for the override.

Keys inside the dialog (not actions, not rebindable): arrows, Enter, Esc, double click, Tab between controls.

### Copy

Every new string for `messages/pl.json` and `messages/en.json`. Polish follows `design/prototype/js/popups.js` and `data.js` where the prototype has the text. Existing keys reused: `symbol` (toolbar label), `cancel`, and `dlg_close` (the dialog close label, `session.labels.dialogClose`).

| Key | Polish | English |
|---|---|---|
| `insert_symbol` | Wstaw symbol… | Insert symbol… |
| `sym_title` | Wstaw symbol | Insert symbol |
| `sym_sub` | W trybie matematycznym wstawiamy nazwę Typst, w tekście sam znak. | In math the Typst name goes in, in text the character itself. |
| `sym_search_placeholder` | Szukaj: alpha, strzałka, całka… | Search: alpha, arrow, integral… |
| `sym_search_label` | Szukaj symbolu | Search symbols |
| `sym_tabs_label` | Kategorie symboli | Symbol categories |
| `sym_grid_label` | Symbole | Symbols |
| `sym_cat_recent` | Ostatnie | Recent |
| `sym_cat_greek` | Greckie | Greek |
| `sym_cat_ops` | Operatory | Operators |
| `sym_cat_rel` | Relacje | Relations |
| `sym_cat_arr` | Strzałki | Arrows |
| `sym_cat_sets` | Zbiory i logika | Sets and logic |
| `sym_cat_misc` | Analiza i inne | Analysis and more |
| `sym_empty` | Brak symbolu „{query}”. Spróbuj nazwy z Typst, np. arrow. | No symbol matches “{query}”. Try a Typst name, such as arrow. |
| `sym_recent_empty` | Tu pojawią się symbole, które wstawisz. | Symbols you insert will show up here. |
| `sym_detail_empty` | Wskaż symbol, żeby zobaczyć jego nazwę w Typst. | Point at a symbol to see its Typst name. |
| `sym_detail_math` | Matematyka | Math |
| `sym_detail_text` | Tekst | Text |
| `sym_detail_unicode` | Unicode | Unicode |
| `sym_detail_latex` | LaTeX | LaTeX |
| `sym_hint` | Enter wstaw · ←→↑↓ wybór · podwójne kliknięcie wstawia | Enter inserts · ←→↑↓ choose · double click inserts |
| `sym_insert` | Wstaw | Insert |
| `sym_load_failed` | Nie udało się wczytać symboli. | Could not load the symbols. |

The catalog's Polish and English search words are data, not interface strings, so they live in `symbolCatalog.json` and not in the message files.

### Recorded differences from the prototype

- **Eight symbol names fixed**: the prototype uses names Typst 0.15 does not have. `plus.circle` becomes `plus.o`, `times.circle` becomes `times.o`, `diff` becomes `partial`, `sect` becomes `inter`, `planck.reduce` becomes `planck`, `angle.l` and `angle.r` become `chevron.l` and `chevron.r`. `sqrt` is a function, not a symbol, so it is dropped (the toolbar math tools cover roots).
- **Search covers every Typst symbol**: the prototype searches its 137 entries only. Here search covers the whole engine list. Tabs still show only the catalog.
- **Polish words fold diacritics and add English**: the prototype matches Polish words with diacritics only. Here `calka` finds `integral`, and English words such as `arrow` also match.
- **LaTeX row and LaTeX search**: new (D2).
- **Opening tab**: the prototype always opens on Ostatnie with a seeded list. Here a new student starts on Greckie, and Ostatnie fills as they insert.
- **No space after every name**: the prototype adds a space after each inserted name. Here the space follows the AC-8 rules, so `$alpha$` stays inline.
- **Shortcut**: the prototype's `Ctrl+Shift+S` stays Save as. The default here is `Ctrl+Alt+M` (D4).
- **Glyph font**: Cambria Math instead of New Computer Modern Math (D12).
- **One tab per symbol**: `infinity`, `partial`, and `nabla` appear once, in Analiza i inne (D13).

### Key invariants

- Typst source is the truth. The picker only inserts text through the editor. A note is written only by the existing save path.
- The page never touches disk. Recent symbols are written by Rust into the settings file, and every other key in that file is kept.
- Every name the picker can insert exists in the bundled Typst engine (AC-11, AC-12, and the Rust tests).
- An insertion never changes inline math into block math or back (AC-10).
- No network use. The symbol list comes from the bundled crate.
- Every new string exists in both message files. Catalog words for both languages live in one file.
- The symbol data and search stay free of UI code, so feature 13 can reuse them without the dialog.

### Security model

Local single user app with no new network or file path surface. `list_symbols` takes no input. `record_recent_symbol` accepts only a name that `symbols::is_known` finds, so a script cannot store arbitrary text in the settings file through it. Names read back from disk are checked the same way before the page sees them. Glyphs, names, and catalog words render as Svelte text nodes, never `{@html}`.

### Critical test scenarios

Insertion examples for `symbolInsertion` (`|` marks the caret before and after, entry `alpha` / `α`). Verifies **AC-8** to **AC-10**:

| Before | After |
|---|---|
| `$|$` | `$alpha|$` |
| `$x|$` | `$x alpha|$` |
| `$x |$` | `$x alpha|$` |
| `$|x$` | `$alpha |x$` |
| `$x_|$` | `$x_alpha|$` |
| `$a|(b)$` | `$a alpha |(b)$` |
| `$(a + b)|$` | `$(a + b) alpha|$` |
| `$ x | $` (block) | `$ x alpha| $` (still block) |
| `Wzór $ [x ]$.` (display) | `Wzór $ alpha| $.` (still display) |
| `#let x = |` (code) | `#let x = sym.alpha|` |
| `$#|x$` (after `#`) | `$#sym.alpha;|x$` |
| `Kąt |` (prose) | `Kąt α|` |
| `` `kod |` `` (raw) | `` `kod α|` `` |
| `$"tekst |"$` (math string) | `$"tekst α|"$` |
| `$x|` (unclosed) | `$xα|` |
| `Cena: |` (prose, entry `dollar` / `$`) | `Cena: \$|` |
| `|` at a line start before ` punkt` (entry `hyph.minus` / `-`) | `\-| punkt` |
| `a|b` (entry `hyph.minus` / `-`) | `a-|b` |

Other scenarios:
- Rust: `list()` holds `alpha` → `α`, `arrow.r` → `→`, and `lt.eq` → `≤`; has no deprecated name, no duplicate name, and no glyph made only of whitespace, control, or format characters; has more than 1,000 entries. Every catalog name is in `list()`. A note with every catalog name inside `$ $` compiles through the engine with no error. Verifies **AC-11**, **AC-12**.
- Rust: `record_recent_symbol` puts a name first, removes its older copy, caps at 14, refuses `not.a.symbol` with the file byte for byte unchanged, and keeps unknown settings keys. `list_recent_symbols` returns `[]` for `"recent_symbols": 5` and for `["alpha", 5]` and leaves both values on disk, and returns `["alpha"]` for `["alpha", "retired.name"]`. Verifies **AC-13**.
- Vitest: `searchSymbols` ranks `alpha` first for `alpha`, finds `integral` for `calka` and `całka`, `lt.eq` for `\leq`, `alpha` for `α`, returns `[]` for a blank query, caps at 140. Catalog shape: known categories only, unique names, lower case words, every category used. Verifies **AC-5**, **AC-12**.
- Component (jsdom): the dialog opens on Greckie with no recents and on Ostatnie with recents; arrows move by 1 and 7; Enter calls `insertSymbol` with the selected entry; a no match query shows `sym_empty`; the search box carries `aria-activedescendant`. Verifies **AC-2** to **AC-6**.
- Native window: open the picker from the toolbar, the ⋯ menu, the palette, and `Ctrl+Alt+M` in all three views; `Ctrl+S` does nothing while it is open; insert `≤` in prose and `lt.eq` inside `$ $`; restart and see it in Ostatnie; rebind and clear the chord in Settings. Verifies **AC-1**, **AC-7**, **AC-13**, **AC-14**, **AC-15**.

## Build plan

Skateboard: each milestone leaves the app building, tested, and usable, and lands as one logical commit.

1. **Symbol data and insertion core.** Add `src-tauri/src/symbols.rs` and the `list_symbols` command with its Rust tests, the catalog `src/lib/symbolCatalog.json` with the corrected prototype names and both word lists, the catalog and compile tests, `src/lib/symbols.ts` with `loadSymbols`, `searchSymbols`, `categorySymbols`, and `codePointLabel` plus tests, `symbolInsertion` in `src/lib/insert.ts` with the example table as tests, and `EditorHandle.insertSymbol`. No visible change yet. Satisfies **AC-5** (search logic), **AC-8**, **AC-9**, **AC-10**, **AC-11**, **AC-12**.
2. **Symbol picker and entry points.** Add `SymbolDialog.svelte`, the `.sym` styles and `--font-math`, the `insert-symbol` action with `Ctrl+Alt+M`, the toolbar and ⋯ wiring (remove `symbol` from `SOON_TOOLS`), the palette entry, keyboard ownership in `onWindowKey`, and every string in *Copy*. Ostatnie works from `session.recentSymbols` in memory for this milestone. Component tests for the dialog. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5** (dialog), **AC-6**, **AC-7**, **AC-14**, part of **AC-15**.
3. **Recent symbols kept across restarts.** Add `recent_symbols` to `settings.rs` with `record_recent_symbol` and `list_recent_symbols` and their tests, load the list at boot, record on each insertion, and verify the whole feature in the native window at both widths, both themes, both languages, three UI sizes, and reduced motion. Satisfies **AC-13**, **AC-15**.


## Consequences

**Positive**:
- Every symbol Typst knows is one search away, and a wrong name can never be offered because the list comes from the engine itself.
- A Typst upgrade that renames a catalog symbol fails a Rust test in CI before it reaches a student.
- Feature 13 gets a ready symbol list, Polish, English, and LaTeX words, and a ranked search to build suggestions on.
- The toolbar loses one "Wkrótce" button, and the Save as chord stays where students expect it.

**Negative / tradeoffs**:
- Typst's library scope API is not a stable public contract. A Typst bump may need small changes in `symbols.rs`.
- The catalog's Polish and English words are hand work (about 130 entries) and need care when the catalog grows.
- Symbols outside the catalog appear only in search, with their Typst name as the only word to find them by.
- Cambria Math lacks some rare glyphs, so a few search results may show a fallback glyph or a box.

**Neutral**:
- The settings file gains one key, `recent_symbols`, with no control in the settings modal.
- Spec 0010's follow-up about a non `Ctrl+Shift+S` Symbol chord is answered here.

## Deferred to later slices

| Slice | Left out here |
|---|---|
| Feature 13, smart suggestions | Completion popup for symbol names as you type, typed `\alpha` conversion, name suggestions in math |
| Later math work | Function templates (`sqrt`, `frac`, `vec`, `mat`) in the picker, an "all symbols" browsing tab, emoji |
| Settings | A "clear recent symbols" control |

## Follow-up

- [ ] After milestone 3, run `/check verify math editing` side by side with `design/prototype/` (Symbol dialog) at `1440 × 900` and `760 px`, in light and dark, in Polish and English.
- [ ] During `/sync`, add `recent_symbols` to spec 0010's key table and `insert-symbol` to its shortcut table, and close spec 0010's Symbol chord follow-up.

### Build notes

Milestone 1 (symbol data and insertion core), small choices made while building against the real code and Typst 0.15.1:

- `symbols::is_known` is not added yet. Nothing calls it before milestone 3 (`record_recent_symbol`), and an unused function fails `clippy -D warnings`. Milestone 3 adds it next to its first caller.
- `list_symbols` returns `Result<Vec<SymbolInfo>, String>` like `list_packages`, because it runs on `spawn_blocking` and a join error has to go somewhere. The list itself cannot fail.
- The glyph match in `searchSymbols` compares the trimmed query as typed, not the folded one, so `Σ` finds `Sigma` and not `sigma`. Among exact name matches, the one with the same letter case ranks first (`alpha` before `Alpha`).
- A catalog word matches when the folded query starts the whole word entry (`mniejsze lub równe` is found by `mniejsze`, not by `równe`), as AC-5 reads. Entries that should be found by a second word carry it as a second entry.
- Besides the catalog compile test, a Rust test compiles every name in `list_symbols` inside `$ $` with no error or warning, so AC-11's "every listed name compiles" is checked on every build too.
- `EditorHandle.insertSymbol` takes `{ name, glyph }` (`SymbolText` in `insert.ts`), so `insert.ts` and the editor do not import the data module. A `SymbolEntry` fits it.

Milestone 2 (symbol picker and entry points):

- `--font-math` is declared in `src/styles/shell.css` under `:root`, not in `tokens.css`. Spec 0004 AC-1 and `tokens.test.ts` keep font families out of `tokens.css`. The stack is the one in *Measurements and tokens*.
- The app has no `--font-ui` or `--font-mono` tokens. The tab buttons use `font: inherit` at 500 12px, and the cell names and detail values use the JetBrains Mono stack the app already writes out elsewhere.
- `toggleSymbols()` is left out. `perform("insert-symbol")` opens or closes, and nothing else needs a toggle.
- The dialog does not open over settings, the new note dialog, or the delete confirm (`canOpenSymbols`), so two modals never stack. The palette is closed first, and `perform` returns `true` the way `new-note` does, so the palette does not take focus back.
- Hover selects on `mousemove`, and only when the pointer really moved. A cell that scrolls under a still pointer during arrow keys does not steal the selection.
- The tab buttons keep Enter, Space, and the arrows for themselves. The grid keys run from the search box and the grid.
- `pushRecentSymbol` and `recentSymbols` in `src/lib/symbols.ts` hold the recent list rules (newest first, no duplicates, 14 at most) as pure functions. In this milestone `session.recentSymbols` lives only in memory and resets on restart. Milestone 3 swaps in `record_recent_symbol`.
- The ⋯ entry reads "Symbol…", because it opens a dialog. The toolbar tooltip is `tip(label, shortcutFor("insert-symbol"))`.
- Closing the dialog calls the session's `focusEditor()` (focus now and again on the next frame), so the editor wins over the dialog's opener restore.

Milestone 3 (recent symbols kept across restarts), build side only. The native verification pass is a separate run:

- `symbols::is_known(name)` is a plain scan of `list()`. The reader calls it at most for the stored entries, the writer once.
- `list_recent_symbols` reads the file text itself instead of going through `load_file`, so a missing settings file reads as `[]` and is not created. Reading never writes, even then. A broken JSON file is still an error, as for every other reader.
- The writer refuses an unknown name with `BadSetting { key: "recent_symbols" }` (the same "invalid value for setting" error `set_setting` uses) before it reads the file, so the file stays byte for byte as it was and a missing file is not created.
- Later copies of a name are dropped on read too, and a stored list longer than 14 reads as its first 14, as the *Data model sketch* says.
- The page ignores a failed write, as the API surface table says. This matches how recent notes are recorded (best effort, no message), not the settings modal writers, which show `save_failed`: the symbol is already in the note, and a toast on every insertion over a broken settings file would get in the way. The name still goes first in `session.recentSymbols` for this run.
- `session.insertSymbol` puts the name first in memory at once, then takes the list `record_recent_symbol` returns. A turn counter makes only the newest answer land, so a slow boot read or an older write never overwrites a newer list. The boot read does not wait in line before templates and recent notes.
- A failed boot read leaves the list empty with no message, so the dialog opens on Greckie (D14).
- Spec 0010's key table now has a `recent_symbols` row pointing here. The `insert-symbol` shortcut row and spec 0010's Symbol chord follow-up stay for `/sync`.

Review fixes (`docs/reviews/2026-12-05-feat-math-symbol-entry.md`):

- The span scanner in `src/lib/spans.ts` follows Typst's markup, math, and code nesting (`ModeTracker`). A straight `"` opens a string only in code (a call's arguments, a `#let` or `#set` line, a `#{ }` block, `#"…"`). In markup it is a smart quote, so a formula after a quote in prose is math again, for the render and for the insertion rule.
- `contextAt(source, pos)` in `src/lib/spans.ts` walks the document from the top with the same tracker and says whether `pos` is in markup, math, code, a string, raw text, or a comment. `symbolInsertion` escapes a markup glyph only when it says markup (AC-9, D11). Typst accepts a backslash before any character in markup. A Rust test checks that every listed glyph, escaped, reads as that character in nine plain contexts, and that every listed glyph outside `markupEscapes.json` reads as itself there unescaped.
- Over escaping is harmless, so a few contextual rules are wider than Typst's lexer: `-` before any digit, `/` after `*`, and `=` at a line start before another `=`.
- A letter or symbol glyph can still join a neighbour the way typed text does (`*fett*α` makes the closing `*` part of a word). The picker writes what typing would write there.
- Search ranks a LaTeX match in the query's own letter case with the catalog words, and one that matches only after folding the case just above name substrings (AC-5).
- With a query present, up or down moves the keyboard into the results, and left and right then move the selection instead of the caret, so every result can be reached without a mouse (AC-6). Typing again gives left and right back to the caret.
- The tabs were a `tablist` without a `tabpanel` or arrow keys. They are now toggle buttons with `aria-pressed` (AC-3), because a query leaves no tab shown, which a tablist cannot say. The search box is a `combobox`, so screen readers follow `aria-activedescendant` (AC-6).
- The insertion transaction carries `isolateHistory.of("full")`, so typing right before or after it is never joined into its undo step (AC-10).
- In code (`#let x = |`, `#{|}`, `#box(|)`, and `$#|$`), `symbolInsertion` writes `sym.<name>` instead of the glyph, appending `;` right after `#` when the next character would continue the expression. Inside content blocks in math (`$#box[|]$`) it writes the escaped glyph, and inside backticks in math (`` $`x|`$ ``) it keeps the Typst name, matching Typst's parser (checked by Rust compile tests).
- Inside block math (`math.block`), replacing a selection that reaches either `$` delimiter (or inserting right beside a delimiter) preserves one space next to that `$`, keeping the caret before a preserved closing space so block math never collapses into inline math (AC-10).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).
