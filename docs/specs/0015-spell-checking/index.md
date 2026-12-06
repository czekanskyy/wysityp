# 0015. Spell checking in Polish and English

**Date**: 2026-12-06
**Status**: Proposed

## Summary

This spec designs scope feature 11 (spell checking in Polish and English). As you type lecture notes, WYSITyp checks prose words offline inside Rust using bundled Polish (`pl_PL`) and English (`en_US`) Hunspell dictionaries, underlining mistakes across `source`, `split`, and `page` views while leaving math, Typst code, raw blocks, labels, references, URLs, paths, numbers, and acronyms untouched. A word accepted by either language, your personal dictionary (`dictionary.txt`), or the current session ignore list is never flagged, so bilingual notes work without language switches or guesswork. Right clicking an underlined word or pressing `Alt+Enter` opens a corrections menu with ranked suggestions, adding to your personal dictionary, and ignoring for the session, and Settings lets you toggle spell checking and manage your saved words.

The owner confirmed all five design choices (D1 to D5) on 2026-12-06: an offline Rust Hunspell engine with bundled dictionaries, bilingual merged acceptance without language detection, underlines in all three views with context menu and `Alt+Enter`, `spellcheck` defaulting to `true` alongside a plain text `dictionary.txt` file, and a clean spec with no references section.

## Requirements

**User stories**:
- As a Polish STEM student mixing Polish explanations and English technical terms in one lecture note, I want both languages checked together offline so valid words in either language are never underlined.
- As a student writing equations and Typst markup at lecture speed, I want math, `#` commands, code blocks, labels, references, file paths, URLs, and acronyms skipped so real prose typos stand out without false alarms.
- As a student reviewing a note with mouse or keyboard, I want to right click an underlined word or press `Alt+Enter` to pick a correction in one undo step, add a subject term to my personal dictionary, or ignore a word for this session.
- As a student who wants control over my setup, I want to toggle spell checking live in Settings and view, add, or remove words saved in my personal dictionary without touching files on disk by hand.

**Acceptance criteria** (each criterion is tested in the native window, `bun run tauri dev`, at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes):

*Engine, dictionaries, and Typst prose filtering*
- **AC-1**: Rust bundles UTF-8 Polish (`pl_PL`, full inflection from sjp.pl) and English (`en_US`, from SCOWL) Hunspell dictionaries as gzip compressed files under `src-tauri/dictionaries/` embedded with `include_bytes!`, checked offline by `spellbook 0.4.2` with `flate2` decompression. Dictionaries load once in a `OnceLock` without blocking window startup (warmed on a background thread at boot when `spellcheck` is `true`, or initialized lazily on `spawn_blocking` on first use). `THIRD-PARTY-NOTICES.md` and per dictionary licence files under `src-tauri/dictionaries/` record `spellbook` (`MPL-2.0`), `pl_PL`, and `en_US`.
- **AC-2**: `check_spelling(source)` uses bilingual merged acceptance: a word accepted by `pl_PL`, `en_US`, the personal dictionary (`dictionary.txt`), or (in the page) the session ignore list is never flagged. A note containing Polish paragraphs, English paragraphs, and mixed sentences underlines only words absent from every source, returning exact UTF-8 byte spans `[start_byte, end_byte]` sorted by `start_byte` and capped at 500 issues per note.
- **AC-3**: CST prose extraction via `typst_syntax::parse(source)` checks prose inside document markup, headings, bullet, numbered, and term lists, emphasis, strong text, and `[...]` content blocks (including `#emph[...]`, `#underline[...]`, `#quote[...]`, `#footnote[...]`, `#table(...)`, `#block(...)[...]`, `#figure(..., caption: [...])`, and `@ref[supplement]`). It skips inline and block math (`$...$`), Typst code identifiers and string literals (`#set`, `#let`, `#import`, `#image("wykres.png")`), raw inline and fenced blocks, labels (`<label>`), reference markers (`@ref`), comments (`//`, `/* */`), shebangs, and syntax error nodes. Adjacent `Text` and apostrophe `SmartQuote` (`'` or `’`) nodes inside `Markup` stay joined so contractions (`don't`, `it's`, `O'Connor`) are checked whole.
- **AC-4**: The Unicode word tokenizer skips single letters (`w`, `z`, `a`, `x`), numbers and units (`123`, `3.14`, `20px`), tokens containing any Unicode digit (`v2`, `x1`, `H2O`), all caps acronyms of 2 or more letters (`PDF`, `CPU`, `AGH`), URLs (`http://`, `https://`, `ftp://`, `mailto:`, `www.`), emails (`student@pwr.edu.pl`), and file paths or common file names (`src/lib/editor.ts`, `wykres.png`, `C:\Users\note.typ`). Hyphenated words (`bielsko-bialski`, `biało-czerwony`, `k-means`, `t-SNE`) pass if the whole token is accepted OR every part passes the skip or dictionary rules; when a part is misspelled (`biało-czerwonyy`), only that misspelled part is flagged with its exact byte span. Words ending in `'s` or `’s` also pass when the stem before `'s` is accepted.

*Suggestions, personal dictionary, and session ignore*
- **AC-5**: `suggest_spelling(word, locale)` runs on demand via `spawn_blocking` and returns up to 6 deduplicated suggestions merged from `pl_PL`, `en_US`, and close personal dictionary matches (edit distance `<= 2`). Suggestions rank by normalized edit distance (counting Polish diacritic differences as half cost so `ksiazka` ranks `książka` first), breaking ties with Polish primary when `word` contains any Polish diacritic or `locale` is `"pl"`, and English primary when `locale` is `"en"` with no Polish diacritics. Capitalization is preserved when applying a suggestion.
- **AC-6**: Personal dictionary words live in `dictionary.txt` beside `settings.json` (`%APPDATA%\app.wysityp\dictionary.txt` on Windows), stored as plain UTF-8 text with one word per line, `\n` endings, sorted case insensitively, and written atomically via `files::write_atomically`. Rust derives the path exclusively from `AppState.settings_file`; the page never sends a disk path. `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` trim input, reject empty, multi word, whitespace, control character, non alphabetic, or `> 64` character words with `BadDictionaryWord`, prevent case insensitive duplicates idempotently, read a missing file as empty without creating it, and report non UTF-8 or I/O errors cleanly without clobbering the file.
- **AC-7**: Adding a word to the personal dictionary clears every case insensitive underline for that word immediately across open tabs and keeps it accepted after restarting the app. Ignoring a word in session (`Ignoruj w tej sesji` / `Ignore in session`) hides every case insensitive occurrence across open tabs for the current session only; restarting the app checks that word again.

