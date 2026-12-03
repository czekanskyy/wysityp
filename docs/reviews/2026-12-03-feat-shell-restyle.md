# Review, feat/shell-restyle, 2026-12-03

**Reviewed by**: fresh model reviewer (did not write the code)
**Scope**: `feat/settings-modal..feat/shell-restyle`, code commits d249015, 3fd7194, a36a9a9, 03c224c, 02df617, 77880a0, 3324454, 4b6690f, read against `docs/specs/0011-fixed-style-shell/index.md`
**Verdict**: Changes requested

## Summary

The Rust boundary holds. `list_drafts` reads only the gate's drafts folder, `close_workspace` only narrows the gate, and `save_session` keeps canonical absolute keys, so restoring released tabs after Zamknij folder fits AC-40. The teardown guard (`editorTabId` with `editorTextOf`) still works when the start page unmounts the editor. Tab close, preview replace and close many tabs stop on a conflict or a failed save. Every key exists in both `messages/pl.json` and `messages/en.json`, and the removed `save_state_*` keys have no callers left.

Four things you may want to fix before merge. Two can quietly change a note or delete one: the clear formatting action rewrites far more than formatting, and the delete confirm opens with focus on the danger button. Two point at the wrong file: the reopen stack survives a folder change, and Kopiuj ścieżkę can copy a path that is not real.

## Major

1. **Clear formatting strips every `*`, `_` and backtick in the selection.** `src/lib/toolbarActions.ts:343-344`. The two passes of `.replace(/(^|[^\\])[*_`]+/g, "$1")` drop each of those characters wherever it sits. Scenario: you select a paragraph with `$a_1 + b_2$`, `#link("https://x.pl/a_b")`, `<moja_etykieta>` or `` `snake_case` `` and press Ctrl+\. The math turns into `a1`, the link breaks, the label and every `@moja_etykieta` stop matching, and `2*3` becomes `23`. The note is saved like that on the next autosave. That edits content, not just markup, which goes against "source is the truth". Suggested fix: remove only paired delimiters that open at a word start and close at a word end (`*bold*`, `_emph_`), and leave math, raw, strings, labels and refs alone. Add tests with snake_case, math subscripts, a URL with `_`, and a label.

2. **The delete confirm opens with focus on Usuń.** `src/lib/ui/Dialog.svelte:50` (`focusFirst`). With no `[data-autofocus]` it falls to the first `button.primary, button.danger`, and in the danger `ConfirmDialog` that is the destructive button. Scenario: you open a start card or tree menu with the keyboard, choose Usuń with Enter, and a held or repeated Enter lands on the dialog and confirms a delete you never read. Suggested fix: for `danger` dialogs focus Cancel (put `data-autofocus` on it in `ConfirmDialog.svelte`), and add a component test that asserts the initial focus.

3. **The reopen stack keeps relative keys across a folder change.** `src/lib/state/session.svelte.ts:2888` pushes `closed.key`, and `closeFolderNow` (3334) and `openFolderNow` (3169) never clear or rewrite `closedTabs`. Scenario: in folder A you close `notatki\wyklad1.typ`, choose Zamknij folder, open folder B that also has `notatki\wyklad1.typ`, then press Ctrl+Shift+W. The app opens B's note, a different file, as if it were the one you closed. After close folder alone, the same key now fails or resolves against nothing. Suggested fix: clear `closedTabs` whenever the workspace root changes, or store absolute keys there the way `releaseWorkspacePaths` does for open tabs. Add a test for close folder, open another folder, reopen.

4. **Kopiuj ścieżkę can copy a path that does not exist.** `src/lib/tabs.ts:289` (`copyPathFor`). The fallback returns `${rootName}\\${key}`, for example `Wykłady\notatki\a.typ`, which is not a full path (spec Assumption 23 asks for the real path). The recents lookup takes the first entry that matches by suffix with `pathsMatch`, so with two recent folders that both hold `notatki\a.typ` you can get the other folder's path. Scenario: you paste the copied path into Explorer or a terminal and it opens nothing, or the wrong file. Suggested fix: have Rust return the absolute path for a tab key (it already resolves it through the gate), or match only under the current root.

## Minor

1. **Released tabs show the loose file banner after Zamknij folder.** `src/lib/state/session.svelte.ts:1420` (`looseNotice`). Tabs whose keys became absolute in `closeFolderNow` now look like loose files, so the banner says you picked the file in a system dialog, which you did not. Suggested fix: mark released keys as seen in `looseNoticeSeen` during close folder, or keep a separate set of released keys.

2. **Close folder does not refresh the editor chrome.** `src/lib/state/session.svelte.ts:3334`. `closeFolderNow` rewrites tab keys but does not call `applyEditorChrome` or rerun the render, so `editorShared.notePath` stays relative until you switch tabs. Scenario: images and path autocomplete in the active note can fail right after close folder. Suggested fix: call the same refresh that `focusTabNow` uses at the end of close folder.

3. **A failed `close_workspace` leaves keys half moved.** `src/lib/state/session.svelte.ts:3334`. Keys are made absolute before the Rust call, and there is no step back if the call fails. The gate still allows those paths, so nothing is lost, but the folder stays open while its tabs act loose. Suggested fix: release the keys only after `close_workspace` succeeds, or restore them on error.

4. **Esc layers ignore where the key came from.** `src/lib/layers.ts:73-77`. The sidebar and start layers close on Esc from any focused element. Scenario: in narrow mode you press Esc to clear the sidebar search box or close CodeMirror's autocomplete, and the whole sidebar hides instead (or the start page leaves). Suggested fix: skip the `sidebar` and `start` layers when the event target is an input or sits inside `.cm-editor` with an open tooltip, or let those widgets call `preventDefault` first.

5. **Align on a line with two `#align` wraps writes broken markup.** `src/lib/toolbarActions.ts:499`. The greedy `(.*)` with `s` spans both wraps, so a line like `#align(left)[a] #align(right)[b]` is unwrapped into `a] #align(right)[b`. Suggested fix: match only when the whole line is one balanced wrap, otherwise wrap the line again.

6. **Sidebar resize has no keyboard path.** `src/App.svelte:155-163`. The separator is `aria-hidden` and has no key handling, so a keyboard user cannot change the width. Suggested fix: make it focusable with `aria-valuenow`, and move the width with the arrow keys.

7. **Toasts may not be announced.** `src/lib/ui/ToastItem.svelte`. Each toast is inserted with its own `role="alert"` or `role="status"` together with its text, and some screen readers only announce changes inside a live region that already exists. Suggested fix: keep one live region mounted in `Toasts.svelte` and insert toasts into it.

## Test coverage

Configured: Vitest and cargo tests. Rust tests cover `list_drafts_in`, close folder and release. Missing tests that would have caught the findings above: clear formatting on snake_case, math, URLs and labels; initial focus in a danger confirm; reopen after close folder and open another folder; `copyPathFor` with two recents sharing a suffix; the loose banner on released tabs.
