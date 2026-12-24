# Scope: WYSITyp

WYSITyp (What You See Is Typst) is a Windows app where Polish university STEM students take lecture notes on a page that renders as they type, while every note stays a plain Typst file on their own disk. It is free and public under the MIT licence, works fully offline with no account, and speaks Polish and English from the start.

**Build approach:** Skateboard (the thinnest usable whole first, then grow it piece by piece).
**Workflow:** Beta (after `/develop`, run `/check verify`, then `/test`). This is the project default level of care. `/architect` is the recommended first stop for a feature with a real decision, but you may skip it when you already know the build. Any feature can carry its own tag to do more or less.

_These are recommendations to keep your build orderly, not requirements. Skip anything that does not fit: if you already know how to build a feature, use `/develop` and skip `/architect`. You decide when a feature is `done`._

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| 1 | Stack and architecture | Foundation | in-progress |
| 2 | Coding standards and tooling | Foundation | in-progress |
| 3 | Data model | Foundation | in-progress |
| 4 | Design system and UI foundation | Foundation | in-progress |
| 5 | Workspace and note files | Release 1 | in-progress |
| 6 | Rendered page editor | Release 1 | in-progress |
| 9 | Source view and file safety | Release 1 | in-progress |
| 10 | Search, recent notes and templates | Release 1 | in-progress |
| 12 | PDF export | Release 1 | in-progress |
| 18 | App shell and start surface | Release 1 | done |
| 19 | Theme and page colour | Release 1 | done |
| 20 | Working editor chrome | Release 1 | in-progress |
| 21 | Command palette and shortcut sheet | Release 1 | in-progress |
| 23 | Tabs, loose notes and welcome page | Release 1 | in-progress |
| 24 | Settings modal and settings keys | Release 1 | done |
| 25 | Fixed style shell | Release 1 | done |
| 28 | Page view and problems panel | Release 1 | in-progress |
| 7 | Math editing | Release 2 | done |
| 13 | Smart suggestions for Typst and math | Release 2 | done |
| 11 | Spell checking in Polish and English | Release 2 | done |
| 8 | Tables, code, images and links | Release 2 | done |
| 22 | Search screen | Release 3 | done |
| 26 | Recent folders | Release 3 | done |
| 27 | Duplicate and Show in Explorer | Release 3 | done |
| 29 | Float style, pins and autohide | Release 4 | done |
| 30 | Palette modes, note icons and tags | Release 4 | in-progress |
| 14 | Visual geometry and diagrams | Release 5 | planned |
| 15 | Markdown import | Release 6 | planned |
| 16 | LaTeX import | Release 6 | planned |
| 17 | Public Windows release | Release 7 | planned |
| 31 | AI assistant panel and MCP server | Release 8 | planned |

## Foundations

### 1. Stack and architecture
Decide how the native Windows app is built, including the Rust and Tauri question you raised, how Typst is rendered and compiled inside the app, and how choices stay friendly to Mac and Linux versions later without building them now.
**Done when:** the stack is recorded in a spec, the empty scaffold builds and opens a window on Windows, and the choice of editing and rendering path is written down plainly enough for every later feature to follow.
**Spec:** [0001. Stack and architecture](../specs/0001-stack-architecture/index.md)
**Code:** `src/` and `src-tauri/`
- [x] Decide the stack (spec): `/architect stack and architecture`
- [x] Scaffold from the decision: `/develop stack and architecture`
- [x] Smoke check it runs: `/test stack and architecture`

### 2. Coding standards and tooling
Capture how code in this project is written and checked, then set up the tools that enforce it, so later work stays consistent for one person building in spare time.
**Done when:** the root `AGENTS.md` reflects the real scaffolded project, and lint, format and checks run clean.
**Code:** `AGENTS.md`, `package.json`, `.github/workflows/ci.yml`
- [x] Capture conventions and tooling choices: `/audit`
- [x] Install the tooling: `/develop tooling`
- [x] Check it runs clean: `/test tooling`

### 3. Data model · in-progress
Decide where things live on disk: the folder a student picks, notes as plain Typst files inside it, images that belong to a note, templates, app settings, and any index the app keeps to search fast, all in a shape other tools can still read.
**Done when:** a student can point the app at a folder of Typst files they already own and nothing needs converting, images and templates have one clear home, and the app can rebuild any index it keeps from the files alone.
**Spec:** [0006. Data model](../specs/0006-data-model/index.md)
**Code:** `src-tauri/src/templates.rs`, `src-tauri/src/files.rs`, `src-tauri/templates/`, `src/App.svelte`, `messages/`
- [x] Design it (spec): `/architect data model`
- [x] Build it: `/develop data model`
  - [x] Shipped templates and unsaved note names, covers AC-1, AC-2, AC-3, AC-4, AC-12
  - [x] Your templates, the editor mode, and the focus check, covers AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-13
  - [x] Pictures beside the note, and rename, covers AC-10, AC-11, AC-13
- [ ] Verify it: `/check verify data model`
- [x] Test it: `/test data model`

### 4. Design system and UI foundation
Bring Papier, the visual language in `design/claude-design`, into the app as tokens, spacing, focus, and the shared components. Font families stay as the app has them today. The export is the locked look for colour, space, and components. You may fix small gaps where the export falls short or disagrees with itself. Record each fix in the spec. Do not reopen colour or spacing for a new design.
**Done when:** light and dark tokens, spacing, and the shared components match the export. Font families stay as they are today. Focus and keyboard work, Polish labels fit, and the app respects the system setting for less motion. The spec lists every small fix.
**Spec:** [0004. Design system and UI foundation](../specs/0004-design-system-ui-foundation/index.md)
**Code:** `src/styles/`, `src/lib/ui/`
- [x] Design it (spec): `/architect design system and UI foundation`
- [x] Build it: `/develop design system and UI foundation`
  - [x] Tokens on the open window, covers AC-1, AC-2, AC-3, AC-4, AC-6
  - [x] Icons and the small controls, covers AC-5, AC-6, AC-7
  - [x] Note page and cover, covers AC-3, AC-5, AC-7
  - [x] Sidebar, toolbar, and command palette components, not mounted on the live screens, covers AC-5