*Editor underlines, live performance, and corrections menu*
- **AC-8**: CodeMirror sets `spellcheck="false"` on `.cm-content` so WebView2's OS checker never competes with WYSITyp. Underlines render as wavy marks (`.cm-spell-err`) in `source`, `split`, and `page` (`rendered`) views without shifting line heights, using legible theme tokens in light and dark themes (with `system` leaving `data-theme` off `html`) and dedicated `--page-spell` tokens on all four page colours (`white`, `beige`, `graphite`, `oled`), across `.pg-sheet` zoom (`25%` to `300%`), with zero transition or animation.
- **AC-9**: Live checks debounce at 350 ms after edits with a monotonic turn counter and `sentSource === view.state.doc.toString()` staleness guard. Untouched underlines map forward across edits in other paragraphs without flicker. Active word protection suppresses the underline on the word currently being edited while the caret stays inside `[from, to]` (inclusive) after a user edit, revealing it as soon as the caret leaves that word. Checks also run on tab switch, `setText`, dictionary edits, and toggling `spellcheck` on.
- **AC-10**: Right clicking an underlined word (`.cm-spell-err`) prevents the default context menu and opens the corrections menu (`Menu.svelte` in point mode) listing up to 6 suggestions (or a disabled empty item), a separator, "Dodaj do słownika" / "Add to dictionary", and "Ignoruj w tej sesji" / "Ignore in session". Right clicking normal prose, empty line margin, math, or code, or right clicking while `spellcheck` is off, leaves the default context menu untouched.
- **AC-11**: `spell-fix` is an editor owned action in `ACTION_SPECS` (group `edit`, icon `check`, default `Alt+Enter`), visible in the command palette, shortcut sheet, and Settings › Skróty klawiszowe. Pressing `Alt+Enter` (or its rebound shortcut) while the caret is on or touching a misspelled word opens the same corrections menu anchored below the word; when the caret is not on a misspelled word, when `spellcheck` is off, on the start or welcome page, or while a modal is open, it does nothing. Picking a correction replaces only that word in one undo step (`isolateHistory.of("full")`, reverting completely with one `Ctrl+Z`) and returns focus to the editor.

*Settings, shortcuts, overlays, and copy*
- **AC-12**: `Settings.spellcheck` defaults to `true` in `src-tauri/src/settings.rs` (keeping every spec 0010 read, write, invalid value, and unknown key rule). Settings › Edytor źródła › Pisanie gains a switch row for `spellcheck`. Turning it off clears every underline at once, closes any open spell menu, and cancels pending checks with no restart; turning it on runs a check immediately; the setting persists across restarts.
- **AC-13**: Settings › Edytor źródła gains a Personal dictionary (`Słownik osobisty`) section backed by `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word`, showing saved words sorted alphabetically with a Remove button per word, a quick add input with inline validation errors, and an empty state when no words are saved. Adding or removing a word in Settings updates underlines in the active editor right away.
- **AC-14**: Both `src/lib/shortcuts.ts` and `src-tauri/src/settings/keys.rs` accept `"Enter"` (`KeyboardEvent.code === "Enter"`) as a shortcut key. `Alt+Enter`, `Ctrl+Enter`, `Ctrl+Shift+Enter`, `Alt+Shift+Enter`, and `Ctrl+Alt+Enter` are valid and pass `set_keys`; bare `Enter` and `Shift+Enter` fail `needs-modifier`. In `SettingsShortcuts.svelte`, pressing `Enter` on a focused recorder button starts recording, pressing bare `Enter` or `Shift+Enter` while recording shows the modifier refusal without reactivating the button, pressing `Escape` cancels, and pressing `Alt+Enter` records cleanly.
- **AC-15**: The corrections menu opens in the browser top layer (`popover="manual"`), scales with `--ui-zoom` (`s`, `m`, `l`) without inheriting `.pg-sheet` `--pz`, clamps inside the viewport at `1440 × 900` and `760 px` wide, exposes WAI ARIA `role="menu"` and `role="menuitem"` with `ArrowUp`, `ArrowDown`, `Enter`, `Tab`, and `Esc` keyboard control, closes on `Esc` before page layers (returning focus to the editor), closes on outside click (leaving focus on the clicked target), closes on modal open, palette open, tab switch, view switch, scroll, or editor edit, closes any open autocomplete popup when opening, and suppresses `SelectionToolbar` while open.
- **AC-16**: Every new string (settings switch and hint, personal dictionary section, `spell-fix` action, corrections menu items and states, ARIA labels, validation errors) exists in both `messages/pl.json` and `messages/en.json` with matching placeholders, switches live when the locale changes, and passes `settingsMessages.test.ts` and `shellMessages.test.ts`.

## Decision

**Chosen option**: Option 1, pure Rust Hunspell engine (`spellbook 0.4.2`) over gzip compressed bundled `pl_PL` and `en_US` dictionaries (`flate2` + `include_bytes!`), lossless `typst_syntax` CST prose extraction, plain text `dictionary.txt` managed by Rust, a dedicated CodeMirror `spellField` decoration layer, and the existing `Menu.svelte` component in point mode.

Rust owns all dictionary loading, CST filtering, bilingual checking, on demand suggestion merging, and atomic personal dictionary persistence. The page runs debounced checks in the background, keeps underlines steady across all three views with active word protection, and reuses `Menu.svelte` and `SettingsModal.svelte` for corrections and personal dictionary management.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.agents/skills/tauri-v2/`) · `typst` (`lucifer1004/claude-skill-typst`, `.agents/skills/typst/`)

### Decisions

| # | Decision | Status | Choice |
|---|---|---|---|
| D1 | Spellcheck engine and dictionaries | Decided (owner, 2026-12-06) | Pure Rust Hunspell engine (`spellbook 0.4.2`) over bundled UTF-8 `pl_PL` (sjp.pl) and `en_US` (SCOWL) dictionaries compressed with gzip (`flate2`) and embedded via `include_bytes!`. Zero OS language packs, 100% offline, portable to macOS and Linux. |
| D2 | Language handling | Decided (owner, 2026-12-06) | Bilingual merged acceptance with no language detection: any word valid in `pl_PL`, `en_US`, `dictionary.txt`, or the session ignore list passes. Suggestions merge both dictionaries on demand, tie breaking by Polish diacritics then UI locale. |
| D3 | Views and corrections UX | Decided (owner, 2026-12-06) | Wavy underlines in `page`, `split`, and `source` views, skipping math, Typst code, raw blocks, labels, references, URLs, emails, paths, numbers, and all caps acronyms. Right click on an underlined word or `Alt+Enter` (`spell-fix`) opens the corrections menu. |
| D4 | Default toggle and personal dictionary | Decided (owner, 2026-12-06) | Flip `spellcheck` default from `false` to `true`, add switch in Settings › Edytor źródła › Pisanie, store added words in plain text UTF-8 `dictionary.txt` beside `settings.json` managed only by Rust, and expose a list manager in Settings › Edytor źródła. |
| D5 | References section and cross check | Decided (owner, 2026-12-06) | Omit `## References` (`REFERENCES_LEVEL: none`); independent cross check runs on Gemini 4 Hydrogen next. |
| D6 | Rust Hunspell crate choice | Recommended | Use `spellbook 0.4.2` (`MPL-2.0`, pure Rust Nuspell port, stable `check` and `suggest`, minimal dependencies) over `zspell 0.5.5` (`license: unknown`, suggestions gated behind `unstable-suggestions`). |
| D7 | Split `check_spelling` and `suggest_spelling` | Recommended | Keep `check_spelling` check only (microseconds per word, ~1 to 5 ms per note) and compute Hunspell ngram suggestions lazily in `suggest_spelling` only when opening the menu. |
| D8 | Immutable `OnceLock` built in dicts + separate user dict | Recommended | Hold `pl_PL` and `en_US` immutably in `OnceLock<Result<SpellEngines, String>>` (zero lock contention) and store `dictionary.txt` words in `AppState.user_dictionary` (`Mutex`), so removing a user word can never delete a built in Hunspell stem. |
| D9 | Reuse `Menu.svelte` in point mode | Recommended | Render the corrections menu with the existing `Menu.svelte` (`at` point mode, top layer `popover="manual"`, WAI ARIA `role="menu"`, `layers.ts` rank `"menu"`), extending `onClose` with `restore: boolean` and bottom edge clamping. |
| D10 | `"Enter"` shortcut support and no reserved `Enter` chords | Recommended | Add `"Enter"` (`code === "Enter"`) to `shortcuts.ts` and `settings/keys.rs`. Bare `Enter` and `Shift+Enter` already fail `needs-modifier`; `Alt+Enter`, `Ctrl+Enter`, `Ctrl+Shift+Enter`, `Alt+Shift+Enter`, and `Ctrl+Alt+Enter` are valid and unreserved. |

