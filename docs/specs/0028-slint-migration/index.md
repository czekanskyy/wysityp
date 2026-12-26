# Move the app from Tauri and Svelte to Slint

Tier: T3. Status: accepted on 2026-12-26 for the gate (tasks 1 to 4) and task 5. Tasks 6 to 25 wait for a go in `gate.md`.

Reasons, options, measurements and the old to new mapping are in [rationale.md](rationale.md). Where to read about Slint, and how to set up an AI agent for it, is in [docs/slint.md](../../slint.md).

## Goal

WYSITyp becomes one native Rust program with a Slint interface: no WebView2, no TypeScript, no commands between two languages. Notes, settings and every promise to the student stay as they are.
A short gate comes first and can still stop the move. After it the new app grows beside the Tauri app until it can do everything the old one does, and only then the old one is removed.
It replaces the stack of spec 0001 and the page side of spec 0027 (tasks 4 to 10). Task 3 of spec 0027 is plain Rust and is needed either way.

## Acceptance criteria

Terms: **core** is the Rust crate with no interface in it. **Page** is the typeset sheet of spec 0027. **Source editor** is the plain Typst editor in Split. **Proxy** is a small `TextInput` kept at the caret that receives keys and input methods for a surface we draw ourselves.

Gate (tasks 1 to 4)

1. `gate.md` in this folder gives the time from key press to the new page on screen in a real Slint window, release build, fixture `heavy-30-pages.typ`: median, 95th percentile and maximum over at least 200 letters on the first, a middle and the last page, plus a burst of 10 letters a second, split into compile, draw and compare, upload, and wait for the frame. Proof: prove, `docs/specs/0028-slint-migration/gate.md` with the commands and the machine.
2. The same report gives the time per typed letter in the source editor on the same fixture with highlighting, wrap, line numbers and error marks on. Proof: prove, `gate.md`.
3. In the prototype window `zażółć gęślą jaźń` typed with AltGr, one dead key letter, the Windows emoji panel, and one Japanese composition all arrive in the text, and the candidate window opens at the caret. Proof: prove, screenshots in `gate.md`, manual.
4. Windows Narrator reads the line with the caret, and says the letter passed when the caret moves. Proof: prove, a note in `gate.md`, manual.
5. The report shows whether Mica Alt appears behind the window in the light and the dark theme with Slint 1.19 and Skia, and what the window looks like without it. Proof: prove, screenshots in `gate.md`, manual.
6. The report puts the prototype next to the Tauri app on the same machine: program size, memory with the fixture open, cold start to first content. Proof: prove, `gate.md`.
7. The prototype builds on `windows-latest` from an empty cache. Proof: prove, a link to the CI run in `gate.md`.
8. `gate.md` ends in go or no-go by the rule in D1, and the user confirms it before task 6 starts. Proof: prove, the verdict and the date in `gate.md`.

Core

9. The core crate has no dependency on `tauri`, `specta`, `slint` or `webview2-com`. Proof: prove, `cargo tree -p wysityp-core -e normal` contains none of them.
10. Works as today: the Tauri app runs on the core, with every existing Rust test still passing and none removed. Proof: unit, `cargo test --workspace`; prove, the test count before and after in the pull request.
11. The memoized copy of `typst-library` and `panic = "unwind"` are still in force after the crates become a workspace. Proof: unit `crates/core/src/typst_engine.rs` (criterion 51 of spec 0027); prove, `cargo tree -i typst-library` shows the vendored path.

Student data

12. The Slint app reads and writes the same `settings.json`, `metadata.json`, `dictionary.txt`, drafts folder and log in `%APPDATA%\app.wysityp`, and keeps every key it does not know. Starting and closing it without an edit leaves all of them byte for byte the same, apart from the session list the app writes today. Proof: integration `crates/core/tests/data_compat.rs`.
13. Until the switch over the Slint app uses its own folder `%APPDATA%\app.wysityp.next`, so the two apps never write the same file. Proof: unit `crates/app/src/paths.rs`.
14. Works as today: CRLF stays CRLF, an unchanged note is never written, a change made by another program is shown and not overwritten, and a draft survives a crash. Proof: unit `crates/core/src/session.rs`, `crates/core/src/files.rs`.
15. Works as today: every path is checked in Rust against the opened folder, the drafts folder and the allow list, every package download passes the gate in `packages.rs`, and the app makes no other network request. Proof: unit `crates/core/src/access.rs`, `crates/core/src/packages.rs`.

