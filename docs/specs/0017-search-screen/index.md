# 0017. Search screen

**Date**: 2026-12-07
**Status**: Approved

## Summary

This spec upgrades the sidebar search panel (scope feature 22) to match the approved Papier design (`design/prototype/css/app.css` "Search panel" and `design/prototype/js/popups.js` sidebar search) while staying strictly within scope 22: searching note text across the opened workspace folder using the existing Rust `search_notes(query)` command (`{ path, line, snippet }`), grouping hits by note with collapsible note headers, highlighting query matches inside snippets, displaying a summary bar with match/note counts and next/previous/collapse-all controls, supporting keyboard navigation (`Enter`, `Shift+Enter`, `Esc`), and opening any hit straight to its matching line and span in the editor. Replace and separate file-name or folder-name search remain deferred and are not offered.

## Requirements

**User stories**:
- As a student looking for an old proof or definition during exam week, I want search results grouped by note with collapsible headers, hit counts, and highlighted query terms so I can scan matches immediately instead of reading a flat list.
- As a student navigating search hits from the keyboard, I want `Ctrl+Shift+F` to focus the search box (prefilling a single-line editor selection when present), `Enter` and `Shift+Enter` to step forward and backward through matches, and `Esc` or the clear button to clear the query and return to the folder tree.
- As a student clicking or stepping to a hit, I want the note to open directly at the matching line with the matched term selected in the editor so I never have to scroll looking for it.

**Acceptance criteria** (tested in the native window at `1440 × 900` and `760 px` wide, in Polish and English, in light and dark themes):

*Search box and entry*
- **AC-1**: The sidebar search box (`.sb-find .inbox`) sits under the brand row in `.sb-head` with a search icon, input (`aria-label` and `placeholder` from Paraglide), and — whenever `searchQuery !== ""` and a folder is open — a clear button (`close` icon, `ibtn xs`, accessible `aria-label` and `title`) that clears the query, resets search state, brings back the folder tree, and returns focus to the search input. Native WebKit `<input type="search">` cancel chrome is hidden or avoided so only the Papier clear button renders.
- **AC-2**: Running `search-notes` (`Ctrl+Shift+F` or its rebound shortcut in Settings, or from the Command Palette) when a folder is open opens the sidebar if hidden, focuses and selects the search input, and — when the active editor holds a non-empty single-line selection (no `\n`, length `<= 120` chars) — prefills the search box with that trimmed selection and runs the search. When no folder is open, `search-notes` shows an info toast (`"Najpierw otwórz folder."` / `"Open a folder first."`) instead of silently doing nothing.
- **AC-3**: Pressing `Esc` while the search input is focused and `searchQuery !== ""` clears the query and brings back the folder tree without closing the sidebar overlay or switching away from the active note. Pressing `Esc` when `searchQuery === ""` blurs the input (letting a subsequent `Esc` close any open page layer per `layers.ts`). No replace toggle, replace input, replace action buttons, or file-name/folder-name filter controls are rendered anywhere in the search UI.

*Summary bar and grouped results*
- **AC-4**: While `searchQuery.trim() !== ""` and a folder is open, `.sb-body` replaces the folder tree with `.sp-body`. The summary bar (`.sp-sum`, `aria-live="polite"`) shows:
  - `"Szukanie…"` / `"Searching…"` (`aria-busy="true"` on `.sp-body`) while the request is in flight;
  - `"Brak wyników. Sprawdź pisownię."` / `"No matches. Check your spelling."` when the search finished with zero hits;
  - Localized match and note counts with proper Polish 3-way pluralisation (`1 wynik`, `2–4 wyniki`, `5+ wyników`; `1 notatce`, `2+ notatkach`) and English 2-way pluralisation (`1 match` / `N matches`, `1 note` / `N notes`) when hits > 0, prefixing `100+` when `hits.length >= 100` (`SEARCH_RESULT_CAP`).
