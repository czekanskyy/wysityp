# 0018. Recent folders — Rationale

## Options considered

1. **Rust-owned `recent_folders` list in `settings.json`, opened strictly by index (chosen)**: Store canonical folder paths in `settings.json` (cap 8), return indexed display records from `list_recent_folders`, and open via `open_recent_folder(index: u32)` with lazy missing-folder pruning + toast.
2. **Pass the folder path string back from the page**: Rejected immediately — violates `AGENTS.md`'s core invariant ("The page never touches disk and never chooses what is allowed. ... The page does not send a root").
3. **Eagerly stat and prune every recent folder during `list_recent_folders` at startup**: Rejected because (a) Spec 0010 requires settings reads not to rewrite `settings.json`, (b) calling `fs::metadata` on 8 paths during startup can stall on disconnected network/removable drives, and (c) silently dropping entries hides why a folder vanished instead of showing the clear message requested in Scope 26.

## Key trade-offs

- **Releasing open folder tabs before switching workspaces**: When switching from Folder A to Folder B via `openRecentFolder`, calling `releaseWorkspacePaths` before `open_recent_folder` (just like `openFolderNow` does) keeps any open tabs from Folder A editable as loose files (or adopts them cleanly if they belong to Folder B), preventing lost work or broken relative keys.
- **Non-fatal settings write on `activate_workspace`**: If `settings.json` is temporarily read-only, opening a workspace still succeeds rather than locking the student out of their notes.