Words and settings

16. Every string is in `messages/pl.json` and `messages/en.json`, and a key missing in one of them fails the build. Proof: integration `crates/app/tests/messages.rs`.
17. Changing the language changes every visible string at once, with no restart. Proof: integration `crates/app/tests/language.rs`.
18. Every stored shortcut under `keys` works in the new app, with the same refusal of clashes. Proof: unit `crates/core/src/shortcuts.rs`.

Page

19. Criteria 11 to 28, 30 to 44, 46, 47, 50, 52 and 54 of spec 0027 hold in the Slint app, with "CodeMirror" read as "the document in the core" and "canvas" read as "page picture". Proof: unit `crates/core/src/page_map.rs`, `crates/core/src/page_edit.rs`; integration `crates/app/tests/page.rs`; prove, the manual rows of spec 0027.
20. The four page colours recolour the picture in Rust, with no compile and no change to the PDF. Proof: unit `crates/core/src/page_pixels.rs`.
21. No note can take the memory of the app down while its page is drawn (the condition in task 5 of spec 0027). Proof: integration `crates/app/tests/hostile_note.rs`.

Source editor

22. Highlighting, wrap, line numbers, error marks, spelling marks, find, select by word, line and paragraph, undo groups, and cut, copy and paste behave as in the Tauri app. Proof: unit `crates/core/src/document.rs`; integration `crates/app/tests/source_editor.rs`.
23. Suggestions, snippets and the math keys of specs 0013 and 0014 give the same results for the same text. Proof: unit `crates/core/src/suggest.rs`, `crates/core/src/math.rs`, with the cases of today's TypeScript tests carried over.
24. Only the lines in view are shaped and drawn, so a note of 350 KB types as fast as one of 70 KB within 10 ms. Proof: prove, an ignored timing test in `crates/app`, numbers in the pull request.

Parity

25. `parity.md` in this folder has one row for each accepted criterion of specs 0003 to 0021 and 0027: carried over with its test, replaced by a named criterion, or dropped by a named decision. Proof: prove, no row is open when task 23 starts.
26. Every control has a role and a name for screen readers, takes focus by keyboard in a sensible order, and shows its focus. The app respects the system setting for less motion. Proof: integration `crates/app/tests/accessibility.rs`; prove, one pass with Narrator, manual.

Switch over

27. The finished app meets criterion 53 of spec 0027 in the shipped window, and memory after 10 minutes of typing is written down. Proof: prove, a second section of `gate.md`.
28. On its first start in the real folder the new app opens the folder, tabs, drafts, icons, tags and settings the Tauri app left there. Proof: integration `crates/core/tests/data_compat.rs`; prove, one run on a copy of a real profile, manual.
29. The installer works for one student with no admin account on a Windows 11 machine with no developer tools, and the app starts there. Proof: prove, a run in a clean virtual machine, manual.
30. The About screen is reachable from the main menu and shows the `AboutSlint` widget, and `THIRD-PARTY-NOTICES.md` names the new libraries. Proof: integration `crates/app/tests/about.rs`; prove, `git diff THIRD-PARTY-NOTICES.md`.
31. The shipped program holds no test server. Proof: prove, `cargo tree -p wysityp -e features` shows neither `mcp` nor `system-testing`.
32. The repository has no Tauri, Svelte, Vite, Bun, CodeMirror or Paraglide left. Proof: prove, a search for `tauri`, `svelte`, `codemirror`, `paraglide` outside `docs/` finds nothing, and there is no `package.json`.
33. `AGENTS.md`, `CONTRIBUTING.md`, `README.md`, the scope, the project skills, `.claude/workflow.json` and specs 0001, 0004, 0009, 0011, 0012, 0020 and 0027 describe the new app or point here. Proof: prove, `git diff` of those files.

## Data model

On disk: no change and no migration. The identifier `app.wysityp` stays, so the config and data folder is the same.

In the repository the code becomes a Cargo workspace:

