# 0015. Spell checking in Polish and English: rationale

## Context

Scope feature 11 (spell checking in Polish and English) is the third editor feature in Release 2, right after math editing (spec 0008 and spec 0013) and smart suggestions (spec 0014). Polish university STEM students write lecture notes that mix Polish prose, English technical terms, inline and display Typst math (`$...$`), Typst commands (`#figure`, `#emph`, `#table`), code snippets, labels (`<fig-1>`), references (`@fig-1`), file paths, URLs, and acronyms (`PDF`, `CPU`, `AGH`) inside one file.

Five real forces in WYSITyp shape this design:

- **Offline first and zero setup.** WYSITyp runs offline with no accounts and no background downloads. A student on Windows may not have both Polish and English Windows language packs installed, and foundation choices must stay friendly to macOS and Linux builds later.
- **Polish inflection is complex.** Polish nouns, verbs, and adjectives decline across seven cases, numbers, genders, and aspects. A flat word list either misses valid inflected forms or explodes to tens of megabytes; Hunspell affix rules handle Polish morphology compactly and accurately.
- **Typst source is the truth and the page never touches disk.** Every note stays a plain `.typ` file with zero spell metadata, and any personal dictionary file must live beside `settings.json` under Rust control with no disk paths sent from the page.
- **Fast typing across three live views.** One persistent CodeMirror 6 instance (`src/lib/editor.ts`) serves `source`, `split`, and `page` (inside `.pg-sheet` with `--pz` zoom from `25%` to `300%`). WebView2's built in OS spellchecker has no knowledge of Typst syntax and would underline `#figure`, `$alpha$`, and labels.
- **MIT licence discipline.** WYSITyp is published under the MIT licence. Any Rust crate and bundled dictionary must have clear, MIT compatible open source licensing with proper attribution.

## Options considered

### Option 1: Pure Rust Hunspell (`spellbook 0.4.2`) with bundled gzipped `pl_PL` and `en_US` dictionaries (chosen)

Bundle already normalized UTF-8 `wooorm/dictionaries` (`dictionary-pl` from sjp.pl and `dictionary-en` from SCOWL) compressed with gzip (`flate2` + `include_bytes!`) into `src-tauri/dictionaries/pl_PL.{aff,dic}.gz` and `en_US.{aff,dic}.gz`, check words offline in pure Rust with `spellbook 0.4.2` over exhaustive lossless `typst_syntax` CST prose extraction, merge both dictionaries plus a Rust managed plain text `dictionary.txt`, and draw CodeMirror decorations with `Menu.svelte` for corrections.

**Pros**:
- 100% offline with zero dependency on Windows OS language packs or C/C++ native build toolchains.
- Full Polish morphological inflection (`pl_PL` affix rules) and accurate Nuspell style ngram suggestions (`suggest`).
- Portable to macOS and Linux with zero platform specific code.
- Gzip compression shrinks ~10 MB of raw `.aff`/`.dic` files down to roughly 2.0 to 2.4 MB in the binary, reusing `flate2` already present in `Cargo.lock`.
- `OnceLock` keeps built in dictionaries immutable and lock free while `AppState.user_dictionary` cleanly handles personal words.

**Cons**:
- Adds ~2.0 to 2.4 MB to the compiled binary and ~35 to 55 MB of RAM once both dictionaries parse.
- First load takes ~150 to 400 ms on a release build, requiring background warmup at startup.
- Introduces `MPL-2.0` (`spellbook` and optionally `pl_PL`), requiring a `THIRD-PARTY-NOTICES.md` attribution file.

### Option 2: Windows OS Spell Checking API (`ISpellCheckerFactory`) via `windows` crate

Call the native Windows 8+ COM Spell Checking API from Rust using the `windows` crate already in `Cargo.toml`.

**Pros**:
- Near zero binary size overhead and shares the student's Windows personal dictionary.
- No bundled third party dictionary files or licence notices to maintain.

**Cons**:
- Breaks completely for Polish or English if the matching Windows language pack is not installed on the student's PC (a very common failure on English Windows installs used by Polish students, or Polish Windows without English proofing tools).
- Windows only COM API; macOS and Linux ports would require writing a second spellcheck backend anyway.
- Suggestion quality and tokenization behaviour vary across Windows builds, making deterministic Rust unit tests impossible in CI.

### Option 3: JavaScript / WASM Hunspell (`nspell` or `typo-js`) in the WebView page

Run a JavaScript Hunspell checker directly inside the frontend bundle (`src/`), fetching or bundling `dictionary-pl` and `dictionary-en` in the Vite assets.

**Pros**:
- No Rust IPC round trip for spell checks.
- Access to npm `wooorm/dictionaries` packages directly.

