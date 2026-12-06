# 0014. Smart suggestions for Typst and math

**Date**: 2026-12-06
**Status**: In Progress

## Summary

This spec designs scope feature 13 (smart suggestions for Typst and math). As you type `#` commands, `@` references, or math inside `$...$`, a calm popup suggests valid Typst functions, keywords, math symbols, LaTeX aliases (such as `\alpha` or `\leq`), curated lecture snippets, and labels or headings from your notes. The function and operator list comes directly from the bundled Typst 0.15 library in Rust, so suggestions stay accurate and offline. An index built with `typst_syntax` finds labels across the open folder without letting the page touch disk, and picking an unlabelled heading or figure in the current note attaches `<slug>` and inserts `@slug` in one undo step.

The owner confirmed all five design choices (D1 to D5) on 2026-12-06: triggers and LaTeX math aliases, acceptance and typing speed guards, folder wide `@` references with atomic local auto labelling, engine plus curated snippet data with one settings switch and one shortcut, and a clean spec with no references section.

## Requirements

**User stories**:
- As a student writing a lecture note, I want Typst functions, keywords, and common lecture blocks (`figure`, `table`, theorem blocks) to complete as I type `#`, so that I spend time on lecture content rather than syntax.
- As a student writing equations at lecture speed, I want Typst math names, symbols, and familiar LaTeX aliases (`\alpha`, `\leq`, `\frac`) to complete cleanly without getting in the way when I type single variables like `x`, `y`, `n` or line breaks `\\`.
- As a student citing an earlier theorem, heading, or figure in the same note or folder, I want `@` to list targets from my notes and automatically label an unlabelled heading or figure in the current note in one undo step, so that cross references take seconds.
- As a student who prefers a quiet page, I want to turn automatic popups off in Settings and still invoke suggestions on demand with `Ctrl+Space` (or a shortcut I choose).

**Acceptance criteria** (each criterion is tested in the native window, `bun run tauri dev`, at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes):