- [x] Verify it: `/check verify design system and UI foundation`
- [x] Test it: `/test design system and UI foundation`

## Release 1: The thinnest usable whole

One folder of notes, a page you type on that renders in place, typeset math, the side by side view with A4 sheets, and a PDF at the end. A student could take this into a real lecture.

Features 18 to 21, 23 to 25, and 28 put the Papier look on the parts of this release the app already does. Quick math entry, suggestions, and spell checking moved to Release 2, so the editor works fully before the interface gets more polish.

### 5. Workspace and note files
Open a folder on disk, show its folders and notes as a tree, and let students create, rename, move and delete notes and folders, open notes they already have, and switch the app language between Polish and English in settings.
**Done when:** a student can open an existing folder of Typst files, organise it from inside the app, and see the same truth in any file tool afterwards, because the app only ever changed the files themselves.
**Code:** `src/App.svelte`, `src/lib/api.ts`, `src-tauri/src/files.rs`, `src-tauri/src/commands.rs`
- [x] Build it: `/develop workspace and note files`

### 6. Rendered page editor
The heart of WYSITyp: you type on a page that renders in place for text, headings, lists and quotes, typing shortcuts turn marks into structure as you go, and clicking any rendered part lets you edit its Typst source right there without the page losing your place or your cursor.
**Done when:** a student can write a full lecture note by typing on the rendered page, every edit lands correctly in the Typst file on disk, opening that file again shows the same page, and long notes stay responsive while typing.
**Spec:** [0002. Rendered page editor](../specs/0002-rendered-page-editor/index.md)
**Code:** `src/lib/spans.ts`, `src/lib/editor.ts`, `src/lib/fonts.ts`, `src/styles/editor.css`, `src-tauri/src/settings.rs`
- [x] Design it (spec): `/architect rendered page editor`
- [x] Build it: `/develop rendered page editor`
  - [x] Rendered prose page (headings, lists, quotes, body, click, arrows, selection, undo), covers AC-1, AC-2, AC-3, AC-6, AC-7
  - [x] Errors, a steady caret, and a print preview that does not take focus, covers AC-4, AC-8, AC-10, AC-11
  - [x] Math placeholders you can click through, covers AC-5, AC-6
  - [x] Structure keys and the long note check, covers AC-9, AC-8
  - [x] Editable fonts (source and rendered, shipped with the app), covers AC-12
- [x] Verify it: `/check verify rendered page editor`
- [x] Test it: `/test rendered page editor`

### 9. Source view and file safety
Let students switch between the rendered page and the split view, which shows the note's Typst source beside its preview, with both views always in step (there is no source only view, [spec 0027](../specs/0027-typeset-page-editing.md)), save work as they type, recover gracefully after a crash, and stay safe when another tool changes the same file.
**Done when:** switching views never loses a character or a cursor place, killing the app mid sentence loses nothing already typed, and a change made in another tool is surfaced to the student rather than silently overwritten.
**Code:** `src/App.svelte`, `src/lib/editor.ts`, `src/lib/noteSafety.ts`, `src/lib/api.ts`, `src-tauri/src/files.rs`, `src-tauri/src/commands.rs`
Closing the window writes typing still inside the autosave pause first. Killing the process can still lose typing from that pause (under a second). That window is accepted for now and stays visible here until a recovery copy exists.
- [x] Build it: `/develop source view and file safety`

### 10. Search, recent notes and templates
Help students find and start notes fast: search across the text of every note in the folder, a list of notes opened recently, and ready made templates for lectures, problem sets and lab notes that create a new Typst file in the folder.
**Done when:** a student can find an old proof by a word inside it during exam week, jump back to yesterday's lecture in two clicks, and start today's lecture from a template that already has the right shape.
**Spec:** [0003. Recent notes and templates](../specs/0003-recent-notes-and-templates.md) (assumed decision, spec 0003)
**Code:** `src/App.svelte`, `src/lib/api.ts`, `src-tauri/src/commands.rs`, `src-tauri/src/files.rs`, `src-tauri/src/settings.rs`, `src-tauri/src/templates.rs`
- [x] Build it: `/develop search, recent notes and templates`
  - [x] One recent list per folder (spec 0003 build plan), covers AC-1, AC-2, AC-3, AC-4, AC-8, AC-10
- [x] Verify it: `/check verify search, recent notes and templates`
- [x] Test it: `/test search, recent notes and templates`

### 12. PDF export
Turn the open note into a PDF through Typst itself, with page settings a student can choose, and when Typst reports an error, point back to the place in the note that caused it.
**Done when:** a finished note exports to a PDF that matches the rendered page, export settings are remembered per note or per student, and a Typst error tells the student where to look instead of failing in silence.
**Code:** `src/App.svelte`, `src/lib/api.ts`, `src-tauri/src/commands.rs`, `src-tauri/src/files.rs`, `src-tauri/src/typst_engine.rs`
- [x] Build it: `/develop PDF export`