- **AC-5**: When hits > 0, the right side of `.sp-sum` renders three compact `ibtn xs` controls: **Previous match** (`chevronUp`, `Shift+Enter`), **Next match** (`chevronDown`, `Enter`), and **Collapse/Expand all** (`chevronUp` when any group is expanded, `chevronDown` when all groups are collapsed, toggling all note groups at once with matching localized `aria-label` and `title`).
- **AC-6**: Hits are grouped by `hit.path` in first-appearance order into collapsible note sections inside `.sp-res` (`role="tree"`). Each note header (`button.fileh`, `aria-expanded`) shows a rotating disclosure chevron (`chevronDown`, rotated `-90deg` when collapsed), the `note` icon, the note file name (`.name`, truncated with ellipsis), the muted parent folder trail (`.p`, e.g. `Analiza / Lista 5`, omitted for top-level notes), and a pill hit count badge (`.cnt`). Clicking `.fileh` toggles that note's hit list open or closed.
- **AC-7**: Each hit row (`button.res`, `class:cur` and `aria-current="true"` on the active hit) shows the 1-based tabular line number (`.ln`) and the snippet (`.tx`) with every case-insensitive occurrence of `searchQuery.trim()` wrapped in `<mark class="hit">` (adding `.cur` when the hit row is active). All text is rendered via Svelte text nodes (never `{@html}` or `innerHTML`).

*Opening hits and keyboard navigation*
- **AC-8**: Clicking a hit row opens that note (using a preview tab when `preview_tabs` is enabled, pinned on double-click or edit per spec 0011 AC-19), marks that hit active (`.cur`), jumps to `hit.line`, selects the first case-insensitive occurrence of `searchQuery.trim()` on that line (or places the caret at the line start if the line was edited in memory since the scan), switches `rendered` view to `split` so the highlighted match is visible, and focuses the editor.
- **AC-9**: Pressing `Enter` in the search input (or clicking Next match) steps to the next hit (wrapping from last to first, starting at index `0` when none is active); `Shift+Enter` (or clicking Previous match) steps to the previous hit (wrapping from first to last, starting at the last hit when none is active). Stepping automatically expands the target hit's note group if collapsed, scrolls the active `.res` row into view (`scrollIntoView({ block: "nearest" })`), opens the note at the matching line and span, and keeps keyboard focus in the search input when invoked from the search input so repeated `Enter` presses cycle through matches smoothly.

*State lifecycle, themes, responsive layout, and copy*
- **AC-10**: Opening a new folder, closing the folder, clearing the search box, or typing a new query resets the active hit index (`-1`) and collapsed group set cleanly. Existing Rust `search_notes` contract (`Vec<SearchHit>` with `{ path, line, snippet }`, cap `100`, `spawn_blocking`, workspace-scoped) stays unchanged; the page never sends disk roots and never touches disk.
- **AC-11**: The search panel renders cleanly at `1440 × 900` and `760 px` wide (sidebar overlay) and across `ui_size` (`s`, `m`, `l`), in `light`, `dark`, and `system` (leaving `data-theme` off `html`) themes, respecting `prefers-reduced-motion: reduce`, with visible focus outlines and zero horizontal overflow on long paths or snippets.
- **AC-12**: Every new message key in *Copy* exists in both `messages/pl.json` and `messages/en.json` with matching placeholders, updates live on locale change, and passes `bun run check`, `bun run lint`, `bun run format:check`, `bun run test`, `bun run build`, and Rust checks.

## Decision

**Chosen option**: Keep search inline in the sidebar (matching `design/prototype/` and spec 0011 AC-12) rather than building a separate full-window modal or split screen (`Search.dc.html`), and keep the existing Rust `search_notes(query)` backend unchanged while upgrading the presentation, grouping, snippet highlighting, keyboard stepping, and editor line-jump in pure TypeScript (`src/lib/search.ts`) plus `Sidebar.svelte` and `session.svelte.ts`.

This avoids duplicating navigation chrome, respects scope 22 ("Search still finds text inside notes, with the path, line, and snippet it already returns. Replace, and a separate search of folder names or file names, wait"), delivers 100% of the visual polish from `design/prototype/css/app.css` ("Search panel"), and ensures every control is real with zero dead toggles.

## Architecture

### Pure logic: `src/lib/search.ts`

No DOM, no Svelte runes, no Tauri calls. Fully unit-tested in Node Vitest (`src/lib/search.test.ts`):

- `SEARCH_CAP = 100`: matches `SEARCH_RESULT_CAP` in `src-tauri/src/files.rs`.
- `type SearchSegment = { text: string; hit: boolean }`:
  - `highlightSnippet(snippet: string, query: string): SearchSegment[]`: splits `snippet` around non-overlapping case-insensitive matches of `query.trim()`. Uses code-point-safe matching so Turkish/Unicode case-folding length changes never slice invalid indices. Empty query returns `[{ text: snippet, hit: false }]`.
