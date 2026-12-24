# WYSITyp

WYSITyp (What You See Is Typst) is a Windows desktop app for lecture notes. You type on a page that renders as you type. Every note stays a plain Typst file on your own disk. The app is free under the MIT licence, works offline, and speaks Polish and English.

## Build approach

Skateboard (the thinnest usable whole first, then grow it piece by piece).

## Stack

The shell is Tauri 2. The page is Svelte 5 and TypeScript, built with Vite (not SvelteKit). Rust lives in one crate under `src-tauri/`: files, the Typst engine, settings, errors, and the commands the page calls. The page talks to Rust through Tauri commands. Shared types are generated with `tauri-specta` into `src/bindings.ts`.

Page packages are installed with Bun. `bun.lock` is committed. Rust versions are pinned in `src-tauri/Cargo.lock`.

Settings are one JSON file in the app config folder, written by Rust. The chosen language is the `locale` field in that file (Polish by default). The interface theme is the `theme` field (`system`, `light`, or `dark`). The note page colour is the `page_color` field (`white`, `beige`, `graphite`, or `oled`). A missing or illegal value is left on disk and read as `system` or `white`. The editor families are `source_font` (default JetBrains Mono) and `render_font` (default Inter). A missing or illegal family is left on disk and read as that default. Those names are never written into a note. Many more keys sit in the same file now (accent, UI size, editor and PDF options, packages, drafts folder, shortcut overrides under `keys`). Spec 0010 holds the key table, each key's check and default. Simple keys are written through `set_setting`, shortcuts through `set_keys`, recent math symbols (`recent_symbols`, capped at 14) through `record_recent_symbol`, and recently opened folders (`recent_folders`, capped at 8) are recorded by Rust on workspace activation and opened strictly by numeric index via `open_recent_folder`. A writer refuses an illegal value and leaves the file unchanged, and every write keeps the keys it does not know. The settings modal is `src/lib/ui/SettingsModal.svelte`.

## Layout

- `src/` is the page (Svelte, TypeScript, plain CSS).
- `src-tauri/` is the Rust crate.
- `messages/pl.json` and `messages/en.json` hold every app string. Paraglide checks both at build time and writes `src/paraglide/`.
- `docs/scope/` is the feature list. `docs/specs/` holds decisions. Stack and architecture is spec 0001.
- `CONTRIBUTING.md` is the source for how work is committed and reviewed.

## Commands

```sh
bun install
bun run tauri dev
bun run check
bun run lint
bun run format
bun run format:check
bun run test
bun run build
cargo test --manifest-path src-tauri/Cargo.toml
bun run rust:fmt
bun run rust:fmt:check
bun run rust:clippy
bun run rust:test
```

`bun run messages` compiles Paraglide into `src/paraglide/` (that directory is gitignored). `check` runs that compile, then `svelte-check`, because the checker reads the generated files and does not start Vite. `test` is Vitest (`src/**/*.test.ts`). Most tests run on plain node. A component test starts with `// @vitest-environment jsdom`, and its helpers are in `src/lib/ui/testSupport.svelte.ts`. `build` is the Vite page build. `lint` is ESLint (flat config) with `typescript-eslint` and `eslint-plugin-svelte`. `format` writes with Prettier and `prettier-plugin-svelte`. `format:check` only reports drift. Prettier keeps each file's existing line endings (`endOfLine: "auto"`), so a Windows checkout is not rewritten from CRLF to LF.

Rust is not formatted or linted by those page tools. `bun run rust:fmt` applies `cargo fmt --manifest-path src-tauri/Cargo.toml`. `bun run rust:fmt:check` is that command plus `-- --check`. `bun run rust:clippy` is `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`. `bun run rust:test` is `cargo test --manifest-path src-tauri/Cargo.toml`. Install the `rustfmt` and `clippy` components before those Rust checks (`rustup component add rustfmt clippy`). GitHub Actions runs the page checks and these Rust checks on `windows-latest` (`.github/workflows/ci.yml`).