### 18. App shell and start surface · done
Put the Papier shell on the app you already have: the sidebar, the folder tree, a new note, save state, language, and the start surface with templates and recent notes.
**Done when:** a student can open a folder, start from a template or a recent note, and organise notes in a shell that matches the export, in Polish and English, in light and dark. Recent notes show only what the app already remembers. Subject tags and preview paragraphs wait.
**Spec:** [0005. App shell and start surface](../specs/0005-app-shell-start-surface/index.md)
**Code:** `src/App.svelte`, `src/lib/ui/Sidebar.svelte`, `src/lib/greeting.ts`, `src/lib/api.ts`, `src-tauri/src/commands.rs`, `src-tauri/src/templates.rs`, `src-tauri/src/settings.rs`
- [x] Design it (spec): `/architect app shell and start surface`
- [x] Build it: `/develop app shell and start surface`
  - [x] Shell, start surface, and the actions you already have, covers AC-1, AC-2, AC-3, AC-4, AC-5, AC-10, AC-11, AC-12, AC-13, AC-16, AC-17, AC-18, AC-20, AC-21
  - [x] Blank notes, the place, and organising, covers AC-6, AC-7, AC-8, AC-18, AC-21
  - [x] Greeting, date, and the spoken name, covers AC-14, AC-15, AC-19
  - [x] Folder counts, covers AC-9
- [x] Verify it: `/check verify app shell and start surface` (skipped)
- [x] Test it: `/test app shell and start surface` (skipped)

### 19. Theme and page colour · done
Let the student set the interface theme and the note page colour apart from each other, as the export draws. The page uses the page colour tokens only. A PDF export stays a white page. Font choices stay with the rendered page editor.
**Done when:** a student can choose light, dark, or follow Windows, and a page colour of white, beige, graphite, or OLED black, without one forcing the other. Typing is not animated. Export to PDF is still a white page.
**Spec:** [0004. Design system and UI foundation](../specs/0004-design-system-ui-foundation/index.md)
**Code:** `src/lib/appearance.ts`, `src/lib/ui/SettingsModal.svelte`, `src/App.svelte`, `src/main.ts`, `src-tauri/src/settings.rs`, `src-tauri/src/commands.rs`
- [x] Design it (spec): `/architect theme and page colour`
- [x] Build it: `/develop theme and page colour`
  - [x] Settings keys, the two commands, and applying them when the app opens, covers AC-8, AC-9, AC-11
  - [x] Appearance dialog and the two controls, covers AC-10
  - [x] A refused write, the status line, and a PDF that stays white, covers AC-11, AC-12
- [x] Verify it: `/check verify theme and page colour`
- [x] Test it: `/test theme and page colour`

### 20. Working editor chrome · in-progress
Dress the views the app already has: the rendered page, the source, and the side by side view, plus Typst warnings and the save conflict path. Leave out toolbar controls for work the app cannot do yet.
**Done when:** a student can switch those views, read a warning, and resolve a save conflict in the new chrome, in both languages and both themes, and no control promises an action that does not exist yet.
**Spec:** [0009. Toolbar, palette, and motion](../specs/0009-toolbar-palette-motion/index.md)
**Code:** `src/lib/shell/EditorToolbar.svelte`, `src/lib/toolbarActions.ts`, `src/lib/editor.ts`, `src/styles/base.css`
- [x] Design it (spec): `/architect working editor chrome`
- [x] Build it: `/develop working editor chrome`

### 21. Command palette and shortcut sheet · in-progress
Reach the actions the app already has from the keyboard, through a command palette and a shortcut sheet. The export names two different palette shortcuts. The spec picks one, and both surfaces list only real actions.
**Done when:** a student can open the palette, run an existing action, and open a sheet that shows the same shortcuts, in Polish and English.
**Spec:** [0009. Toolbar, palette, and motion](../specs/0009-toolbar-palette-motion/index.md)
**Code:** `src/lib/actions.ts`, `src/lib/ui/CommandPalette.svelte`, `src/lib/shell/ShortcutSheet.svelte`
- [x] Design it (spec): `/architect command palette and shortcut sheet`
- [x] Build it: `/develop command palette and shortcut sheet`

### 23. Tabs, loose notes and welcome page · in-progress
Several notes stay open in a tab strip. A note can be a draft or a file the student picked outside the open folder. The welcome page is the three start actions and the last few notes.
**Done when:** a student can open several notes, switch without losing the caret or undo, start a draft with no folder, save that draft with Save As, and see the same tabs after a restart. The welcome page shows when no tab is open.
**Spec:** [0007. Tabs, loose notes and welcome page](../specs/0007-tabs-loose-notes-welcome/index.md)
**Code:** `src/App.svelte`, `src/lib/state/session.svelte.ts`, `src/lib/shell/`, `src/lib/tabs.ts`, `src/lib/editorTabs.ts`, `src/lib/noteSafety.ts`, `src-tauri/src/access.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/settings.rs`
- [x] Build it: `/develop tabs, loose notes and welcome page`

### 24. Settings modal and settings keys · done
Replace the small appearance dialog with the large settings modal from the approved design (`design/prototype/HANDOFF.md`, sections 10 and 12): sections on the left, the section in the middle, a live preview on the right. Every new key lives in the one settings file Rust owns. Accent colour, UI size, a page colour that follows the theme, and editing shortcuts are part of it. The AI assistant section is not.
**Done when:** a student can open settings with `Ctrl+,`, change language, theme, accent, UI size, page colour, fonts, and shortcuts, see the preview change at once, and find every choice still there after a restart, in Polish and English, in light and dark. A missing or broken value in the settings file reads as its default and stays on disk untouched, and no control promises a behaviour the app does not have yet.
**Spec:** [0010. Settings modal and settings keys](../specs/0010-settings-modal-settings-keys/index.md)
**Code:** `src/lib/ui/SettingsModal.svelte`, `src/lib/ui/Settings*.svelte`, `src/lib/shortcuts.ts`, `src/lib/editorSettings.ts`, `src/lib/draftsFolder.ts`, `src/lib/packages.ts`, `src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs`, `src-tauri/src/packages.rs`, `src-tauri/src/drafts.rs`, `src-tauri/src/commands.rs`
- [x] Design it (spec): `/architect settings modal and settings keys`
- [x] Build it: `/develop settings modal and settings keys`
  - [x] Settings keys, validation, and setters in Rust (AC-6 to AC-9, AC-26, AC-39)
  - [x] The modal with Ogólne, Wygląd, Edytor źródła, and Strona, plus the live preview (AC-1 to AC-5, AC-10 to AC-22, AC-40)
  - [x] The shortcut editor and live key bindings (AC-23 to AC-27)
  - [x] PDF defaults, Typst packages, and the files section (AC-28 to AC-36)
  - [x] Privacy and about, and the final copy check (AC-3, AC-37, AC-38, AC-40)
