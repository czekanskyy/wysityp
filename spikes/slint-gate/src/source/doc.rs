//! The document of the source editor: its text, caret and marks, and what a
//! change of the proxy means. No Slint types.

use typst_syntax::Source;

use crate::page::proxy::{Edit, difference, line_at};

/// `start..end` of the text was replaced by `len` bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Change {
    pub start: usize,
    pub end: usize,
    pub len: usize,
}

/// `old` source lines from line `first` on became `new` lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Lines {
    pub first: usize,
    pub old: usize,
    pub new: usize,
}

/// A diagnostic of the engine, as bytes of the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mark {
    pub start: usize,
    pub end: usize,
    pub error: bool,
}

/// A key that the document may take instead of the proxy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Key {
    Enter,
    Up,
    Down,
    PageUp,
    PageDown,
    Home,
    End,
    Left,
    Right,
    Backspace,
    Delete,
    Cut,
    Copy,
    SelectAll,
}

impl Key {
    /// The name the proxy gives it.
    pub fn named(name: &str) -> Option<Self> {
        Some(match name {
            "enter" => Self::Enter,
            "up" => Self::Up,
            "down" => Self::Down,
            "page-up" => Self::PageUp,
            "page-down" => Self::PageDown,
            "home" => Self::Home,
            "end" => Self::End,
            "left" => Self::Left,
            "right" => Self::Right,
            "backspace" => Self::Backspace,
            "delete" => Self::Delete,
            "cut" => Self::Cut,
            "copy" => Self::Copy,
            "select-all" => Self::SelectAll,
            _ => return None,
        })
    }
}

/// Whether the selection reaches out of this line.
pub fn crosses(line: (usize, usize), anchor: usize, caret: usize) -> bool {
    anchor.min(caret) < line.0 || anchor.max(caret) > line.1
}

/// The anchor and the cursor of the proxy, which holds `line`: the part of the
/// selection inside it, in the same direction.
pub fn proxy_selection(line: (usize, usize), anchor: usize, caret: usize) -> (usize, usize) {
    (anchor.clamp(line.0, line.1) - line.0, caret - line.0)
}

/// The edit of the document that a proxy holding `proxy` means. With a
/// selection the proxy has only its part in the caret's line selected, so what
/// was typed is what stands between the parts that were not selected, and it
/// replaces the whole selection. A common prefix and suffix would not do: `x`
/// typed over a selected `xyz` looks like a deletion of `yz`.
pub fn proxy_change(text: &str, anchor: usize, caret: usize, proxy: &str) -> Option<Edit> {
    let line = line_at(text, caret);
    let old = &text[line.0..line.1];
    let (from, to) = proxy_selection(line, anchor, caret);
    let (before, after) = (&old[..from.min(to)], &old[from.max(to)..]);
    let typed = proxy
        .strip_prefix(before)
        .and_then(|rest| rest.strip_suffix(after));
    match typed {
        Some(typed) if anchor != caret => Some(Edit {
            start: anchor.min(caret),
            end: anchor.max(caret),
            insert: typed.to_string(),
        }),
        // An insert at the caret, also among equal letters.
        Some(typed) => (!typed.is_empty()).then(|| Edit {
            start: caret,
            end: caret,
            insert: typed.to_string(),
        }),
        None => difference(old, proxy).map(|edit| Edit {
            start: line.0 + edit.start,
            end: line.0 + edit.end,
            insert: edit.insert,
        }),
    }
}

/// Whether the document takes a key, and the proxy does not: one that leaves
/// the line, or that meets a selection the proxy has only a part of.
pub fn takes(key: Key, line: (usize, usize), anchor: usize, caret: usize) -> bool {
    let crossing = crosses(line, anchor, caret);
    match key {
        Key::Left => crossing || caret == line.0,
        Key::Right => crossing || caret == line.1,
        Key::Backspace => crossing || (anchor == caret && caret == line.0),
        Key::Delete => crossing || (anchor == caret && caret == line.1),
        // Not decided yet.
        Key::Cut | Key::Copy | Key::SelectAll => false,
        _ => true,
    }
}