| Path | Holds | Fate |
|---|---|---|
| `crates/core` (`wysityp-core`) | today's modules from `src-tauri/src/` without Tauri, plus the document, page rules and app state that live in TypeScript today | new, permanent |
| `crates/app` (`wysityp`) | `ui/*.slint`, the drawing surfaces, dialogs, the window, `build.rs` | new, permanent |
| `src-tauri/` | thin Tauri commands that call the core | shrinks in tasks 6 and 7, removed in task 25 |
| `src/` | the Svelte page | frozen after the gate, removed in task 25 |
| `vendor/typst-library` | the memoized copy | moved from `src-tauri/vendor/` |
| `messages/*.json` | all strings | unchanged, read by `crates/app/build.rs` |

In memory:

- **Document**: text as `typst_syntax::Source`, offsets as UTF 8 bytes everywhere. Today's conversion between UTF 16 and UTF 8 goes away. Undo is a list of edit groups with the caret before and after. One document serves the page, the overlay and the source editor.
- **Shown page**: as in spec 0027 (revision, `PagedDocument`, its `Source`, last pictures), plus the edits since that revision, now in Rust.
- **Page picture**: each sheet is a column of strips, each its own Slint `Image`. Only strips touched by the changed rectangle are replaced, because Slint uploads a changed image as a whole.
- **App state**: one struct in the core with tabs, folder, drafts, settings and panels. The Slint side holds view models that copy from it and callbacks that call it. No rule lives in a `.slint` file.
- **Threads**: Slint and the app state on the main thread, one engine thread. The newest text wins, as today. Answers return through `slint::invoke_from_event_loop` with their revision.

## Tasks

Sizes of today's code are in [rationale.md](rationale.md). Tasks 6 to 25 start only after a go.

| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | Agent setup for the gate: the Slint plugin, the docs server, `.mcp.json` for the running app, the version pin and the local docs, as written in `docs/slint.md`. | T2 | `.mcp.json` (new), `.claude/settings.json`, `docs/slint.md` | prove, `slint-viewer --check` and one screenshot through the app's MCP server | none |
| 2 | Page prototype: today's engine behind one engine thread, sheets in strips, click, caret, typing through the proxy, a benchmark mode that types by itself. | T2 | `spikes/slint-gate/` (new), `docs/specs/0028-slint-migration/gate.md` (new, the part about the page) | prove, `gate.md` (criteria 1, 3) | none |
| 3 | Source editor prototype: `cosmic-text` drawing the lines in view, colours from `typst_syntax::highlight`, wrap, line numbers, wavy error marks, selection, the same proxy holding the current paragraph. | T2 | `spikes/slint-gate/` | prove, `gate.md` (criteria 2, 3, 4) | none |
| 4 | Window prototype and verdict: own title bar with snap layouts, Mica Alt, size, memory, start, CI build. Finish `gate.md` with go or no-go. Stop here and ask the user. | T2 | `spikes/slint-gate/`, `.github/workflows/ci.yml` (temporary job), `docs/specs/0028-slint-migration/gate.md` | prove, `gate.md` (criteria 5, 6, 7, 8) | 2, 3 |
| 5 | Task 3 of spec 0027, as written there. Useful whichever way the gate goes. | T2 | as in spec 0027 | as in spec 0027 | none |
| 6 | Make the workspace and move every module without `tauri` into `crates/core`. Move `[patch.crates-io]` and `[profile.release]` to the root manifest, since Cargo reads them only there. | T2 | `Cargo.toml` (new), `Cargo.lock`, `crates/core/**` (new), `src-tauri/Cargo.toml`, `src-tauri/src/**`, `vendor/`, `.github/workflows/ci.yml`, `.claude/workflow.json` | unit, `cargo test --workspace` (criteria 9, 10, 11) | 4 (go), 5 |
| 7 | Move the bodies of the about 85 commands behind one `App` in the core. File dialogs, "show in Explorer", the clipboard and the data folder become a small `Host` trait, so tests need no window. | T2 | `crates/core/src/app.rs` (new), `crates/core/src/host.rs` (new), `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/media.rs` | unit, `cargo test --workspace` (criteria 10, 15) | 6 |
| 8 | `parity.md`: one row for each accepted criterion of specs 0003 to 0021 and 0027, with a proposed fate. The user approves every drop. | T1 | `docs/specs/0028-slint-migration/parity.md` (new) | prove, the table (criterion 25) | 4 (go) |
| 9 | The document: edits, undo groups, selection, words, lines, CRLF, offsets across pending edits. Then autosave, conflicts, tabs, session restore from `session.svelte.ts`, `noteSafety.ts`, `tabs.ts`, `editorTabs.ts`. | T2 | `crates/core/src/document.rs` (new), `crates/core/src/session.rs` (new), `crates/core/tests/data_compat.rs` (new) | red first: unit `document.rs`, `session.rs` (criteria 14, 22), integration `data_compat.rs` (criterion 12) | 7 |
| 10 | Page rules from task 4 of spec 0027, written in Rust: caret stops, style edges, bold and italic inside a word. Needs what is kept of `spans.ts` and `toolbarActions.ts`, on the real syntax tree. | T2 | `crates/core/src/page_edit.rs` (new), `crates/core/src/structure.rs` (new) | red first: unit in both files (criterion 19) | 9 |
| 11 | Rules of tables, math keys, paste, links, images, symbols, shortcuts. | T2 | `crates/core/src/{tables,math,paste,links,insert,shortcuts}.rs` (new) | red first: unit in each file, cases from the TypeScript tests (criteria 18, 23) | 9 |
| 12 | Rules of suggestions, snippets, spelling ranges, search, palette order, recent items, sidebar tree. | T2 | `crates/core/src/{suggest,snippets,spell,palette,sidebar}.rs` (new) | red first: unit in each file, cases from the TypeScript tests (criterion 23) | 9 |
| 13 | The empty app: window, title bar, themes and sizes as a Slint global, strings made from `messages/*.json`, settings, language, its own data folder, the test harness. | T2 | `crates/app/**` (new), `.cargo/config.toml` (new), `.github/workflows/ci.yml`, `.claude/workflow.json` | red first: unit `paths.rs` (criterion 13), integration `messages.rs`, `language.rs` (criteria 16, 17) | 7 |
| 14 | The page: sheets, click, caret, selection, typing, scroll, last good page, page colours, engine memory limit, letter drawn at once if the gate asked for it. | T2 | `crates/app/src/page/**`, `crates/app/ui/page.slint`, `crates/core/src/page_pixels.rs` | red first: integration `page.rs`, `hostile_note.rs` (criteria 19, 21), unit `page_pixels.rs` (criterion 20) | 10, 13 |
| 15 | The source editor and Split. | T2 | `crates/app/src/source/**`, `crates/app/ui/source.slint` | red first: integration `source_editor.rs` (criterion 22); prove, timing test (criterion 24) | 9, 13 |
| 16 | Open a folder, a plain file list, tabs, save, PDF export. **First version that can take a lecture note.** | T2 | `crates/app/src/shell/**`, `crates/app/ui/shell.slint` | red first: integration `crates/app/tests/lecture.rs` (criteria 14, 19) | 14, 15 |
| 17 | Sidebar with icons, colours, tags, menus, rename, drag and drop. Tab strip, top bar, status bar, problems panel, start page, welcome. | T2 | `crates/app/ui/{sidebar,tabs,start,problems}.slint`, `crates/app/src/shell/**` | red first: integration `crates/app/tests/shell.rs` (rows of `parity.md`) | 12, 16 |
| 18 | The overlay on the page, the table grid in it, suggestions and spelling menus on both surfaces. | T2 | `crates/app/src/overlay/**`, `crates/app/ui/{overlay,table,suggest}.slint` | red first: integration `crates/app/tests/overlay.rs` (criteria 19, 23) | 11, 12, 16 |
| 19 | Toolbar, selection toolbar, dialogs for link, image, table, symbol, tag and new note. | T2 | `crates/app/ui/{toolbar,dialogs}.slint`, `crates/app/src/dialogs/**` | red first: integration `crates/app/tests/dialogs.rs` (rows of `parity.md`) | 11, 16 |
| 20 | Command palette, search screen, shortcut sheet. | T2 | `crates/app/ui/{palette,search,shortcuts}.slint`, `crates/app/src/palette.rs` | red first: integration `crates/app/tests/palette.rs` (rows of `parity.md`) | 12, 16 |
| 21 | Settings with every page, the shortcut editor, packages, dictionary, About. | T2 | `crates/app/ui/settings/**`, `crates/app/src/settings.rs` | red first: integration `crates/app/tests/settings.rs`, `about.rs` (criteria 18, 30) | 16 |
| 22 | The look of `design/design.md` as far as D6 keeps it: surfaces, motion, focus mode, then one accessibility pass over everything. | T2 | `crates/app/ui/**` | red first: integration `accessibility.rs` (criterion 26) | 17 to 21 |
| 23 | Parity check: close every row of `parity.md`, measure the finished app, try a copy of a real profile. | T2 | `docs/specs/0028-slint-migration/{parity,gate}.md` | prove (criteria 25, 27, 28) | 22 |
| 24 | Installer and release workflow without the Tauri bundler, together with spec 0026. | T2 | `packaging/` (new), `.github/workflows/release.yml` (new), `.claude/skills/release/SKILL.md` | prove (criteria 29, 31) | 23 |
| 25 | Switch over and removal: the Slint app takes the real data folder, then `src/`, `src-tauri/`, `package.json` and their tools go. Update docs, skills, CI and the gate config. | T2 | `src/**` (deleted), `src-tauri/**` (deleted), `package.json` and page tool configs (deleted), `spikes/` (deleted), `AGENTS.md`, `CONTRIBUTING.md`, `README.md`, `docs/**`, `.claude/**`, `.github/workflows/ci.yml` | prove (criteria 12, 32, 33) | 24 |