## Feature design

### Components and what changes

| File | Change |
|---|---|
| `src-tauri/Cargo.toml` | Add `spellbook = "0.4.2"` and promote `flate2 = "1"` (already resolved as `1.1.10` in `Cargo.lock`) to a direct dependency. |
| `src-tauri/dictionaries/` (new) | Store UTF-8 normalized `pl_PL.aff.gz`, `pl_PL.dic.gz`, `en_US.aff.gz`, `en_US.dic.gz`, plus `LICENSE-pl_PL.txt`, `LICENSE-en_US.txt`, and `README.md` recording exact upstream versions and conversion commands. |
| `THIRD-PARTY-NOTICES.md` (new) | Root notice file documenting `spellbook` (`MPL-2.0`), `pl_PL` (sjp.pl), and `en_US` (SCOWL / Ispell). |
| `src-tauri/src/dictionary.rs` (new) | Personal dictionary persistence for `dictionary.txt` beside `settings.json`: path derivation from `settings_file`, `checked_dictionary_word` validation, `UserDictionary` (sorted display list + lowercase `HashSet<String>`), atomic UTF-8 `\n` write via `files::write_atomically`, missing file reads empty, non UTF-8 error handling, and unit tests. |
| `src-tauri/src/spellcheck.rs` (new) | Embedded `include_bytes!` `.aff.gz`/`.dic.gz` decompression via `flate2::read::GzDecoder`, `OnceLock<Result<SpellEngines, String>>`, `warmup()`, lossless `typst_syntax::parse` CST prose extractor joining `Text` + apostrophe `SmartQuote`, Unicode word tokenizer with skip rules and hyphen / possessive `'s` handling, `check_source(source, user_dict) -> Result<Vec<SpellIssue>, AppError>`, `suggest_word(word, locale, user_dict) -> Result<Vec<String>, AppError>` with merged diacritic aware edit distance ranking, and comprehensive unit tests. |
| `src-tauri/src/error.rs` | Add `AppError::BadDictionaryWord(String)` (`"bad-dictionary-word: {0}"`) so the page maps validation errors cleanly to localized copy. |
| `src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs` | Flip `spellcheck` default in `settings_view` from `false` to `true` and update existing Spec 0010 tests asserting `false` (`settings.rs` lines 2341, 2426, plus add explicit `false` persistence coverage). Add `"Enter"` to `is_shortcut_key` in `keys.rs` and update `shortcut_rules_follow_the_spec`. |
| `src-tauri/src/lib.rs`, `src-tauri/src/commands.rs` | Add `user_dictionary: Mutex<dictionary::UserDictionary>` to `AppState` (loaded at setup beside `settings_file`). Spawn background `spellcheck::warmup()` thread in `.setup` only when `loaded.spellcheck` is `true`. Register `check_spelling` (async `spawn_blocking`), `suggest_spelling` (async `spawn_blocking`), `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` with `tauri-specta`, regenerating `src/bindings.ts`. |
| `src/lib/api.ts` | Add `checkSpelling(source)`, `suggestSpelling(word, locale)`, `listDictionary()`, `addDictionaryWord(word)`, and `removeDictionaryWord(word)` wrappers. |
| `src/lib/spell.ts` (new, pure) | Single pass `mapByteRangesToUtf16(source, issues)` converter, `filterSpellIssues(issues, ignoredWords)` helper, `preserveReplacementCase(original, suggestion)` helper, `spellMenuCoordinates(view, from)` anchor helper, and `validateDictionaryInput(word)` client hint helper (Rust remains authoritative). Covered by `src/lib/spell.test.ts`. |
| `src/lib/editorPrefs.ts` | Add `spellcheck: boolean` to `EditorPrefs` (default `true`, `saved.spellcheck ?? true` in `prefsFromSettings`, compared in `samePrefs`). Update `src/lib/editorPrefs.test.ts`. |
| `src/lib/shortcuts.ts` | Map `code === "Enter"` to `"Enter"` in `keyOfCode` and allow `"Enter"` in `isShortcutKey`. Update `src/lib/shortcuts.test.ts`. |
| `src/lib/actions.ts`, `src/lib/actionLabels.ts` | Add `spell-fix` (`labelKey: "spell_fix"`, `group: "edit"`, `icon: "check"`, `key: "Alt+Enter"`, `editor: true`), add `"spell-fix"` to `EditorCommand` and `editorKeyTable`, and wire `spell_fix` in `actionLabels.ts`. |
| `src/lib/editor.ts` | Add `EditorView.contentAttributes.of({ spellcheck: "false" })`. Add dedicated `spellField` (`StateField<SpellState>`) with `setSpellIssuesEffect`, `clearSpellIssuesEffect`, `removeSpellWordEffect`, `Decoration.mark({ class: "cm-spell-err" })`, change mapping across edits in other paragraphs, and `activeSuppressPos` active word guard. Handle `contextmenu` in `domEventHandlers` (only when clicking `.cm-spell-err` and `prefs.spellcheck` is `true`) and `command === "spell-fix"` in `keysExtension`. Add `EditorShared.onSpellMenu`, `EditorHandle.setSpellIssues(issues, sentSource)`, `clearSpellIssues()`, `removeSpellWord(word)`, `replaceSpellWord(from, to, replacement)` (with `isolateHistory.of("full")` and `Transaction.userEvent.of("input.spell")`), and `openSpellFixAtCaret()`. |
| `src/lib/ui/Menu.svelte` | Pass `restore: boolean` to `onClose?.(restore)` (backwards compatible with existing `() => void` callers) and clamp vertical `top` to `Math.max(8, Math.min(window.innerHeight - menu.height - 8, ...))` so point mode menus never clip on short viewports. |
| `src/lib/shell/NoteStage.svelte` | Mount point mode `<Menu>` for `session.spellMenu` inside `.stage-body` (outside `.pg-sheet`, with `menuClass="spell-menu"`, `returnFocus={false}`, `onClose={(restore) => session.closeSpellMenu(restore)}`). Close `spellMenu` on `.pg-scroll` scroll. |
| `src/lib/state/session.svelte.ts` | Add `ignoredWords` (in memory `Set<string>`, lowercased), `spellMenu` state (`{ issue, at, suggestions, loading } | null`), debounced 350 ms `scheduleSpellcheck()` with monotonic `spellTurn` and `sentSource` guard, `openSpellMenu(request)` with monotonic `spellMenuTurn` (80 ms delay before showing loading row), `applySpellSuggestion(word)`, `addSpellWord(word)`, `ignoreSpellWord(word)`, `closeSpellMenu(restore)`, and `case "spell-fix"` in `perform`. Trigger spellcheck on edits, tab switch, `setText`, `spellcheck` toggle on, and personal dictionary changes; clear immediately when `spellcheck` toggles off. Close `spellMenu` when opening any modal, palette, tab switch, or view switch. |
| `src/lib/ui/SettingsDictionary.svelte` (new), `src/lib/ui/SettingsModal.svelte`, `src/lib/settingsLabels.ts`, `src/App.svelte` | Add the `spellcheck` switch row in Settings › Edytor źródła › Pisanie and mount `SettingsDictionary` in Settings › Edytor źródła with list, quick add input, remove button, empty state, and error display. Reference all new `settings_*` keys via `m.<key>()` in `settingsLabels.ts`. |
| `src/styles/tokens.css`, `src/styles/base.css`, `src/styles/editor.css`, `src/styles/settings.css` | Add `--color-spell` (light, dark, and `prefers-color-scheme: dark`) and `--page-spell` (all four `[data-page]` rules), `.cm-spell-err` wavy underline styling (zero motion), `.menu.spell-menu { zoom: var(--ui-zoom); }`, and compact `.st-dict` list styles in `settings.css`. |
| `messages/pl.json`, `messages/en.json` | Add every string listed under *Copy* in both Polish and English. |