`src/paraglide/`, `src/bindings.ts`, `dist/`, and `node_modules/` are generated or installed. Do not hand edit them, and do not lint or reformat them. Prettier also skips `docs/`, `design/`, and Markdown. Scope, spec, and the Claude Design export stay hand formatted. The export under `design/claude-design/` is a reference snapshot, not app code.

## Invariants

These come from spec 0001 and the scaffold. Later features keep them.

- Typst source is the truth. The note on disk is a plain Typst file. Rendering never changes that source.
- The page never touches disk and never chooses what is allowed. Rust checks every path against the opened folder, the drafts folder, or an in-memory allow list of files the student picked in a native dialog (plus loose paths Rust itself stored). The page does not send a root.
- The app language lives only in the settings JSON, under `locale`. Do not store it anywhere else.
- Theme and page colour live only in that same settings file. `system` leaves `data-theme` off `html`, so the window follows the system setting. A PDF export does not read `page_color`.
- Every app string exists in both `messages/pl.json` and `messages/en.json`.
- Do not hand edit `src/bindings.ts` or `src/paraglide/`.
- A note keeps its own line endings (CRLF stays CRLF), and a note that has not changed is never written.
- A draft is only a top level `.typ` file of the drafts folder. A note in a subfolder of it is an ordinary file.
- Every Typst package download goes through the gate in `src-tauri/src/packages.rs`, which refuses while `packages_online` is off.
- Personal spell checking words live in `dictionary.txt` beside `settings.json`, written atomically by Rust; the page never sends a disk path and bundled `pl_PL` and `en_US` dictionaries work offline.
- Note and folder icons, item colours, tag definitions and note tags live only in `metadata.json` beside `settings.json` (spec 0021), written atomically by Rust under its own lock (always taken after `access`), keyed by canonical path and projected onto page keys through `AccessGate`. They never go into a `.typ` file or the notes folder. A `version` above 1 opens read only, and lifecycle hooks on rename, move, duplicate and delete are best effort, never failing the file operation.
- Note image listing and picking (`list_note_images`, `pick_note_image`, `read_note_image`) go through Rust `AccessGate` and `resolve_inside_root`; leading `/` image paths resolve inside the opened workspace root, while loose notes and drafts stay scoped to their own `{stem}.assets/` folder.
- No tracking. The app is offline first. The only network use in this stack is fetching a Typst package the first time a note imports it, and only while online.

## Commits

Follow `CONTRIBUTING.md`. Commits use Conventional Commits: `<type>(<optional scope>): <short summary in the imperative mood>`. Types include `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, and `ci`. Branch prefixes there are `feat/`, `fix/`, `docs/`, `refactor/`, `test/`, and `chore/`. One logical change per commit. The summary is English, imperative, with no full stop. Do not commit generated output, secrets, or `.env` files.

## Protocol

- Every task starts with a size: `Run the superflow triage skill for: <task>` (or `/superflow:triage <task>`), which names the tier and the next skill.
- Work happens on a branch from `main`, named `{stage}/{slug}` where `{stage}` is one of the prefixes above (there are no stages in this project). An agent never pushes or merges `main`.
- The local gate (`node "<plugin root>/scripts/gate.mjs"`, run by the skills) must be green before a merge; its status `local-gate` is pinned to one commit.
- Project config: `.claude/workflow.json` (schema in the Superflow plugin). Commit it, so every worktree and night task sees the same config.
- Never edit generated files; never read secrets (`.env` and keys).

## Principles

1. Think first. Say what you assume, name the readings a request allows, and ask when unsure instead of guessing (in a night run, where nobody answers, record the assumption and take the conservative path, or defer the task).
2. Keep it simple. Write the least code that does the job; no feature, option or abstraction nobody asked for.
3. Change only what the task needs. Match the surrounding style; every changed line traces back to the request.
4. Work towards a check. Turn each task into something you can run (a test, a command, a page) and finish when it passes.

These four follow Andrej Karpathy's notes on how coding agents go wrong (https://x.com/karpathy/status/2015883857489522876), as collected in https://github.com/forrestchang/andrej-karpathy-skills; the wording here is our own.