/// Where the two ends of a mark go when the text changes. Text typed at its
/// start comes before it, at its end after it.
fn moved(mark: Mark, change: Change) -> Mark {
    let Change { start, end, len } = change;
    let shifted = |at: usize| at + len - (end - start);
    let from = if mark.start >= end {
        shifted(mark.start)
    } else if mark.start <= start {
        mark.start
    } else {
        start + len
    };
    let to = if mark.end <= start {
        mark.end
    } else if mark.end >= end {
        shifted(mark.end)
    } else {
        start
    };
    Mark {
        start: from,
        end: to,
        ..mark
    }
}

/// Move the marks with a change. One whose text is gone goes away.
pub fn move_marks(marks: &mut Vec<Mark>, change: Change) {
    for mark in marks.iter_mut() {
        *mark = moved(*mark, change);
    }
    marks.retain(|mark| mark.start < mark.end);
}

/// An empty range covers the character after it, or the one before it at the
/// end of a line. An empty line has none.
fn widen(text: &str, mark: Mark) -> Option<Mark> {
    if mark.start < mark.end {
        return Some(mark);
    }
    let at = mark.start;
    let (start, end) = match text[at..].chars().next().filter(|&next| next != '\n') {
        Some(next) => (at, at + next.len_utf8()),
        None => {
            let before = text[..at].chars().next_back().filter(|&c| c != '\n')?;
            (at - before.len_utf8(), at)
        }
    };
    Some(Mark { start, end, ..mark })
}

pub struct Doc {
    /// The truth. Parsed again only where an edit reaches.
    source: Source,
    pub caret: usize,
    /// The other end of the selection. The caret when there is none.
    pub anchor: usize,
    pub marks: Vec<Mark>,
    /// The number of the last edit.
    number: u64,
    /// The edits that no answer of the engine has covered yet.
    log: Vec<(u64, Change)>,
}

impl Doc {
    pub fn new(text: &str) -> Self {
        Self {
            source: Source::detached(text),
            caret: 0,
            anchor: 0,
            marks: Vec::new(),
            number: 0,
            log: Vec::new(),
        }
    }

    /// A document whose edits are numbered from `number` on, so that an answer
    /// for the note before it can be told apart.
    pub fn starting(text: &str, number: u64) -> Self {
        Self {
            number,
            ..Self::new(text)
        }
    }

    pub fn text(&self) -> &str {
        self.source.text()
    }

    pub fn source(&self) -> &Source {
        &self.source
    }

    pub fn number(&self) -> u64 {
        self.number
    }

    /// The selection, start first.
    pub fn selection(&self) -> (usize, usize) {
        (self.anchor.min(self.caret), self.anchor.max(self.caret))
    }

    /// Replace a range. Line breaks become `\n`, as in the fixture. The caret
    /// is left to the caller.
    pub fn replace(&mut self, start: usize, end: usize, with: &str) -> Lines {
        let with = with.replace("\r\n", "\n").replace('\r', "\n");
        let breaks = |text: &str| text.bytes().filter(|&byte| byte == b'\n').count();
        let lines = Lines {
            first: breaks(&self.text()[..start]),
            old: breaks(&self.text()[start..end]) + 1,
            new: breaks(&with) + 1,
        };
        self.source.edit(start..end, &with);
        let change = Change {
            start,
            end,
            len: with.len(),
        };
        self.number += 1;
        self.log.push((self.number, change));
        move_marks(&mut self.marks, change);
        lines
    }