### Data model sketch

**Settings file** (`settings.json`, written only by Rust, spec 0010 rules):

| Key | JSON type and check | Default | Control |
|---|---|---|---|
| `spellcheck` | bool | `true` (changed from `false` in spec 0010) | Settings › Edytor źródła › Pisanie |
| `keys` (extended) | canonical combos now also accept `"Enter"`; new action id `spell-fix` (default `Alt+Enter`) | `{}` | Settings › Skróty klawiszowe |

**Personal dictionary file** (`dictionary.txt`, beside `settings.json`, written only by Rust):
- Path: `<settings_file.parent()>/dictionary.txt` (`%APPDATA%\app.wysityp\dictionary.txt` on Windows).
- Encoding: plain UTF-8, `\n` line endings, one validated word per line, sorted case insensitively (`a.to_lowercase().cmp(&b.to_lowercase()).then_with(|| a.cmp(b))`), no blank lines, no duplicates (case insensitive).
- Missing file reads as `[]` and is created on the first successful `add_dictionary_word`.

**Rust types** (exported to `src/bindings.ts` via `tauri-specta`):

| Type | Fields | Constraints and notes |
|---|---|---|
| `SpellIssue` | `start_byte: u32`, `end_byte: u32`, `word: String` | Exact UTF-8 byte offsets in the checked `source`, sorted ascending, non overlapping, capped at 500 entries per call. |
| `UserDictionary` (internal, `AppState`) | `words: Vec<String>`, `folded: HashSet<String>` | Loaded at startup beside `settings_file`, refreshed on `list_dictionary`, updated atomically on `add_dictionary_word` and `remove_dictionary_word`. |

**Frontend session and editor state** (memory only, never persisted):
- `SpellRange`: `{ from: number; to: number; word: string }` (UTF-16 offsets in CodeMirror `doc`).
- `SpellState` (`spellField` in `editor.ts`): `{ issues: SpellRange[]; activeSuppressPos: number | null; decorations: DecorationSet }`.
- `Session.ignoredWords`: `Set<string>` of lowercased words ignored for this run only.
- `Session.spellMenu`: `{ from: number; to: number; word: string; at: { x: number; y: number }; suggestions: string[]; loading: boolean } | null`.
- `Session.spellTurn` and `Session.spellMenuTurn`: monotonic counters discarding stale async IPC answers.

### API surface

**Tauri commands** (all checked in Rust):

| Command | Location | Inputs | Outputs | Auth / gate | Key errors and edge cases |
|---|---|---|---|---|---|
| `check_spelling` | `commands.rs` → `spellcheck::check_source()` | `source: String` | `Vec<SpellIssue>` | local app (clones `user_dictionary` snapshot, never touches disk) | Runs via `tauri::async_runtime::spawn_blocking`. Empty source returns `[]`. Capped at 500 issues. Tolerates broken Typst syntax via lossless `typst_syntax::parse`. |
| `suggest_spelling` | `commands.rs` → `spellcheck::suggest_word()` | `word: String`, `locale: String` | `Vec<String>` | local app (clones `user_dictionary` snapshot, never touches disk) | Runs via `spawn_blocking`. Empty or `> 360` byte word returns `[]`. Unknown locale falls back to `"pl"`. Capped at 6 suggestions. |
| `list_dictionary` | `commands.rs` → `dictionary::list()` | none (derives path from `AppState.settings_file`) | `Vec<String>` | local app; page sends no path | Missing file returns `[]` without creating a file. Syncs `AppState.user_dictionary`. Non UTF-8 or I/O failure returns error string without overwriting the file. |
| `add_dictionary_word` | `commands.rs` → `dictionary::add_word()` | `word: String` | `Vec<String>` | local app; page sends no path | Trims word; rejects empty, whitespace, control chars, non alphabetic, or `> 64` chars with `BadDictionaryWord`. Case insensitive duplicate is idempotent (no duplicate written). Atomic write via `files::write_atomically`. |
| `remove_dictionary_word` | `commands.rs` → `dictionary::remove_word()` | `word: String` | `Vec<String>` | local app; page sends no path | Removes case insensitive match; absent word is idempotent. Atomic write via `files::write_atomically` (empty list writes 0 bytes when file exists). |
| `set_setting` (existing) | `commands.rs` → `settings::set_setting()` | `SettingChange::Spellcheck(bool)` | `Settings` | local app | Already wired in `keys.rs`; default in `settings_view` flips to `true`. |
| `set_keys` (extended) | `commands.rs` → `settings::set_keys()` | `keys: Record<string, string>` | `Settings` | local app | Now accepts `"Enter"` combos with `Ctrl` or `Alt` (such as `Alt+Enter`). |

**Key TypeScript interfaces**:

| Function | Location | Inputs | Outputs | Edge cases |
|---|---|---|---|---|
| `mapByteRangesToUtf16(source, issues)` | `src/lib/spell.ts` | `source: string`, `issues: readonly SpellIssue[]` | `SpellRange[]` | Single linear pass over `source` (O(N) regardless of issue count); skips out of bounds or inverted ranges safely; handles 2, 3, and 4 byte UTF-8 characters (Polish diacritics and emoji) accurately. |
| `filterSpellIssues(issues, ignored)` | `src/lib/spell.ts` | `issues: readonly SpellRange[]`, `ignored: ReadonlySet<string>` | `SpellRange[]` | Filters case insensitively (`issue.word.toLowerCase()`). |
| `preserveReplacementCase(original, suggestion)` | `src/lib/spell.ts` | `original: string`, `suggestion: string` | `string` | Keeps Hunspell's capitalization; if `original` is titlecase (first letter uppercase, rest lowercase) and `suggestion` came from an all lowercase user dictionary entry, uppercases the first character cleanly. |
| `EditorHandle.setSpellIssues(issues, sentSource)` | `src/lib/editor.ts` | `SpellRange[]`, `string` | `void` | Drops update if `sentSource !== view.state.doc.toString()`. |
| `EditorHandle.clearSpellIssues()` / `removeSpellWord(word)` | `src/lib/editor.ts` | none / `word: string` | `void` | Clears all underlines or strips case insensitive matches immediately without waiting for IPC. |
| `EditorHandle.replaceSpellWord(from, to, replacement)` | `src/lib/editor.ts` | range + replacement string | `boolean` | Verifies range still matches bounds; dispatches atomic transaction with `isolateHistory.of("full")` and `Transaction.userEvent.of("input.spell")`; returns `true` if applied. |
| `EditorHandle.openSpellFixAtCaret()` | `src/lib/editor.ts` | none | `boolean` | Finds misspelled range with `from <= head && head <= to` on single selection; closes autocomplete, computes anchor via `view.coordsAtPos(from)`, calls `live.onSpellMenu`, returns `true` (or `false` if no misspelled word at caret). |

