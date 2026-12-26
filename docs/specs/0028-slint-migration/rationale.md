# Why and how: from Tauri to Slint

Background for [index.md](index.md). Facts were checked on 2026-12-26 against Slint 1.19.1 (released 2026-11-24) and `origin/main` at `abd83d2`. Each number says whether it was measured, read, or estimated.

## Short answer

The move is possible, and it makes more sense now than when spec 0001 chose Tauri. The reason is spec 0027: the page is becoming a picture drawn in Rust with our own caret. The browser no longer renders the note. What it still gives is the source editor (CodeMirror) and the frame around the page.

The price is that frame and that editor. About 34,000 lines of TypeScript and Svelte and 8,000 lines of CSS are rewritten in Rust and Slint, or dropped. There is no ready text editor for Slint, so ours has to be written. That is why the plan starts with a gate.

## Options

| | A. Stay on Tauri, finish 0027 | B. Slint, after a gate (chosen in the draft) | C. Slint at once |
|---|---|---|---|
| Work already done | All kept | Rust kept, page rewritten | Same as B |
| Page latency | 66 ms measured, with 5.5 ms of transfer and 22 ms of waiting for frames | No transfer, fewer frames to wait for. Estimate 45 to 50 ms, unproven | Same as B, but found out late |
| Source editor | CodeMirror, mature | Our own | Our own |
| Languages in the code | TypeScript, Svelte, CSS, Rust | Rust and Slint | Rust and Slint |
| Input methods, screen readers | Done by the browser | Through a proxy `TextInput`, to be tested | Same as B |
| Design freedom | All of CSS | Less, see below | Less |
| Features 14 to 17 | Can go on | Wait for parity | Wait for parity |
| Biggest danger | Hidden CodeMirror under a canvas stays a permanent workaround | Long rewrite | Long rewrite that may fail at the end |

Other ways were set aside. Embedding a web view for the editor inside Slint keeps both worlds and gains nothing. A toolkit with a ready code editor (GPUI and its component library, for example) was not studied, since the request was Slint. If task 3 fails, that is the first thing to look at.

### What speaks for the move

- One language and one process. No generated bindings, no commands, no revision races between two sides.
- Offsets are UTF 8 bytes everywhere. A class of Polish letter and emoji bugs that spec 0027 guards against cannot exist.
- The hidden CodeMirror, the transparent text area and the canvas patches of spec 0027 are not needed.
- No WebView2 to install, update or work around (`silence_browser_keys`, `close_guard`).
- Another project that moved from Tauri to Slint reports 165 MB in 7 processes against 6 MB in one, and first content after 0.79 s against 0.19 s (rustcopy, pull request 167). Read, not measured here. That app holds no Typst engine, so WYSITyp will not see such a gap.

### What speaks against it

- The source editor. Editors made with Slint (sred, mon-ide, slint-code-editor) all draw the text themselves. None is mature enough to use.
- Slint will not help soon. A maintainer wrote that a rich text editor "is not in scope of our work right now" (issue 2723). A trial of syntax colours (pull request 14519) was closed on 2026-12-10. Input methods for custom items (pull request 14292) are open.
- Some teams went back. GetAGrip moved from Slint to Tauri and Monaco for its editor. Souffle moved from Svelte to Slint in 163 commits, +49,000 and −44,000 lines (pull request 328). That is the closest measure of scale found.
- Paid UI tests. The official test tool is an add-on to a licence. The free crate says it is internal and can break in any patch.
- `design/design.md` is written for CSS and cannot be carried over whole.

## What was measured here

Machine: Ryzen 5 3600, 16 GB, Windows 11 Pro. Sources of both trials are in `.agents/spikes/slint-2026-12-26/` (this machine only, ignored by git).

**Source editor cost.** One letter typed near the top of `heavy-30-pages.typ`: `typst_syntax::Source::edit`, a full walk of `highlight`, new colours and shaping for the 40 lines in view, drawing 640 × 800 pixels with `cosmic-text` 0.19 on the processor. No window, no upload, no selection, no error marks.

| | 70 KB (the fixture) | 353 KB (five copies) |
|---|---|---|
| Parse the edit | 0.17 ms | 0.93 ms |
| Walk of all highlights | 0.81 ms | 5.20 ms |
| Shape the lines in view | 0.19 ms | 0.48 ms |
| Draw | 0.44 ms | 0.57 ms |
| **Total, median** | **1.60 ms** | **7.23 ms** |
| Total, 95th percentile | 2.11 ms | 8.07 ms |

So the drawing of an own source editor is not the danger. Its behaviour is. The highlight walk is the one part that grows with the note, and it can be limited to the lines in view.

**Slint with Skia.** A window with an A4 picture, a caret, a proxy `TextInput` and a blurred panel.

| | Result |
|---|---|
| Builds without `clang`, `ninja` or a Skia checkout | Yes, with ready made Skia binaries |
| Clean release build | 5 min 28 s, 543 packages in the lock file |
| Program size, with `lto` and `strip` | 18.6 MB, without Typst, fonts and dictionaries |
| Extra DLLs needed | `msvcp140.dll`, `vcruntime140.dll` |
| MCP server in the running app, no window (`SLINT_BACKEND=headless`) | Works, 18 tools |
| Screenshot with the `headless-skia` backend | Works, with the backdrop blur drawn |
| `zażółć` sent as key events to a proxy `TextInput` one pixel wide | Arrives whole |

**Not measured:** anything in a visible window. That covers latency to the screen, real AltGr and dead keys, input methods, Narrator, Mica, memory and start time. All of it is in tasks 2 to 4.