*Triggers and suppression*
- **AC-1**: Typing `#` followed by 1 or more identifier characters in markup, math, or a `#` prefixed code keyword (or 2 or more identifier characters inside a `#{ ... }` or `#let` code expression not immediately preceded by `#`) opens suggestions containing curated markup snippets, global Typst functions, types, modules, and constants read from bundled Typst `0.15`, plus Typst language keywords. Bare `#` does not auto open (so `#[`, `#{`, `#(`, and `#"` never flash a popup), while manual `trigger-suggest` opens on bare `#`. Dotted prefixes `#calc.` and `#sym.` complete `calc.*` functions and constants (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf`) and `sym.*` symbols. Accepting a regular function (or a type with a constructor) inserts `name(...)` with the caret inside the parentheses unless `(` already follows the caret; accepting a module inserts `name.` (unless `.` already follows) and opens dotted completion; accepting a statement or clause keyword appends a space unless whitespace already follows; accepting a constant, a constructorless type, or a literal keyword (`none`, `auto`, `true`, `false`, `break`, `continue`) inserts plain `name`.
- **AC-2**: Inside a math span (`$...$`), typing 2 or more letters opens Typst math snippets, math functions, text operators, and spacings from bundled Typst `0.15`, plus symbols from `list_symbols` (with Polish and English catalog words matching from 3 or more letters). Typing a single letter (`x`, `y`, `n`) never auto opens suggestions. Accepting a math function inserts `name(...)` with the caret inside the parentheses unless `(` already follows; accepting a math text operator or spacing inserts plain `name`; accepting a math symbol preserves inline versus display `$` spacing rules (matching spec 0013 AC-8 and AC-10), still inserts `symbol.name` with safe word spacing inside an unclosed `$` span (such as when `autopair` is off), and records the symbol through `record_recent_symbol`.
- **AC-3**: Inside a math span, typing `\` followed by 1 or more ASCII letters after an even number of preceding backslashes opens LaTeX aliases (`\alpha` to `alpha`, `\leq` to `lt.eq`, `\frac` to the `frac` snippet, and so on). LaTeX matching is case sensitive first, so `\Delta` ranks `Delta` ahead of `delta`. Accepting replaces both the leading `\` and the typed alias with pure Typst. Typing `\\` (Typst math line break), `\\alpha`, `\ ` (escaped space), or `\$` never opens the popup.
- **AC-4**: Ordinary prose typing and `/` in prose never auto open suggestions. Manual `trigger-suggest` in plain prose offers the curated markup snippets inserted with a leading `#`. Inside strings (`"..."`), raw code (inline backticks and fenced blocks), line or block comments (`//`, `/* */`), immediately after an escaped trigger (`\#`, `\@`), or with multiple selections active, both auto and manual triggers return no suggestions.

*Acceptance, snippet stops, and dismissal*
- **AC-5**: Pressing `Tab` or `Enter` accepts the selected suggestion immediately (`interactionDelay: 0`). Clicking a row with the mouse accepts it without stealing editor focus. Accepting a curated snippet enters CodeMirror snippet mode: `Tab` moves to the next placeholder, `Shift+Tab` moves to the previous placeholder, and `Esc` or moving the caret outside the field exits snippet mode. When no completion popup and no active snippet field is present, `Enter`, `Backspace`, `Tab`, and `Shift+Tab` keep their existing list continuation and indent behaviour from spec 0002 and spec 0010. Pressing `Esc`, space, or any punctuation outside the active trigger prefix dismisses the popup immediately without inserting text.

*Data sources and ranking*
- **AC-6**: Rust command `list_typst_completions` builds its list once via `OnceLock` from `typst_library::Library::builder().build()` (with `use typst::LibraryExt;`, never waiting on the compile engine lock). It includes global functions, types with optional constructor signatures, modules (`calc`, `math`, `sym`, `sys`, `pdf`, excluding `emoji`), `calc.*` functions and constants (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf`), prelude constants, math functions, math text operators (`sin`, `lim`, `dif`, and so on), math spacings (`thin`, `med`, `thick`, `quad`, `wide`), and Typst keywords. Deprecated bindings are skipped, parameter signatures stay compact, and brief doc summaries strip Typst internal doc markup (`@ref[text]`, `#short-or-long`, example blocks). The 20 curated lecture snippets (10 markup and code, 10 math) provide full localized templates for both `pl` and `en`, and a Rust test compiles both `pl` and `en` instantiations of all 20 snippets through Typst `0.15` with zero errors or warnings.
- **AC-7**: One pure TypeScript function `suggestAt` computes and ranks all completions deterministically (CodeMirror receives `filter: false` with explicit `getMatch` ranges). On `#` and code triggers, ranking prefers exact match, then curated snippet prefix, then function or keyword prefix, then type, module, or constant prefix, then Polish or English snippet alias, then substring or fuzzy match. Inside math, `recent_symbols` (newest first) rank ahead of other entries within the same match tier, followed by curated math snippets, math functions and operators, catalog symbols, and remaining engine symbols.

*`@` references and atomic local auto labelling*
- **AC-8**: Typing `@` at the start of a line or after whitespace or opening punctuation (`(`, `[`, `{`, `,`, `;`, `:`, `$`) in markup auto opens reference suggestions (0 or more prefix characters when targets exist); inside math, `@` auto opens from 1 or more characters (and on bare `@` via manual trigger). Email like text (`student@pwr.edu.pl`) never triggers `@` suggestions. Two Rust commands back the list using `typst_syntax::parse`: `index_note_refs` parses the active live buffer in memory (never touching disk), and `index_workspace_refs` walks `.typ` files inside the open workspace folder through `access.rs` and `files::resolve_inside_root` rules (skipping symlinks, hidden files or folders starting with `.`, `*.assets` folders, non UTF 8 files, and files over 2 MB, capped at 500 files, returning an empty list when no folder is open).
- **AC-9**: `@` suggestions rank in four strict tiers: (1) existing `<label>` targets in the current note, (2) unlabelled headings and markup context `#figure(...)` calls in the current note (excluding any heading or figure whose inclusive byte span `start_byte <= caret_byte && caret_byte <= end_byte` contains the caret), (3) existing `<label>` targets in workspace files directly referenced by `#include "..."` or `#import "..."` from the current note (matched with `pathsMatch`), and (4) existing `<label>` targets in all other `.typ` files of the open folder. Matching folds Polish diacritics (`foldPolish`) across both the label or preview slug and the heading text or figure caption. Cross file entries show the source file path and are strictly read only: unlabelled headings or figures in other files are never listed and other files on disk are never modified.
- **AC-10**: Selecting an existing `<label>` replaces `@prefix` with `@label`. Selecting an unlabelled heading or `#figure(...)` in the current note builds a valid Typst label slug (Polish letters folded `ą` to `a` through `ż` to `z`, non ASCII combining marks stripped, apostrophes removed, lowercase, `-` separators, `fig-` prefix for figures, max 40 characters, deduplicated with `-2`, `-3`, and so on against every existing label in the current note and open workspace) and applies BOTH edits (sorted by `from`) in ONE CodeMirror transaction tagged with `isolateHistory.of("full")`, `pickedCompletion.of(completion)`, and `Transaction.userEvent.of("input.complete")`: inserting ` <slug>` (or `<slug>` if whitespace already precedes `insertPos`) at the heading end before any trailing spaces, inline comments, or `\r\n` / `\n`, or right after `#figure(...)`, AND replacing `@prefix` with `@slug` at the caret. This works whether the target lies above or below the caret, keeps CRLF intact, and reverts completely with one `Ctrl+Z`.
- **AC-11**: `Session` refreshes the workspace reference cache when a folder opens, clears it when a folder closes, and refreshes it after note create, rename, delete, save, and window focus. Active note refs refresh on tab switch, after edits with a 300 ms debounce, and on demand when `@` opens on a buffer that changed since the last snapshot. A serial turn counter drops stale async responses so older reads never overwrite newer ones.

*Settings and configurable shortcut*
- **AC-12**: Settings gains one boolean key `autocomplete` (default `true`) in `src-tauri/src/settings.rs` and `src-tauri/src/settings/keys.rs` (`SettingChange::Autocomplete`), following every spec 0010 read, write, invalid value, and unknown key rule. Settings › Edytor źródła › Pisanie gains one switch row for `autocomplete`. Turning it off stops automatic popups at once and persists across restarts, while manual `trigger-suggest` still opens suggestions on demand.
- **AC-13**: Both `src/lib/shortcuts.ts` and `src-tauri/src/settings/keys.rs` accept `"Space"` (`KeyboardEvent.code === "Space"`) as a shortcut key and add `Alt+Space` (Windows window menu) to the reserved list. `Ctrl+Space` is valid, passes `set_keys`, and can be recorded in Settings › Skróty klawiszowe; bare `Space` is refused as missing a modifier and `Alt+Space` is refused as reserved.
- **AC-14**: `trigger-suggest` is an editor owned action in `ACTION_SPECS` (group `edit`, icon `code`, default `Ctrl+Space`), visible in the command palette, the shortcut sheet, and Settings › Skróty klawiszowe. Rebinding or clearing it applies live with no restart; whenever `trigger-suggest` is rebound away from `Ctrl+Space` or cleared (`""`), `keysExtension` swallows `Ctrl+Space` so `basicSetup`'s built in `completionKeymap` cannot fire. Running `trigger-suggest` on the start page, on the welcome page, or while a modal is open does nothing.
- **AC-15**: Every new string (settings switch and hint, action label, ARIA listbox label, badge and info panel labels) exists in both `messages/pl.json` and `messages/en.json` and switches live when the locale changes.

*Views, overlays, themes, and accessibility*
- **AC-16**: Suggestions work in `source`, `split`, and `page` (`rendered`) views, including inside `.pg-sheet` at every zoom level (`25%` to `300%`). The popup uses CodeMirror `tooltips({ position: "fixed", tooltipSpace })` bounded to the visible `.editor` rect with an 8 px inset so it never overlaps `.topbar`, `.rail`, or `.dock`. Popup typography uses explicit chrome sizing (`calc(12.5px * var(--ui-zoom, 1))`, with no CSS `zoom` on the tooltip element) so `--pz` sheet scaling never shrinks or bloats it.
- **AC-17**: While a completion popup is open or while stepping between snippet placeholders, `SelectionToolbar` (`.float-tb`) in `page` view is suppressed so it never pops up over a selected placeholder. Pressing `Esc` closes the completion popup before any page layer (`src/lib/layers.ts` already yields `Esc` to `.cm-tooltip` inside `.cm-editor`). Opening `SymbolDialog`, `CommandPalette`, `SettingsModal`, or switching tabs or views closes any open completion popup.
- **AC-18**: In light and dark themes (with `system` leaving `data-theme` off `html`), at UI sizes `s`, `m`, and `l`, at `1440 × 900` and `760 px` wide, and with `prefers-reduced-motion: reduce`, the completion list and info card match Papier tokens (`--color-surface-raised`, `--color-border`, `--color-accent-soft`, `--shadow-md`), expose `role="listbox"`, `role="option"`, `aria-selected`, `aria-activedescendant`, and localized `aria-label`, and build every label, signature, doc summary, and reference title with DOM text nodes (never `innerHTML`).

## Decision

**Chosen option**: Option 1, CodeMirror 6 `@codemirror/autocomplete` driven by a pure TypeScript ranking engine (`filter: false`) over Rust inspected Typst `0.15` completions, `typst_syntax` reference indexing, existing symbol data, and 20 curated lecture snippets.

Rust extracts all global and math definitions once from bundled `typst-library` and parses note and workspace references safely with `typst-syntax`. A single pure TypeScript module detects trigger contexts using `contextAt`, ranks candidates with Polish folding and `recent_symbols` boosting, applies safe math spacing and atomic single undo local labelling, and feeds CodeMirror's tooltip and snippet machinery through a reconfigurable compartment.

**Implementation skills**: `svelte-code-writer` (`sveltejs/ai-tools`, `.agents/skills/svelte-code-writer/`) · `svelte-core-bestpractices` (`sveltejs/ai-tools`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`antfu/skills`, `.agents/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.agents/skills/tauri-v2/`) · `typst` (`lucifer1004/claude-skill-typst`, `.agents/skills/typst/`)

### Decisions

| # | Decision | Status | Choice |
|---|---|---|---|
| D1 | Triggers and LaTeX in math | Decided (owner, 2026-12-06) | Auto trigger on `#`, `@`, and inside `$...$` on Typst math names, symbols, and `\name` LaTeX aliases while never breaking `\\`, `\ `, or `\$`. No `/` trigger in prose. Manual trigger via `Ctrl+Space`. |
| D2 | Acceptance, dismissal, typing speed | Decided (owner, 2026-12-06) | Accept with `Tab` or `Enter`, snippet placeholders via `Tab` and `Shift+Tab`. `Esc`, space, or punctuation dismisses without inserting. Inside math, auto open only from `2+` letters (or `1+` char after `\`, `#`, or `@`) so single variables like `x`, `y`, `n` stay undisturbed. |
| D3 | `@` references across note and folder | Decided (owner, 2026-12-06) | Rust `typst_syntax` indexer scans live active buffer and open workspace `.typ` files behind `access.rs`. Ranks current note first, then `#include` / `#import` targets, then other folder notes. Unlabelled current note heading or `#figure` gets `<slug>` and `@slug` atomically in one undo step (`isolateHistory.of("full")`). Other files stay read only. |
| D4 | Data sources, snippets, settings | Decided (owner, 2026-12-06) | Global and math definitions read from bundled Typst `0.15` (`typst_library`), plus 20 curated lecture snippets, plus `list_symbols` / `symbolCatalog.json` boosting `recent_symbols`. One Settings key `autocomplete` (bool, default `true`, under Edytor źródła) and one shortcut `trigger-suggest` (`Ctrl+Space`). |
| D5 | References section and cross check | Decided (owner, 2026-12-06) | Omit `## References` (`REFERENCES_LEVEL: none`); independent cross check runs on a separate model next. |
| D6 | Reusing `basicSetup` with custom autocomplete config | Recommended | Keep `basicSetup`, add `@codemirror/autocomplete` as an explicit dependency in `package.json`, pass `autocompletion({ defaultKeymap: false, ... })` in a new `suggestCompartment` (zero `combineConfig` conflict because `basicSetup` passes `{}`), place a unified completion, snippet, and structure keymap at `Prec.highest`, and swallow `"Ctrl+Space"` in `keysExtension` when `trigger-suggest` no longer owns it. |
| D7 | Custom ranking with `filter: false` | Recommended | Run our own deterministic ranker in `src/lib/suggest.ts` with `filter: false` and `update` on `CompletionResult` so Polish diacritics (`foldPolish`), LaTeX case sensitivity, `recent_symbols` order, and strict `@` scope tiers work cleanly without fighting CodeMirror's `FuzzyMatcher` or `±99` boost cap. |
| D8 | Behaviour when `autocomplete` is off | Recommended | Turning `autocomplete` off sets `activateOnTyping: false` in `suggestCompartment` (disabling all automatic popups while typing) while keeping manual `trigger-suggest` (`Ctrl+Space`) active on demand. |
| D9 | Cross file unlabelled targets | Recommended | `index_workspace_refs` returns only existing `<label>` targets from other files. WYSITyp never edits unopened files on disk behind your back. |
| D10 | `Alt+Space` reservation | Recommended | Adding `"Space"` to valid shortcut keys reserves `Alt+Space` on both TypeScript and Rust sides because Windows uses `Alt+Space` for the window system menu. |

## Feature design

### Components and what changes

| File | Change |
|---|---|
| `package.json` | Add `@codemirror/autocomplete` as an explicit direct dependency (same pinned version already resolved under `codemirror` in `bun.lock`). |
| `src-tauri/src/completions.rs` (new) | Builds the cached `OnceLock<Vec<TypstCompletion>>` list from `typst_library::Library::builder().build()` using `use typst::LibraryExt;` (matching `symbols.rs`): global funcs, types (with constructor params), modules (excluding `emoji`), `calc.*` funcs and `Value::Float` constants (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf` as `kind: "constant"`), prelude constants, math funcs, math `Value::Content` entries classified explicitly as `"spacing"` for the 5 names (`thin`, `med`, `thick`, `quad`, `wide`) and `"operator"` for all other `Value::Content` bindings (skipping `Value::Symbol`), and the exact Typst keyword list. Strips Typst internal doc markup into brief plain summaries. Unit tests verify key entries, no deprecations, no duplicates, clean docs, and read `src/lib/suggestSnippets.json` via `include_str!` to compile both `pl` and `en` instantiations of all 20 curated snippets through Typst `0.15`. |
| `src-tauri/src/refs.rs` (new) | `typst_syntax::parse` AST indexer returning `NoteRefs` (`index_note_refs`) and `WorkspaceRefs` (`index_workspace_refs`). Extracts existing `<label>`s, labelled and unlabelled `Heading`s (with exact `insert_byte` before trailing spaces, inline comments, and `\r\n`/`\n`), labelled and unlabelled `#figure(...)` / `#figure[...]` calls ONLY in markup context (never inside `#let` or `#{ ... }`, with caption text and exact `insert_byte` right after the call), and `#include` / `#import` paths. Leading `/` paths (`#include "/a.typ"`) resolve from `workspace_root`; relative paths (`#include "a.typ"`, `"../a.typ"`) resolve from the active note's parent directory; every resolved path is validated via `files::resolve_inside_root` (silently skipping escaping paths). Walks workspace `.typ` files with symlink, dotfile, `.assets`, 2 MB file size, and 500 file caps. Unit tests cover Polish headings, CRLF, inline comments, multi line figures, code block `#figure` exclusion, `#include` absolute and relative resolution, and symlink/cap guards. |
| `src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs` | Add `autocomplete: bool` (default `true`) to `Settings` and `SettingChange::Autocomplete(bool)`. Add `"Space"` to `is_shortcut_key` and reserve `Alt+Space` in `is_reserved_shortcut`. Update unit tests in `keys.rs` (`Ctrl+Space` valid, `Alt+Space` reserved). |
| `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` | Register `list_typst_completions`, `index_note_refs`, and `index_workspace_refs` (running `index_workspace_refs` via `tauri::async_runtime::spawn_blocking` after cloning `workspace_root`) with `tauri-specta`, regenerating `src/bindings.ts`. |
| `src/lib/api.ts` | Add `listTypstCompletions()`, `indexNoteRefs(path, source)`, and `indexWorkspaceRefs()` wrappers. |
| `src/lib/insert.ts` | Add `mathSymbolInsertion(source, from, to, spans, symbol)` helper that delegates to `symbolInsertion` inside a closed math span and otherwise inserts `symbol.name` with `spaceBeforeName` and `spaceAfterName` when `contextAt(source, from).mode === "math"` (so unclosed `$al` or `$\leq` when `autopair` is `false` inserts `alpha` or `lt.eq` instead of glyphs `α` or `≤`). |
| `src/lib/suggestSnippets.json`, `src/lib/suggestSnippets.ts` (new) | `suggestSnippets.json` holds the 20 curated lecture snippets (10 markup/code, 10 math) with full localized templates for both `pl` and `en` (including `*Twierdzenie (...).*` / `*Theorem (...).*`, `*Definicja (...).*` / `*Definition (...).*`, `_Dowód._` / `_Proof._`, and `"dla"` / `"if"` in `cases`) plus search aliases and supplemental LaTeX command aliases (`\frac`, `\sqrt`, `\lim`, `\sum`, `\int`, `\vec`, `\mat`, `\cases`, `\binom`, `\sin`, `\cos`, `\tan`, `\ln`, `\log`, `\exp`, `\det`, `\text`, and common accents), so Rust tests read the exact same file via `include_str!`. `suggestSnippets.ts` loads and formats them for the active locale; literal `{` and `}` in any template are escaped for CodeMirror's `snippet()` parser (which treats both `${...}` and `#{...}` as placeholders). |
| `src/lib/suggest.ts` (new, pure) | Context trigger detector (reusing `contextAt` from `src/lib/spans.ts`), `loadTypstCompletions()` cached loader, `suggestAt(...)` deterministic ranker with `getMatch` ranges (matching `noteRefs.linked_files` against `workspaceRefs` via `pathsMatch` and excluding unlabelled targets with `start_byte <= caret_byte && caret_byte <= end_byte`), `slugifyLabel(title, kind, existingLabels)` (Polish transliteration + collision suffixes), and pure helpers for atomic local label edits (sorted by `from`, inserting `" <slug>"` unless whitespace precedes `insertPos`) and safe math symbol replacement via `mathSymbolInsertion`. Covered by `src/lib/suggest.test.ts`. |
| `src/lib/editorPrefs.ts` | Add `autocomplete: boolean` to `EditorPrefs` (default `true`), mapped as `saved.autocomplete ?? true` in `prefsFromSettings` and compared in `samePrefs` (updating `src/lib/editorPrefs.test.ts`), so `session.svelte.ts`'s existing `editor.setPrefs` path pushes toggles live into `suggestCompartment`. |
| `src/lib/shortcuts.ts` | Support `code === "Space"` in `keyOfCode`, `"Space"` in `isShortcutKey`, and reserve `Alt+Space` in `isReserved`. Update `src/lib/shortcuts.test.ts`. |
| `src/lib/actions.ts`, `src/lib/actionLabels.ts` | Add `trigger-suggest` (`labelKey: "trigger_suggest"`, `group: "edit"`, `icon: "code"`, `key: "Ctrl+Space"`, `editor: true`), add `"trigger-suggest"` to `EditorCommand` and `editorKeyTable`, and add `"Ctrl+Space"` to the swallowed editor default chords alongside `HISTORY_DEFAULTS` so unbound/rebound `trigger-suggest` never falls through to `basicSetup`. |
| `src/lib/editor.ts` | Add `suggestCompartment` (`autocompletion({ defaultKeymap: false, icons: false, interactionDelay: 0, activateOnTypingDelay: 50, activateOnTyping, override, addToOptions, maxRenderedOptions: 50 })` + `tooltips({ position: "fixed", tooltipSpace })` with fallback to `{ top: 8, left: 8, right: window.innerWidth - 8, bottom: window.innerHeight - 8 }` when `view.dom.closest(".editor")` is `null` + localized `EditorState.phrases`), unified `Prec.highest` keymap (completion popup keys → active snippet `Tab`/`Shift-Tab`/`Escape` → `runStructure`), explicit `command === "trigger-suggest"` branch in `keysExtension` (`startCompletion(view) || true` before `onFormat`/`runFormat`), `CompletionResult.update` returning `{ from, to, options: [], filter: false }` on dismissal, custom `Completion.apply` attaching `pickedCompletion.of(completion)` and `Transaction.userEvent.of("input.complete")`, `EditorHandle.triggerSuggest()` and `closeSuggest()`, `EditorShared.suggest` bridge (providing `recentSymbols`, `locale`, `noteRefs`, `workspaceRefs`, `refreshNoteRefs`, and `onSymbolAccepted`), and `SelectionToolbar` suppression in both `dispatchTransactions` and `emitSelectionNow` via public `@codemirror/autocomplete` APIs (`completionStatus(state) !== null || hasNextSnippetField(state) || hasPrevSnippetField(state)`), clearing any already visible `SelectionToolbar` when completion opens. |
| `src/lib/state/session.svelte.ts` | Load completions once at boot alongside `loadSymbols()`. Maintain `noteRefs` (active tab live buffer) and `workspaceRefs` (open folder) with serial turn counters; refresh `workspaceRefs` on folder open, close, create, rename, delete, save, and window focus; refresh `noteRefs` on tab switch, 300 ms debounced edit, and on demand for `@`. Wire `case "trigger-suggest"` in `perform` (guarding on `!this.startVisible && this.editor && !this.settingsOpen && !this.symbolsOpen && !this.shortcutsOpen && !this.newNoteOpen && this.pendingDelete === ""`, setting `this.palette = "closed"`, returning `true`, and running `requestAnimationFrame(() => { this.editor?.focus(); this.editor?.triggerSuggest(); })`), close completion before opening modals or switching tabs/views, and record accepted math symbols via `recordRecentSymbol`. |
| `src/lib/ui/SettingsModal.svelte`, `src/lib/settingsLabels.ts` | Add the `autocomplete` switch row and hint under Settings › Edytor źródła › Pisanie, referencing `settings_autocomplete` and `settings_autocomplete_hint` via `m.<key>()` in `settingsLabels.ts` (satisfying `settingsMessages.test.ts`). |
| `src/styles/editor.css` | Style `.cm-editor .cm-tooltip.cm-tooltip-autocomplete` and `.cm-editor .cm-tooltip.cm-completionInfo` (specificity `(0, 3, 0)` so `z-index: 66` beats CodeMirror's runtime injected `.ͼN.cm-tooltip { z-index: 500 }` of specificity `(0, 2, 0)` and stays below `--z-pop` `70`, `--z-menu` `80`, and `--z-toast` `90`), plus `.cm-sg-badge`, `.cm-sg-src`, `.cm-completionMatchedText`, `.cm-completionDetail`, and `.cm-snippetField` using Papier tokens in light and dark themes, explicit chrome font size `calc(12.5px * var(--ui-zoom, 1))`, and no animation under reduced motion. |
| `messages/pl.json`, `messages/en.json` | Add every string listed under *Copy* (with JSON escaped `"Alias LaTeX: \\{alias}"` / `"LaTeX alias: \\{alias}"` so `shellMessages.test.ts` passes). |

### Data model sketch

**Settings file** (written only by Rust, spec 0010 rules):

| Key | JSON type and check | Default | Control |
|---|---|---|---|
| `autocomplete` | bool | `true` | Settings › Edytor źródła › Pisanie |
| `keys` (extended) | canonical combos now also accept `"Space"` (`Alt+Space` reserved); new action id `trigger-suggest` (default `Ctrl+Space`) | `{}` | Settings › Skróty klawiszowe |

**Rust types** (exported to `src/bindings.ts` via `tauri-specta`):

| Type | Fields | Constraints and notes |
|---|---|---|
| `TypstCompletion` | `name: String`, `scope: String`, `kind: String`, `signature: String`, `docs: String` | `scope` is `"global"`, `"math"`, or `"keyword"`. `kind` is `"func"`, `"type"`, `"module"`, `"operator"`, `"spacing"`, `"keyword"`, or `"constant"`. Built once via `OnceLock` (`use typst::LibraryExt;` for `Library::builder()`). In `library.math.scope()`, the 5 spacing names (`thin`, `med`, `thick`, `quad`, `wide`) are `"spacing"` and all other `Value::Content` entries are `"operator"`. In `calc`, `Value::Float` bindings (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf`) are `"constant"` in `"global"`. |
| `RefTarget` | `kind: String`, `label: Option<String>`, `title: String`, `file: String`, `line: u32`, `start_byte: Option<u32>`, `end_byte: Option<u32>`, `insert_byte: Option<u32>` | `kind` is `"label"`, `"heading"`, or `"figure"`. `start_byte` and `end_byte` hold the node's UTF-8 byte span in `index_note_refs` (so `suggestAt` excludes any unlabelled heading or figure where `start_byte <= caret_byte && caret_byte <= end_byte`) and `None` in `index_workspace_refs`. `insert_byte` is `Some` ONLY for unlabelled headings and markup context `#figure(...)` / `#figure[...]` calls returned by `index_note_refs`. |
| `NoteRefs` | `targets: Vec<RefTarget>`, `linked_files: Vec<String>` | `linked_files` holds normalized workspace relative `.typ` paths from `#include "..."` and `#import "..."` string literals (package imports starting with `@` are skipped; leading `/` resolves from `workspace_root`, relative paths resolve from the active note's parent directory, validated via `files::resolve_inside_root` and silently skipping escaping paths). |
| `FileRefs` | `path: String`, `targets: Vec<RefTarget>` | One workspace `.typ` file's existing `<label>` targets (`label.is_some()` for every entry). |
| `WorkspaceRefs` | `files: Vec<FileRefs>` | Sorted by `path` for deterministic order. Empty when no workspace folder is open. |

**Session state** (memory only, never persisted):
- `noteRefs`: `{ tabId: number; source: string; refs: NoteRefs } | null`
- `workspaceRefs`: `FileRefs[]` (default `[]`)
- `noteRefsTurn` and `workspaceRefsTurn`: monotonic counters so stale async responses are discarded

### API surface

**Tauri commands** (all checked in Rust):

| Command | Location | Inputs | Outputs | Auth / gate | Key errors and edge cases |
|---|---|---|---|---|---|
| `list_typst_completions` | `commands.rs` → `completions::list()` | none | `Vec<TypstCompletion>` | local app | Runs on `spawn_blocking`. Cannot fail on engine data; join error maps to `String`. |
| `index_note_refs` | `commands.rs` → `refs::index_note()` | `path: String`, `source: String` | `NoteRefs` | Empty or `"template:*"` parses `source` with `linked_files: []`; any other `path` is validated by `access_gate` (refusing disallowed paths with `NotAllowed`), resolving `linked_files` only when `resolved.in_workspace` (leading `/` from `workspace_root`, relative paths from the active note's parent dir, validated via `files::resolve_inside_root` while silently skipping escaping paths) | Never reads or writes disk. Works for workspace notes, drafts, loose notes, and templates. Tolerates incomplete or broken Typst syntax via lossless `typst_syntax::parse`. Indexes unlabelled `#figure(...)` / `#figure[...]` calls only in markup context (never inside `#let` or `#{ ... }`). |
| `index_workspace_refs` | `commands.rs` → `refs::index_workspace()` | none (reads `AppState.workspace_root`) | `WorkspaceRefs` | Reads only files inside `workspace_root` verified by `files::resolve_inside_root` | Clones `workspace_root` first and runs via `tauri::async_runtime::spawn_blocking`. No open workspace returns empty `WorkspaceRefs { files: [] }` (not an error). Skips symlinks, hidden entries, `*.assets`, non UTF 8, and files `> 2 MB`; caps at 500 files. |
| `set_setting` (extended) | `commands.rs` → `settings::set_setting()` | `SettingChange::Autocomplete(bool)` | `Settings` | local app | Invalid JSON type returns `BadSetting`; file stays byte for byte unchanged. |
| `set_keys` (extended) | `commands.rs` → `settings::set_keys()` | `keys: Record<string, string>` | `Settings` | local app | Now accepts `Ctrl+Space` etc. and rejects `Alt+Space` with `BadShortcut`. |

**Key TypeScript interfaces**:

| Function | Location | Inputs | Outputs | Edge cases |
|---|---|---|---|---|
| `loadTypstCompletions()` | `src/lib/suggest.ts` | none | `Promise<TypstCompletion[]>`, cached | Clears cache on failure so next trigger retries. |
| `detectTrigger(source, pos, spans, explicit)` | `src/lib/suggest.ts` | document text, caret offset, `PageState.spans`, `explicit` bool | `SuggestTrigger \| null` (`kind`: `"hash"` \| `"code"` \| `"math"` \| `"latex"` \| `"ref"` \| `"prose"`, `from`, `to`, `query`, `prefix`) | Returns `null` in strings, raw spans, comments, escaped triggers (`\#`, `\@`), `\\`, `\ `, `\$`, emails (`a@b`), and single letter math prefixes when `!explicit`. |
| `suggestAt(trigger, data)` | `src/lib/suggest.ts` | `SuggestTrigger`, cached completions + symbols + recents + snippets + `noteRefs` + `workspaceRefs` + `locale` | `RankedSuggestion[]` (capped at 50, with `matchRanges`) | Pure and synchronous. Drops any unlabelled heading or figure where `start_byte <= caret_byte && caret_byte <= end_byte`, and matches `noteRefs.linked_files` against `workspaceRefs` via `pathsMatch`. |
| `slugifyLabel(title, kind, existing)` | `src/lib/suggest.ts` | raw title/caption, `"heading" \| "figure"`, `ReadonlySet<string>` of taken labels | valid Typst label string (`[a-z0-9-]+`, `<= 40` chars, unique) | Empty or symbol only title falls back to `"sec"` / `"fig"`; appends `-2`, `-3`, ... on collision. |
| `localLabelChanges(doc, from, to, insertByte, slug)` | `src/lib/suggest.ts` | live doc, `@prefix` range, `insert_byte`, generated `slug` | `{ changes: ChangeSpec[]; caret: number }` | Converts `insert_byte` via `byteOffsetToUtf16`, inserts `" <slug>"` (or `"<slug>"` if whitespace already precedes `insertPos`) for both headings and `#figure(...)`, sorts both `ChangeSpec` edits by `from`, and handles `insertPos < from` and `insertPos > to` cleanly. |
| `mathSymbolInsertion(source, from, to, spans, symbol)` | `src/lib/insert.ts` | document text, replacement range, `PageState.spans`, `SymbolText` | `SymbolInsertion` | Delegates to `symbolInsertion` inside a closed math span; otherwise, when `contextAt(source, from).mode === "math"`, inserts `symbol.name` with `spaceBeforeName` and `spaceAfterName` so unclosed `$al` or `$\leq` (such as with `autopair: false`) inserts Typst names rather than glyphs. |
| `EditorHandle.triggerSuggest()` / `closeSuggest()` | `src/lib/editor.ts` | none | `void` | Runs CodeMirror `startCompletion` / `closeCompletion` on the live `EditorView`. |

### Value sourcing

| Action or surface | Value produced or displayed | Source |
|---|---|---|
| `#` and code suggestions | Function names, signatures, kinds, brief docs | `list_typst_completions` (`scope === "global"` or `"keyword"`), read from bundled `typst-library` `0.15` |
| `#` and math curated snippets | Snippet trigger labels, placeholder templates, localized defaults | `src/lib/suggestSnippets.json` via `src/lib/suggestSnippets.ts` + `session.locale` (`pl` or `en`) |
| Math function and operator suggestions | Math function names, signatures, `sin`/`lim`/`dif` operators, spacings | `list_typst_completions` (`scope === "math"`), read from bundled `typst-library` `0.15` |
| Math symbol and `\name` LaTeX suggestions | Symbol names, glyphs, Polish/English words, LaTeX names | `loadSymbols()` (`src/lib/symbols.ts`, joining `list_symbols` + `symbolCatalog.json`) + supplemental LaTeX command map in `src/lib/suggestSnippets.json` |
| Recent symbol priority boost | Ordered list of up to 14 recent symbol names | `session.recentSymbols` (loaded from `list_recent_symbols`, updated by `record_recent_symbol`, spec 0013 AC-13) |
| Active note `@` targets and `#include`/`#import` links | Labels, headings, figures, `insert_byte`, `linked_files` | `index_note_refs(tabKey, liveDocText)` parsed by `typst_syntax::parse` in Rust |
| Open folder `@` targets | Existing `<label>` targets, titles, source relative paths, line numbers | `index_workspace_refs()` walked by Rust in `AppState.workspace_root` |
| Auto generated `<slug>` for unlabelled current note target | Unique Typst label string | `slugifyLabel(target.title, target.kind, allKnownLabels)` where `allKnownLabels` is the union of `noteRefs` labels and `workspaceRefs` labels |
| Insertion offset for `<slug>` | UTF-16 code unit offset in CodeMirror | `byteOffsetToUtf16(doc, target.insert_byte)` (`src/lib/render.ts`) |
| Math / code / markup / string / raw / comment state | `SourceContext` (`mode`, `afterHash`) and closed math spans | `contextAt(source, pos)` (`src/lib/spans.ts`) + `pageField.spans` in `EditorState` |
| Auto open enabled state | `boolean` (`activateOnTyping`) | `Settings.autocomplete` (default `true`), piped through `EditorPrefs.autocomplete` into `suggestCompartment` |
| Trigger shortcut and Kbd badges | Canonical combination (default `Ctrl+Space`) | `session.bindings["trigger-suggest"]` (`ACTION_SPECS` + `Settings.keys`, spec 0010) |
| Popup position and bounds | Viewport coordinates inside `.editor` | CodeMirror `tooltips({ position: "fixed", tooltipSpace })` reading `.editor.getBoundingClientRect()` inset by 8 px, falling back to `{ top: 8, left: 8, right: window.innerWidth - 8, bottom: window.innerHeight - 8 }` when `view.dom.closest(".editor")` is `null` |
| Popup font size across UI sizes | CSS px | `calc(12.5px * var(--ui-zoom, 1))` from `html[data-ui-size]` (`src/styles/settings.css`), unaffected by `.pg-sheet` `--pz` |
| All UI copy and ARIA listbox label | Translated Polish / English strings | `messages/pl.json` and `messages/en.json` (*Copy*) |

### Context detection, triggers, and ranking rules

1. **Context check**: Call `contextAt(source, pos)` (from `src/lib/spans.ts`). If `mode` is `"string"`, `"raw"`, or `"comment"`, or if `state.selection.ranges.length !== 1`, return `null` (both auto and manual).
2. **Escape guard**: In both `"markup"` and `"math"`, count consecutive `\` characters immediately before the trigger character (`#` or `@`); if odd, return `null` (so `\#f`, `$\#f$`, and `\@x` never falsely trigger).
3. **Trigger matching** (checked in order):
   - **`@` reference** (in `"markup"` or `"math"`): Match `@([A-Za-z0-9_.:-]*)$` where the character immediately before `@` is undefined (line start), whitespace, or one of `([{,:;$` (and after an even number of backslashes). In `"markup"`, auto opens at `0+` characters (when at least 1 target exists); in `"math"`, auto opens at `1+` characters (and `0+` on manual trigger).
   - **LaTeX `\name`** (in `"math"` only): Match `\\([A-Za-z]+)$` where the count of `\` immediately before the match's `\` is even (0, 2, 4, ...). Auto opens at `1+` letters. `\\`, `\\alpha`, `\ `, and `\$` do not match and never trigger.
   - **`#` expression** (`kind: "hash"`, `from` right after `#`): Matches in `"markup"`, `"math"`, AND `"code"` whenever `afterHash` is true or text before `pos` ends with `#([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*)?)?$` preceded by an even number of backslashes. Matching `"code"` here is required because `ModeTracker`'s `LINE_KEYWORDS` flips `#se` → `#set` or `#if` into `mode === "code"`; keeping it as `kind: "hash"` preserves the `1+` character threshold instead of flipping to `"code"` (`2+`). Auto opens at `1+` characters after `#` (or right after `#calc.` / `#sym.`); manual trigger opens on bare `#`.
   - **Code expression** (`kind: "code"`): Matches when `mode === "code"` and the identifier is NOT immediately preceded by `#` (which rule 3 above already matched as `"hash"`). Match `([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*)?)$`. Auto opens at `2+` characters (or after `calc.` / `sym.`); manual trigger opens at `0+`.
   - **Math identifier** (`mode === "math"`): Match `(?:^|[^\\#@A-Za-z0-9])([A-Za-z][A-Za-z0-9.]*)$`. Auto opens only when `prefix.length >= 2` (or immediately after `.` in a dotted name like `arrow.`). Manual trigger opens at `0+`.
   - **Plain prose** (`mode === "markup"` with no `#` or `@`): Auto trigger returns `null` (including on `/`). Manual trigger (`explicit === true`) returns the 10 curated markup snippets with a leading `#`.
4. **Dotted sub scopes**:
   - `#sym.<q>` or `sym.<q>` in code completes symbols from `loadSymbols()` inserting `sym.<name>`.
   - `#calc.<q>` or `calc.<q>` in code completes `calc.*` functions and constants (`calc.pi`, `calc.e`, `calc.tau`, `calc.inf`) from `list_typst_completions`.
5. **Dismissal**: Space, punctuation not in the trigger regex, `Esc`, blur (`closeOnBlur: true`), or zero matching candidates causes `CompletionResult.update` to return an empty result `{ from, to, options: [], filter: false }` (NEVER `null`) whenever the trigger no longer matches or yields zero candidates. Returning `{ from, to, options: [], filter: false }` lets CodeMirror's `CompletionDialog.build` and `CompletionState.update` close the popup synchronously in the same transaction and reset the source to `State.Inactive`, avoiding the 50 ms pending or disabled state and preventing explicit `Ctrl+Space` from reopening stale completions.

### Acceptance, insertion, and dispatch rules

1. **Typst keywords (22 entries, `scope: "keyword"`, `kind: "keyword"`)**:
   - Statement and clause keywords (append a single trailing space unless whitespace already follows the caret): `let`, `set`, `show`, `import`, `include`, `if`, `else`, `for`, `while`, `in`, `not`, `and`, `or`, `return`, `as`, `context`.
   - Plain keywords and literals (insert plain `name` with no trailing space): `break`, `continue`, `none`, `auto`, `true`, `false`.
2. **`#` and `code` acceptance by `kind`**:
   - `func`: insert `name(...)` with the caret inside the parentheses (`name(|)`), or plain `name` when `(` already follows the caret.
   - `type`: if `signature` is non empty (the type exposes a constructor in `typst-library`, such as `int`, `str`, `regex`, `datetime`, `label`, `selector`), insert `name(...)` with the caret inside the parentheses unless `(` already follows; if `signature` is empty (no constructor, such as `content`, `color`, `length`, `alignment`), insert plain `name`.
   - `module` (`calc`, `sym`, `math`, `sys`, `pdf`, excluding `emoji`): insert `name.` (or plain `name` if `.` already follows, placing the caret after `.`) and trigger `startCompletion(view)` on the next microtask so `#calc` and `#sym` flow directly into `#calc.*` and `#sym.*` completions (modules without a dotted sub scope stay cleanly closed).
   - `constant` (prelude constants and `calc.pi`, `calc.e`, `calc.tau`, `calc.inf`): insert plain `name` without `()`.
3. **Math acceptance by `kind`**:
   - `func`: insert `name(...)` with the caret inside the parentheses unless `(` already follows.
   - `operator` (`sin`, `lim`, `dif`, and all other non spacing `Value::Content` entries in `library.math.scope()`): insert plain `name`.
   - `spacing` (`thin`, `med`, `thick`, `quad`, `wide`): insert plain `name`.
   - `symbol` (math identifier or `\name` LaTeX alias): compute replacement via `mathSymbolInsertion(source, from, to, spans, symbol)` in `src/lib/insert.ts` (delegating to `symbolInsertion` inside closed math spans, and inserting `symbol.name` with `spaceBeforeName` and `spaceAfterName` inside unclosed math spans so `$al` or `$\leq` with `autopair: false` never falls back to raw Unicode glyphs), then call `onSymbolAccepted(symbol.name)`.
4. **Custom `Completion.apply` transaction annotations and atomic `@` references**:
   - Every custom `Completion.apply` handler attaches `pickedCompletion.of(completion)` and `Transaction.userEvent.of("input.complete")` to its dispatched transaction (so CodeMirror's completion state and undo grouping track every accepted item consistently).
   - Accepting an unlabelled current note heading or markup context `#figure(...)` / `#figure[...]` adds `isolateHistory.of("full")` alongside `pickedCompletion.of(completion)` and `Transaction.userEvent.of("input.complete")`, inserts `" <slug>"` (or `"<slug>"` when whitespace already precedes `insertPos`) for both headings and figures, and sorts both `ChangeSpec` edits by `from` before dispatching.
   - Unlabelled caret exclusion is inclusive: `start_byte <= caret_byte && caret_byte <= end_byte` (matching `typst-syntax`, where `= Heading @` places `caret_byte == end_byte`).
5. **`trigger-suggest` dispatch and `SelectionToolbar` suppression**:
   - In `src/lib/editor.ts` `keysExtension`, handle `command === "trigger-suggest"` explicitly by running `startCompletion(view) || true` before delegating to `onFormat` / `runFormat`.
   - In `src/lib/state/session.svelte.ts` `perform("trigger-suggest")`, guard on `!this.startVisible && this.editor && !this.settingsOpen && !this.symbolsOpen && !this.shortcutsOpen && !this.newNoteOpen && this.pendingDelete === ""`, set `this.palette = "closed"`, return `true`, and run `requestAnimationFrame(() => { this.editor?.focus(); this.editor?.triggerSuggest(); })` so `<dialog class="palette">` closes before `startCompletion` runs.
   - In `src/lib/editor.ts`, both `dispatchTransactions` and `emitSelectionNow` check public `@codemirror/autocomplete` APIs (`completionStatus(state) !== null || hasNextSnippetField(state) || hasPrevSnippetField(state)`) rather than internal `snippetState`, and clear any already visible `SelectionToolbar` (`onSelection(null)`) when completion opens.

### Curated lecture snippets (20 entries)

`src/lib/suggestSnippets.json` provides full localized templates for both `pl` and `en` (including localized block headings and words such as `*Twierdzenie (...).*` / `*Theorem (...).*`, `*Definicja (...).*` / `*Definition (...).*`, `_Dowód._` / `_Proof._`, and `"dla"` / `"if"` in `cases`), and Rust's snippet compile test compiles both `pl` and `en` instantiations of all 20 snippets. Literal `{` and `}` characters inside any CodeMirror `snippet()` template are escaped (`\{`, `\}`) because CodeMirror parses both `${...}` and `#{...}` as tab stop placeholders.

**Markup and code snippets (10)** (inserted without leading `#` after `#` or in code; inserted with leading `#` on manual `Ctrl+Space` in prose):

| Trigger | Polish / English aliases | Inserted template (after `#`) |
|---|---|---|
| `figure` | `rysunek`, `wykres`, `fig` | `figure(\n\t${1:content},\n\tcaption: [${2:Opis}],\n) <${3:fig-etykieta}>${0}` (EN: `Caption`, `fig-label`) |
| `table` | `tabela`, `tab` | `table(\n\tcolumns: (${1:1fr, 1fr}),\n\t[${2:A}], [${3:B}],\n\t[${4:1}], [${5:2}],\n)${0}` |
| `image` | `obraz`, `obrazek`, `img` | `image("${1:plik.png}", width: ${2:80%})${0}` (EN: `file.png`) |
| `outline` | `spis`, `toc` | `outline(title: [${1:Spis treści}], indent: auto)${0}` (EN: `Contents`) |
| `align` | `wyrownaj`, `center` | `align(${1:center})[\n\t${2:Treść}\n]${0}` (EN: `Content`) |
| `grid` | `siatka`, `kolumny` | `grid(\n\tcolumns: (${1:1fr, 1fr}),\n\tgutter: ${2:1em},\n\t[${3}], [${4}],\n)${0}` |
| `theorem` | `twierdzenie`, `tw`, `thm` | `block(width: 100%, inset: 10pt, radius: 4pt, stroke: (left: 2.5pt + rgb("#2a4fbf")), fill: rgb("#f6f4ef"))[\n\t*Twierdzenie (${1:nazwa}).* ${2:Treść}\n]${0}` (EN: `Theorem`, `name`, `Statement`) |
| `definition` | `definicja`, `def` | `block(width: 100%, inset: 10pt, radius: 4pt, stroke: (left: 2.5pt + rgb("#0e6470")), fill: rgb("#f6f4ef"))[\n\t*Definicja (${1:pojęcie}).* ${2:Treść}\n]${0}` (EN: `Definition`, `term`, `Body`) |
| `proof` | `dowod`, `dow`, `qed` | `block(inset: (left: 10pt), stroke: (left: 1.5pt + luma(180)))[\n\t_Dowód._ ${1:Treść} #h(1fr) $qed$\n]${0}` (EN: `Proof`, `Body`) |
| `set-page` | `strona`, `margines`, `page` | `set page(paper: "${1:a4}", margin: ${2:2.5cm})${0}` |

**Math snippets (10)** (available in math mode and via `\name` LaTeX trigger):

| Trigger | LaTeX alias | Inserted template |
|---|---|---|
| `frac` | `\frac` | `frac(${1:a}, ${2:b})${0}` |
| `sqrt` | `\sqrt` | `sqrt(${1:x})${0}` |
| `root` | `\root` | `root(${1:n}, ${2:x})${0}` |
| `sum` | `\sum` | `sum_(${1:k=1})^(${2:n}) ${3:a_k}${0}` |
| `integral` | `\int` | `integral_(${1:a})^(${2:b}) ${3:f(x)} dif ${4:x}${0}` |
| `lim` | `\lim` | `lim_(${1:n -> infinity}) ${2:a_n}${0}` |
| `vec` | `\vec` | `vec(${1:x_1}, ${2:x_2})${0}` |
| `mat` | `\mat` | `mat(${1:a}, ${2:b}; ${3:c}, ${4:d})${0}` |
| `cases` | `\cases` | `cases(${1:x} & "dla" ${2:x >= 0}, ${3:-x} & "dla" ${4:x < 0})${0}` (EN: `"if"`) |
| `binom` | `\binom` | `binom(${1:n}, ${2:k})${0}` |

### Measurements and tokens

All popup chrome uses existing Papier tokens from `src/styles/tokens.css` (plus `--font-math` from `src/styles/shell.css`) and scales cleanly with `--ui-zoom` via font size `calc(... * var(--ui-zoom, 1))`, without CSS `zoom` on the fixed tooltip container:

| Element | Layout and measurements | Tokens |
|---|---|---|
| `.cm-editor .cm-tooltip.cm-tooltip-autocomplete` | `z-index: 66` (specificity `(0, 3, 0)` beats CodeMirror's runtime injected `.ͼN.cm-tooltip { z-index: 500 }` of specificity `(0, 2, 0)` and stays below `--z-pop` `70`, `--z-menu` `80`, and `--z-toast` `90`), `min-width: 240px`, `max-width: min(420px, calc(100vw - 24px))`, `padding: 4px`, `border-radius: var(--radius-md)` | `background: var(--color-surface-raised)`, `border: 1px solid var(--color-border)`, `box-shadow: var(--shadow-md)`, `color: var(--color-text)` |
| `.cm-tooltip-autocomplete > ul` | `max-height: 260px`, `font-size: calc(12.5px * var(--ui-zoom, 1))`, `line-height: 1.4` | UI font stack; thin scrollbar matching `.settings` |
| `.cm-tooltip-autocomplete > ul > li` | flex row, `align-items: center`, `gap: 8px`, `padding: 4px 8px`, `border-radius: var(--radius-sm)` | hover `var(--color-hover)`; `[aria-selected]` `background: var(--color-accent-soft)`, `color: var(--color-accent-soft-text)` |
| `.cm-sg-badge` | `min-width: 22px`, `height: 18px`, `padding: 0 4px`, `border-radius: var(--radius-xs)`, centred `11px` mono (or `14px var(--font-math)` for symbol glyphs) | `background: var(--color-surface-sunken)`; symbol glyph `var(--color-math)`, function `var(--syntax-function)`, keyword `var(--syntax-keyword)`, snippet `var(--color-accent-text)`, reference `var(--syntax-label)` |
| `.cm-completionLabel` | mono stack (`JetBrains Mono`), `font-weight: 500`, single line ellipsis | `var(--color-text)` (inherits `--color-accent-soft-text` when selected) |
| `.cm-completionMatchedText` | `font-weight: 700`, `text-decoration: none` | `var(--color-accent-text)` |
| `.cm-completionDetail` | `font-size: 0.92em`, `margin-left: 4px`, ellipsis, non italic | `var(--color-text-muted)` |
| `.cm-sg-src` | `margin-left: auto`, `padding-left: 8px`, `font-size: 0.88em`, single line ellipsis | `var(--color-text-faint)` |
| `.cm-editor .cm-tooltip.cm-completionInfo` | `z-index: 66` (specificity `(0, 3, 0)` over CodeMirror's `baseTheme` `z-index: 500`), `padding: 8px 10px`, `border-radius: var(--radius-md)`, `max-width: min(320px, calc(100vw - 24px))`, `font-size: calc(12px * var(--ui-zoom, 1))`, `line-height: 1.45` | `background: var(--color-surface-raised)`, `border: 1px solid var(--color-border)`, `box-shadow: var(--shadow-md)`, `color: var(--color-text)` |
| `.cm-snippetField` | `border-radius: var(--radius-xs)` | `background: var(--color-selection)` |

### Actions and shortcuts

| Action id | Owner | Default chord | Group | Icon | Label key | Palette | Shortcut sheet | Shortcut editor |
|---|---|---|---|---|---|---|---|---|
| `trigger-suggest` | editor | `Ctrl+Space` | `edit` | `code` | `trigger_suggest` | yes | yes | yes |

`Ctrl+Space` collides with no existing default in `src/lib/actions.ts` or `src/lib/toolbarActions.ts`. `Alt+Space` is reserved on both TypeScript and Rust sides so the Windows window menu stays intact.

### Copy

Every new string for `messages/pl.json` and `messages/en.json`:

| Key | Polish | English |
|---|---|---|
| `trigger_suggest` | Pokaż podpowiedzi | Show suggestions |
| `settings_autocomplete` | Podpowiedzi podczas pisania | Suggestions while typing |
| `settings_autocomplete_hint` | Pokazuje funkcje Typst, symbole matematyczne i odnośniki `@` w trakcie pisania. Ręczne wywołanie działa zawsze. | Shows Typst functions, math symbols, and `@` references as you type. Manual trigger always works. |
| `suggest_listbox_label` | Podpowiedzi | Suggestions |
| `suggest_kind_snippet` | Szablon | Snippet |
| `suggest_kind_func` | Funkcja | Function |
| `suggest_kind_keyword` | Słowo kluczowe | Keyword |
| `suggest_kind_operator` | Operator | Operator |
| `suggest_kind_symbol` | Symbol | Symbol |
| `suggest_kind_heading` | Nagłówek | Heading |
| `suggest_kind_figure` | Rysunek | Figure |
| `suggest_kind_label` | Etykieta | Label |
| `suggest_untitled_figure` | Rysunek | Figure |
| `suggest_auto_label_hint` | Doda etykietę <{slug}> w wierszu {line} | Adds label <{slug}> on line {line} |
| `suggest_from_file` | Plik: {file}, wiersz {line} | File: {file}, line {line} |
| `suggest_latex_from` | Alias LaTeX: \{alias} | LaTeX alias: \{alias} |

In `messages/pl.json` and `messages/en.json`, escape the leading backslash in JSON (`"Alias LaTeX: \\{alias}"` / `"LaTeX alias: \\{alias}"`) so Paraglide keeps the literal `\` before `{alias}` and `shellMessages.test.ts` passes. Reference `settings_autocomplete` and `settings_autocomplete_hint` via `m.<key>()` in `src/lib/settingsLabels.ts` so `settingsMessages.test.ts` passes.

### Key invariants

- Typst source is the truth. Suggestions only insert plain Typst text through CodeMirror transactions; no hidden metadata is ever added to a note.
- The page never touches disk. `index_workspace_refs` walks only `AppState.workspace_root` behind `files::resolve_inside_root` and symlink/cap guards; `index_note_refs` parses only the in memory source string.
- Other files in the open folder are strictly read only for suggestions. Auto labelling (`<slug>`) applies only to unlabelled headings and `#figure(...)` calls inside the active note.
- Every Typst function, math operator, and symbol offered exists in the bundled Typst `0.15` library (enforced by Rust tests, including a compile check for every curated snippet).
- No network use. All completion data and reference indexing run locally and offline.
- Accepting a local auto labelled reference is one atomic undo step (`isolateHistory.of("full")`) and preserves the note's line endings.
- `autocomplete` lives only in Rust's settings JSON file and obeys every spec 0010 read/write/unknown key rule.
- Every popup text node uses plain DOM text nodes, never `innerHTML`.

### Security model

Local single user desktop app with zero new network surface. `list_typst_completions` takes no input. `index_note_refs` never reads or writes disk (it validates a non empty `path` through `AccessGate` only to resolve workspace relative `#include`/`#import` paths). `index_workspace_refs` takes no path from the page; Rust walks only `AppState.workspace_root` using `files::resolve_inside_root`, skips symlinks, hidden folders, and `.assets`, enforces a 2 MB per file limit and a 500 file cap, and never writes to any file. All completion text, doc summaries, filenames, and heading titles render via `textContent` / `document.createTextNode`, never HTML injection.

### Critical test scenarios

- **Rust (`completions.rs`)**: `list()` contains global `figure`, `table`, `image`, `outline`, `align`, `calc.sin`, `calc.pi`, `calc.e`, `calc.tau`, `calc.inf` (as `kind: "constant"`), math `frac`, `sqrt`, `mat`, `vec`, `cases`, `sin`, `lim`, `dif` (as `kind: "operator"`), `thin`/`med`/`thick`/`quad`/`wide` (as `kind: "spacing"`), and all 22 Typst keywords; excludes deprecated bindings and `emoji`; contains no duplicate `(scope, name)` entries; strips `@reference:` and `#short-or-long` doc macros; both `pl` and `en` instantiations of all 20 curated snippets compile cleanly through `Engine` with zero errors or warnings. Verifies **AC-6**.
- **Rust (`refs.rs`)**: `index_note` finds `<eq-1>`, labelled and unlabelled headings (including Polish diacritics, inline `//` comments, and CRLF line endings), labelled and unlabelled multi line `#figure(...)` calls in markup with captions (skipping `#figure(...)` inside `#let` or `#{ ... }`), and `#include`/`#import` paths (leading `/` from `workspace_root`, relative from parent dir, silently skipping escaping paths and `@preview/...` packages); `insert_byte` lands before trailing spaces, inline comments, and `\r\n`. `index_workspace` scans `.typ` files in subfolders, returns only existing `<label>` targets, skips symlinks, `.hidden`, `*.assets`, and files over 2 MB, caps at 500 files, and returns empty when no workspace is open. Verifies **AC-8**, **AC-9**.
- **Rust (`settings.rs` & `keys.rs`)**: `autocomplete` defaults to `true`, reads invalid types (`"yes"`, `5`) as `true` without rewriting the file, persists `false` via `SettingChange::Autocomplete(false)` while preserving unknown keys. `is_valid_combination("Ctrl+Space")` is `true` and `is_valid_combination("Alt+Space")` is `false`. Verifies **AC-12**, **AC-13**.
- **Vitest (`suggest.test.ts`, `insert.test.ts`, `editorPrefs.test.ts`, `shortcuts.test.ts`, `settingsMessages.test.ts`, `shellMessages.test.ts`)**: `detectTrigger` suppresses strings, raw blocks, comments, `\#`, `$\#f$`, `\@`, `\\`, `\\alpha`, `\ `, `\$`, emails (`a@b`), `/` in prose, bare `#` on auto trigger, and single letter math `$x|`; keeps `#se` / `#set` / `#if` as `kind: "hash"` (never flipping to `kind: "code"`); triggers on `#f`, `$al|`, `$\a|`, `@` in markup, and manual `Ctrl+Space`. `mathSymbolInsertion` delegates to `symbolInsertion` inside closed math spans and inserts `symbol.name` with safe word spacing inside unclosed `$al` / `$\leq` spans. `suggestAt` boosts `recent_symbols`, keeps `\Delta` above `delta`, ranks `@` strictly by current note labels → current note unlabelled → `#include`/`#import` (via `pathsMatch`) → other folder files, and excludes an unlabelled heading or figure when `start_byte <= caret_byte && caret_byte <= end_byte` (including `= Heading @` at `caret_byte == end_byte`). `slugifyLabel` folds Polish (`= Twierdzenie o całce` → `twierdzenie-o-calce`), prefixes figures (`fig-...`), truncates to 40 chars, and appends `-2`/`-3` on workspace collisions. `localLabelChanges` inserts `" <slug>"` (or `"<slug>"` after whitespace) and returns both `ChangeSpec` edits sorted by `from` for targets both above and below the caret. `prefsFromSettings` defaults `autocomplete` via `saved.autocomplete ?? true`. Verifies **AC-1** to **AC-4**, **AC-7**, **AC-8**, **AC-9**, **AC-10**, **AC-12**, **AC-13**, **AC-15**.
- **Component / Editor (jsdom)**: `Tab` and `Enter` accept completions immediately (`interactionDelay: 0`), dispatching `pickedCompletion.of(completion)` and `Transaction.userEvent.of("input.complete")`; `CompletionResult.update` returns `{ from, to, options: [], filter: false }` on mismatch or zero candidates so the popup closes synchronously without breaking subsequent `Ctrl+Space`; snippet placeholders advance on `Tab`, reverse on `Shift+Tab`, and clear on `Esc`; `Esc`, space, and punctuation dismiss without inserting; one `Ctrl+Z` reverts both `<slug>` and `@slug`; `SelectionToolbar` stays hidden (and clears if open) while `completionStatus(state) !== null || hasNextSnippetField(state) || hasPrevSnippetField(state)`; turning `autocomplete` off stops auto open while `Ctrl+Space` still opens; rebinding or clearing `trigger-suggest` stops `Ctrl+Space` from firing; invoking `trigger-suggest` from the command palette closes `<dialog class="palette">` before calling `startCompletion`. Verifies **AC-5**, **AC-10**, **AC-12**, **AC-14**, **AC-17**.
- **Native window**: Test `#fig`, `$\leq`, `$al`, `@` across two workspace notes (plus atomic auto label + single `Ctrl+Z`), Settings › Edytor źródła › `autocomplete` switch, Settings › Skróty klawiszowe recording `Ctrl+Space` and refusing `Alt+Space`, in `source`, `split`, and `page` view (at 50% and 150% `--pz` zoom), at `1440 × 900` and `760 px`, in light and dark themes, UI sizes `s`/`m`/`l`, Polish and English, and reduced motion. Verifies **AC-1** to **AC-18**.

## Build plan

Skateboard: each milestone leaves the app building, tested, and usable, and lands as one logical commit.

1. **Engine completions, curated snippets, and `#` / math popup.** Add `@codemirror/autocomplete` to `package.json`, `src-tauri/src/completions.rs` with `list_typst_completions` and Rust tests (including snippet compile check via `include_str!`), `src/lib/suggestSnippets.json`, `src/lib/suggestSnippets.ts`, `src/lib/suggest.ts` (triggers, `\name` LaTeX aliases with `\\`/`\ `/`\$` guards, `2+` letter math threshold, `recent_symbols` boost, ranking), and wire `suggestCompartment`, unified `Prec.highest` completion/snippet/structure keymap, `tooltipSpace`, and Papier popup styles into `src/lib/editor.ts` and `src/styles/editor.css`. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**, **AC-6**, **AC-7**, part of **AC-16**, part of **AC-17**.
2. **`@` reference indexer and atomic local auto labelling.** Add `src-tauri/src/refs.rs` (`typst_syntax` AST indexer for live buffer and open workspace behind `access.rs`), register `index_note_refs` and `index_workspace_refs`, wire workspace and active note refresh lifecycles with turn counters in `session.svelte.ts`, add `slugifyLabel` and atomic single undo `<slug>` + `@slug` insertion for unlabelled current note headings and figures, and show source filenames for cross file labels. Satisfies **AC-8**, **AC-9**, **AC-10**, **AC-11**.
3. **Settings switch, `"Space"` shortcut support, and `trigger-suggest` action.** Add `autocomplete` (bool, default `true`) to Rust settings and Settings › Edytor źródła › Pisanie, enable `"Space"` and reserve `Alt+Space` in `shortcuts.ts` and `settings/keys.rs`, register `trigger-suggest` (`Ctrl+Space`, editor owned, with `Ctrl+Space` swallow when unbound or rebound) in `actions.ts`, `actionLabels.ts`, `editor.ts`, and `session.svelte.ts`, and add all Polish and English copy in `messages/pl.json` and `messages/en.json`. Satisfies **AC-12**, **AC-13**, **AC-14**, **AC-15**.
4. **Cross view polish, overlay safety, and native verification.** Verify `source`, `split`, and `page` views at 25% to 300% `.pg-sheet` zoom, `SelectionToolbar` suppression during completion and snippet jumps, `Esc` layer ordering and modal dismissal, `760 px` narrow layout, light and dark themes, UI sizes `s`/`m`/`l`, reduced motion, and live locale switching. Satisfies **AC-16**, **AC-17**, **AC-18**.

### Build notes

Small implementation details settled during Milestones 1 to 4:
- **`figure` snippet placeholder**: Uses `[Treść]` (PL) and `[Content]` (EN) inside `figure(...)` rather than a bare `content` identifier so both localized instantiations compile cleanly under Typst `0.15` with zero errors or warnings.
- **Paraglide backslash escaping**: `suggest_latex_from` stores `"\\\\{alias}"` in `messages/pl.json` and `messages/en.json` so Paraglide preserves the literal leading `\` before the `{alias}` placeholder.
- **Synchronous cached `CompletionSource`**: `suggestCompletionSource` runs synchronously whenever completions, symbols, and current `noteRefs` are already cached, falling back to an async Promise only on first load or when `@` triggers on a modified buffer. This keeps popup updates instant and ensures `CompletionResult.update` closes synchronously on mismatch.
- **Live `autocomplete` and locale sync**: `EditorHandle.setPrefs` reconfigures `suggestCompartment` with `prefs.autocomplete` (and closes any open popup when switched off), and `refreshSuggestLocale` preserves the active `prefsFacet.autocomplete` value when rebuilding `EditorState.phrases`.
- **Overlay and page-scroll safety**: `layers.ts` yields `Esc` inside `.cm-editor` for both `.cm-tooltip` and `.cm-snippetField` so `Esc` exits snippet mode before closing a narrow overlay sidebar; `session.svelte.ts` calls `closeSuggest()` when opening every modal (`SettingsModal`, `SymbolDialog`, `CommandPalette`, `ShortcutSheet`, `NewNote`, `ConfirmDialog`) and on view or tab changes; `NoteStage.svelte` calls `requestMeasure()` on `.pg-scroll` in page view so fixed tooltips stay aligned while scrolling zoomed sheets; `suggestTooltipSpace` clamps `.editor` bounds against the viewport with an 8 px inset.

## Consequences

**Positive**:
- Every Typst global function, math function, operator, and symbol comes from the exact bundled Typst `0.15` engine, so suggestions never drift or suggest invalid names.
- Students coming from LaTeX can type `\alpha`, `\leq`, or `\frac` inside `$...$` and get clean native Typst with zero manual translation.
- `@` references work across an entire lecture folder offline while strictly upholding the read only disk and `access.rs` invariants.
- Single letters (`x`, `y`, `n`), `\\`, `\ `, `\$`, and prose typing stay completely quiet, so fast lecture typing is never interrupted.
- Supporting `"Space"` in the shortcut engine cleanly unlocks `Ctrl+Space` for rebinding and recording across the whole app.

**Negative / tradeoffs**:
- Inspecting `typst-library` scopes and `typst-syntax` AST nodes depends on internal crate APIs that may need small adjustments on a future Typst minor version bump (caught immediately by Rust unit tests).
- Running our own ranking with `filter: false` means we maintain our own `CompletionResult.update` path and match highlighting helper rather than delegating to CodeMirror's default matcher.
- Workspace reference indexing is retriggered on file save and folder changes rather than watching the filesystem continuously, so an edit made in an external editor refreshes on next window focus.
- Auto labelling only applies inside the active note; referencing an unlabelled heading in a *different* file still requires opening that file and adding a label (intentional safety tradeoff).

**Neutral**:
- `@codemirror/autocomplete` moves from an indirect dependency under `codemirror` to an explicit direct dependency in `package.json` with zero new packages downloaded.
- Spec 0010's settings key table and shortcut rules gain `autocomplete`, `"Space"`, `Alt+Space` reservation, and `trigger-suggest`.

## Deferred to later slices

| Slice | Left out here |
|---|---|
| Later Typst intelligence | Parsing user defined `#let` variables/functions and `#import` module exports, parameter argument name completion inside `#func(|)`, bibliography `@cite` indexing from `.bib` / `.yml` files |
| Feature 11, spell checking | Prose word suggestions and Polish/English dictionary completion |
| Feature 30, palette modes | Command palette `@` heading/symbol jump mode (separate surface from editor completion) |

## Follow-up

- [x] Run an independent design cross check on this spec (Gemini 4 Hydrogen) before implementation begins (completed and all 5 blocking gaps plus 7 minor improvements folded into this spec).
- [ ] During `/sync` after shipping feature 13, add `autocomplete` to spec 0010's settings key table, add `"Space"` / `Alt+Space` and `trigger-suggest` to spec 0010's shortcut rules and default table, and mark feature 13 as `done` in `docs/scope/scope.md`.

## Rationale

Reasoning, options considered, and verified engine and CodeMirror findings: see [rationale.md](rationale.md).