### Value sourcing

| Action or surface | Value produced or displayed | Source |
|---|---|---|
| Misspelled prose underlines | UTF-16 ranges `{ from, to, word }` | `check_spelling(liveDocText)` in Rust (`spellbook` `pl_PL` + `en_US` + `AppState.user_dictionary`) mapped via `mapByteRangesToUtf16` and filtered by `Session.ignoredWords` |
| Active word suppression | Caret position `activeSuppressPos` | Set to `tr.newSelection.main.head` on user `docChanged` inside `spellField`; cleared when caret moves outside `[from, to]` or on blur |
| Corrections menu suggestions | Up to 6 ranked words | `suggest_spelling(issue.word, session.locale)` in Rust (`pl_PL`, `en_US`, and `AppState.user_dictionary` edit distance `<= 2`) |
| Corrections menu screen anchor (right click) | `{ x, y }` screen px | `MouseEvent.clientX`, `MouseEvent.clientY` from `contextmenu` on `.cm-spell-err` |
| Corrections menu screen anchor (`Alt+Enter`) | `{ x, y }` screen px | `view.coordsAtPos(issue.from)` (`left`, `bottom + 4`), falling back to `view.coordsAtPos(head)` |
| Spellcheck enabled flag | `boolean` | `Settings.spellcheck` (default `true`), piped through `EditorPrefs.spellcheck` |
| `spell-fix` shortcut and Kbd badge | Canonical combination (default `Alt+Enter`) | `session.bindings["spell-fix"]` (`ACTION_SPECS` + `Settings.keys`, spec 0010) |
| Personal dictionary word list | Sorted `string[]` | `list_dictionary()`, updated by `add_dictionary_word` and `remove_dictionary_word` from `<config_dir>/dictionary.txt` |
| Underline colour in source / split | CSS colour | `--color-spell` from `src/styles/tokens.css` and `src/styles/base.css` |
| Underline colour in rendered page | CSS colour | `--page-spell` from `[data-page="..."]` in `src/styles/tokens.css` |
| All UI copy, menu items, ARIA labels, errors | Localized Polish / English strings | `messages/pl.json` and `messages/en.json` (*Copy*) |

### CST prose extraction and tokenizer rules

1. **Skipped CST subtrees**: `walk_node` immediately returns (without descending) on `Equation`, `Math`, `Raw`, `Label`, `RefMarker`, `Link`, `Str`, `LineComment`, `BlockComment`, `Shebang`, and `Error`.
2. **Prose runs inside `Markup`**: Every `SyntaxKind::Markup` node (document root, `Heading`, `ListItem`, `EnumItem`, `TermItem`, `Strong`, `Emph`, and `ContentBlock`) scans its direct children while tracking exact UTF-8 byte offsets:
   - `SyntaxKind::Text` and apostrophe `SyntaxKind::SmartQuote` (whose leaf text is `'` U+0027 or `’` U+2019) extend the current contiguous prose run `[run_start, run_end]`.
   - Any other child (`Space`, `Parbreak`, `Linebreak`, `Escape`, `Shorthand`, double quote `SmartQuote`, nested containers, `#` expressions, and so on) flushes the current prose run to the tokenizer and then recursively walks that child.
   - Code containers (`FuncCall`, `Args`, `Named`, `Code`, `CodeBlock`, `LetBinding`, `Conditional`, `ForLoop`, `WhileLoop`, `Array`, `Dict`, `Parenthesized`, `Ref`) recurse into children so `[...]` `ContentBlock` arguments (like `#emph[...]`, `#quote[...]`, `#footnote[...]`, `#table(...)`, `#figure(..., caption: [...])`, `@ref[supplement]`) have their inner `Markup` checked while code `Ident` and `Str` nodes emit nothing.
3. **Chunk level skips** (before splitting on punctuation): Split each prose run on Unicode whitespace, trim outer wrapper punctuation (`()[]{}"„”«»‹›,;:!?.…'’•` plus `U+2013` and `U+2014`), and skip the whole chunk if it:
   - contains `://` or `\` (URL or Windows path),
   - starts with `mailto:` or `www.` (ASCII case insensitive),
   - contains `@` with non empty characters on both sides (email),
   - contains 2 or more `/` slashes (`src/lib/editor.ts`),
   - matches `<seg>/<seg>.<ext>` (relative path with extension, 1 to 8 ASCII alnum chars), or
   - matches `<name>.<ext>` where `<ext>` is a known file extension (`typ`, `pdf`, `png`, `jpg`, `jpeg`, `gif`, `webp`, `svg`, `md`, `tex`, `bib`, `json`, `toml`, `yaml`, `yml`, `csv`, `txt`, `rs`, `ts`, `js`, `py`, `c`, `cpp`, `h`, `java`, `html`, `css`, `zip`, `gz`, case insensitive).
4. **Word extraction and token skips**: Split remaining chunks into maximal runs of characters satisfying `c.is_alphabetic() || c.is_numeric() || matches!(c, '-' | '\'' | '’')`. Trim leading and trailing `-`, `'`, and `’` while adjusting `start_byte` and `end_byte` accurately. Skip a token if:
   - character count `< 2` or byte length `> 360` (`spellbook::MAX_WORD_LEN`),
   - it contains any Unicode digit (`c.is_numeric()`),
   - it contains no alphabetic character, or
   - all alphabetic characters are uppercase (`c.is_uppercase()`) and there are at least 2 alphabetic characters (all caps acronyms like `PDF`, `CPU`, `AGH`).
5. **Hyphenated words and possessives**:
   - Normalize `’` (U+2019) to `'` for dictionary lookup only (never changing byte offsets).
   - If the whole token is accepted by `user_dict`, `pl_PL`, or `en_US`, accept it.
   - If the token ends with `'s` (case insensitive) and the stem before `'s` (when length `>= 2`) is accepted, accept it.
   - If the token contains internal `-`: split on `-` with exact byte offsets per part; check each non empty part independently with the same skip, dictionary, and `'s` rules, and emit `SpellIssue` only for parts that fail.

### Bilingual acceptance and suggestion ranking

