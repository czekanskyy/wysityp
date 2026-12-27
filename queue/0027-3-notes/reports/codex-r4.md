1. src-tauri/src/page_map.rs:2039 | major | The wrap filter rescans the entire whitespace range for every rendered occurrence, bypassing the new character-count cache. | A loop rendering `[a<500,000 spaces>b ]` 20,000 times makes a caret lookup before `b` with `near` scan roughly 10 GB, within `MAX_WALKED`. | Use `run.gap` for whitespace nodes and cache any remaining whitespace checks by source range.

2. src-tauri/src/page_map.rs:2209–2221 | major | The new handling of consecutive breaks counts column breaks as page breaks, violating AC18. | In `#set page(columns: 2)\na\n#colbreak()\n\n#pagebreak()\nb`, the blank line belongs in the second column of page 1. The caret appears on page 2. | Preserve the break kind and resolve the destination page and column separately.

3. src-tauri/src/page_map.rs:2221 | major | Returning `top_left(page, 0)` collapses every blank line between consecutive page breaks onto one position, violating AC18. | In `a\n#pagebreak()\n\n\n#pagebreak()\nb`, both blank lines have identical caret coordinates, so moving between them gives no visual feedback. | Count blank lines since the preceding break and pass their ordinal to `top_left`.

4. src-tauri/src/page_map.rs:2753 | major | The new check for later body content overlooks pages containing only included text. `make_lines` discards lines without note-origin letters. | In `aaa\n#pagebreak()\n#include "part.typ"` with plain text in the included file, clicking below `aaa` returns EOF instead of byte 3. Subsequent typing inserts after the include, violating AC19. | Check non-furniture letters from included files independently of editable lines.

5. src-tauri/src/page_map.rs:2939–2945 | minor | Disjoint horizontal bounds are treated as a column change, losing the horizontal position required by AC22. | In a two-column note, move Down from the start of `a` through `#align(center)[middle]` to a short left-aligned paragraph in the same column. The second move lands at the paragraph’s end. | Reset the kept horizontal position only when crossing actual columns. Add a regression test covering both consecutive moves.

CHANGES
(node:29796) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.
(Use `node --trace-deprecation ...` to show where the warning was created)
delegate: Codex model astra -> gpt-6.3-astra.
EXIT 0

[exited with code 0]