- `type SearchHitItem = { index: number; id: string; path: string; line: number; snippet: string; segments: readonly SearchSegment[] }`.
- `type SearchFileGroup = { path: string; name: string; dir: string; hits: readonly SearchHitItem[] }`:
  - `groupSearchHits(hits: readonly SearchHit[], query: string): SearchFileGroup[]`: preserves first-seen file order, assigns contiguous `0..N-1` `index` values across all hits in display order, extracts `name` via `fileName(path)` and `dir` as parent segments joined by `" / "` (or `""` for root-level notes).
- `findLineMatchOffset(text: string, line: number, query: string): { anchor: number; head: number }`:
  - Maps 1-based `line` into normalized `\n` `text` (clamped to `1..lineCount`), scans that line case-insensitively for `query.trim()`, and returns `{ anchor, head }` spanning the match (or `{ anchor: lineStart, head: lineStart }` when the line no longer contains the query).
- `nextHitIndex(current: number, total: number, delta: 1 | -1): number`: wraps cleanly around `0..total-1` (starting at `0` for `delta = 1` and `total - 1` for `delta = -1` when `current < 0`).
- `searchCounts(total: number, files: number, locale: string): { capped: boolean; count: number; files: number }` + Polish 3-way plural helper (`one` / `few` / `many`) matching `statusbar.ts` so `session.svelte.ts` picks the exact Paraglide key.

### UI & Session Integration

- **`src/lib/ui/types.ts`**: extend `SidebarSearch` with `query: string`, `groups: readonly SearchFileGroup[]`, `total: number`, `activeIndex: number`, `collapsed: ReadonlySet<string>` (or `readonly string[]`), `allCollapsed: boolean`, and `summary: string`.
- **`src/lib/ui/Sidebar.svelte`**:
  - Search input uses `type="text"` (with `role="searchbox"` inside `role="search"`) so browser-specific cancel buttons never conflict with the Papier clear button (`icon="close"`).
  - Keyboard handling on the search input:
    - `Escape`: if `searchValue` is non-empty, `preventDefault()`, `stopPropagation()`, calls `onSearchClear?.()`. If empty, blurs input.
    - `Enter`: `preventDefault()`, calls `onSearchStep?.(event.shiftKey ? -1 : 1, true)` (passing `keepFocus = true`).
  - Summary bar `.sp-sum`: renders `search.summary` (or `search.status` while pending / empty) plus Prev (`chevronUp`), Next (`chevronDown`), and Collapse/Expand All buttons when `search.total > 0`.
  - Grouped results `.sp-res` (`role="tree"`): renders each `SearchFileGroup` with collapsible `button.fileh` and indented `button.res` hit rows (`data-hit-index={hit.index}`). Active `.res.cur` row scrolls into view via a lightweight `$effect` watching `search?.activeIndex` (`scrollIntoView({ block: "nearest" })`).
  - Hit click calls `onHit?.(hit, false)`; hit double-click calls `onHit?.(hit, true)` (pinning the tab).
- **`src/lib/state/session.svelte.ts`**:
  - Adds reactive state: `searchActiveIndex = $state(-1)` and `searchCollapsed = $state<string[]>([])`.
  - Resets both on query change, search clear, workspace open, and workspace close.
  - `focusSearch()`: if `!this.rootName`, shows info toast `m.search_no_folder()`; otherwise ensures sidebar is visible, checks active editor single-line selection (if non-empty, no newline, `<= 120` chars, prefills `searchQuery` and triggers immediate search), focuses & selects `input.sidebar-search`.
  - `openSearchHit(hit: SearchHitItem, opts?: { pin?: boolean; keepSearchFocus?: boolean })`: sets `searchActiveIndex = hit.index`, ensures `hit.path` is removed from `searchCollapsed`, opens the note (`openNote(hit.path, { preview: this.previewTabs && !opts?.pin })`), computes `{ anchor, head } = findLineMatchOffset(tab.text, hit.line, this.searchQuery)`, and calls `jumpToTabOffset(tab.id, anchor, head, { focusEditor: !opts?.keepSearchFocus })`.
  - `stepSearchHit(delta: 1 | -1, keepSearchFocus = false)`: computes next index via `nextHitIndex`, locates the hit across `searchGroups`, and calls `openSearchHit(hit, { keepSearchFocus })`.
  - `toggleSearchGroup(path: string)` and `toggleAllSearchGroups()`: manage `searchCollapsed`.