1. **Acceptance**: `is_accepted(word, engines, user_dict)` returns `true` if `user_dict.contains_folded(word)` OR `engines.pl.check(word)` OR `engines.en.check(word)`.
2. **Primary language tie breaker for `suggest_spelling(word, locale)`**:
   - Contains any Polish diacritic (`ą ć ę ł ń ó ś ź ż Ą Ć Ę Ł Ń Ó Ś Ź Ż`) → Polish primary (`pl`, then `en`).
   - Otherwise, `locale == "en"` → English primary (`en`, then `pl`); all other values → Polish primary (`pl`, then `en`).
3. **Candidate collection and ranking**:
   - Collect `pl_sugs` from `engines.pl.suggest(normalized, &mut pl_sugs)`, `en_sugs` from `engines.en.suggest(normalized, &mut en_sugs)`, and personal dictionary words within Damerau Levenshtein distance `<= 2` (when `user_dict.words.len() <= 500`, preserving titlecase if the input was titlecase and the saved word is all lowercase).
   - Score each candidate by `(weighted_distance, source_tier, dict_rank)` where `weighted_distance` is Damerau Levenshtein cost in half units (exact char match = `0`, Polish diacritic fold match such as `a`/`ą` or `l`/`ł` = `1`, substitution / insertion / deletion / adjacent transposition = `2`), `source_tier` is `0` for primary dictionary, `1` for user dictionary close match, `2` for secondary dictionary, and `dict_rank` is the candidate's original index from Hunspell.
   - Deduplicate exact strings keeping the best score, and truncate to at most `6` suggestions.

### Editor underlines, corrections menu, and keyboard rules

1. **Native checker off**: `EditorView.contentAttributes.of({ spellcheck: "false" })` is always installed on the editor so WebView2 never renders native red squiggles.
2. **Independent `spellField`**: Lives beside `pageField` and provides `Decoration.mark({ class: "cm-spell-err" })` across all three views (`source`, `split`, `page`). On `tr.docChanged`, existing `issues` map through `tr.changes`, dropping any range whose `[from, to]` overlapped an edit, and `activeSuppressPos` is set to `tr.newSelection.main.head` when the transaction is a user edit with a single collapsed selection. When the selection moves outside the suppressed word (or on blur), `activeSuppressPos` clears to `null` and decorations rebuild immediately with zero extra IPC.
3. **Right click (`contextmenu`)**: Handled in `EditorView.domEventHandlers`. Runs ONLY when `view.state.facet(prefsFacet).spellcheck` is `true` AND `event.target` is inside `.cm-spell-err` AND a `SpellRange` matches `view.posAtCoords({ x: event.clientX, y: event.clientY })`. Calls `event.preventDefault()`, closes autocomplete (`closeCompletion(view)`), clears `SelectionToolbar`, and emits `live.onSpellMenu({ issue, at: { x: event.clientX, y: event.clientY } })`. All other right clicks return `false` untouched.
4. **Keyboard `Alt+Enter` (`spell-fix`)**: Handled in `keysExtension` (before `onFormat`) and in `session.svelte.ts` `perform("spell-fix")` (matching `trigger-suggest`: guards on active editor and no modal open, closes palette, focuses editor on `requestAnimationFrame`, and runs `openSpellFixAtCaret()`). `openSpellFixAtCaret()` requires `prefs.spellcheck === true` and single selection; it finds any `issue` in `spellField.issues` where `issue.from <= head && head <= issue.to` (even if currently hidden by `activeSuppressPos`), closes autocomplete, clears `SelectionToolbar`, computes screen coordinates via `view.coordsAtPos(issue.from)` (`{ x: rect.left, y: rect.bottom + 4 }`), and emits `live.onSpellMenu`. If no misspelled word touches the caret, it returns `false` and changes nothing.
5. **Menu latency and focus**: `openSpellMenu` increments `spellMenuTurn` and invokes `api.suggestSpelling(issue.word, this.locale)`. An 80 ms timer shows the menu with a disabled loading row only if suggestions are still pending (for example during first cold start); normally `suggest_spelling` finishes in ~5 to 20 ms and opens the menu directly with focus on the first suggestion. Picking a suggestion runs `editor.replaceSpellWord(...)` (`isolateHistory.of("full")`) and restores editor focus. Closing via `Esc` or `Tab` restores editor focus; clicking outside closes the menu without stealing focus from the clicked target.
6. **Settings shortcut recorder (`SettingsShortcuts.svelte`)**: Focusing a `.krec` button and pressing bare `Enter` triggers `onclick` → `start(id)` after the opening `keydown` has finished. While recording, `onKey` captures `window` `keydown` with `event.preventDefault(); event.stopPropagation();`, so pressing bare `Enter` or `Shift+Enter` displays `keysNeedsModifier` without reactivating the button, `Escape` cancels, and `Alt+Enter` (or `Ctrl+Enter`, `Ctrl+Shift+Enter`, `Alt+Shift+Enter`, `Ctrl+Alt+Enter`) records cleanly.

### Measurements and tokens

| Element | Layout and measurements | Tokens |
|---|---|---|
| `--color-spell` (`tokens.css`, `base.css`) | Light: `#c8372d`; Dark and `prefers-color-scheme: dark`: `#f07c70` | Distinct, legible wavy underline in `source` and `split` views |
| `--page-spell` (`tokens.css`) | `white`: `#c8372d`; `beige`: `#b43226`; `graphite`: `#f07c70`; `oled`: `#f2877c` | Legible on every note page colour independent of UI theme |
| `.cm-spell-err` (`editor.css`) | `text-decoration-line: underline`, `text-decoration-style: wavy`, `text-decoration-color: var(--color-spell)` (`var(--page-spell)` inside `.cm-rendered`), `text-decoration-thickness: max(1px, 0.08em)`, `text-underline-offset: 0.14em`, `text-decoration-skip-ink: none`, `transition: none; animation: none` | Zero line height shift at all font sizes and `.pg-sheet` `--pz` zooms (`25%` to `300%`) |
| `.menu.spell-menu` (`shell.css`) | Inherits `.menu` from `ui.css` (`position: fixed`, top layer, `z-index: var(--z-menu)`, `min-width: min(13rem, calc(100vw - var(--space-4)))`, `max-height: calc(100vh - 24px)`), plus `zoom: var(--ui-zoom)` | `--color-surface-raised`, `--color-border`, `--shadow-md`, `--color-text` |
| `.st-dict` (`settings.css`) | Add row flex (`gap: 8px`, input + secondary sm button); word list `.cd` (`max-height: 220px`, `overflow-y: auto`, thin scrollbar); row height `38px`, word + `IconButton` delete | `--color-surface`, `--color-border`, `--color-text`, `--color-danger` on inline validation error |

### Actions and shortcuts

| Action id | Owner | Default chord | Group | Icon | Label key | Palette | Shortcut sheet | Shortcut editor |
|---|---|---|---|---|---|---|---|---|
| `spell-fix` | editor | `Alt+Enter` | `edit` | `check` | `spell_fix` | yes | yes | yes |

`Alt+Enter` collides with no existing default in `src/lib/actions.ts` or `src/lib/toolbarActions.ts` and leaves `Ctrl+.` free for superscript (spec 0010).

### Copy

Every new string for `messages/pl.json` and `messages/en.json`:

