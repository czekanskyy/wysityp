# Slint: where to read, and how to work on it with an AI agent

For the move described in [spec 0028](specs/0028-slint-migration/index.md). Checked on 2026-12-26 against Slint **1.19.1**.

## Local copy of the docs

`.agents/docs/slint-1.19/` holds 296 files, 2.4 MB of plain text. Git ignores it, because Slint's docs come under Slint's licence and not ours. It exists only on the machine where it was made.

| Folder | What is in it |
|---|---|
| `docs/` | All 164 pages listed in the official `llms.txt`: language, elements, widgets, guides, tutorial |
| `ai-plugin/` | The official Slint skill for agents, with its references on layout, gotchas, events, theming, Rust interop, debugging and licensing |
| `internals/` | Slint's own developer notes: text layout, window backend, custom renderer, input events, MCP server, plus the guides Slint gives to agents |
| `rust-api/` | Source with docs of the `slint` and `slint-build` crates, and the list of Cargo features |
| `tools/` | `slint-viewer`, `slint-lsp`, formatter, translation extractor, testing backend |
| `examples/` | `custom-titlebar`, `runtime_key_bindings`, `dnd-kanban`, `gallery`, `wgpu_texture` |
| `blog/` | 16 posts: the AI plugin, the MCP server, releases 1.12 to 1.19, desktop readiness, translations |
| `legal/`, `CHANGELOG.md`, `FAQ.md` | Licence texts and history |

Fetch the pages again, in Git Bash from the root of the repository:

```sh
out=.agents/docs/slint-1.19/docs; base=https://docs.slint.dev/latest/docs/slint
mkdir -p "$out"; curl -sSL "$base/llms.txt" -o "$out/llms.txt"
grep -oE "$base/[^)]+\.md" "$out/llms.txt" | sort -u |
  awk -v b="$base/" -v o="$out/" '{p=$0; sub(b,"",p); printf "url = \"%s\"\noutput = \"%s%s\"\n",$0,o,p}' > slint-docs.tmp
curl -sSL --fail --create-dirs --parallel --parallel-max 4 -K slint-docs.tmp; rm slint-docs.tmp
```

`latest` follows new releases. Rename the folder when the version changes.

## What to read for which job

Paths are inside `.agents/docs/slint-1.19/`. On the web, put `https://docs.slint.dev/latest/docs/slint/` before a path from `docs/`.

| Job | Read |
|---|---|
| First day with the language | `docs/guide/language/concepts/slint-language.md`, `docs/guide/language/concepts/reactivity.md`, `docs/guide/language/coding/positioning-and-layouts.md`, `ai-plugin/skill/guidance/reference/gotchas.md` |
| Coming from Svelte | `docs/guide/language/concepts/reactivity-vs-react.md`, `docs/reference/language/two-way-bindings.md` |
| Rust and Slint together | `ai-plugin/skill/guidance/reference/interop.md`, `rust-api/type-mappings.md`, `rust-api/lib.rs` |
| Project file and editions | `docs/guide/tooling/project-file.md`, `docs/guide/language/concepts/editions.md` |
| Themes and tokens | `docs/guide/language/coding/globals.md`, `docs/reference/property-types/colors-and-brushes.md`, `ai-plugin/skill/guidance/reference/icons-and-theming.md` |
| Shadows, blur, radii | `docs/reference/elements/rectangle.md` |
| Page pictures | `docs/reference/property-types/images.md`, `docs/reference/elements/image.md`, `examples/wgpu_texture/` |
| Typing on our own surface | `docs/reference/keyboard-input/textinput.md`, `docs/reference/keyboard-input/focusscope.md`, `internals/input-event-system.md`, `internals/window-backend-integration.md` |
| Text and fonts | `docs/guide/development/fonts.md`, `internals/text-layout.md` |
| Shortcuts from settings | `docs/reference/keyboard-input/overview.md`, `examples/runtime_key_bindings/` |
| Window and title bar | `docs/reference/window/window.md`, `docs/reference/window/windowmovearea.md`, `examples/custom-titlebar/` |
| Menus, popovers, dialogs | `docs/reference/window/contextmenuarea.md`, `docs/reference/window/popupwindow.md`, `docs/reference/window/tooltip.md`, `ai-plugin/skill/guidance/reference/events-and-overlays.md` |
| Lists and the file tree | `docs/guide/language/coding/repetition-and-data-models.md`, `docs/reference/std-widgets/views/listview.md` |
| Drag and drop | `docs/guide/development/drag-and-drop.md`, `docs/reference/drag-and-drop/droparea.md`, `examples/dnd-kanban/` |
| Motion | `docs/guide/language/coding/animation.md`, `docs/guide/language/coding/states.md` |
| Screen readers | the accessibility part of `docs/reference/common.md`, `docs/guide/development/focus.md` |
| Languages | `docs/guide/development/translations.md` (D15 of spec 0028 keeps our JSON files) |
| Tests | `tools/testing-backend.md`. `docs/guide/development/ui-testing.md` is about the paid tool |
| Windows, installer | `docs/guide/platforms/desktop/windows/general.md`, `docs/guide/platforms/desktop/packaging/windows.md` (MSIX only) |
| Licence | `legal/`, `docs/reference/std-widgets/misc/aboutslint.md` |