**Cons**:
- Parsing the 9 MB Polish `.dic` file in JavaScript blocks the WebView main thread for seconds or requires a Web Worker plus duplicating Typst CST parsing in TypeScript (whereas Rust already compiles `typst-syntax 0.15`).
- Large JS heap usage and slower suggestion generation compared to native compiled Rust.
- Still needs Rust IPC anyway to read and write `dictionary.txt` under the disk invariant.

### Option 4: C/C++ `hunspell` FFI bindings (`hunspell-rs`) or `zspell` in Rust

Link the C++ `libhunspell` library through `hunspell-rs`, or use the pure Rust `zspell 0.5.5` crate.

**Pros**:
- `hunspell-rs` uses the reference C++ Hunspell engine.
- `zspell` is pure Rust with a simple check API.

**Cons**:
- `hunspell-rs` pulls a C++ compiler build dependency into `cargo build` on Windows (MSVC/C++ toolchain friction for contributors and CI) and carries `LGPL`/`MPL`/`GPL` C++ linking complexity.
- `zspell 0.5.5` reports `license: unknown` on crates.io and gates its suggestion engine behind an `unstable-suggestions` feature flag, making it unsuitable for a stable public MIT release.

## Rationale

Option 1 meets every constraint in Context with the cleanest long term operational story.

First, bundling `pl_PL` and `en_US` inside Rust eliminates the number one failure mode of desktop spell checkers on Windows: missing OS language packs. A Polish student running English Windows 11 opens WYSITyp offline in a lecture hall and gets full Polish and English spell checking immediately on day one.

Second, choosing `spellbook 0.4.2` over `zspell 0.5.5` and `hunspell-rs` is settled by verified crate metadata: `spellbook` is a pure Rust Nuspell rewrite maintained under `helix-editor`, requires only `hashbrown` and `foldhash`, compiles cleanly on Rust edition 2024 (`rust-version = "1.70"`), provides both stable `check` (~50 ns to 2 µs per word) and stable ngram `suggest`, and carries a clear `MPL-2.0` licence. `zspell 0.5.5` lacks a declared SPDX licence on crates.io and leaves suggestions unstable.

Third, bilingual merged acceptance (D2) avoids a well known UX trap in STEM notes. Per sentence or per paragraph language detection guesses wrong constantly on short headings (`= Transformata Fouriera`), mixed sentences (`Używamy algorytmu backtracking dla drzewa`), and bullet lists. Checking `user_dict`, `pl_PL`, and `en_US` together is fast, deterministic, and silent on valid bilingual writing, while merging suggestions with a half cost diacritic weight and Polish/locale tie breaking ranks the intended fix first.

Fourth, reusing `typst_syntax::parse` in Rust (matching `src-tauri/src/refs.rs`) guarantees exact byte offsets and accurate handling of Typst's nested content blocks (`#emph[...]`, `#figure(..., caption: [...])`, `#table(...)`) while skipping `$...$`, code, strings, raw blocks, labels, and comments. Splitting fast `check_spelling` from lazy `suggest_spelling` keeps typing smooth even on long lecture notes with many unfamiliar terms.

## Licence and dictionary size analysis

### Licence compatibility with WYSITyp (MIT)

- **`spellbook 0.4.2` (`MPL-2.0`)**: Mozilla Public License 2.0 is a weak, file level copyleft licence. Under MPL-2.0 Section 3.3 ("Distribution of a Larger Work"), an MIT licensed application may link and distribute an unmodified `MPL-2.0` crate while keeping all of WYSITyp's own source files strictly under MIT, provided `THIRD-PARTY-NOTICES.md` identifies the `MPL-2.0` component and where its source is available (crates.io and GitHub).
- **Polish dictionary `pl_PL` (`wooorm/dictionaries` `dictionary-pl`)**: Sourced deterministically from `wooorm/dictionaries` `dictionary-pl` (built from sjp.pl and already normalized to UTF-8 with `SET UTF-8`, distributed under `MPL-2.0` / `GPL` / `LGPL` / `Apache-2.0`). Electing `MPL-2.0` or `Apache-2.0` is fully compatible with distributing WYSITyp under MIT. Gzipped into `src-tauri/dictionaries/pl_PL.{aff,dic}.gz` alongside `LICENSE-pl_PL.txt` and cited in `THIRD-PARTY-NOTICES.md`.
- **English dictionary `en_US` (`wooorm/dictionaries` `dictionary-en`)**: Sourced deterministically from `wooorm/dictionaries` `dictionary-en` (built from Kevin Atkinson's SCOWL wordlists and Geoff Kuenning's Ispell `english.aff`, already normalized to UTF-8, `MIT` / `BSD` permissive terms). Gzipped into `src-tauri/dictionaries/en_US.{aff,dic}.gz` beside `LICENSE-en_US.txt` and credited in `THIRD-PARTY-NOTICES.md`.
- **`flate2 1.1.10` (`MIT OR Apache-2.0`)**: Already in `src-tauri/Cargo.lock` as a transitive dependency of `typst`; promoting it to a direct dependency adds zero new transitive crates.

