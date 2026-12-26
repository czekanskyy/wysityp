//! Where the caret goes on the shown page. `page_caret` answers only the start
//! of a run of text, so the frame of the page is walked for the glyph of the
//! caret's place. Task 5 of spec 0028 does this properly.

use std::collections::HashMap;

use typst_library::layout::{Frame, FrameItem, Point, Transform};
use typst_syntax::{Source, Span, SyntaxKind};

use crate::typst_engine::Engine;

/// Points on one page. `y` is the baseline and `size` the text size.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Caret {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub size: f64,
}

struct Walk<'a> {
    source: &'a Source,
    offset: usize,
    /// The start of each node met, and whether glyphs add their own offset.
    nodes: HashMap<Span, Option<(usize, bool)>>,
    /// The right edge of the glyph that ends at the offset.
    after: Option<(Point, f64)>,
    /// The left edge of the glyph that starts at the offset.
    before: Option<(Point, f64)>,
}

impl Walk<'_> {
    fn frame(&mut self, frame: &Frame, transform: Transform) {
        for (at, item) in frame.items() {
            match item {
                FrameItem::Group(group) => {
                    let inner = transform
                        .pre_concat(Transform::translate(at.x, at.y))
                        .pre_concat(group.transform);
                    self.frame(&group.frame, inner);
                }
                FrameItem::Text(text) => {
                    let mut pen = *at;
                    for glyph in &text.glyphs {
                        let advance = glyph.x_advance.at(text.size);
                        let (span, within) = glyph.span;
                        if let Some((start, adds)) = self.node(span) {
                            let start = start + if adds { usize::from(within) } else { 0 };
                            if start == self.offset {
                                let left = pen.transform(transform);
                                self.before = Some((left, text.size.to_pt()));
                            } else if start + glyph.range().len() == self.offset {
                                let mut right = pen;
                                right.x += advance;
                                self.after = Some((right.transform(transform), text.size.to_pt()));
                            }
                        }
                        pen.x += advance;
                    }
                }
                _ => {}
            }
        }
    }

    fn node(&mut self, span: Span) -> Option<(usize, bool)> {
        if span.id() != Some(self.source.id()) {
            return None;
        }
        let source = self.source;
        *self.nodes.entry(span).or_insert_with(|| {
            let node = source.find(span)?;
            let adds = matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
            Some((node.offset(), adds))
        })
    }
}

/// The caret of a note offset on the shown page of `revision`. The page that
/// `page_caret` names is looked at first, then the others from the last one,
/// which skips the outline.
pub fn locate(engine: &Engine, revision: u32, offset: u32) -> Option<Caret> {
    let shown = engine.shown().filter(|shown| shown.revision == revision)?;
    let source = shown.note_source()?.clone();
    let fallback = engine
        .page_caret(revision, offset, None)
        .ok()
        .and_then(|caret| caret.place);
    let pages = shown.document.pages();
    let hint = fallback.as_ref().map(|place| place.page as usize);
    let order = hint
        .into_iter()
        .chain((0..pages.len()).rev().filter(|&page| Some(page) != hint));
    let mut walk = Walk {
        source: &source,
        offset: offset as usize,
        nodes: HashMap::new(),
        after: None,
        before: None,
    };
    for page in order {
        let Some(shown_page) = pages.get(page) else {
            continue;
        };
        walk.frame(&shown_page.frame, Transform::identity());
        if let Some((point, size)) = walk.after.or(walk.before) {
            return Some(Caret {
                page: page as u32,
                x: point.x.to_pt(),
                y: point.y.to_pt(),
                size,
            });
        }
    }
    fallback.map(|place| Caret {
        page: place.page,
        x: place.x,
        // The place is the top of a caret, this wants its baseline.
        y: place.y + place.height * 0.78,
        size: 11.0,
    })
}
