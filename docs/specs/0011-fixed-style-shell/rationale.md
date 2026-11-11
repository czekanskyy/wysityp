# 0011. Fixed style shell: rationale

## Context

The owner approved a clickable prototype in `design/prototype/`. `HANDOFF.md` is its source of truth and lists the build order in section 18. Slice 1 (spec 0010, the settings modal and its keys) is built. Slice 2 is the shell in the fixed style: the frame, sidebar, tabs, top bar, toolbar, status bar, toasts, dialog chrome, the start page, and the welcome page.

The app already has every one of these parts, built over specs 0004, 0005, 0007, and 0009, but in an earlier look: a collapsible rail, a footer with a language select and a save phrase, a follow strip with a status line, an accent bar on the active tab, a toolbar that ends with the export button, and a welcome page that shows whenever no tab is open. Spec 0010 already stored three keys this slice needs (`toolbar`, `status_bar`, `preview_tabs`) without a control.

The prototype is plain JavaScript with one global state object and markup built from strings (`innerHTML`). The app is Svelte 5 with runes, a session object, and typed Tauri commands. The page never touches disk, and Rust checks every path.

## Options considered

### A. Restyle the existing components in place (chosen)

Change each shell component's markup and styles to match the prototype, add the few shared pieces the prototype has and the app lacks (toast host, dialog head and foot, confirm dialog, menu look), and wire the stored keys.

- Keeps every rule the app already enforces: the access gate, the save flush on close, conflict handling, line endings, undo per tab.
- Tests that already cover behaviour stay; only tests that look at old markup change.
- Each milestone leaves the app usable (Skateboard).
- Cost: the old specs' lines about the footer, the rail, and the status line become outdated and need pointers.

### B. Build a parallel component set and switch over at the end

Write new `shell2` components next to the old ones and swap when complete.

- Lets the old shell keep running untouched while the new one grows.
- Doubles the code during the slice, splits fixes between two copies, and the switch is one large risky commit. It breaks the one logical change per commit rule and the Skateboard approach.
- Rejected.

### C. Port the prototype JavaScript

Lift the prototype's render functions and state into the page.

- Fastest way to an exact look.
- Brings global state and `innerHTML` markup, which the app does not allow, skips the Rust gate (the prototype keeps files in memory), and ignores the session rules. Every behaviour would need rewriting anyway.
- Rejected. The look is copied (measurements, colours, copy), the code is not.

## Rationale

Option A is the only one that keeps the invariants and builds in small usable steps. The prototype's value is its look and its copy, which the measurements and copy tables carry over exactly. Its behaviour is mostly already in the app, in a safer form.

Where the prototype needs data the app does not have, the spec picks the smallest honest version: drafts get a list command that returns names only; close folder gets a command that only narrows the gate (the app could open a folder but never close one); recent folders wait for the owner (D1), because opening one by path would have the page send a root. Where the prototype differs from an older spec in a visible way the owner may care about (the greeting, the language select), the prototype wins by default and the choice is listed for the owner.

Toasts replace the status line because every later slice (problems, search, insert dialogs) reports through them in the prototype. The settings modal keeps its inline messages, which spec 0010 chose on purpose.

The toolbar overflow needs measuring. A pure CSS wrap was the earlier behaviour and is what HANDOFF asks to remove; measuring by section priority keeps the bar one row high at every width.

## Inventory

What the prototype shell has, and where each item lands.

| Prototype item | Here | Later |
|---|---|---|
| Brand, start page and new note buttons | AC-5 | |
| Sidebar pin | | slice 4 |
| Search box, hits in body | AC-12 | grouped hits and replace, slice 5 |
| Folder root section with hover actions and menu | AC-6 | recent folders at its head (D1) |
| Luźne pliki, Szkice | AC-8 | |
| Tree rows, guides, dots, badges | AC-7 | item icons and colours, slice 5 |
| Inline rename, new folder | AC-13 | |
| Duplikuj, Pokaż w Eksploratorze | | D4 |
| Zmień ikonę i kolor | | slice 5 |
| Foot: settings, theme cycle | AC-11 | |
| Resize handle, edge button, 760 px overlay | AC-2 to AC-4 | |
| Tabs, dots, preview, **+**, menus, reopen | AC-14 to AC-19 | tab peek, slice 3 |
| Breadcrumb, Luźny plik, PDF | AC-20 | tags, slice 5; AI button never |
| Banners | AC-21 | |
| Toolbar grid, sections, overflow, compact and full | AC-22 to AC-24 | |
| Wrap and insert actions without a dialog | AC-25 to AC-27 | |
| Symbol, shapes, blocks, link, image, table dialogs | disabled or unchanged (AC-28) | slice 6 |
| Reference menu | | feature 13 |
| Status bar items | AC-29, AC-30 | go to line slice 5, problems slice 3, pin slice 4 |
| Toasts | AC-31 | |
| Dialog head and foot, confirm | AC-32 | |
| Menus | AC-33 | |
| Start page | AC-34, AC-35 | tags filter, card tags and excerpts, slice 5 |
| Welcome | AC-36 | recent folders (D1) |
| Settings Układ, Karty podglądu | AC-37 | Styl interfejsu, slice 4 |
