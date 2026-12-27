# Fixes after review round 3, task 3 of spec 0027

Branch feat/typeset-page-rust-side, head 0c592b8 (pushed, gate green). Same rules as before: test first (a red assertion, committed before the fix), small commits by topic, break each new test once, no attribution, no push, no gate, no release build, no new dependency, page modules without Tauri. Check each claim in the code before you change anything; when the code disproves one, do not change it and give the evidence.

Most of round 2 holds. Two of its fixes made something else wrong (1 and 2) and one is not complete (3). After this only these fixes are checked again, so keep each change small and local: no rework of what already holds. I reproduced 1 to 5 with a throwaway test on 0c592b8.

Release at 0c592b8: caret median 4.0 to 4.8 ms, compile 28 to 35 ms. Do not make the caret slower.

## 0. The sweep first

It missed 1 to 3 because it asks for places without `near` and has one plain equation. Extend it before the fixes, and let it show them red:
- Rule 6: walking right offset by offset with the last place fed back as `near`, every step over a visible letter moves the caret, and the place of an offset where a letter starts is at that letter, except at a break with no space. The same walking left.
- Rule 7: a click under the last line of a page answers an offset of that page, unless nothing at all is drawn on the later pages.
- Run every rule over several notes, not one: the present one; a note with equations that start with a fraction, with a sum with limits, a matrix or `cases`, each followed by a short line, and with a table or a captioned figure alone on the last page; a two column note with columns of different length and with one line in the first; an English justified note with a header, a footer and a footnote whose paragraph goes on over the page break.
Whatever else that finds: fix it when it is small and an ordinary note meets it, else name it in the report.

## Wrong answers

1. **Right over a soft wrap does nothing** (`exact`). `#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n`: the place of 49 with `near` = the place of 48 is again the end of the upper line, right is the left edge of `b`. The space swallowed at the wrap is an ending letter of width 0. When a letter starts at the offset, a white space that ends there is no second place. Only a break with no space has two.
2. **A click under the text of an earlier page goes to the end of the note** (`nearest_end`), when the later pages hold only an equation, a table or a figure: `aaa\n#pagebreak()\n$ x $\n`, page 0, (10, 600) gives 23, right is 3. For a page that has lines to click, the end of the note is the answer only when every later page has no line and no picture or shape outside headers and footers. The rule for a page with no direct line stays.
3. **Down skips a short line after an equation that starts with a fraction or has limits** (`runs`). `<full lines>\n\n$ a/b = c $\n\nDalej\n\n<full lines>` with kept x 400: Down goes from `b` over `= c` and `Dalej`. A run does not end between two lines written in the same equation. Keep the limit for other lines, so that cells of a table stay apart.
4. **Columns whose lines start at one height are one run** (`runs`). `#set page(columns: 2)\na\n#colbreak()\nb\n\nc\n`: Down from `a` gives `c`, right is `b`. A run also ends where a column break of the source lies between two lines (you have `breaks_between`). Both directions.
5. **A blank line between two breaks** (`between`). `a\n#pagebreak()\n\n#pagebreak()\nb\n` at 15 gives page 2, right is page 1 (counted from 0), the top left. When a break lies between the offset and `next` as well, `next` does not count, and the page is the one of `prev` plus the breaks between.
6. **A picture in a footnote** counts as a neighbour outside it: `A#footnote[#rect(width: 1cm, height: 1cm)]\n\nB`. Ask `footnoted` for pictures too.
7. **Spaces after a picture** do not move the caret: `#image("a.svg")   `. Add their width at the size of the body text, held inside the page, as after a letter.
8. **A real hyphen at the end of a page taken for a repeated one** (`drop_repeated_hyphens`): the last body line of a page ends in an added hyphen, and a footnote written earlier is drawn next. Leave letters written in a footnote call, and page furniture, out of the comparison. `retain` in `exact` counts only an added letter that is still of the note.
9. **A click on a typed lone `-`** can lose its letter (`Probe`, `hyphen`): `#set page(footer: [Stopka])\n#table(columns: 2, [a], [-])\n`. Set it only for an empty range.
10. **A blank line in an indented block** gets the page's margin (`column_left`): `#block(inset: 1cm)[Tekst\n\nDalej]`. When the offset lies in a trailing block of a call, take the smallest left edge of the lines written in that block. If that is not small, say so and leave it: it is minor.

## Cost

11. `exact` with `near` counts the characters of the source range for every occurrence. A caret in a long comment inside `#f[#{ "a " * 4000 /* 200 KB */ }]` took 17 s in debug. Count once for each distinct range.
12. `between` finds the text size in a `Vec` for each letter. Use a map keyed by `to_bits()`, or compute the body size once for the shown document.
13. `Syntax::place` scans all children of the grandparent of every `columns:` argument. Only for a set rule or a call, only its target, and not after `columned` is known.
14. `last_end` finds the index of each line by `position`. Enumerate the lines once.
15. `rects` counts letters only, and `page_rects` also visits every picture for each range. Count both.

## At the end

The same checks as before, both spike commands included, `git status` clean, debug `caret_ms` before and after. In the report: for each point (0 to 15) the test commit and the fix commit, or the evidence for a rejection; the red runs; the breaks; what the wider sweep found and what you left.
