//! Colours of the source, from `typst_syntax::highlight`. No Slint types.

use std::ops::Range;

use typst_syntax::SyntaxNode;
use typst_syntax::Tag;

pub fn spans(_root: &SyntaxNode, _within: Range<usize>) -> Vec<(Range<usize>, Tag)> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use typst_syntax::Source;

    #[test]
    fn a_walk_of_a_range_is_the_full_walk_cut_to_it() {
        let source = Source::detached("= Ab\n*c* #f(1) $x$");
        let all = [
            (0..4, Tag::Heading),
            (5..8, Tag::Strong),
            (9..10, Tag::Function),
            (10..11, Tag::Function),
            (11..12, Tag::Punctuation),
            (12..13, Tag::Number),
            (13..14, Tag::Punctuation),
            (15..16, Tag::MathDelimiter),
            (17..18, Tag::MathDelimiter),
        ];
        assert_eq!(spans(source.root(), 0..18), all);
        assert_eq!(
            spans(source.root(), 6..12),
            [
                (6..8, Tag::Strong),
                (9..10, Tag::Function),
                (10..11, Tag::Function),
                (11..12, Tag::Punctuation),
            ]
        );
    }
}
