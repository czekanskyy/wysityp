1. `src-tauri/src/page_map.rs:1273` | major | Exhausting the frame-walk budget silently produces incorrect editing offsets. | A click on a visible letter beyond the budget falls back to an earlier line end. The regression test at line 3665 explicitly accepts an offset before the clicked letter. Subsequent typing edits unrelated text. | Propagate budget exhaustion and refuse incomplete lookups, or index the requested region separately. Require the exact offset or an explicit failure in the test.

2. `src-tauri/src/page_pixels.rs:412` | major | Density retries bypass the per-answer pixel limit. | Four 4096pt square pages at 1 pixel per point fill the 67,108,864-pixel budget. A fourth page requiring the 1.015 retry produces 67,612,297 pixels overall. Failed attempts can exceed the processing budget further. | Check the actual pixel count against the remaining budget before every render attempt, including a remembered fallback density. Defer pages that no longer fit.

3. `src-tauri/src/typst_engine.rs:509` | major | Page lookups validate the revision only before processing. | `page_pixels` obtains the old document, waits for the pictures lock, and resumes after its workspace closes. The retained `Arc` allows it to return the closed workspace's pixels successfully. The other lookups have the same race. | Revalidate the shown document's identity after processing and return `stale-revision` if it changed or disappeared.

4. `src-tauri/src/page_pixels.rs:493` | major | The same advertised hash and requested density can identify different bitmaps. | An edit inherits a successful 1.015 retry density. A subsequent whole-page request redraws that revision at 1.0, but its response is discarded. The next edit computes a patch against the cached 1.0 image while the client still holds the 1.015 image. Applying it corrupts the displayed page. | Include the actual rendering density or a unique bitmap identifier in held-picture and patch-base validation.

5. `src-tauri/src/page_map.rs:1097` | major | Unchecked UTF-8 slicing assumes Typst glyph ranges always end on character boundaries. | A sufficiently long unwrapped run of multibyte characters can exceed Typst's `u16` glyph-range representation. A saturated endpoint of 65535 can split a character, panicking during caret collection. The click path repeats this at line 1330. | Use checked string slicing in both paths and explicitly handle unrepresentable glyph ranges without inventing editing offsets.

6. `src-tauri/src/page_map.rs:1034` | major | Transformed-text byte offsets are treated as original source offsets. | In `#lower[İABC]`, the source `İ` occupies two UTF-8 bytes while its lowercase representation occupies three. Clicking the displayed `a` can target the source `B`. The test at line 4099 checks character boundaries but misses incorrect character attribution. | Map transformed glyphs back to their original character ranges or return the enclosing expression when the correspondence is ambiguous. Assert exact offsets in the regression test.

7. `src-tauri/src/page_map.rs:794` | major | Bare URLs are classified as direct text but lack per-glyph source mapping. | Clicking inside `https://typst.app` cannot reliably place the caret at the clicked character. The mapper handles only `Text` and `MathText` as byte-addressable nodes, while an automatically generated link body can have a detached span. | Map bare URL glyphs to the corresponding `Link` token bytes, including detached bodies, and test interior clicks alongside the link destination.

8. `src-tauri/src/page_map.rs:1132` | major | The caret and selection collector ignores clipping groups that the click probe respects. | Text overflowing a `#box` with `clip: true` remains in the collected lines. End or vertical navigation can target invisible letters, and selection rectangles can extend outside the visible box. | Carry the effective clip through collection and exclude fully clipped glyphs and pictures from navigation and selection geometry.

9. `src-tauri/src/page_map.rs:2230` | major | Vertical navigation mistakes horizontal text overlap for column membership. | In `a\n\n#align(center)[middle]\n\nb`, Down from `a` skips the centered paragraph because its bounds do not overlap the current line or retained horizontal position. Up from `b` similarly skips it. | Determine column membership independently of individual line widths, then choose the adjacent baseline and project the retained horizontal position onto it.

10. `src-tauri/src/page_map.rs:1677` | minor | Trailing page-break handling advances by exactly one page regardless of how many breaks occurred. | In `aaa\n#pagebreak()\n#pagebreak()\n`, the final caret appears on the second page even though typing continues on the third. | Resolve the actual destination of consecutive breaks, accounting for blank pages and weak breaks. Add consecutive-break and leading-break tests.

11. `src-tauri/src/page_map.rs:2317` | major | Selection limits do not bound aggregate lookup work, and the rectangle limit is checked only after constructing a page's results. | A request containing 4096 valid ranges covering invisible source content can repeatedly scan approximately one million collected items, performing billions of comparisons while returning no rectangles. | Index source intervals or enforce a cumulative work budget. Check rectangle capacity before each insertion.

12. `src/lib/prototype/PagePrototype.svelte:276` | minor | The prototype marks every typing compile as settled, bypassing the new download gate. | With downloads enabled, editing a note containing an uncached import can initiate a network request on every keystroke. | Pass `settled: false` for document changes and request a settled compile after the 350 ms quiet period.

CHANGES
(node:17268) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.
(Use `node --trace-deprecation ...` to show where the warning was created)
[codex] Starting Codex task thread.
[codex] Thread ready (01a2b575-4f0e-7951-b153-c63e544eae0b).
[codex] Turn started (01a2b575-62ba-75f3-bfa8-1411977f7eb2).
[codex] Assistant message captured: I’ll check the review workflow, then read the raw Git range against spec 0027. I’ll focus on ...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'Get-ChildItem -Path "$HOME/.claude/plu...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'Get-ChildItem -Path "$HOME/.claude/plu... (exit 0)
[codex] Assistant message captured: I’m using the Superflow triage skill for the project’s required sizing step. The range spans ...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'Get-Content "$HOME/.claude/plugins/cac...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'Get-Content "$HOME/.claude/plugins/cac... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command "Select-String -Path docs/sp...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command "Select-String -Path docs/sp... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git diff --no-ext-diff --no...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git diff --no-ext-diff --no... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git log -p --no-textconv --...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git log -p --no-textconv --... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git ls-files "*link.rs" "*t...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git ls-files "*link.rs" "*t... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD... (exit 0)
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD... (exit 0)
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command 'git show --no-textconv HEAD... (exit 0)
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Assistant message captured: I’m treating this as task 3 of spec 0027. I found a case where a retry can exceed the pixel b...
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Running command: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM...
[codex] Command completed: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command '$src = (Get-ChildItem "$HOM... (exit 0)
[codex] Assistant message captured: The new walk-budget test explicitly accepts a click landing before the letter clicked. I also...
[codex] Assistant message captured: 1. `src-tauri/src/page_map.rs:1273` | major | Exhausting the frame-walk budget silently produ...
[codex] Turn completion inferred after the main thread finished and subagent work drained.
delegate: Codex model astra -> gpt-6.3-astra.
EXIT 0

[exited with code 0]
