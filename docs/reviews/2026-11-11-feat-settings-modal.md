# Review, feat/settings-modal, 2026-11-11

**Reviewed by**: Claude Sonnet 5.5 (author on Claude Sonnet 5.5)
**Scope**: about 100 files (page, Rust crate, messages, docs), branch vs origin/main (merge base 8320cab, head 2c996cb). `design/`, `bindings.ts`, and lock files left out.
**Verdict**: Approve with nits

## Summary
The branch replaces the small appearance dialog with a full settings modal. It adds the settings keys, rebindable shortcuts, a drafts folder move, a Typst package list and cache clear, an offline gate for package downloads, and PDF defaults. The Rust side is careful: moves roll back, downloads go through one gate, and the PDF wrapper never touches the note on disk. I found no blocker and no major bug. I found a handful of minor edge cases (mostly in the drafts move and in shortcut recording) and some nits. This was a static read. I did not run the app.

## Minor

### 🟡 Picking a folder that already holds `.typ` files turns them into drafts, `src-tauri/src/commands.rs:705`
**Problem**: Any folder you pick as the drafts folder is read as a drafts folder. Every `.typ` file directly in it is reopened as a tab by `restore_session` at each start. The page can also call `discard_draft` on them (`access.rs:349`), which deletes the file without looking at its content.
**Why it matters**: A student who picks their existing lecture folder gets a pile of tabs at every launch. If one of those files is empty and its tab is closed, it is deleted. Not loss of real notes, but surprising. Spec 0010 does not ask for a check on a non-empty target.
**Suggested fix**: Either warn when the picked folder already has `.typ` files, or make `discard_draft` refuse files that were not created in this session.

### 🟡 A very wide drafts folder opens a whole tree to the gate, `src-tauri/src/access.rs:175`
**Problem**: A file counts as a draft when its path starts with the drafts folder, at any depth. If the student picks a broad folder (home, a drive root), every `.typ` under it passes the gate as a draft.
**Why it matters**: It is still the student's own pick in a native dialog, so this is not a bypass. But it widens what the page may read and write far past "a drafts folder". `check_target` refuses nesting with the workspace, not breadth.
**Suggested fix**: Refuse a drive root or the user profile folder in `check_target`, or limit draft matching to direct children (the list and the move only use direct children anyway).

### 🟡 Create-new failure in the move can delete a file it did not make, `src-tauri/src/drafts.rs:267`
**Problem**: In `move_entry_with`, if the copy fails because `to` already exists (someone created it after the clash check), the cleanup `remove_tree(to)` removes that other file or `.assets` folder. In the same window, `std::fs::rename` on Windows replaces an existing file.
**Why it matters**: The window is tiny and needs another program writing into the target folder at that moment. The never-overwrite promise holds in every normal case.
**Suggested fix**: Only clean up `to` when this call created it (skip the cleanup on an AlreadyExists error), and use a no-replace move for the plain rename.

### 🟡 Folder links inside the drafts folder are not handled in the move, `src-tauri/src/drafts.rs:327`
**Problem**: `remove_tree` and `copy_new` read a directory link or junction as a file (`is_dir` is false for it), so `remove_file` is tried on it. `list_draft_files` and `is_typ_file` follow links.
**Why it matters**: Rare. The result is a move that fails and rolls back, not a lost file. The error text would be confusing.
**Suggested fix**: Skip or refuse links explicitly with a clear message.

### 🟡 Old draft keys stay in the gate after a move, `src-tauri/src/commands.rs:945`
**Problem**: After `choose_drafts_dir`, the in-memory allow set still has the old draft paths. A normal save is stopped because baselines are retargeted, but a forced save ("overwrite") sent with an old key could recreate a file in the old folder.
**Why it matters**: Needs an unusual sequence. Effect is a stray file, not corruption.
**Suggested fix**: Drop the old keys from `allow` when the move succeeds.

### 🟡 Blur save is skipped when autosave is off, `src/lib/state/session.svelte.ts:1272`
**Problem**: Spec AC-22 and the decision list name only Ctrl+S, the tab close prompt, and the window close as flushes that survive autosave off. Blur is not named. The code skips the blur save when autosave is off.
**Why it matters**: It fits "off means no timed save", and the student chose it. But the spec does not record it, and a crash after switching windows loses typing.
**Suggested fix**: Add one line to the spec's recorded differences saying blur does not save when autosave is off.

### 🟡 With "restore tabs" off, drafts with real text have no tab, `src/lib/state/session.svelte.ts:1397`
**Problem**: With `restore_tabs` off, `restore_session` is skipped and the session is not written. A draft with content that was open when the app closed stays on disk, but nothing shows it.
**Why it matters**: The note is not lost (it is a file in the drafts folder), but the student cannot see it in the app until the setting is back on.
**Suggested fix**: Still list drafts that have content at start, or show them in the welcome list.

