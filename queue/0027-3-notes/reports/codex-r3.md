1. `src-tauri/src/page_map.rs:2591` | major | The click fallback treats later pages containing only code as empty (AC-19). | In `abc\n#pagebreak()\n$ x $`, clicking below `abc` on the first page returns the end of the note, so typing inserts text after the formula on the second page. | Check for subsequent non-furniture content separately from eligibility as a direct-text click target.

2. `src-tauri/src/page_map.rs:2835` | major | Vertical navigation treats separate columns as one run when their first lines share a baseline (AC-22). | In `#set page(columns: 2)\na\n#colbreak()\nb\n\nc`, Down from `a` skips `b` and lands on `c`. The run calculation at line 1096 requires an upward displacement to detect a column transition. | Split runs at explicit column boundaries even when the baseline stays unchanged. Test navigation in both directions.

3. `src-tauri/src/page_map.rs:2100` | major | The caret calculation discards the preceding page whenever a subsequent letter exists, ignoring intervening page breaks (AC-18). | In `a\n#pagebreak()\n\n#pagebreak()\nb`, the blank line between the breaks receives a caret on the third page alongside `b`, although typing there produces content on the second page. | Resolve the page containing the offset using the breaks on both sides and distinguish page breaks from column breaks.

4. `src-tauri/src/page_map.rs:2567` | major | `last_end` performs a linear search through every line for each clickable line, making a single click quadratic. | A note with 50,000 short lines on a tall page followed by another text page requires approximately 1.25 billion pointer comparisons when clicking below the first page’s text. This remains within the frame-walk budget. | Enumerate the original lines once, filter by click eligibility and use the existing index to access `runs`.

5. `src-tauri/src/page_map.rs:2012` | major | Computing the dominant font size introduces another quadratic lookup. | A note containing many direct `#text(size: ...)[x]` calls with distinct sizes makes a blank-line caret lookup search an increasingly large vector for every letter. This also runs during typesetting when a caret is requested. | Count sizes using a map keyed by the normalized size representation, preferably once per shown document.

6. `src-tauri/src/page_map.rs:1944` | major | A caret lookup with `near` recounts the source characters for every occurrence of an overlapping range. | A long source expression containing a large comment and producing text repeatedly can give thousands of occurrences the same source range. Restoring a caret inside that expression repeatedly scans the entire range, bypassing the intended work bound. | Cache the fractional position per distinct source range or precompute character-prefix counts.

7. `src-tauri/src/page_map.rs:2917` | major | The selection work budget excludes pictures, although `page_rects` scans every picture for every range at line 2968. | A page with 100,000 repeated images and 4,096 ranges outside their source expression passes the letter budget and performs over 409 million picture checks without triggering the rectangle limit. | Include pictures in the work calculation or index them by source range. Enforce the remaining rectangle budget while collecting results.

8. `src-tauri/src/page_map.rs:2060` | minor | Picture neighbours bypass the footnote exclusion applied to letters at line 2021 (AC-18). | In `A#footnote[#rect(width: 1cm, height: 1cm)]\n\nB`, the blank line following the footnote can use the rectangle at the bottom of the page as its preceding neighbour, moving the body caret below the footnote. | Apply `footnoted(own.start, offset)` when choosing picture neighbours.

9. `src-tauri/src/page_map.rs:2149` | minor | Trailing spaces after a picture do not advance the caret (AC-18). | After `#image("a.svg")   `, every trailing-space offset returns the same picture edge because the space-width calculation requires `prev.spot`, which pictures lack. | Advance from the picture’s right edge using the surrounding text’s space width and clamp to the page boundary.

Static review only. Tests were not run because the requested read-only scope excludes commands that write build artifacts.

CHANGES
(node:29408) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.
(Use `node --trace-deprecation ...` to show where the warning was created)
delegate: Codex model astra -> gpt-6.3-astra.
EXIT 0

[exited with code 0]
