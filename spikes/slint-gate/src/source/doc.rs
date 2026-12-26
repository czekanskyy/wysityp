//! The document of the source editor: its text, caret and marks, and what a
//! change of the proxy means. No Slint types.

use crate::page::proxy::Edit;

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
}

pub fn proxy_selection(_line: (usize, usize), _anchor: usize, _caret: usize) -> (usize, usize) {
    (0, 0)
}

pub fn proxy_change(_text: &str, _anchor: usize, _caret: usize, _proxy: &str) -> Option<Edit> {
    None
}

pub fn takes(_key: Key, _line: (usize, usize), _anchor: usize, _caret: usize) -> bool {
    false
}

pub fn move_marks(_marks: &mut Vec<Mark>, _change: Change) {}

pub struct Doc {
    text: String,
    pub caret: usize,
    pub anchor: usize,
    pub marks: Vec<Mark>,
}

impl Doc {
    pub fn new(text: &str) -> Self {
        Self {
            text: text.to_string(),
            caret: 0,
            anchor: 0,
            marks: Vec::new(),
        }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn number(&self) -> u64 {
        0
    }

    pub fn replace(&mut self, _start: usize, _end: usize, _with: &str) -> Lines {
        Lines {
            first: 0,
            old: 0,
            new: 0,
        }
    }

    pub fn answered(&mut self, _number: u64, _marks: Vec<Mark>) {}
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