- [x] Verify it: `/check verify settings modal and settings keys`
- [x] Test it: `/test settings modal and settings keys`

### 25. Fixed style shell · done
Restyle the shell you already have to the fixed style of the approved design (`design/prototype/HANDOFF.md`, sections 5 to 8 and step 2 of section 18): the sidebar, the top panel with tabs and the toolbar, the status bar, toasts, dialog chrome, and the start page. The toolbar gains its overflow menu, the compact and full layouts, and the plain wrap and insert actions that need no dialog. Settings gains the controls for `toolbar`, `status_bar`, and `preview_tabs`. The page view, the float style, palette modes, tags, and insert dialogs come in later slices.
**Done when:** a student sees the sidebar, tabs, toolbar, status bar, toasts, dialogs, and start page drawn as the prototype draws them, in Polish and English, in light and dark, and at a narrow window. The toolbar folds into its more menu instead of wrapping, and the three new settings change the shell at once and stay after a restart. No control promises an action the app does not have.
**Spec:** [0011. Fixed style shell](../specs/0011-fixed-style-shell/index.md)
**Code:** `src/lib/toasts.ts`, `src/lib/layers.ts`, `src/lib/ui/Toasts.svelte`, `src/lib/ui/Dialog.svelte`, `src/lib/ui/ConfirmDialog.svelte`, `src/lib/ui/Popover.svelte`, `src/lib/ui/Menu.svelte`, `src/lib/ui/Sidebar.svelte`, `src/lib/shell/TabStrip.svelte`, `src/lib/shell/TopBar.svelte`, `src/lib/shell/NoteStage.svelte`, `src/lib/shell/EditorToolbar.svelte`, `src/lib/shell/StatusBar.svelte`, `src/lib/statusbar.ts`, `src/lib/shell/StartPage.svelte`, `src/lib/shell/Welcome.svelte`, `src/lib/startPage.ts`, `src/lib/toolbarLayout.ts`, `src/lib/toolbarActions.ts`, `src/lib/editor.ts`, `src/lib/actions.ts`, `src/lib/ui/SettingsModal.svelte`, `src/lib/tabs.ts`, `src/lib/sidebarModel.ts`, `src/lib/state/session.svelte.ts`, `src/lib/api.ts`, `src-tauri/src/access.rs`, `src-tauri/src/commands.rs`, `src/App.svelte`, `src/styles/shell.css`
- [x] Design it (spec): `/architect fixed style shell`
- [x] Build it: `/develop fixed style shell`
  - [x] Toasts, then dialog, menu, and popover chrome (spec milestones 1 and 2: AC-31 to AC-33, part of AC-41)
  - [x] Frame and sidebar look, then tree editing with `list_drafts` and `close_workspace` (milestones 3 and 4: AC-1 to AC-4, AC-6 to AC-13, AC-40)
  - [x] Tabs, top bar, banners, and preview tabs (milestone 5: AC-14 to AC-21)
  - [x] Toolbar with overflow, compact and full, the new actions and chords (milestone 6: AC-22 to AC-28, AC-42)
  - [x] Status bar with the `status_bar` switch (milestone 7: AC-29, AC-30, the status bar part of AC-37)
  - [x] Start page and welcome page (milestone 8: AC-5, AC-34 to AC-36, AC-38, AC-39, AC-41)
- [x] Verify it: `/check verify fixed style shell`
- [x] Test it: `/test fixed style shell`

### 28. Page view and problems panel · in-progress
Extend features 6 and 9 with the page view and problems dock from slice 3 of the approved design (`design/prototype/HANDOFF.md`, sections 6 and 18): a draggable split divider, A4 sheets with fit width, fit page, and zoom, the vertical right rail view bar with a slanted page counter, a floating selection toolbar in page view, a collapsible problems panel (`Ctrl+J`) with clickable status bar counts, and a floating error box over the page. CodeMirror stays the single live document. The note views are Split and Page; the source only view is removed ([spec 0027](../specs/0027-typeset-page-editing.md)). Pins, autohide, float style, palette modes, deco, tags, search and replace, insert dialogs, and AI buttons wait for later slices so no dead control appears.
**Done when:** a student can resize the split pane, zoom or fit A4 sheets from the right rail, format a page selection or jump to source, read errors and warnings in the problems panel or error box, and jump straight to the right line and column, in Polish and English, in light and dark, and at a narrow window.
**Spec:** [0012. Page view and problems panel](../specs/0012-page-view/index.md)
**Code:** `src/lib/pageView.ts`, `src/lib/shell/PageViewBar.svelte`, `src/lib/shell/SelectionToolbar.svelte`, `src/lib/shell/ProblemsPanel.svelte`, `src/lib/shell/ErrorBox.svelte`, `src/lib/shell/NoteStage.svelte`, `src/lib/shell/StatusBar.svelte`, `src/lib/editor.ts`, `src/lib/spans.ts`, `src/lib/actions.ts`, `src/lib/actionLabels.ts`, `src/lib/state/session.svelte.ts`, `src/lib/ui/icons.ts`, `src/lib/ui/Icon.svelte`, `src/styles/tokens.css`, `src/styles/editor.css`, `src/styles/shell.css`, `src/styles/settings.css`, `src/app.css`, `messages/pl.json`, `messages/en.json`
- [x] Design it (spec): `/architect page view and problems panel`
- [x] Build it: `/develop page view and problems panel`
  - [x] Page view model, tokens, icons, and split divider (milestone 1: AC-1 to AC-4, part of AC-26)
  - [x] A4 sheets and vertical right rail view bar (milestone 2: AC-5 to AC-14, part of AC-26)
  - [x] Floating selection toolbar in page view (milestone 3: AC-15 to AC-18, part of AC-26)
  - [x] Problems panel (`Ctrl+J`) and interactive status bar (milestone 4: AC-19 to AC-24, part of AC-26)
  - [x] Floating error box and final polish (milestone 5: AC-25, AC-26)
