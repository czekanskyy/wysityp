# Draft description of the pull request (for the review)

Task 3 of spec docs/specs/0027-typeset-page-editing.md (T2, risk paths commands.rs, lib.rs, packages.rs and new `#[tauri::command]`s). It is also task 5 of docs/specs/0028-slint-migration/index.md. Tasks 4 to 10 of spec 0027 are frozen.

## Assumptions

- `near: Option<PagePlace>` is an optional, stateless addition to the Commands table. It carries D19 (one source place drawn twice).
- `typeset_note` takes `near` and `settled` bundled as `TypesetMode`, because specta limits the number of arguments.
- The caret answer is `{ place, code }`. After a failed compile `place` is none and `code` comes from the syntax tree of the text just sent.
- A click answers with `offset` or `file`, never both. A click on link text answers with the link and the offset.
- Closing or switching the folder drops the page. Reopening the same folder does not. A loose note or draft keeps its page.
- `up` and `down` stop at drawn lines and at empty items and headings, not at blank source lines.
- A page the renderer panics on is tried at 1.0, 1.015, 0.985 and 1.03 of the density. Pages the memory guard refuses stay refused, with a reason (the memory condition belongs to task 5).
- A click on a filled shape or an image answers with its code (D21).

## Tests

Red run, first commit 36a521c, `cargo test --locked --lib`: 404 passed, 62 failed, 2 ignored, on assertions such as `no place for offset 4`, `left: None right: Some(1)`, `called Result::unwrap_err() on an Ok value`, `left: 1 right: 0`.
Later fixes found before the review were red first too: 58a9684 (a lookup was not refused as stale), 064b06f (`walk.links.is_empty()`), 90eaad9 (baseline 85.6 in place of 80.2), fce993f (`(32, code 4..65)` in place of `(0, none)`), 49bf8c6 (a line end moved 108 bytes in place of 1), 82c669c (x 1175.9 in place of 595.28).
Green run: `cargo test --locked` 478 passed, 2 ignored. Vitest 1500 passed. `spikes/slint-gate` 27 passed.

Guards that passed before the change, not part of the red run: pages out of view are announced only, a one letter edit sends one page, a cached package during typing, a loose note survives a folder close, the path refusal of `preview_target`.

Breaks caught, each made one at a time:

| Test area | Break |
|---|---|
| code range | trailing `[..]` counted as code; table, grid and figure not excluded; range edges counted as inside; a lone mark not code |
| caret places | ligature share dropped; trailing spaces given no width; line break, empty line and empty item cases removed; margin left out |
| D19 | first occurrence taken; `near` ignored |
| clicks | wrong half of a letter; links ignored; lines in code taken as targets; package not named; no code range; last thing drawn wins over a letter |
| moves | horizontal place lost; wrong line edges; wrong first or last line |
| lines | raised text made its own line; a wide gap joining columns; unlimited lookback |
| selection | pages not filtered; bad range accepted; images skipped |
| empty items | one global order; an ended list never closed; open lists forgotten at each page |
| stale and close | any revision accepted; page kept or dropped wrongly; ticket ignored; ticket taken after the path check |
| packages | typing gate never set or never cleared |
| refused pages | a single density try; the wrong reason |
| other | `.typ` matched by exact case; no clamp of a recased glyph range |

Not run on purpose: the break that expands the dash pattern, since it would exhaust the memory of the machine.