## Setting up an agent

None of this is installed yet. It is task 1 of spec 0028.

**1. The Slint plugin.** It brings the skill, a docs server, `check_slint` (compile and picture of the first frame) and live previews.

```sh
# Claude Code
/plugin marketplace add slint-ui/ai-plugins
/plugin install slint@slint

# Codex
codex plugin marketplace add slint-ui/ai-plugins
codex plugin add slint@slint

# any other agent, the skill alone
npx skills add slint-ui/ai-plugins --skill slint
```

The Claude Code plugin starts a local Node server for previews and expects `slint-lsp` on `PATH`.

**2. The tools.** Take `slint-lsp` and `slint-viewer` from the [1.19.1 release](https://github.com/slint-ui/slint/releases/tag/v1.19.1) (files ending in `x86_64-pc-windows-msvc.zip`), or build them:

```sh
cargo install --locked slint-lsp@1.19.1
cargo install --locked slint-viewer@1.19.1 --features mcp
```

**3. The docs server.** `https://docs.slint.dev/mcp`, tools `search` and `fetch`. Both take the current release unless `version` says otherwise. The plugin adds it by itself. The older address `docs-mcp.slint.dev` still answers, but its search found nothing on 2026-12-26. Do not use it.

**4. The running app as an MCP server.** Slint has one built in. It lets an agent read the element tree, click, type and take pictures.

```sh
SLINT_EMIT_DEBUG_INFO=1 SLINT_MCP_PORT=9315 cargo run --features slint/mcp

# with no window at all; headless-skia also draws blur and inner shadows
SLINT_EMIT_DEBUG_INFO=1 SLINT_MCP_PORT=9315 SLINT_BACKEND=headless-skia cargo run --features slint/mcp
```

`.mcp.json` in the root of the repository:

```json
{
  "mcpServers": {
    "slint-docs": { "type": "http", "url": "https://docs.slint.dev/mcp" },
    "wysityp": { "type": "http", "url": "http://localhost:9315/mcp" }
  }
}
```

The server has no password and can do whatever the student can do in the app. Pass `slint/mcp` only on the command line, never in `Cargo.toml`, never in a release, and leave `SLINT_MCP_HOST` alone so it listens on this machine only.

Tried on this machine with a small window: the tree, a picture with `headless-skia`, and typing `zażółć` all work. Not every tool was tried.

**5. Checking without the app.**

```sh
slint-viewer --check ui/main.slint
slint-viewer --screenshot out.png --component Sidebar --load-data sidebar.json ui/main.slint
SLINT_LIVE_PREVIEW=1 cargo run --features slint/live-preview
```

## Rules for the agent

Ready for `AGENTS.md` once the gate says go:

```md
## Slint

- Version 1.19, edition 1.19. Look an element or property up before using it (docs server, or `.agents/docs/slint-1.19/`). Slint is not CSS or QML, and older examples do not compile.
- No rule in a `.slint` file. It holds layout, looks and callbacks. Decisions live in `crates/core` with a plain Rust test.
- Colours, sizes and times come from the `Theme` global, words from the `Strings` global. No literal colour or text in a component.
- Every control has an `accessible-role` and an `accessible-label`, and works from the keyboard.
- Long lists use `ListView`. A `for` in a `ScrollView` builds every row.
- Touch Slint only on the main thread. Work goes to the engine thread and comes back through `slint::invoke_from_event_loop` with its revision.
- Never put `mcp`, `system-testing`, `live-preview` or an `unstable-` feature in `Cargo.toml`.
- After a change to the interface: `slint-viewer --check`, then a picture in light and dark, in Polish and English.
```

## Traps already found

- `TextInput` and `TextEdit` have one style for the whole text. `StyledText` shows styles but cannot be edited and does not say what was clicked.
- Only a focused `TextInput` gets input methods. A `FocusScope` does not.
- One drop shadow and one inner shadow for each element, inner shadows only with Skia.
- `backdrop-blur` sees only the app's own window. The desktop behind it needs Mica or Acrylic from Windows.
- A changed `Image` is uploaded whole. Cut big pictures into strips.
- There is no `em` and no `hsl`. A plain number is not a length: write `n * 1px`.
- `padding` works only on layouts, not on a `Rectangle`.
- Interpolation is `"\{name}"`. `${name}` shows up as text, with no error.
- Debug builds on Windows can run out of stack. Raise it in `.cargo/config.toml` (`/STACK:8000000`).
- `[patch.crates-io]` and `[profile]` count only in the root `Cargo.toml` of a workspace.