- [ ] Verify it: `/check verify page view and problems panel`
- [x] Test it: `/test page view and problems panel`

## Release 2: A working editor

A working editor on the interface you already have: quick math symbol entry, smart suggestions as you type, spell checking in Polish and English, and tables, links and images you can insert without writing source. Suggestions come after math because they build on its symbol list.

### 7. Math editing · done
Full math support that feels quick in a lecture: insert math inline or as its own block, type it with helpful symbol entry, see it render as you go, and click rendered math to change its source.
**Done when:** a student can write equations, fractions, sums, integrals and aligned working at typing speed, spot a broken formula from a clear error rather than a blank space, and fix it in place.
**Spec:** [0008. Typeset math and paste](../specs/0008-typeset-math-and-paste/index.md) · [0013. Math symbol entry](../specs/0013-math-symbol-entry/index.md)
**Code:** `src/lib/math.ts`, `src/lib/editor.ts`, `src/lib/insert.ts`, `src-tauri/src/math_render.rs`, `src-tauri/src/typst_engine.rs`, `src/lib/symbols.ts`, `src/lib/symbolCatalog.json`, `src-tauri/src/symbols.rs`, `src/lib/shell/SymbolDialog.svelte`, `src/lib/state/session.svelte.ts`, `src/lib/shell/EditorToolbar.svelte`, `src/lib/actions.ts`, `src/styles/shell.css`, `src-tauri/src/settings.rs`, `src-tauri/src/commands.rs`, `src/lib/api.ts`, `src/lib/spans.ts`, `src/lib/markupEscapes.json`, `src/lib/markupEscapeCases.json`
- [x] Design it (spec): typeset-math decisions are in spec 0008. Symbol entry decisions are in spec 0013.
- [x] Build it: `/develop math editing`
  - [x] Typeset math on the page, a live preview, and `$` pairing
  - [x] Symbol data and insertion: the Typst symbol list, the catalog, search, and name or glyph insertion (spec 0013 milestone 1, AC-5, AC-8 to AC-12)
  - [x] Symbol picker: the dialog, toolbar button, palette command, and shortcut (spec 0013 milestone 2, AC-1 to AC-7, AC-14)
  - [x] Recent symbols kept across restarts, and the native verification pass (spec 0013 milestone 3, AC-13, AC-15)
- [x] Verify it: `/check verify math editing`
- [x] Test it: `/test math editing`

### 13. Smart suggestions for Typst and math · done
As a student types, offer Typst functions, math symbols, ready made pieces of content, and pointers to headings, labels and figures in their own notes, ranked so the likely thing comes first and the list never gets in the way of fast typing.
**Done when:** a student can complete a command or symbol without leaving the keyboard, insert a reference to an earlier figure from the same folder of notes, and dismiss suggestions instantly when they just want to write.
**Spec:** [0014. Smart suggestions for Typst and math](../specs/0014-smart-suggestions/index.md)
**Code:** `src-tauri/src/completions.rs`, `src-tauri/src/refs.rs`, `src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs`, `src/lib/suggestSnippets.json`, `src/lib/suggestSnippets.ts`, `src/lib/suggest.ts`, `src/lib/insert.ts`, `src/lib/shortcuts.ts`, `src/lib/actions.ts`, `src/lib/actionLabels.ts`, `src/lib/editorPrefs.ts`, `src/lib/settingsLabels.ts`, `src/lib/layers.ts`, `src/lib/ui/SettingsModal.svelte`, `src/lib/shell/NoteStage.svelte`, `src/lib/editor.ts`, `src/lib/state/session.svelte.ts`, `src/lib/api.ts`, `src/styles/editor.css`, `messages/pl.json`, `messages/en.json`
- [x] Design it (spec): `/architect smart suggestions for Typst and math`
- [x] Build it: `/develop smart suggestions for Typst and math`
  - [x] Engine completions, curated snippets, and `#` / math popup (milestone 1: AC-1 to AC-7, part of AC-16 and AC-17)
  - [x] `@` reference indexer and atomic local auto labelling (milestone 2: AC-8 to AC-11)
  - [x] Settings switch, `"Space"` shortcut support, and `trigger-suggest` action (milestone 3: AC-12 to AC-15)
  - [x] Cross view polish, overlay safety, and native verification (milestone 4: AC-16 to AC-18)
- [x] Verify it: `/check verify smart suggestions for Typst and math`
- [x] Test it: `/test smart suggestions for Typst and math`