### Size and compression strategy

- Uncompressed `pl_PL.dic` (~8.8 to 9.2 MB) + `pl_PL.aff` (~0.3 MB) + `en_US.dic` (~0.7 MB) + `en_US.aff` (~0.02 MB) total roughly **9.8 to 10.2 MB** raw.
- Compressing all four UTF-8 files with `gzip -9` into `src-tauri/dictionaries/*.gz` reduces them to roughly **2.0 to 2.4 MB** total in the repository and compiled Windows binary.
- Embedding via `include_bytes!` (instead of loose Tauri bundle resource files) guarantees zero path resolution bugs across `cargo test`, `bun run tauri dev`, and the NSIS release installer, and avoids extra disk reads at runtime.

## Verified crate, syntax, and UI facts

Facts verified directly against the installed crate sources, Cargo registry metadata, and repository code on 2026-12-06 so `/develop` does not have to rediscover them:

- **`spellbook 0.4.2`** (verified from `spellbook-0.4.2/src/`):
  - `Dictionary::new(aff: &str, dic: &str) -> Result<Self, ParseDictionaryError>` parses UTF-8 `&str` inputs (skipping any UTF-8 BOM). Taking both `pl_PL` and `en_US` from `wooorm/dictionaries` (`dictionary-pl` and `dictionary-en`) gives deterministic, already normalized UTF-8 (`SET UTF-8`) files with zero manual ISO-8859-2 conversion drift.
  - `Dictionary<DefaultHashBuilder>` owns only `HashBag` and `AffData` (no `Rc`/`Cell`), so it is `Send + Sync` and safe inside a static `OnceLock`.
  - `dict.check(word: &str) -> bool` handles casing and dictionary break patterns; `dict.suggest(word: &str, out: &mut Vec<String>)` clears `out` before populating suggestions and skips words exceeding `spellbook::MAX_WORD_LEN` (`360` bytes).
  - `dict.remove(stem)` removes a stem and all its conjugated forms from the dictionary, which is why keeping `pl_PL`/`en_US` immutable in `OnceLock` and checking `AppState.user_dictionary` separately is safer than mutating built in dictionaries.
- **`flate2 1.1.10`**: Already locked in `src-tauri/Cargo.lock` (lines 1337 to 1345) backed by `miniz_oxide` and `zlib-rs`.
- **`typst-syntax 0.15.1`** (verified from `typst-syntax-0.15.1/src/kind.rs` and `parser.rs`):
  - Every markup container (`Strong`, `Emph`, `Heading`, `ListItem`, `EnumItem`, `TermItem`, `ContentBlock`) parses its body through `markup(p, ...)` into a `SyntaxKind::Markup` child, and `SyntaxKind::Text` appears only inside `Markup`.
  - Apostrophes (`'`) in English contractions (`don't`, `it's`, `O'Connor`) parse as `SyntaxKind::SmartQuote` nodes between two `SyntaxKind::Text` siblings inside `Markup`. Joining adjacent `Text` and apostrophe `SmartQuote` (`'` / `’`) nodes into one contiguous slice before tokenization keeps contractions intact with exact UTF-8 byte offsets.
  - Inline and display math parse as `SyntaxKind::Equation` / `SyntaxKind::Math`; code identifiers as `Ident`; quoted strings as `Str`; raw code as `Raw`; hyperlinks as `Link`; labels as `Label`; references as `Ref` (`RefMarker` + optional `ContentBlock` supplement). Because `typst-syntax 0.15.1` splits emails (`kowalski@pwr.edu.pl`), `ftp://...`, `mailto:...`, and Windows paths (`C:\Users\note.typ`) across multiple CST nodes, `spellcheck.rs` checks the surrounding whitespace separated chunk in the original `source` before emitting tokens, and uses an exhaustive CST traversal (skipping explicit non prose kinds, joining `Text` + apostrophe `SmartQuote` inside `Markup`, and recursing into all other kinds such as `SetRule`, `ShowRule`, `Contextual`, `Closure`, `Keyed`, `FuncCall`, `Args`, `Named`, and `Ref` supplements).
