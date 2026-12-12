# Review, fix/editor-and-a11y-from-tests and fix/file-safety, 2026-12-12

**Reviewed by**: Grok Build, read only, a different model family from the author (Codex had no credits left)
**Scope**: the four fixes for the bugs the feature 4 and 6 tests found (`fix/editor-and-a11y-from-tests`), and the two fixes for observations O2 and O3 from the spec 0021 desktop verify (`fix/file-safety`)
**Verdict**: one major and one minor, both fixed before merge

## Findings

### Major, fixed: the formula step still caught End, Home, Ctrl+A and clicks at a line edge

The first fix narrowed the `mathSelection` transaction filter to a move from one edge of a formula exactly to the other. End from the opening `$` of a formula that ends the line lands exactly on the far edge, so it was still pulled inside. The same happened with Home, with Shift+End and Shift+Home, with a click on the far edge, and with Ctrl+A in a note that is one formula.

Looking closer showed that the filter was never needed for arrows. The editor uses `basicSetup`, so Left and Right run CodeMirror's `moveByChar`, which steps one character at a time (no `atomicRanges` are registered) and so walks into a formula on its own. The filter and its helper `mathArrowTarget` are removed. New tests press the real Left and Right keys next to a formula, and check End, Home, Ctrl+A and a click on the far edge of a formula at a line edge.

### Minor, fixed: a case only note rename left its assets folder in the old casing

Renaming `Lista.typ` to `lista.typ` rewrote quoted `Lista.assets/` paths in the note to `lista.assets/`, but the folder kept its old name, because both names point at the same directory. The folder now takes the new casing too, with a test.

### Nits

- The End test started at offset 0 with the formula in the middle of the line, so it missed the edge case above. It is now covered.
- A test comment said Right skips the widget in one step. It does not; the comment is corrected.

## Checked and holding

- Point widgets built with `Decoration.set(points, true)` keep the order and sides the range builder needs, and the formula preview still draws after an inline chip at the same position.
- The segmented control moves focus only after the value changed, so a refused change keeps focus.
- Each new forced colours selector outranks the `outline: none` rule it answers.
- The unchanged note check runs after the conflict check, so an outside change is still refused. A forced save with the same bytes skips the write and keeps the baseline, a missing file or a link is never treated as a match, and line endings are applied before the bytes are compared.
- A case only rename cannot leave the opened folder, a real move into a child is still refused, and baselines, recents and stored session paths follow the new spelling.
