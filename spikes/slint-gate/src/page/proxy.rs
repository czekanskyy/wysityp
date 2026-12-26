//! The proxy holds the source line with the caret. These are the pure parts of
//! turning its changes into edits of the document.

/// Replace `start..end` of the old text with `insert`. Offsets are bytes.
#[derive(Debug, PartialEq, Eq)]
pub struct Edit {
    pub start: usize,
    pub end: usize,
    pub insert: String,
}

/// The one edit that turns `old` into `new`: what is left between their common
/// prefix and their common suffix, on char boundaries.
pub fn difference(old: &str, new: &str) -> Option<Edit> {
    if old == new {
        return None;
    }
    let prefix: usize = old
        .chars()
        .zip(new.chars())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum();
    // The suffix is counted in what the prefix left, so the two never overlap.
    let suffix: usize = old[prefix..]
        .chars()
        .rev()
        .zip(new[prefix..].chars().rev())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum();
    Some(Edit {
        start: prefix,
        end: old.len() - suffix,
        insert: new[prefix..new.len() - suffix].to_string(),
    })
}

/// The bytes of the line that holds `at`, without its line break.
pub fn line_at(text: &str, at: usize) -> (usize, usize) {
    let start = text[..at].rfind('\n').map_or(0, |found| found + 1);
    let end = text[at..].find('\n').map_or(text.len(), |found| at + found);
    (start, end)
}

/// The place `column` characters into the line, or its end when it is shorter.
pub fn at_column(text: &str, line: (usize, usize), column: usize) -> usize {
    text[line.0..line.1]
        .char_indices()
        .nth(column)
        .map_or(line.1, |(found, _)| line.0 + found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(start: usize, end: usize, insert: &str) -> Option<Edit> {
        Some(Edit {
            start,
            end,
            insert: insert.to_string(),
        })
    }

    #[test]
    fn a_typed_letter_is_an_insert() {
        assert_eq!(difference("abd", "abcd"), edit(2, 2, "c"));
    }

    #[test]
    fn a_removed_letter_is_a_delete() {
        assert_eq!(difference("abcd", "abd"), edit(2, 3, ""));
    }

    #[test]
    fn a_changed_word_is_a_replacement() {
        assert_eq!(difference("to jest dom", "to był dom"), edit(3, 7, "był"));
    }

    #[test]
    fn polish_letters_with_a_common_first_byte_stay_whole() {
        // ą is C4 85 and ć is C4 87.
        assert_eq!(difference("zaą", "zać"), edit(2, 4, "ć"));
        // ó is C3 B3 and ł is C5 82, so offsets count two bytes each.
        assert_eq!(difference("żó", "żół"), edit(4, 4, "ł"));
    }

    #[test]
    fn equal_letters_beside_the_edit_are_not_counted_twice() {
        assert_eq!(difference("aa", "aaa"), edit(2, 2, "a"));
        assert_eq!(difference("aaa", "aa"), edit(2, 3, ""));
        assert_eq!(difference("abab", "ab"), edit(2, 4, ""));
    }

    #[test]
    fn the_same_text_is_no_edit() {
        assert_eq!(difference("ala", "ala"), None);
    }

    #[test]
    fn a_line_leaves_its_breaks_out() {
        assert_eq!(line_at("ab\ncd\n", 4), (3, 5));
        assert_eq!(line_at("ab\ncd\n", 2), (0, 2));
        assert_eq!(line_at("ab\ncd\n", 6), (6, 6));
    }

    #[test]
    fn a_column_counts_characters_and_stops_at_the_line_end() {
        assert_eq!(at_column("żó\nabc", (0, 4), 1), 2);
        assert_eq!(at_column("abc\nż", (4, 6), 5), 6);
    }
}
