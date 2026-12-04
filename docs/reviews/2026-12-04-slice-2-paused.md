# Slice 2 (fixed style shell): state when work was paused

**Date:** 2026-12-04
**Branch:** `feat/shell-restyle`, stacked on `feat/settings-modal`. Head is `ff5583a`. Nothing is pushed.
**Spec:** `docs/specs/0011-fixed-style-shell/index.md` (scope feature 25).

The owner paused the work while the fixes from the native verify run were being made. This note records what is done, what is half done, and what is left, so the work can be picked up from here.

## Where the slice stands

| Step | State |
| --- | --- |
| Scope and spec (0011, 43 criteria, 8 milestones) | Done, cross checked on a second model, 18 findings folded in |
| Build, milestones 1 to 8 | Done and committed |
| Test suite | Done (822 Vitest, 239 Rust at the last full run) |
| Code review | Done: 0 blocking, 4 major, 7 minor, all fixed (`docs/reviews/2026-12-03-feat-shell-restyle.md`) |
| Native verify | Ran once: **FAIL**, 35 of 43 pass, 3 defects (`docs/reviews/2026-12-03-verify-shell-restyle.md`) |
| Fixes from the verify run | **Interrupted**: 8 committed, 1 in the working tree, 5 not started |
| Re-verify in the native window | Not done |
| `/sync` | Not done |

## Working tree

- **Uncommitted:** `src/lib/ui/Sidebar.svelte` (+20, -3) and `src/lib/ui/Sidebar.test.ts` (+6). This is a fix in progress from the list below. It has not been checked and may be incomplete.
- **Untracked `harness.html`** in the repo root: a scratch page the fix agent made to look at components without the backend. It is not app code. Delete it before the next commit.
- **Untracked `.claude/`:** never commit it.

## Verify fixes already committed

The fix agent was stopped before it reported, so there is no confirmation that the eight checks passed before each of these. **Run all eight checks before building on them.**

| Commit | Fix | Verify finding |
| --- | --- | --- |
| `9a0b4f6` | No menu trigger is drawn for the tab context menu | D2 (AC-14, AC-16) |
| `6592e8c` | Menus are drawn in the top layer, so the sidebar mask cannot clip them | D1 (AC-13, AC-33) |
| `d891fd2` | The sidebar brand mark stays "W" | D3 (AC-5) |
| `b2bd593` | The new note and more buttons on the tab strip are 28 px | Visual 1 |
| `4e2f572` | The view switch has the prototype height | Visual 2 |
| `c26aa6d` | Small button text is 12 px | Visual 3 |
| `d2e63d2` | The root row count uses the muted colour | Visual 4 |
| `ff5583a` | Problems count reads "1 błąd", marks styled like the prototype | Visual 6 |

## Verify fixes still owed

It is not known which of these the uncommitted `Sidebar.svelte` change belongs to. Read the diff first.

1. Tabs should use the free width of the strip, as in the prototype (second half of D2). Check whether `9a0b4f6` covered it.
2. Toolbar height: 41 px in the prototype, 45.7 px measured. Check whether `4e2f572` covered it.
3. Folder menu: let it grow past 208 px, so "Utwórz przykładową notatkę" is not cut.
4. After Esc cancels a rename, focus returns to the renamed row, not to `BODY`.
5. New folder and new note started from the root row's own buttons go to the root, not to the last chosen folder.
6. The clipboard failure toast shows raw engine text. Map it to a translated message in both message files.
7. The spec intro says "AC-40 to AC-43", but there is no AC-43. Correct the text.
8. Append a "Resolution" section to the verify report (finding to commit).

## Steps to finish the slice

1. Run the eight checks on the current head: `bun run check`, `bun run lint`, `bun run format:check`, `bun run test`, `bun run build`, `bun run rust:fmt:check`, `bun run rust:clippy`, `bun run rust:test`.
2. Finish or discard the uncommitted `Sidebar` change, delete `harness.html`, and do the fixes still owed, one commit each.
3. Re-verify in the native window, only the fixed places: the three defects, the visual values above, and the two criteria that were only partly proven (AC-8: the Luźne pliki tooltip and the empty folder sentence; AC-10: the fade with a scrollable tree). Also measure menus, the start page and the light theme side by side with the prototype, which the first run did not.
4. Tick `Verify it` for feature 25 in `docs/scope/scope.md`, run `/sync`, and write the slice report.

## Rules for any native run

`bun run tauri dev` uses the owner's real `%APPDATA%\app.wysityp\` (settings, drafts, templates, stored tabs).

- Back up that whole folder and record the sha256 of every file before the app starts. Restore it and compare the hashes at the end.
- Work only in a throwaway notes folder. Never type in, rename, delete or discard a real draft or any file outside that folder.
- In the first run the native open dialog did not take the typed file name and opened the owner's real `...\PSS\Wykład\unsaved.typ`. It was only shown and closed, and its hash, size and modified time did not change. Next time pass a full path to the dialog and confirm the opened path before any key is sent.
- Kill every process the run started and confirm ports 1420, 9222 and 5199 are free.

## Decisions waiting for the owner

- **Ctrl+S on an unchanged note still writes the file.** With mixed line endings it rewrites them to one style (43 to 41 bytes in the test note) and changes the modified time. This goes against the AGENTS.md rule that an unchanged note is never written. Recommended: Ctrl+S on a clean note writes nothing. Not changed without a decision, because an earlier spec designed the explicit save this way.
- **D1 to D4 in spec 0011**, built on the defaults: no recent folders list (D1), the greeting by time of day with no name (D2), no language select in the sidebar foot (D3), no Duplikuj or Pokaż w Eksploratorze (D4).
- **Template cards:** only 3 of the 10 cards on the start page have a description. The prototype describes every one.
- **Attribution:** commits made before 2026-12-03 on both branches carry a `Co-Authored-By` line. Later ones do not. Removing the old lines means rewriting local history.
- **Two bug fixes on `feat/settings-modal` exist on `main` too:** `ba50e35` (a closed tab could write its text into the neighbour's file) and `fab9d70` (an unchanged CRLF note was rewritten as LF). Whether to bring them to `main` ahead of the rest is open.
- **Outside this slice:** with `page_color: graphite` the editor is hard to read in the light theme.

## Not started

Slices 3 to 6 of `design/prototype/HANDOFF.md` section 18: the page view, the float style with pins and autohide, palette modes with tags and search and replace, and the insert dialogs. The AI assistant stays blocked until the owner approves it in chat.