| Key | Polish | English |
|---|---|---|
| `spell_fix` | Popraw pisownię | Correct spelling |
| `spell_menu_label` | Poprawki pisowni | Spelling corrections |
| `spell_loading` | Szukam poprawek… | Finding suggestions… |
| `spell_no_suggestions` | Brak podpowiedzi | No suggestions |
| `spell_add_dict` | Dodaj do słownika | Add to dictionary |
| `spell_ignore_session` | Ignoruj w tej sesji | Ignore in session |
| `spell_add_failed` | Nie udało się zapisać słowa w słowniku. | Could not save the word to the dictionary. |
| `settings_spellcheck` | Sprawdzanie pisowni | Spell checking |
| `settings_spellcheck_hint` | Podkreśla literówki po polsku i po angielsku, pomijając wzory i kod Typst. | Underlines typos in Polish and English while skipping math and Typst code. |
| `settings_dict_heading` | Słownik osobisty | Personal dictionary |
| `settings_dict_hint` | Słowa zapisane w pliku `dictionary.txt` są akceptowane we wszystkich notatkach. | Words saved in `dictionary.txt` are accepted across all notes. |
| `settings_dict_placeholder` | Dodaj słowo… | Add a word… |
| `settings_dict_add` | Dodaj | Add |
| `settings_dict_empty` | Twój słownik jest pusty. Dodaj słowo tutaj lub kliknij prawym przyciskiem podkreślony wyraz. | Your dictionary is empty. Add a word here or right click an underlined word. |
| `settings_dict_list` | Zapisane słowa w słowniku | Saved dictionary words |
| `settings_dict_remove` | Usuń „{word}” ze słownika | Remove “{word}” from dictionary |
| `settings_dict_bad_word` | Wpisz jedno słowo złożone z liter (maks. 64 znaki, bez spacji). | Enter a single word with letters (max 64 characters, no spaces). |
| `settings_dict_load_failed` | Nie udało się wczytać słownika | Could not load the dictionary |
| `settings_dict_save_failed` | Nie udało się zapisać słownika | Could not save the dictionary |

Reference every `settings_*` key above via `m.<key>()` in `src/lib/settingsLabels.ts` so `settingsMessages.test.ts` passes, and ensure no key mentions AI or assistant.

### Key invariants

- Typst source is the truth. Spell checking only decorates CodeMirror views; picking a correction replaces only the misspelled word in plain Typst source, and no spell metadata is ever written into a note.
- The page never touches disk and never chooses a dictionary path. Rust resolves `dictionary.txt` solely beside `AppState.settings_file` and writes atomically via `files::write_atomically`.
- 100% offline. Both Hunspell dictionaries ship inside the app binary; spell checking makes zero network requests.
- `spellcheck` lives only in Rust's `settings.json` and follows every spec 0010 read, write, invalid value, and unknown key rule.
- Built in `pl_PL` and `en_US` dictionaries stay immutable in `OnceLock`; adding or removing personal dictionary words never mutates built in stems.
- Picking a correction is one atomic undo step (`isolateHistory.of("full")`) and preserves the note's line endings.
- All menu labels and dictionary entries render via Svelte text interpolation or DOM text nodes, never `innerHTML`.

### Security model

Local single user desktop app with zero network surface. `check_spelling` and `suggest_spelling` operate purely in memory on the passed strings and a cloned snapshot of `AppState.user_dictionary`, never touching the filesystem. `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` accept no path from the page; Rust derives `<config_dir>/dictionary.txt` from `AppState.settings_file`, validates words strictly (rejecting newlines, whitespace, control characters, and lengths `> 64` so line injection is impossible), and writes atomically. Bundled dictionaries are static read only bytes compiled into the binary.

### Critical test scenarios

- **Rust (`spellcheck.rs`)**: `warmup()` succeeds cleanly on the bundled compressed `pl_PL` and `en_US` dictionaries; Polish inflected forms (`całkować`, `całkowaliśmy`, `twierdzeń`, `żółć`) and English words (`theorem`, `don't`, `it's`, `student's`, `O'Connor`) pass; mixed Polish and English prose flags only typos (`matematykaa`, `theorm`); CST extraction checks headings, lists, `*strong*`, `_emph_`, `#emph[...]`, `#quote[...]`, `#footnote[...]`, `#table(...)`, `#figure(..., caption: [...])`, and `@ref[supplement]` while skipping `$x + alphaz$`, `#set page(paper: "a4")`, `#image("wykresz.png")`, raw blocks, `<lbl-typo>`, `@ref-typo`, and `// komentarzz`; tokenizer skips single letters, numbers/units (`20px`), digit words (`v2`), acronyms (`PDF`, `AGH`), URLs, emails, and file paths; hyphenated words (`bielsko-bialski`, `k-means`, `t-SNE`) pass while `biało-czerwonyy` flags only `czerwonyy`; `suggest_spelling("ksiazka", "pl")` returns `książka` #1, `suggest_spelling("theorm", "en")` returns `theorem` #1, and `suggest_spelling` caps at 6 deduplicated entries and includes close personal dictionary words. Verifies **AC-1** to **AC-5**.
- **Rust (`dictionary.rs`)**: Missing `dictionary.txt` reads as `[]` without creating the file; `add_word` validates, trims, rejects empty / spaces / newlines / control chars / digits only / `> 64` chars with `BadDictionaryWord`, deduplicates case insensitively, sorts case insensitively, and writes UTF-8 `\n` atomically; `remove_word` removes case insensitively and is idempotent; non UTF-8 file returns an error without clobbering the bytes on disk. Verifies **AC-6**.
- **Rust (`settings.rs` & `keys.rs`)**: `spellcheck` defaults to `true`, invalid JSON types (`"true"`, `1`) read as `true` without rewriting the file, `SettingChange::Spellcheck(false)` persists `false` while keeping unknown keys; `is_valid_combination` accepts `Alt+Enter`, `Ctrl+Enter`, `Ctrl+Shift+Enter`, `Alt+Shift+Enter`, `Ctrl+Alt+Enter` and rejects `Enter` and `Shift+Enter`. Verifies **AC-12**, **AC-14**.
- **Vitest (`spell.test.ts`, `editorPrefs.test.ts`, `shortcuts.test.ts`, `settingsMessages.test.ts`, `shellMessages.test.ts`)**: `mapByteRangesToUtf16` maps ASCII, 2 byte Polish letters (`ąęółśżźćń`), and 4 byte emoji accurately in one pass; `filterSpellIssues` drops session ignored words case insensitively; `preserveReplacementCase` capitalizes lowercase user dictionary matches for titlecase originals; `prefsFromSettings` defaults `spellcheck` to `true`; `shortcuts.ts` maps `code === "Enter"` to `"Enter"`, accepts `Alt+Enter` and `Ctrl+Enter`, and returns `needs-modifier` for `Enter` and `Shift+Enter`; message tests verify all PL/EN keys and placeholders. Verifies **AC-5**, **AC-7**, **AC-12**, **AC-14**, **AC-16**.
- **Component / Editor (jsdom)**: `.cm-content` has `spellcheck="false"`; `spellField` renders `.cm-spell-err` in both rendered and source modes, maps ranges across edits in other paragraphs, suppresses the active word while typing inside `[from, to]` and reveals it once the caret leaves; right clicking `.cm-spell-err` calls `preventDefault` and fires `onSpellMenu`, whereas right clicking plain text or line margin leaves the default menu alone; `Alt+Enter` opens the menu on a misspelled word and does nothing on a valid word; `replaceSpellWord` reverts completely with one `Ctrl+Z`; `SettingsShortcuts.svelte` starts recording on `Enter`, refuses bare `Enter` and `Shift+Enter` while recording, cancels on `Escape`, and records `Alt+Enter`; `SettingsDictionary.svelte` lists, adds, validates, and removes words; `Menu.svelte` clamps inside short/narrow viewports and passes `restore` on close. Verifies **AC-8** to **AC-15**.
- **Native window**: Open a bilingual Polish and English note with math, `#figure`, `#emph[...]`, URLs, and typos in `source`, `split`, and `page` view (at 50% and 150% `--pz` zoom), at `1440 × 900` and `760 px`, in light, dark, and `system` themes, all four page colours, UI sizes `s`, `m`, and `l`, and Polish/English locales; test right click correction + `Ctrl+Z`, `Alt+Enter`, Add to dictionary (verify persistence across restart), Ignore in session (verify cleared after restart), Settings toggle off/on, Settings Personal dictionary add/remove, and shortcut recording `Alt+Enter`. Verifies **AC-1** to **AC-16**.

