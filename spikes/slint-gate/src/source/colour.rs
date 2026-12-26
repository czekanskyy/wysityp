//! Colours of the source, from `typst_syntax::highlight`. No Slint types.

use std::ops::Range;

use typst_syntax::{LinkedNode, SyntaxNode, Tag, highlight};

/// The tagged nodes that meet `within`, cut to it, a node before the ones
/// inside it. The tree is walked only where it meets the range.
pub fn spans(root: &SyntaxNode, within: Range<usize>) -> Vec<(Range<usize>, Tag)> {
    let mut found = Vec::new();
    walk(&LinkedNode::new(root), &within, &mut found);
    found
}

fn walk(node: &LinkedNode, within: &Range<usize>, found: &mut Vec<(Range<usize>, Tag)>) {
    let range = node.range();
    if range.end <= within.start || range.start >= within.end {
        return;
    }
    if let Some(tag) = highlight(node) {
        let cut = range.start.max(within.start)..range.end.min(within.end);
        found.push((cut, tag));
    }
    for child in node.children() {
        walk(&child, within, found);
    }
}

pub const TEXT: [u8; 3] = [0x1f, 0x23, 0x28];
pub const ERROR: [u8; 3] = [0xb4, 0x23, 0x18];
pub const WARNING: [u8; 3] = [0x8a, 0x5c, 0x00];
/// The line numbers, `--color-text-faint` of the light theme.
pub const FAINT: [u8; 3] = [0x8a, 0x8f, 0x98];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Style {
    pub colour: [u8; 3],
    pub bold: bool,
    pub italic: bool,
}

pub const PLAIN: Style = Style {
    colour: TEXT,
    bold: false,
    italic: false,
};

/// What a tag adds to the style around it, in the light colours of
/// `src/styles/editor.css`.
fn styled(style: Style, tag: Tag) -> Style {
    let colour = |hex: u32| {
        let [_, red, green, blue] = hex.to_be_bytes();
        Style {
            colour: [red, green, blue],
            ..style
        }
    };
    match tag {
        Tag::Comment => Style {
            italic: true,
            ..colour(0x7c828d)
        },
        Tag::Punctuation => colour(0x767d87),
        Tag::Escape => colour(0x986801),
        Tag::Strong => Style {
            bold: true,
            ..style
        },
        Tag::Emph => Style {
            italic: true,
            ..style
        },
        Tag::Link => colour(0x2a4fbf),
        Tag::Raw => colour(0x3b2f63),
        Tag::Label | Tag::Ref => colour(0x01759e),
        Tag::Heading => Style {
            bold: true,
            ..colour(0xb8332a)
        },
        Tag::ListMarker => colour(0x878c94),
        Tag::ListTerm => Style {
            bold: true,
            ..style
        },
        Tag::MathDelimiter => colour(0xa626a4),
        Tag::MathOperator | Tag::MathGroupingParens => colour(0x7c3aad),
        Tag::Keyword => colour(0xa626a4),
        Tag::Operator => colour(0x01759e),
        Tag::Number => colour(0x986801),
        Tag::String => colour(0x377c37),
        Tag::Function => colour(0x3566d6),
        Tag::Interpolated => colour(0x2f3540),
        Tag::Error => colour(0xb42318),
    }
}

/// The styled parts of the line at `line`, as ranges of the line, from the
/// spans of a walk that covers it. What is plain is left out.
pub fn line_styles(
    line: Range<usize>,
    spans: &[(Range<usize>, Tag)],
) -> Vec<(Range<usize>, Style)> {
    let mut bytes = vec![PLAIN; line.len()];
    for (range, tag) in spans {
        let start = range.start.max(line.start);
        let end = range.end.min(line.end);
        for at in start..end {
            bytes[at - line.start] = styled(bytes[at - line.start], *tag);
        }
    }
    let mut parts: Vec<(Range<usize>, Style)> = Vec::new();
    for (at, &style) in bytes.iter().enumerate() {
        match parts.last_mut() {
            Some((range, last)) if range.end == at && *last == style => range.end += 1,
            _ if style != PLAIN => parts.push((at..at + 1, style)),
            _ => {}
        }
    }
    parts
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