### 11. Spell checking in Polish and English · done
Check spelling as students type, in Polish and in English, underline mistakes on the rendered page, offer corrections, respect math and Typst commands, and let students teach the checker words from their own subjects.
**Done when:** a Polish paragraph and an English paragraph in one note are each checked in their own language, symbols and commands are never flagged, and a word a student adds stays accepted across notes.
**Spec:** [0015. Spell checking in Polish and English](../specs/0015-spell-checking/index.md)
**Code:** `src-tauri/dictionaries/`, `src-tauri/src/dictionary.rs`, `src-tauri/src/spellcheck.rs`, `src-tauri/src/error.rs`, `src-tauri/src/settings.rs`, `src-tauri/src/settings/keys.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src/App.svelte`, `src/lib/api.ts`, `src/lib/spell.ts`, `src/lib/shortcuts.ts`, `src/lib/actions.ts`, `src/lib/actionLabels.ts`, `src/lib/editorPrefs.ts`, `src/lib/editor.ts`, `src/lib/state/session.svelte.ts`, `src/lib/ui/Menu.svelte`, `src/lib/shell/NoteStage.svelte`, `src/lib/ui/SettingsDictionary.svelte`, `src/lib/ui/SettingsModal.svelte`, `src/lib/settingsLabels.ts`, `src/styles/tokens.css`, `src/styles/base.css`, `src/styles/editor.css`, `src/styles/shell.css`, `src/styles/settings.css`, `messages/pl.json`, `messages/en.json`, `THIRD-PARTY-NOTICES.md`
- [x] Design it (spec): `/architect spell checking in Polish and English`
- [x] Build it: `/develop spell checking in Polish and English`
  - [x] Rust Hunspell engine, bundled dictionaries, CST prose extractor, and personal dictionary (milestone 1: AC-1 to AC-6)
  - [x] Editor underlines, live debounced checking, active word protection, and `spellcheck` toggle (milestone 2: AC-8, AC-9, AC-12, part of AC-16)
  - [x] Corrections menu (right click and `Alt+Enter`), `"Enter"` shortcut support, and session ignore (milestone 3: AC-7, AC-10, AC-11, AC-14, AC-15, part of AC-16)
  - [x] Personal dictionary UI in Settings, complete PL/EN copy, and cross view verification (milestone 4: AC-13, AC-16, full AC-1 to AC-16)
- [x] Verify it: `/check verify spell checking in Polish and English`
- [x] Test it: `/test spell checking in Polish and English`

### 8. Tables, code, images and links · done
Grow the page beyond prose and math with tables you can edit on the page, code blocks with clear structure, images you paste or drop into a note, and links that open where they promise.
**Done when:** a student can paste a slide screenshot into a note and find the image file beside the note on disk, build a small table without touching source, and include a readable code block in the same note.
**Spec:** [0008. Typeset math and paste](../specs/0008-typeset-math-and-paste/index.md) · [0016. Tables, links, and images](../specs/0016-tables-links-and-images/index.md)
**Code:** `src/lib/paste.ts`, `src/lib/spans.ts`, `src/lib/editor.ts`, `src/lib/insert.ts`, `src/lib/links.ts`, `src/lib/images.ts`, `src/lib/tables.ts`, `src/lib/toolbarActions.ts`, `src/lib/shell/LinkDialog.svelte`, `src/lib/shell/ImageDialog.svelte`, `src/lib/shell/TableDialog.svelte`, `src/lib/shell/EditorToolbar.svelte`, `src/lib/state/session.svelte.ts`, `src/lib/api.ts`, `src/App.svelte`, `src/styles/editor.css`, `src/styles/shell.css`, `src/app.css`, `src-tauri/src/media.rs`, `src-tauri/src/files.rs`, `src-tauri/src/lib.rs`, `messages/pl.json`, `messages/en.json`
- [x] Build it: `/develop tables, code, images and links`
  - [x] Paste and drop a picture beside the note, and show it on the page
  - [x] Code blocks and inline code on the rendered page
  - [x] Links on the page, opened with Ctrl+click
  - [x] Insert helpers for a later toolbar
  - [x] Link dialog (insert and edit mode) and `#link("url")` support (spec 0016 milestone 1: AC-1 to AC-4, part of AC-17 to AC-20)
  - [x] Image dialog, Rust image listing and picking, and `#figure` rendering (spec 0016 milestone 2: AC-5 to AC-9, part of AC-17 to AC-20)
  - [x] Table insert dialog replacing the 6 by 6 popover (spec 0016 milestone 3: AC-10 to AC-12, part of AC-13 and AC-17 to AC-20)
  - [x] Interactive on page `#table(...)` grid editor and cross view polish (spec 0016 milestone 4: AC-13 to AC-20)
- [x] Verify it: `/check verify tables, code, images and links`
- [x] Test it: `/test tables, code, images and links`

## Release 3: Files and search

Find and reach notes faster: a search screen, recent folders, and two more row actions in the sidebar.

### 22. Search screen · done
Restyle search to match the export. Search still finds text inside notes, with the path, line, and snippet it already returns. Replace, and a separate search of folder names or file names, wait.
**Done when:** a student can search note text and open a hit from a screen that matches the export, in both languages and both themes, and replace is not offered.
**Spec:** [0017. Search screen](../specs/0017-search-screen/index.md)
**Code:** `src/lib/search.ts`, `src/lib/ui/Sidebar.svelte`, `src/lib/ui/types.ts`, `src/lib/state/session.svelte.ts`, `src/App.svelte`, `src/styles/shell.css`, `messages/pl.json`, `messages/en.json`
- [x] Design it (spec): `/architect search screen`
- [x] Build it: `/develop search screen`
  - [x] Pure search model: grouping, snippet highlighting, line-offset lookup, and summary plurals (AC-4, AC-6 to AC-9)
  - [x] Session state, line jump, `focusSearch` prefill, and PL/EN copy (AC-2, AC-4, AC-8 to AC-10, AC-12)
  - [x] Restyled sidebar search UI, collapsible note groups, keyboard stepping, and CSS (AC-1, AC-3, AC-5 to AC-7, AC-11)
- [x] Verify it: `/check verify search screen`
- [x] Test it: `/test search screen`

### 26. Recent folders · done
Remember recently opened note folders in Rust settings and offer them on the welcome page and at the top of the sidebar folder menu, opening a chosen folder by index so the page never sends a root path.
**Done when:** a student can switch between recent folders from the welcome page or the folder menu without leaving the app's path invariant, and missing folders drop cleanly with a clear message.
**Spec:** [0018. Recent folders](../specs/0018-recent-folders/index.md)
**Code:** `src-tauri/src/settings.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src/bindings.ts`, `src/lib/api.ts`, `src/lib/state/session.svelte.ts`, `src/lib/shell/Welcome.svelte`, `messages/pl.json`, `messages/en.json`
- [x] Design it (spec): `/architect recent folders`
- [x] Build it: `/develop recent folders`
  - [x] Rust `recent_folders` storage, `list_recent_folders`, and `open_recent_folder(index)` with missing-folder drop (AC-1 to AC-5)
  - [x] Session state, welcome page rows, sidebar folder menu entries, missing-folder toast, and PL/EN copy (AC-6 to AC-10)