## Build plan

Skateboard: each milestone leaves the app building, tested, and usable, and lands as one logical commit.

1. **Rust Hunspell engine, bundled dictionaries, CST prose extractor, and personal dictionary.** Add `spellbook 0.4.2` and direct `flate2` to `src-tauri/Cargo.toml`, bundle compressed UTF-8 `pl_PL` and `en_US` dictionaries under `src-tauri/dictionaries/` with licence files and root `THIRD-PARTY-NOTICES.md`, implement `src-tauri/src/dictionary.rs` and `src-tauri/src/spellcheck.rs` (`OnceLock` warmup, lossless `typst_syntax` CST walk, Unicode tokenizer, bilingual acceptance, merged diacritic aware suggestions), register `check_spelling`, `suggest_spelling`, `list_dictionary`, `add_dictionary_word`, and `remove_dictionary_word` with `tauri-specta`, and add full Rust unit tests. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-6**.
2. **Editor underlines, live debounced checking, active word protection, and `spellcheck` toggle.** Flip `Settings.spellcheck` default to `true` in `src-tauri/src/settings.rs` (updating Spec 0010 tests), add `spellcheck` to `EditorPrefs`, add `src/lib/spell.ts` (`mapByteRangesToUtf16`, `filterSpellIssues`, `preserveReplacementCase`), wire `spellcheck="false"` and `spellField` (`.cm-spell-err` decorations, edit mapping, active word guard) into `src/lib/editor.ts`, add `--color-spell` and `--page-spell` tokens and `.cm-spell-err` styles in CSS, wire debounced 350 ms checks with turn counter in `session.svelte.ts`, and add the `spellcheck` switch row in Settings › Edytor źródła › Pisanie. Satisfies **AC-8**, **AC-9**, **AC-12**, part of **AC-16**.
3. **Corrections menu (right click and `Alt+Enter`), `"Enter"` shortcut support, and session ignore.** Add `"Enter"` shortcut support to `src/lib/shortcuts.ts` and `src-tauri/src/settings/keys.rs` (and verify `SettingsShortcuts.svelte` recording), register `spell-fix` (`Alt+Enter`, editor owned) in `actions.ts`, `actionLabels.ts`, `editor.ts`, and `session.svelte.ts`, wire `.cm-spell-err` `contextmenu` handling and `openSpellFixAtCaret()` in `editor.ts`, extend `Menu.svelte` with `onClose(restore)` and bottom clamping, mount the point mode corrections menu in `NoteStage.svelte` with single undo replacement (`isolateHistory.of("full")`), Add to dictionary, and Ignore in session, plus overlay, modal, and `SelectionToolbar` coordination. Satisfies **AC-7**, **AC-10**, **AC-11**, **AC-14**, **AC-15**, part of **AC-16**.
4. **Personal dictionary UI in Settings, complete PL/EN copy, and cross view verification.** Build `src/lib/ui/SettingsDictionary.svelte` and mount it in Settings › Edytor źródła with list, quick add, validation errors, remove, and empty state wired to live recheck; complete all Polish and English strings in `messages/pl.json` and `messages/en.json` and verify `settingsMessages.test.ts` and `shellMessages.test.ts`; run full cross view, theme, page colour, zoom, `760 px` narrow layout, and native window verification. Satisfies **AC-13**, **AC-16**, and full end to end verification of **AC-1** to **AC-16**.

## Consequences

**Positive**:
- Polish and English spell checking works 100% offline with zero Windows language pack installation, zero network traffic, and full Polish morphological inflection.
- Bilingual merged acceptance eliminates language switching friction and false flags on mixed Polish/English STEM paragraphs.
- Lossless `typst_syntax` CST extraction accurately checks styled Typst prose (`#emph[...]`, `#figure(..., caption: [...])`, `#table(...)`) while staying completely quiet on math, code, labels, references, and raw blocks.
- Splitting fast `check_spelling` from on demand `suggest_spelling` keeps typing responsive while still offering rich Hunspell ngram corrections on right click or `Alt+Enter`.
- Reusing `Menu.svelte` in top layer point mode gives WAI ARIA navigation, `Esc` layer ordering, `--ui-zoom` scaling, and `.pg-sheet` zoom independence with minimal new UI code.

**Negative / tradeoffs**:
- Bundling compressed `pl_PL` and `en_US` dictionaries adds roughly 2.0 to 2.4 MB to the installer and binary, and roughly 35 to 55 MB of RAM once both dictionaries are parsed into memory.
- Initial dictionary decompression and parsing takes roughly 150 to 400 ms in a release build (mitigated by background warmup at startup so window launch never blocks).
- Bilingual merged acceptance means a rare English typo that happens to be a valid Polish word (or vice versa, such as `far` or `mat`) is accepted rather than flagged; this is an intentional tradeoff chosen in D2 over noisy per paragraph language detection.
- `spellbook 0.4.2` is licensed under `MPL-2.0` (weak file level copyleft), requiring attribution in `THIRD-PARTY-NOTICES.md` while keeping WYSITyp's own codebase under MIT.

**Neutral**:
- Spec 0010's `spellcheck` default changes from `false` to `true`, and its shortcut rules gain `"Enter"` and `spell-fix` (`Alt+Enter`).
- `flate2` moves from a transitive dependency in `Cargo.lock` to a direct dependency in `src-tauri/Cargo.toml`.

## Deferred to later slices

| Slice | Left out here |
|---|---|
| Grammar and style help | Sentence level grammar checking, punctuation rules, and Polish/English style suggestions |
| Additional dictionary languages | Installing or bundling languages beyond Polish (`pl_PL`) and US English (`en_US`) |
| Dictionary import / export UI | Bulk editing `dictionary.txt` from inside the app (students can already edit the plain UTF-8 file directly in any text editor) |

## Follow-up

- [ ] Run an independent design cross check on this spec (Gemini 4 Hydrogen) before implementation begins.
- [ ] During `/sync` after shipping feature 11, update spec 0010's settings key table (`spellcheck` default `true`, control shipped), shortcut rules (`"Enter"` key and `spell-fix`), and `docs/scope/scope.md` Deferred note for `spellcheck`.

## Rationale

Reasoning, options considered, licence analysis, and verified crate, syntax, and UI facts: see [rationale.md](rationale.md).