- **`src/styles/shell.css`**:
  - Port the exact Papier Search panel rules from `design/prototype/css/app.css` (lines 551–578): `.sb-find .inbox` clear button, `.sp-sum`, `.sp-res`, `.fileh` (hover, rotating chevron, `.name`, `.p`, `.cnt` pill), `.res` (hover, `.cur`, `.ln`, `.tx`), and `mark.hit` / `mark.hit.cur` (`--color-highlight` with `--color-warning` outline on active hit), respecting `prefers-reduced-motion: reduce`.

### Copy (`messages/pl.json` and `messages/en.json`)

| Key | Polish (`pl.json`) | English (`en.json`) |
|---|---|---|
| `search_empty` | `Brak wyników. Sprawdź pisownię.` | `No matches. Check your spelling.` |
| `search_clear` | `Wyczyść szukanie (Esc)` | `Clear search (Esc)` |
| `search_prev` | `Poprzedni wynik (Shift+Enter)` | `Previous match (Shift+Enter)` |
| `search_next` | `Następny wynik (Enter)` | `Next match (Enter)` |
| `search_collapse_all` | `Zwiń wszystkie wyniki` | `Collapse all results` |
| `search_expand_all` | `Rozwiń wszystkie wyniki` | `Expand all results` |
| `search_no_folder` | `Najpierw otwórz folder.` | `Open a folder first.` |
| `search_summary_one_one` | `{count} wynik w {files} notatce` | `{count} match in {files} note` |
| `search_summary_few_one` | `{count} wyniki w {files} notatce` | `{count} matches in {files} note` |
| `search_summary_many_one` | `{count} wyników w {files} notatce` | `{count} matches in {files} note` |
| `search_summary_few_many` | `{count} wyniki w {files} notatkach` | `{count} matches in {files} notes` |
| `search_summary_many_many` | `{count} wyników w {files} notatkach` | `{count} matches in {files} notes` |
| `search_summary_cap_one` | `{count}+ wyników w {files} notatce` | `{count}+ matches in {files} note` |
| `search_summary_cap_many` | `{count}+ wyników w {files} notatkach` | `{count}+ matches in {files} notes` |

*(Note: `search_summary_one_many` is impossible because `files <= count`, so 1 match can only appear in 1 note.)*

## Build plan

1. **Pure search model & tests (`src/lib/search.ts`, `src/lib/search.test.ts`)**: grouping, snippet match highlighting, line-to-offset match lookup, wrapping hit navigation, and Polish/English summary pluralisation. Covers AC-4, AC-6, AC-7, AC-8, AC-9.
2. **Session search state, line jump, and PL/EN copy (`session.svelte.ts`, `messages/*.json`, `types.ts`)**: `searchActiveIndex`, `searchCollapsed`, `openSearchHit`, `stepSearchHit`, `toggleSearchGroup`, `toggleAllSearchGroups`, `clearSearch`, `focusSearch` with single-line selection prefill and no-folder toast, and `jumpToTabOffset` optional focus retention. Covers AC-2, AC-4, AC-8, AC-9, AC-10, AC-12.
3. **Sidebar search panel UI, styles, and component tests (`Sidebar.svelte`, `App.svelte`, `shell.css`, `Sidebar.test.ts`)**: grouped collapsible `.fileh` headers, highlighted `<mark class="hit">` snippets, summary bar with Prev/Next/Collapse-all controls, clear button, `Enter`/`Shift+Enter`/`Esc` keyboard handling, and responsive/theme CSS. Covers AC-1, AC-3, AC-5, AC-6, AC-7, AC-11.
4. **Verification**: full 8 CI checks, fresh-model code review, native Tauri 2 desktop verification at `1440 × 900` and `760 px` in PL/EN and light/dark themes, and `/sync`.

## Out of scope

- Search & replace (`Ctrl+H`, replace input, replace one/all) — explicitly deferred in scope 22.
- Separate file-name / folder-name search or folder-filter chips — explicitly deferred in scope 22.
- Regex, whole-word, case-sensitivity, diacritic-folding, or loose-file search toggles (would require a new Rust query engine beyond scope 22's contract).
- Palette `?` full-text mode — belongs to scope feature 30 (Release 4).