- [x] Verify it: `/check verify recent folders`
- [x] Test it: `/test recent folders`

### 27. Duplicate and Show in Explorer · done
Add Duplikuj (Duplicate) and Pokaż w Eksploratorze (Show in Explorer) to the sidebar row menu, backed by Rust commands checked through `access.rs` so the page never chooses disk paths.
**Done when:** a student can duplicate a note beside the original with a safe numbered name or highlight a note or folder in Windows Explorer from its row menu.
**Spec:** [0019. Duplicate and Show in Explorer](../specs/0019-duplicate-and-explorer/index.md)
**Code:** `src-tauri/src/access.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src/bindings.ts`, `src/lib/api.ts`, `src/lib/state/session.svelte.ts`, `messages/pl.json`, `messages/en.json`
- [x] Design it (spec): `/architect duplicate and show in explorer`
- [x] Build it: `/develop duplicate and show in explorer`
  - [x] Rust `AccessGate::resolve_entry`, `duplicate_note`, and `reveal_in_explorer` commands with security and CRLF tests (AC-1 to AC-5)
  - [x] Sidebar row menus, folder root menu, session actions, PL/EN copy, and tests (AC-6 to AC-9)
- [x] Verify it: `/check verify duplicate and show in explorer`
- [x] Test it: `/test duplicate and show in explorer`

## Release 4: Interface polish

The rest of the approved look, once the editor and the file features work: the float style with pins and autohide, then the palette modes, note icons and tags.

### 29. Float style, pins and autohide · done
Add the second look from the approved design (`design/prototype/HANDOFF.md`, section 5): the float style with acrylic panels over a Mica backdrop, and a pin on each of the four panels around the note, so an unpinned panel hides at its edge and slides in when you need it. Settings already stores `ui_style` and the four autohide keys, and this feature gives them their controls.
**Done when:** a student can switch between the fixed and float styles in settings or the palette, pin or unpin the sidebar, the top panel, the view bar, and the status bar, and an unpinned panel slides in from its edge without covering a pinned one, in light and dark, and at a narrow window.
**Spec:** [0020. Float style, pins and autohide](../specs/0020-float-style-pins-autohide/index.md)
- [x] Design it (spec): `/architect float style, pins and autohide`
- [x] Build it: `/develop float style, pins and autohide`
  - [x] DOM attributes, startup application, `toggle-ui-style` palette action, and pure edge-reveal geometry (AC-1, AC-3, AC-6)
  - [x] Settings › Appearance UI style cards and four autohide switches + PL/EN copy (AC-2, AC-8)
  - [x] Float acrylic CSS, dark/system/reduced-motion/narrow rules, four panel pins, and live edge-reveal wiring (AC-4 to AC-7)
- [x] Verify it: `/check verify float style, pins and autohide`
- [x] Test it: `/test float style, pins and autohide`

### 30. Palette modes, note icons and tags · done
Grow the command palette with the `> ? @ # :` modes from the design, let students give a note or folder an icon and one of nine colours, and tag notes by subject with a tag bar in the top panel (`design/prototype/HANDOFF.md`, sections 9 and 13). Where icons and tags are stored is a decision for the spec. An icon or a colour never goes into the note.
**Done when:** a student can jump to a note, a heading, or a line from the palette, mark a subject folder with a colour and an icon seen in the tree and the tabs, and find notes by a tag.
**Spec:** [0021. Palette modes, note icons and tags](../specs/0021-palette-modes-icons-tags/index.md)
**Code:** `src-tauri/src/metadata.rs`, `src-tauri/src/access.rs`, `src-tauri/src/files.rs`, `src-tauri/src/commands.rs`, `src/lib/metadata.ts`, `src/lib/palette.ts`, `src/lib/ui/CommandPalette.svelte`, `src/lib/shell/DecoPopover.svelte`, `src/lib/shell/TagDialog.svelte`, `src/lib/shell/TopBar.svelte`, `src/lib/shell/StartPage.svelte`, `src/lib/state/session.svelte.ts`
- [x] Design it (spec): `/architect palette modes, note icons and tags`
- [x] Build it: `/develop palette modes, note icons and tags`
  - [x] Rust `metadata.json` store, `AccessGate` projection, lifecycle hooks, `create_titled_note`, and `search_notes_palette` (AC-1 to AC-5, AC-7, AC-9)
  - [x] Icons, `--ic-*` tokens, session metadata store, draft/loose row menus, and Deco picker across sidebar, tabs, and start page (AC-3, AC-4, AC-13, AC-17)
  - [x] Tags dialog with global count delete confirmation, top bar tag chips, and Start page tag filter (AC-14 to AC-17)
  - [x] Five mode universal command palette (`> ? @ # :`) with debounced search, headings, line jump, two step tag browse, and quick create (AC-6 to AC-12, AC-17)
- [x] Verify it: `/check verify palette modes, note icons and tags`
- [x] Test it: `/test palette modes, note icons and tags`

## Release 5: Figures

### 14. Visual geometry and diagrams · needs a decision
Build diagrams on the page with shapes, lines, angles, labels, grids and function plots, while the app writes the Typst drawing code for the figure, so the result stays editable as plain Typst forever.
**Done when:** a student can draw a labelled triangle or a plotted function without writing drawing code by hand, reopen the note and adjust the figure on the page, and read the figure as ordinary Typst in source view.
- [ ] Design it (spec): `/architect visual geometry and diagrams`

## Release 6: Bringing work in