Parallelism: 2, 3 and 5 touch disjoint files and may run in parallel. After 9, tasks 10, 11, 12 and 13 may run in parallel. After 13, tasks 14 and 15 may run in parallel. After 16, tasks 17 to 21 use separate `.slint` files, but all add to `shell.slint` and the app state, so run at most two at a time. 22 to 25 run one after another.

## Decisions

| # | Question | Status | Choice or options | Recommendation |
|---|---|---|---|---|
| D1 | When is the move final? | Decided (the user, 2026-12-26): B | A: now, skip the gate. B: after the gate of tasks 1 to 4. Go means: page time not worse than today's 66 ms median and 95th percentile on the same machine, source editor at most 16 ms at the 95th percentile, criteria 3 and 4 pass, CI builds. Mica may fail. C: stay on Tauri and finish spec 0027. | B. The three things that could sink the move (page latency, an own text editor, input methods) can be known before 34,000 lines of page code are at stake. |
| D2 | What stops now? | Decided (the user, 2026-12-26): A | A: freeze tasks 4 to 10 of spec 0027 and the CSS work of `design/design.md` until the verdict, go on with task 3. B: carry on with both. | A. Everything in those tasks is TypeScript, Svelte or CSS and would be thrown away. |
| D3 | Which Slint licence? The app stays MIT either way for its own code. | Decided (the user, 2026-12-26): A | A: Royalty-free 2.0, which asks for the `AboutSlint` widget in About or a badge on the download page. B: GPLv3, which puts the shipped program under the GPL. C: paid. | A, with both the widget and the badge. |
| D4 | New libraries | Decided (the user, 2026-12-26): yes to all | `slint` and `slint-build` 1.19, `cosmic-text` 0.19, `rfd` (file dialogs), `arboard` (images on the clipboard), `opener` (links and Explorer), `i-slint-backend-testing` (tests only, exact version). Leaves: `tauri` and plugins, `webview2-com`, `specta`, and every page package. | Yes to all. Check licences in the pull request of task 6 or 13. |
| D5 | What draws the text of the source editor? | Decided (the user, 2026-12-26): A | A: `cosmic-text`, measured at 1.6 ms a letter on the fixture (see rationale). B: `parley`, the library Slint uses inside, with less ready made for editors. C: Slint's `TextInput`, which has one colour for the whole text. | A. Task 3 confirms it in a window. |
| D6 | How much of `design/design.md` moves? | Decided (the user, 2026-12-26): A | A: opaque and Fluent (Mica) on Windows, with 8 themes and 4 page colours. Liquid Glass and the macOS look wait. B: all three surfaces. | A. Slint has no saturation, contrast or brightness filter over the backdrop, so Liquid Glass can only be approximated. |
| D7 | `design/design.md` lists a `Źródło` view that pull request 23 removed. | Decided (the user, 2026-12-26): A | A: correct the design file. B: bring the view back. | A. |
| D8 | What about the open pull requests 20 (spec 0022) and 21 (specs 0023 to 0026)? | Decided (the user, 2026-12-26): A | A: hold them until the verdict, then rewrite the parts about CodeMirror, WebView2 and the Tauri updater. B: merge as they are. | A. |
| D9 | How are updates delivered? | Needs decision, not blocking before task 24 | A: Microsoft Store as MSIX, which also signs and updates. B: an installer on GitHub with an own update check. C: B with no update check at first. | Decide in spec 0026. Slint itself documents only MSIX. |
| D10 | Do the promises of `AGENTS.md` stay? | Decided (`AGENTS.md`, Invariants) | All of them, except the wording about commands, bindings and Paraglide. | n/a |
| D11 | What counts as fast enough on the page? | Decided (the user, D1 of spec 0027) | Median under 50 ms and 95th percentile at most 100 ms. Between 50 and 100 ms only with the typed letter drawn at once. | n/a |
| D12 | One big rewrite or side by side? | Assumed | Side by side on one core. The Tauri app stays shippable the whole time. | Keep. |
| D13 | Which renderer? | Assumed | `winit` and Skia, the only pair with blur, inner shadow and transparent windows on Windows. | Keep. |
| D14 | How do keys and input methods reach our own surfaces? | Assumed | Through the proxy. Slint gives input method events only to a focused `TextInput`. It also describes that item's text, caret and selection to screen readers. The same idea is D8 of spec 0027. | Keep. Task 3 tests it. |
| D15 | How are strings handled? Slint has `@tr` with `.po` files. | Assumed | Keep `messages/*.json` and make a `.slint` global and a Rust module from them in `build.rs`. 820 translated keys, the build check and the strings used from Rust stay as they are. | Keep. |
| D16 | How is the interface tested? The official UI test tool is a paid add-on. | Assumed | Rules in the core with plain tests. Screens with `i-slint-backend-testing`, headless, pinned to the exact Slint version. | Keep. |
| D17 | Which Slint version? | Assumed | `~1.19`, edition `1.19`, raised on purpose as its own task. | Keep. |
| D18 | Do the TypeScript tests move? | Assumed | The cases of pure rules move as Rust tests. Tests of Svelte components are replaced by criteria in `parity.md`. | Keep. |