    /// Take the marks of the text as it was after edit `number`, moved through
    /// the edits made since.
    pub fn answered(&mut self, number: u64, marks: Vec<Mark>) {
        self.log.retain(|&(edit, _)| edit > number);
        let marks = marks.into_iter().filter_map(|mark| {
            let empty = mark.start == mark.end;
            let mark = self
                .log
                .iter()
                .fold(mark, |mark, &(_, change)| moved(mark, change));
            // The end of an empty range does not go past its start.
            let mark = Mark {
                end: if empty { mark.start } else { mark.end },
                ..mark
            };
            (empty || mark.start < mark.end).then_some(mark)
        });
        let marks: Vec<Mark> = marks.collect();
        self.marks = marks
            .into_iter()
            .filter_map(|mark| widen(self.source.text(), mark))
            .collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Lines at bytes 0..2, 3..10 and 11..13. ą is 2 bytes.
    const TEXT: &str = "ab\nząb cd\nef";

    fn edit(start: usize, end: usize, insert: &str) -> Option<Edit> {
        Some(Edit {
            start,
            end,
            insert: insert.to_string(),
        })
    }

    #[test]
    fn a_change_of_the_proxy_without_a_selection_is_an_edit_of_its_line() {
        // The caret stands after ą.
        assert_eq!(proxy_change(TEXT, 6, 6, "ząęb cd"), edit(6, 6, "ę"));
        assert_eq!(proxy_change(TEXT, 6, 6, "zb cd"), edit(4, 6, ""));
        assert_eq!(proxy_change(TEXT, 6, 6, "ząb cd"), None);
    }

    #[test]
    fn a_letter_typed_over_a_selection_in_the_line_replaces_it() {
        // "cd" is selected.
        assert_eq!(proxy_change(TEXT, 8, 10, "ząb ż"), edit(8, 10, "ż"));
    }

    #[test]
    fn a_letter_typed_over_a_selection_across_lines_replaces_all_of_it() {
        // From after "a" to after "z": the proxy has only "z" selected.
        assert_eq!(proxy_change(TEXT, 1, 4, "xąb cd"), edit(1, 4, "x"));
        // The caret before the anchor: "b cd", the break and "e" are selected.
        assert_eq!(proxy_change(TEXT, 12, 6, "ząó"), edit(6, 12, "ó"));
        // The letter typed is the one selected, so the proxy does not change.
        assert_eq!(proxy_change(TEXT, 1, 4, "ząb cd"), edit(1, 4, "z"));
        // Nothing of this line is selected.
        assert_eq!(proxy_change(TEXT, 1, 3, "qząb cd"), edit(1, 3, "q"));
    }

    #[test]
    fn x_typed_over_a_selected_xyz_types_x() {
        assert_eq!(proxy_change("xyz", 0, 3, "x"), edit(0, 3, "x"));
    }

    #[test]
    fn the_proxy_selects_its_part_of_the_selection_towards_the_caret() {
        // Anchor in the line before, the caret after "z".
        assert_eq!(proxy_selection((3, 10), 1, 4), (0, 1));
        // Anchor in the line after: the whole end of the line, backwards.
        assert_eq!(proxy_selection((3, 10), 12, 6), (7, 3));
        // Inside the line, backwards.
        assert_eq!(proxy_selection((3, 10), 9, 8), (6, 5));
    }

    #[test]
    fn the_document_takes_only_the_keys_that_leave_the_line() {
        let line = (3, 10);
        for key in [Key::Enter, Key::Up, Key::Down, Key::Home, Key::End] {
            assert!(takes(key, line, 6, 6), "{key:?}");
        }
        assert!(takes(Key::PageUp, line, 6, 6));
        assert!(takes(Key::PageDown, line, 6, 6));
        for key in [Key::Left, Key::Right, Key::Backspace, Key::Delete] {
            assert!(!takes(key, line, 6, 6), "{key:?}");
            // With a selection across lines the document takes them all.
            assert!(takes(key, line, 1, 6), "{key:?}");
        }
        assert!(takes(Key::Left, line, 3, 3));
        assert!(takes(Key::Backspace, line, 3, 3));
        assert!(!takes(Key::Right, line, 3, 3));
        assert!(takes(Key::Right, line, 10, 10));
        assert!(takes(Key::Delete, line, 10, 10));
        assert!(!takes(Key::Left, line, 10, 10));
        // A selection inside the line is deleted by the proxy.
        assert!(!takes(Key::Backspace, line, 6, 3));
        assert!(!takes(Key::Delete, line, 6, 10));
    }

    #[test]
    fn a_selection_across_lines_is_not_left_to_the_proxy_to_cut_or_copy() {
        let line = (3, 10);
        for key in [Key::Cut, Key::Copy] {
            // The proxy has only a part of it selected, or nothing.
            assert!(takes(key, line, 1, 6), "{key:?}");
            assert!(takes(key, line, 1, 3), "{key:?}");
            assert!(!takes(key, line, 6, 10), "{key:?}");
        }
    }

    #[test]
    fn the_document_selects_the_whole_line() {
        // The proxy would select its line and leave a selection across lines
        // in the document as it was.
        assert!(takes(Key::SelectAll, (3, 10), 1, 6));
        assert!(takes(Key::SelectAll, (3, 10), 6, 6));
    }

    fn mark(start: usize, end: usize) -> Mark {
        Mark {
            start,
            end,
            error: true,
        }
    }

    /// The range of the word "błąd" in "ża błąd tu" after a change.
    fn moved(start: usize, end: usize, len: usize) -> Vec<Mark> {
        let mut marks = vec![mark(4, 10)];
        move_marks(&mut marks, Change { start, end, len });
        marks
    }

    #[test]
    fn a_mark_moves_with_text_typed_before_it_and_grows_with_text_inside() {
        assert_eq!(moved(0, 0, 2), [mark(6, 12)]);
        // At its start the text is before it.
        assert_eq!(moved(4, 4, 1), [mark(5, 11)]);
        assert_eq!(moved(7, 7, 2), [mark(4, 12)]);
        // At its end the text is after it.
        assert_eq!(moved(10, 10, 1), [mark(4, 10)]);
    }

    #[test]
    fn a_delete_shrinks_a_mark_and_removes_it_with_all_its_text() {
        assert_eq!(moved(3, 5, 0), [mark(3, 8)]);
        assert_eq!(moved(9, 11, 0), [mark(4, 9)]);
        assert_eq!(moved(3, 11, 0), []);
        assert_eq!(moved(4, 10, 0), []);
    }

    #[test]
    fn marks_of_an_older_text_are_moved_through_the_edits_since() {
        let mut doc = Doc::new("ża błąd tu");
        let compiled = doc.number();
        doc.replace(0, 0, "ę");
        let second = doc.number();
        // Inside "błąd", which is now at 6..12.
        doc.replace(9, 9, "xx");
        doc.answered(compiled, vec![mark(4, 10)]);
        assert_eq!(doc.marks, [mark(6, 14)]);
        // An answer for the later text goes only through the last edit.
        doc.answered(second, vec![mark(6, 12)]);
        assert_eq!(doc.marks, [mark(6, 14)]);
    }

    #[test]
    fn an_empty_mark_covers_one_character() {
        let mut doc = Doc::new("żą\nb");
        // At "ą", at the end of the first line, and at the end of the text.
        doc.answered(0, vec![mark(2, 2), mark(4, 4), mark(6, 6)]);
        assert_eq!(doc.marks, [mark(2, 4), mark(2, 4), mark(5, 6)]);
    }

    #[test]
    fn a_replace_says_which_source_lines_changed() {
        let mut doc = Doc::new(TEXT);
        // From inside line 0 to inside line 2, with one break.
        let lines = doc.replace(1, 12, "ę\r\nó");
        assert_eq!(doc.text(), "aę\nóf");
        assert_eq!(
            lines,
            Lines {
                first: 0,
                old: 3,
                new: 2
            }
        );
    }
}
