# Draft description of the pull request

Task 3 of spec docs/specs/0027-typeset-page-editing.md (T2, risk paths commands.rs, lib.rs, packages.rs and new `#[tauri::command]`s). It is also task 5 of docs/specs/0028-slint-migration/index.md. Tasks 4 to 10 of spec 0027 are frozen.

## Assumptions

- `near: Option<PagePlace>` is an optional, stateless addition to the Commands table (the spec is amended). It carries D19 and the two places of a line that breaks with no space.
- `typeset_note` takes `near` and `settled` bundled as `TypesetMode`, because specta limits the number of arguments.
- The caret answer is `{ place, code }`. After a failed compile `place` is none and `code` comes from the syntax tree of the text just sent.
- A click answers with `offset` or `file`, never both. A click on link text answers with the link and the offset.
- Closing or switching the folder drops the page. Reopening the same folder does not. A loose note or draft keeps its page.
- Up and Down stop at drawn lines and at empty items and headings, not at blank source lines. The kept x changes only when the step goes to another column.
- The left edge of a blank line is that of its column or block, never that of a centred line. A second column is recognised only when the source has `columns` or `colbreak`.
- Down past the last body line can go into a footnote and stops there.
- A page the renderer panics on is tried at 1.0, 1.015, 0.985 and 1.03 of the density. Pages the memory guard refuses stay refused, with a reason (the memory condition belongs to task 5).
- Bounds: 2^20 glyphs and frame items a walk, 10,000 curve segments for a stroke click, 4096 ranges, 65,536 rectangles and 2^26 ranges times letters and drawings a selection lookup.

## Known limits, for the PR

- Several blank lines above the first text of a page share the top margin place, and the end of a `#set` line above a picture at the top of page 1 takes the picture's left edge (16 rule breaks of 1144 notes in the matrix).
- Home and End between the baselines of `cases` or a matrix can shift about 7 pt up or down on the same page line.
- A blank line inside a centred block starts at its leftmost centred line.
- A click exactly on a letter's edge can miss it by a rounding error.
- Letters hidden by `clip: true` take part in lines. Recased text whose length changes (`İ`) is off by a letter.
- `foreground:` defined through a `#let` and a break called through an alias are not recognised.

## Tests

Each topic has a red test commit before its fix. The sweep checks nine rules over five whole notes and seven generated ones; an ignored matrix runs them over 1144 generated notes (6 to 8 minutes in debug).
Green: `cargo test --locked` 551 passed, 3 ignored. Vitest 1500 passed. `spikes/slint-gate` 27 passed.