## Risks

- Own text editing costs more than planned: undo, word jumps, selection, drag, paste, scroll and accessibility all come free with CodeMirror today. Caught by: `document.rs` tests with the cases of `editor.test.ts` (criterion 22) and the parity table (criterion 25).
- The page is not faster than in WebView2, because compile is the largest part and does not change. Caught by: criterion 1 and the rule in D1.
- The workspace silently drops the memoized `typst-library` or the unwind setting, because Cargo ignores both outside the root manifest. Caught by: criterion 11.
- Polish letters or a composition get lost between the proxy and the document. Caught by: criterion 3, and `document.rs` tests that replay recorded edits.
- Two apps write the same settings during the move. Caught by: criterion 13.
- A feature disappears without anyone deciding it. Caught by: criterion 25.
- Mica turns black, as reported for Slint 1.18 with Skia on Direct3D. Caught by: criterion 5. The opaque surface stays the default.
- `i-slint-backend-testing` or an `unstable-` feature changes in a patch release. Caught by: `cargo test --workspace` on the pull request that raises the version. The plan uses no `unstable-` feature.
- Debug builds overflow the small main thread stack of Windows. Caught by: `cargo test --workspace` in debug. `.cargo/config.toml` raises the stack, as the Slint docs advise.
- The shipped program needs the Visual C++ runtime, which a student may not have. Caught by: criterion 29.
- An AI agent writes Slint of an older version, or CSS that does not exist there. Caught by: the build, `slint-viewer --check`, and the setup in `docs/slint.md`.
- Slint is one company's product, and its licence or plans may change. Caught by: no automatic check. Finding for the user: the core has no Slint in it (criterion 9), so only `crates/app` would be lost.
- Work on new features stops until parity. Caught by: no automatic check. Finding for the user: features 14 to 17 of the scope wait for task 23, or are built in the core first.
- Out of scope, not changed: the format of notes, the PDF export, the Typst version, macOS and Linux builds (nothing here closes that door), and the features planned in specs 0022 to 0026.