**Page latency, the estimate.** Today in the app window (report of spec 0027, bitmap path, medians): compile 26 ms, hash, draw and compare 5.3, other Rust 6.1, transfer 5.5, canvas 1.1, waiting for the second frame 22, total 66. Without the transfer, and with one frame of waiting instead of two, about 45 to 50 ms is left. Compile stays. If the estimate is wrong by one frame, the letter still has to be drawn at once, as task 6a of spec 0027 does.

## Size of the code

Lines on `origin/main`, counted for this plan.

| Part | Lines | Tests | What happens |
|---|---|---|---|
| Rust in `src-tauri/src` | 24,347 with tests | inside | Moves to the core. Only `lib.rs`, `commands.rs`, `math_render.rs`, `media.rs` and `page_pixels.rs` mention Tauri |
| `src/lib/*.ts` | 17,242 | 15,268 | Rules move to Rust. `api.ts`, `typstSyntax.ts` and the decorations go |
| `src/lib/state` | 6,155 | 6,693 | Moves to `session.rs` |
| `src/lib/ui`, `src/lib/shell` | 11,085 | 13,502 | Written again in Slint |
| `src/styles` | 8,127 | none | Becomes one theme global and properties on components |
| `messages` | 820 keys in each language | | Unchanged |

About 1,460 page tests exist. Those on pure rules are worth carrying over case by case. They hold the hard won knowledge of the editor.

## From old to new

| Today | In Slint | Note |
|---|---|---|
| WebView2 window | `Window`, `winit`, Skia | |
| CodeMirror as document and undo | `Document` in the core | Semantics from `editor.ts` and its tests |
| CodeMirror as source editor | `cosmic-text` into an `Image` per block of lines | Only lines in view |
| Hidden CodeMirror over the page | proxy `TextInput` | Holds the current paragraph, so screen readers get text, caret and selection from Slint |
| `<canvas>` sheets with patches | `Image` strips from a `SharedPixelBuffer` | Slint caches by image, so a change uploads a whole strip |
| CSS filter for page colours | A colour table applied to pixels in Rust | Slint has no filters on elements |
| Tauri commands, `bindings.ts` | Callbacks and models | |
| Svelte runes | Slint properties and `VecModel` | |
| Paraglide | Generated from the same JSON | `@tr` with `.po` stays possible later |
| `tauri-plugin-dialog` | `rfd` | |
| `tauri-plugin-opener` | `opener` | |
| Clipboard with images | `arboard`, already pulled in by Slint | |
| Drop of files from Explorer | `DropArea` with file paths | |
| Popovers and menus | `PopupWindow`, `ContextMenuArea`, `Tooltip` | |
| Sidebar tree | `ListView` over a flat list with depth | |
| Shortcuts in `keys` | `Keys` built at run time | Example `runtime_key_bindings` |
| Custom title bar | `no-frame`, `WindowMoveArea`, `resize-border-width` | Example `custom-titlebar`. Snap layouts to be checked |
| Tauri bundler and updater | Own installer, see D9 | |

## What `design/design.md` can become

| Wanted | Slint 1.19 | Verdict |
|---|---|---|
| Colours, 8 themes, radii, sizes, type scale | Globals, `rgb`, `oklch`, `mix` | Yes |
| Linear, radial and conic gradients | `@linear-gradient`, `@radial-gradient`, `@conic-gradient` | Yes |
| One drop shadow and one inner shadow for each element | `drop-shadow-*`, `inner-shadow-*` (Skia) | Yes, more layers need more elements |
| Blur of what lies under a panel | `backdrop-blur` | Yes, inside the window only |
| Desktop showing through | Mica or Acrylic from Windows, set on the window handle | Gate, criterion 5 |
| Saturation, contrast and brightness over the backdrop | None | No. Liquid Glass loses its character |
| Text shadow | None | No |
| Noise | A tiled image | Yes |
| Motion of 220 and 120 ms, less motion | `animate`, follows the Windows setting | Yes |

The design file also needs one correction: it still shows a `Źródło` view (D7).

## What spec 0027 can become

| Task there | Under this plan |
|---|---|
| 1, 2, 2a (done) | Kept. The engine, page lookup, pixel patches and the memoized `typst-library` move to the core |
| 3 (Rust: caret places, line moves, selection, stale answers) | Do it now, as written |
| 4 (page rules in TypeScript) | Freeze. The rules are written in Rust in task 10 |
| 5, 6, 6a, 7, 8 (page surface, overlay, parity) | Freeze. Tasks 14, 15 and 18 |
| 9, 10 (switch over, removing the decorations) | Not needed. The decorations go with `src/` |

If the gate ends in a no-go, tasks 4 to 10 go on as they stand, and nothing is lost but the time of tasks 1 to 4.

## Licence

The app's own code stays MIT. Slint comes under GPLv3, a royalty-free licence 2.0, or a paid one. The royalty-free one fits a desktop app under three conditions: show the `AboutSlint` widget in an About screen reachable from the top level menu, or the Slint badge on the download page; do not hand out Slint's own programming interface through the app; keep the licence notices. This is a reading of the text, not legal advice.

A person who takes the MIT source and builds it is bound by Slint's terms too. The README should say so.

## Sources

- Slint docs, changelog, source and licence at tag `v1.19.1`. The local copy is described in [docs/slint.md](../../slint.md).
- `github.com/slint-ui/slint`: issues 2723, 4121 and 13572, pull requests 14292 and 14519.
- Specs 0001, 0002, 0027 and the latency report of 0027.
- Reports of other projects: rustcopy pull request 167, souffle pull request 328, sred, mon-ide, slint-code-editor, GetAGrip.