- **Existing `spellcheck` setting and Spec 0010 tests** (`src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs`, `src/lib/state/session.svelte.test.ts`):
  - `Settings.spellcheck: bool` and `SettingChange::Spellcheck(bool)` already exist. Line 455 currently defaults to `false`, tests at lines `2341` and `2426` assert `!loaded.spellcheck`, and the round trip test at lines `2687`/`2726` tests `SettingChange::Spellcheck(true)` + `assert!(saved.spellcheck)`. Flipping the default to `true` requires updating lines `2341` and `2426`, flipping lines `2687`/`2726` to `SettingChange::Spellcheck(false)` + `assert!(!saved.spellcheck)`, and updating `defaultSettings()` at `src/lib/state/session.svelte.test.ts:112` to `spellcheck: true`.
- **`"Enter"` shortcut gap and recorder mechanics**:
  - `src/lib/shortcuts.ts` (`keyOfCode`, `isShortcutKey`) and `src-tauri/src/settings/keys.rs` (`is_shortcut_key`) currently reject `"Enter"`, and both `src/lib/shortcuts.test.ts` (lines 68, 101) and `src-tauri/src/settings/keys.rs` (line 385) explicitly assert `Ctrl+Enter` as invalid.
  - In `src/lib/ui/SettingsShortcuts.svelte` (lines 108 to 165), clicking or pressing bare `Enter` on a focused `<button class="krec">` calls `start(id)` after the opening `keydown` has fired. While recording, `onKey` listens on `window` in the capture phase and calls `event.preventDefault()` and `event.stopPropagation()`, so pressing bare `Enter` or `Shift+Enter` displays `keysNeedsModifier` without retriggering the button, `Escape` cancels, and `Alt+Enter` records cleanly.
  - In `src/lib/editor.ts`, the `Prec.highest` keymap binds plain `"Enter"` (no modifiers), so `Alt+Enter` falls through to `keysCompartment` (`Prec.high`), matching `"spell-fix"` via `comboFromEvent(event)`.
- **CodeMirror `userEvent` prefix matching and editor hooks** (`src/lib/editor.ts`, `src/lib/state/session.svelte.ts`):
  - CodeMirror's `tr.isUserEvent("input")` matches any dotted subtype, including `"input.spell"`. Active word suppression therefore guards with `(tr.isUserEvent("input") || tr.isUserEvent("delete")) && !tr.isUserEvent("input.spell")`, clears `activeSuppressPos` on other `docChanged`, and dispatches `clearSpellSuppressEffect` on editor blur.
  - Reloading a tab (`reloadActive()`) runs `replaceTabText` → `replaceEditorText` rather than `setText`, so `focusTabNow`, `editorAttachment`, and `reloadActive()` each strip `ignoredWords` and run `runSpellcheck()`. Scrolling `.cm-scroller` in `source` and `split` views fires `view.scrollDOM` scroll (not `.pg-scroll`), so `editor.ts` listens on `view.scrollDOM` to close `spellMenu`, and `session.svelte.ts` `onSelection` returns early with `selectionToolbar = null` while `spellMenu !== null`.
- **Point mode `Menu.svelte`, `SettingsModal.svelte`, and tokens**:
  - `src/lib/ui/Menu.svelte` already supports point mode (`at: { x, y }`), opens in the top layer via `popover="manual"` + `showPopover()`, registers at `layers.ts` rank `"menu"` (highest `Esc` priority), and handles `ArrowUp`/`ArrowDown`/`Tab` and `cssZoom`. Completing it for async spell corrections requires handling `at === null` (`open = false; placed = false;`), mounting `<Menu>` inside `{#if session.spellMenu}` keyed by open ID in `NoteStage.svelte`, tracking `entries` via `tick().then(place)` (with focus transfer to the first enabled suggestion when leaving loading), passing `restore: boolean` to `onClose`, clamping vertical `top` after `placeAbove` as `Math.max(8, Math.min(window.innerHeight - menu.height - 8, top))`, and setting `max-height: calc((100vh - 24px) / var(--ui-zoom, 1))` on `.menu.spell-menu` in `src/styles/shell.css`.
  - `src/lib/ui/SettingsModal.test.ts:1513` asserts zero `[role="alert"]` nodes inside `.st-main` when there is no error, so `SettingsDictionary.svelte` must never render an empty `[role="alert"]`, reloads when `active={open}` (matching `SettingsPackages.svelte`), and receives `onListDictionary`, `onAddDictionaryWord`, and `onRemoveDictionaryWord` through `App.svelte`, `SettingsModal.svelte`, and `SettingsModal.test.ts` `makeProps`.
  - `src/styles/tokens.css` separates window theme tokens from `[data-page="white" | "beige" | "graphite" | "oled"]` page tokens, and `src/styles/base.css` mirrors `[data-theme="dark"]` inside `@media (prefers-color-scheme: dark)` so `system` leaves `data-theme` off `html`. Adding `--color-spell` and `--page-spell`, and placing `.cm-spell-err` after `.cm-link` in `src/styles/editor.css`, preserves both invariants cleanly.