### 🟡 Split view changed meaning and is not recorded, `src/lib/state/session.svelte.ts` (`setView`, `NoteStage`)
**Problem**: `split` now means a source-style editor plus a preview pane, and only `rendered` uses the page-mode editor. The default view also became `split`. The default is in the spec (decision list), and AC-19 implies the split behaviour, but the change in how split behaves is not listed as a recorded difference.
**Why it matters**: Users of the old build see a changed first screen.
**Suggested fix**: Add a short line to the spec.

### 🟡 Shortcut recorder swallows Tab and a click-away can close the modal, `src/lib/ui/SettingsShortcuts.svelte:99`
**Problem**: While recording, the capture handler swallows every key. Tab shows "needs a modifier" and does not move focus. A mouse press on the dim area stops recording, and the click that follows can close the modal (`SettingsModal.svelte:338`).
**Why it matters**: Keyboard-only users must press Esc or click to get out of recording. A small accessibility rough edge.
**Suggested fix**: Let Tab and Shift+Tab stop the recording and move on. Ignore the click that follows a recording stop.

## Nits
- ⚪ `src/lib/ui/SettingsModal.svelte:338`, a drag that starts inside the box and ends on the dim area reports the dialog as the click target and closes the modal. Check the `mousedown` target too.
- ⚪ `src/lib/actions.ts:379`, the `event.key === "/"` fallback for the shortcut sheet may fire on `Ctrl+Shift+7` on layouts where Shift+7 types `/` (German, for example), clashing with the numbered list default.
- ⚪ `src-tauri/src/commands.rs` (`read_settings_file`), returns an extra `exists` field the spec does not list. Harmless, update the spec.
- ⚪ `src-tauri/build.rs:4`, panics if `Cargo.lock` is missing or has no `typst` entry. Fine for this repo; a source archive build would fail with a hard to read message.
- ⚪ `src-tauri/src/lib.rs:154`, a settings file that was unreadable at start sets `packages_online` to false, and it stays false until restart even if the file is fixed. Safe default, worth a comment.
- ⚪ `src/lib/shortcuts.ts`, the reserved AltGr letter list covers the Polish letters. It was not checked against the euro sign (AltGr+U) on all Polish layouts.
- ⚪ `src-tauri/src/settings.rs` (`set_setting`, `set_keys`), writers read, change, and write with no explicit lock. They depend on sync commands running one at a time on the main thread. A short comment would protect that assumption.

## Strengths
- Drafts move: the clash check is case insensitive and covers `.assets` folders, every step rolls back, and a stranded item is reported with its path. Tests cover a clean move, a clash, a partial failure, stranded files, a failed settings write, the cross-volume copy, a locked file, and nesting.
- Package downloads go through one `GatedDownloader` that checks the flag before every fetch, and a source guard test fails if any other file builds a system downloader. Cache list and clear take no path from the page and skip links and hidden entries.
- PDF defaults use an in-memory wrapper with escaping for the note path. Error positions stay on the note's own file, no wrapper file lands on disk, and a test asserts the wrapper has no `fill`, so `page_color` never reaches the PDF. A Rust guard test checks that `export_pdf` reads only the PDF keys.
- Settings validation is shared between read and write (`SettingChange::checked`). A bad stored value is left on disk and read as the default. Unknown keys are kept. An unreadable file means an offline default, not an online one.
- `en.json` and `pl.json` have identical key sets (380 each) with no empty strings. The `system` theme leaves `data-theme` off `html`, and the page never sends a root or a path to Rust for the drafts change.
- The Svelte side is tidy: the native `<dialog>` gives the focus trap and Escape, Esc steps back through recording, the cache question, and the file view before it closes the modal, focus returns to the trigger, and the switches and radio groups have labels.

## Test coverage
Rust: very good. The risky parts (moves, rollback, gate, PDF wrapper, validation) each have direct tests, including failure paths. Page: the new pure modules (shortcuts, actions, appearance, editorPrefs, editorSettings, draftsFolder, settingsLabels, packages, noteSafety, spans) have test files, and `SettingsModal.test.ts` is being added by another agent on this branch. Not covered that I could see: the blur skip with autosave off, the restore-tabs-off path, and the shortcut recorder keys (Tab, click away, AltGr). The races in the drafts move are not tested, and are hard to test.

## Resolution

Fixed on this branch after the review:

- Folder that already holds `.typ` files, and a very wide drafts folder: only top-level `.typ` files count as drafts, and `choose_drafts_dir` refuses a folder holding a `.typ` file, a drive root, or the home folder (78955df).
- Old draft keys in the gate: the moved drafts' old keys are dropped (4f3bff7).
- Create-new failure and folder links in the move: rollback removes only paths the move made, the rename never replaces a file, and an `.assets` folder holding a link or junction is refused before anything moves (95aa2ca).
- Shortcut recorder: Tab and Shift+Tab end the recording and move focus, and a click that ends a recording no longer closes the modal (8255cc7).
- Restore tabs off: drafts that hold text still open at start (c684e7e).
- Blur save with autosave off, and the split view meaning: kept as built and recorded in spec 0010 (beff92f).
- Nits: the drag from the box to the scrim no longer closes the modal (8255cc7), the spec lists `exists` (65cff1d), and `settings.rs` notes its sync-command assumption (96b2017). The other nits are open.