### 15. Markdown import · needs a decision
Bring Markdown notes into a folder as Typst files, keeping headings, lists, links, images and math as faithful as the design finds honestly possible, and telling the student plainly about anything that could not come across.
**Done when:** a student can point the app at Markdown notes and keep studying from the Typst results, with a short list of anything that changed meaning or was left behind.
- [ ] Design it (spec): `/architect Markdown import`

### 16. LaTeX import · needs a decision
Bring LaTeX notes into a folder as Typst files, with the same promise as Markdown import and extra care for math, where LaTeX and Typst differ most.
**Done when:** a student can bring a LaTeX problem set across and trust its equations, with a short list of anything that changed meaning or was left behind.
- [ ] Design it (spec): `/architect LaTeX import`

## Release 7: Into students hands

### 17. Public Windows release · needs a decision
Package WYSITyp so other students can install it on Windows with no fuss, learn it from help written in Polish and English, and update it safely, while the app keeps its promises of no account, no tracking and notes that stay plain files.
**Done when:** a student who has never seen the project can install it from a public release under the MIT licence, take a first lecture note from the help alone, and update later without risking a single note.
- [ ] Design it (spec): `/architect public Windows release`

## Release 8: An assistant beside the note

### 31. AI assistant panel and MCP server · planned
An opt in AI assistant that helps you fix, polish, complete, reorganise, and explain the open note, with every change shown as a diff you apply or reject. First a chat panel in the app (the approved design, `design/prototype/HANDOFF.md`, section 11) on any OpenAI compatible server (free Gemini, OpenRouter, local Ollama), then Claude with an API key, then a ChatGPT plan once its sign in rules are confirmed. Then a local MCP server so Claude Desktop can work on the open note on a Claude plan. Off by default; keys live only in the Windows Credential Manager.
**Done when:** a student can turn the assistant on with a free key or a local model, ask about the open note, apply or reject each proposed change as a diff (undo with `Ctrl+Z`), and, with the MCP switch on, have Claude Desktop propose edits that land in the same panel, while nothing leaves the computer with the assistant off.
**Spec:** [0022. AI assistant panel and MCP server](../specs/0022-ai-assistant/index.md)
- [x] Design it (spec): `/architect AI assistant panel and MCP server`
- [ ] Build it: `/develop AI assistant panel and MCP server`
  - [ ] Settings keys, Credential Manager secrets, the network gate, and the OpenAI compatible adapter, plus the `AGENTS.md` and spec 0001 update (AC-1 to AC-4, AC-32)
  - [ ] Panel and conversation: setup state, quick actions, streaming, safe Markdown, code cards, chips, session chats, `Ctrl+L`, Settings › Asystent AI (AC-5 to AC-13, AC-31, AC-33)
  - [ ] Edit tools and diff cards with the isolated compile check, binding, apply all, direct mode, **Zapytaj** and **Napraw** (AC-14 to AC-21)
  - [ ] Other notes on request with consent cards (AC-22)
  - [ ] Anthropic provider (AC-23)
  - [ ] Sign in with ChatGPT, only after its contract is confirmed (AC-24)
  - [ ] MCP server: named pipe, `wysityp-mcp` sidecar, pairing, proposals with status, `.mcpb` bundle (AC-25 to AC-30)
- [ ] Verify it: `/check verify AI assistant panel and MCP server`
- [ ] Test it: `/test AI assistant panel and MCP server`

## Deferred

Kept on purpose, so the plan stays honest about what waits.

- **Mac and Linux versions**: Windows comes first, and foundation choices stay friendly to them.
- **Cloud sync and accounts**: students sync their folder with tools they already trust.
- **Live work together on one note**: group study help that waits until the offline core is loved.
- **AI writing whole notes for you**: the assistant in feature 31 edits, explains, and fills gaps in your note; drafting notes from nothing stays a later question.
- **Living geometry in the style of GeoGebra**: Release 3 draws figures; dragging points with live constraints is a bigger promise for later.
- **Free drawing with a pen**: quick ink waits behind precise diagrams.
- **Help with sentences beyond spelling**: grammar and style help in Polish and English waits behind spell checking.
- **Files of any kind stored inside a note**: images belong in Release 1; general attachments wait.
- **Toolbar controls that need a dialog**: the toolbar layout, its overflow menu, compact and full, and the plain wrap and insert actions moved to feature 25. The symbol picker, shapes, references, theorem blocks, and the table, image, and link dialogs still wait, so the toolbar never offers a dead control.
- **Preview paragraphs** on the start screen. Subject tags moved to feature 30.
- **Search replace, and search by folder name or file name**, drawn on the search screen.
- **Symbol picker, table grid, and shapes**: they wait with math editing, tables, and visual geometry.
- **Backups in settings**: packages, shortcut editing, privacy, and about moved to feature 24. Backups are not in the approved design and still wait.
- **Delete to the Recycle Bin** (from spec 0010): delete is permanent today. The settings switch to skip the delete question waits until a deleted note can come back.
- **Settings with no behaviour yet** (from spec 0010): `spellcheck`, `ui_style`, and the autohide keys are stored and checked, but get no control until their feature ships. `toolbar`, `status_bar`, and `preview_tabs` get their controls in feature 25. The AI assistant section arrives with feature 31.

## Legend

- **Next step** is always the first unticked box in a feature. Boxes you choose to skip should be marked as skipped rather than deleted, so the plan stays honest.
- **needs a decision** means you run `/architect` first for that feature. Once its spec exists, the tag drops and the feature gains its build, verify and test boxes from the spec.
- **Status** moves from `planned` to `in-progress` to `done` as you work. You decide when a feature is `done`; at the Beta workflow default, after `/test` is the suggested moment.
- **Phase** shows the release a feature belongs to. Every release leaves you with a whole app a student could use, just a more useful one each time.
- A **spec pointer** line appears under a feature once `/architect` has written its spec, and a **code pointer** once `/develop` has built it. Neither is guessed in advance.
