//! Places between the typeset page and the note source (spec 0027).
//!
//! Offsets are UTF 8 bytes in the compiled source, lengths are points and
//! page numbers count from 0.

use std::borrow::Cow;
use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::{Arc, OnceLock};

use serde::{Deserialize, Serialize};
use specta::Type;
use typst_layout::PagedDocument;
use typst_library::foundations::{Content, StyleChain};
use typst_library::introspection::{Location, Tag};
use typst_library::layout::{Abs, Frame, FrameItem, Point, Size, Transform};
use typst_library::model::{Destination, EnumElem, FootnoteEntry, ListElem};
use typst_library::pdf::{ArtifactElem, ArtifactKind, PdfMarkerTag, PdfMarkerTagKind};
use typst_library::text::{FontInstance, Glyph, TextItem};
use typst_library::visualize::{Curve, CurveItem, FillRule, FixedStroke, Geometry, Shape};
use typst_syntax::{FileId, LinkedNode, Source, Span, SyntaxKind, VirtualRoot, ast};

/// A point on one page.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PagePlace {
    pub page: u32,
    pub x: f64,
    pub y: f64,
}

/// A range of bytes of the note source.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
pub struct SourceRange {
    pub start: u32,
    pub end: u32,
}

/// Where the caret is drawn. `y` is its top.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
pub struct CaretPlace {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub height: f64,
}

/// What a note offset is on the page.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PageCaret {
    pub place: Option<CaretPlace>,
    /// The code around the offset, when it is not direct text.
    pub code: Option<SourceRange>,
}

/// What a click on the page found. At most one of `offset` and `file` is set.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PageHit {
    /// A place in the note.
    pub offset: Option<u32>,
    /// The other file the clicked text comes from.
    pub file: Option<String>,
    /// The web address of a clicked link.
    pub link: Option<String>,
    /// The place in the document a clicked link leads to.
    pub target: Option<PagePlace>,
    /// The code around `offset`.
    pub code: Option<SourceRange>,
}

/// One move of the caret by the lines of the page.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum MoveStep {
    Up,
    Down,
    LineStart,
    LineEnd,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PageMove {
    pub offset: u32,
    /// The horizontal place to keep for the next move.
    pub x: f64,
    pub place: Option<CaretPlace>,
}

/// One rectangle of a selection.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
pub struct PageRect {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The byte order mark of a note, which the page counts in its offsets and
/// the compiled source does not have. Every offset that goes out to the page
/// or comes in from it is moved here.
#[derive(Debug, Clone, Copy, Default)]
pub struct Mark(u32);

impl Mark {
    const BOM: char = '\u{feff}';

    pub fn of(source: &str) -> Self {
        Self(if source.starts_with(Self::BOM) {
            Self::BOM.len_utf8() as u32
        } else {
            0
        })
    }

    /// The source without the mark, as Typst reads it.
    pub fn strip(source: &str) -> &str {
        source.strip_prefix(Self::BOM).unwrap_or(source)
    }

    /// An offset of the page as one of the compiled source.
    fn inward(self, offset: u32) -> u32 {
        offset.saturating_sub(self.0)
    }

    pub fn outward(self, offset: u32) -> u32 {
        offset.saturating_add(self.0)
    }

    pub fn range(self, range: Range<usize>) -> SourceRange {
        SourceRange {
            start: self.outward(range.start as u32),
            end: self.outward(range.end as u32),
        }
    }

    fn caret(self, mut caret: PageCaret) -> PageCaret {
        caret.code = caret
            .code
            .map(|code| self.range(code.start as usize..code.end as usize));
        caret
    }
}

/// The outermost code expression that holds the offset, or none in direct
/// text. An offset right before or right after an element is not inside it.
pub fn code_at(source: &Source, offset: usize) -> Option<Range<usize>> {
    code_in_markup(&LinkedNode::new(source.root()), offset)
}

fn code_in_markup(markup: &LinkedNode, offset: usize) -> Option<Range<usize>> {
    let mut hash = None;
    for child in markup.children() {
        let kind = child.kind();
        if kind == SyntaxKind::Hash {
            hash = Some(child.range());
            continue;
        }
        let range = child.range();
        let marked = hash.take();
        let start = marked.as_ref().map_or(range.start, |hash| hash.start);
        // A `$`, `#` or backtick just typed, which does not parse yet.
        let unfinished = child.diagnosis().errors
            && (marked.is_some()
                || matches!(
                    kind,
                    SyntaxKind::Equation | SyntaxKind::Raw | SyntaxKind::Error
                ));
        if unfinished && start < offset && offset == range.end {
            return Some(start..range.end);
        }
        if offset <= start || offset >= range.end {
            continue;
        }
        let whole = Some(start..range.end);
        return match kind {
            SyntaxKind::FuncCall if marked.is_some() => match trailing_markup(&child, offset) {
                Some(markup) => code_in_markup(&markup, offset),
                None => whole,
            },
            _ if marked.is_some() => whole,
            SyntaxKind::Strong
            | SyntaxKind::Emph
            | SyntaxKind::Heading
            | SyntaxKind::ListItem
            | SyntaxKind::EnumItem
            | SyntaxKind::TermItem => child
                .children()
                .filter(|part| part.kind() == SyntaxKind::Markup)
                .find_map(|part| code_in_markup(&part, offset)),
            SyntaxKind::Text
            | SyntaxKind::Space
            | SyntaxKind::Parbreak
            | SyntaxKind::Linebreak
            | SyntaxKind::Escape
            | SyntaxKind::Shorthand
            | SyntaxKind::SmartQuote
            | SyntaxKind::Link => None,
            _ => whole,
        };
    }
    // A `#` with nothing after it.
    hash.filter(|hash| hash.end == offset)
}

/// The markups of the `[...]` arguments after the parentheses of a call,
/// none for one that makes a table, a grid or a figure.
fn trailing_blocks<'a>(call: &LinkedNode<'a>) -> Vec<LinkedNode<'a>> {
    let Some(mut callee) = call.children().next() else {
        return Vec::new();
    };
    while matches!(
        callee.kind(),
        SyntaxKind::FieldAccess | SyntaxKind::FuncCall
    ) {
        let Some(inner) = callee.children().next() else {
            break;
        };
        callee = inner;
    }
    let args = call
        .children()
        .find(|child| child.kind() == SyntaxKind::Args);
    let (Some(args), false) = (
        args,
        matches!(callee.leaf_text().as_str(), "table" | "grid" | "figure"),
    ) else {
        return Vec::new();
    };
    let mut open = false;
    let mut blocks = Vec::new();
    for child in args.children() {
        match child.kind() {
            SyntaxKind::LeftParen => open = true,
            SyntaxKind::RightParen => open = false,
            SyntaxKind::ContentBlock if !open => blocks.extend(
                child
                    .children()
                    .find(|part| part.kind() == SyntaxKind::Markup),
            ),
            _ => {}
        }
    }
    blocks
}

/// The markup of the innermost trailing block of a call that holds the offset.
fn block_around(source: &Source, offset: usize) -> Option<Range<usize>> {
    let mut node = LinkedNode::new(source.root());
    let mut found = None;
    loop {
        if node.kind() == SyntaxKind::FuncCall
            && let Some(markup) = trailing_markup(&node, offset)
        {
            found = Some(markup.range());
        }
        let held = node.children().find(|child| {
            let range = child.range();
            range.start <= offset && offset < range.end
        });
        match held {
            Some(child) => node = child,
            None => return found,
        }
    }
}

/// The markup of the trailing `[...]` argument that holds the offset.
fn trailing_markup<'a>(call: &LinkedNode<'a>, offset: usize) -> Option<LinkedNode<'a>> {
    trailing_blocks(call).into_iter().find(|block| {
        let range = block.range();
        range.start <= offset && offset <= range.end
    })
}

/// The baseline distance of two lines, the space above a baseline and below
/// it, each as a part of the text size. Libertinus Serif with Typst's
/// default leading.
const LINE: f64 = 1.309;
const ASCENDER: f64 = 0.894;
const DESCENDER: f64 = 0.246;
const CAP_HEIGHT: f64 = 0.658;
/// How many of the last page lines a letter can join.
const LOOK_BACK: usize = 64;
/// The most glyphs and other frame items one walk of a document visits.
/// Frames that Typst shares unfold here, so a small note can ask for many
/// millions. The 30 page fixture has 64,000 letters: this is sixteen times
/// as much, and about 20 MB of letters.
const MAX_WALKED: usize = 1 << 20;
/// The most bytes of text nodes one walk looks through for where drawn text
/// is written. Text drawn in source order is found where the last one ended.
const MAX_SEARCHED: usize = 1 << 22;
/// The most curve segments a stroke may have to be a click target.
const MAX_SEGMENTS: usize = 10_000;
/// How much more a point above or below a line counts than one beside it,
/// when a click looks for the nearest line.
const UPRIGHT: f64 = 4.0;
/// The most ranges one selection lookup takes, far over the few hundred a
/// spelling check of a visible page needs, and the most rectangles it answers.
const MAX_RANGES: usize = 4096;
const MAX_RECTS: usize = 1 << 16;
const MAX_RECT_WORK: usize = 1 << 26;
/// The width of a space of the body text, as a part of its size.
const SPACE: f64 = 0.25;
/// The text size of an empty note.
const SIZE: f64 = 11.0;
/// The longest stroke width and side, in points, a click is tested against.
const MAX_STROKED: f64 = 1e7;

/// Where the letters of a run came from.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Origin {
    /// Bytes of the note.
    Note,
    /// Another file.
    Other,
    /// Made by Typst, such as a page number or a list marker.
    Generated,
}

/// What a run of letters shares. Lengths are in the coordinates of its frame.
#[derive(Debug, Clone, Copy)]
struct Run {
    /// From the coordinates of the frame to the page, and back.
    to_page: Transform,
    back: Transform,
    baseline: f32,
    size: f32,
    ascender: f32,
    descender: f32,
    origin: Origin,
    /// Not inside a code expression.
    direct: bool,
    /// Written where it is drawn, not in a `#let`, `#set` or `#show`.
    placed: bool,
    /// In a page header, footer, background or foreground.
    furniture: bool,
    /// The place of an empty item or heading, which draws nothing.
    empty: bool,
    /// White space of the source.
    gap: bool,
    /// Its letters count their own bytes, not those of their whole node.
    text: bool,
}

/// One letter. A page can hold a great many, so it stays small.
#[derive(Debug, Clone, Copy)]
struct Letter {
    x: f32,
    width: f32,
    /// Bytes of the note, when its run is from there.
    start: u32,
    end: u32,
    run: u32,
}

impl Letter {
    fn range(&self) -> Range<usize> {
        self.start as usize..self.end as usize
    }

    /// Whether this is the hyphen of a break, drawn and yet of no bytes.
    fn added(&self) -> bool {
        self.start == self.end && self.width > 0.0
    }
}

/// A drawn image, or a shape that a call draws.
struct Picture {
    to_page: Transform,
    at: Point,
    size: Size,
    /// The bytes of the note that made it, when the note did.
    source: Option<Range<usize>>,
    /// An image, which takes part in lines and selections as a letter does.
    image: bool,
    /// How many letters were drawn before it.
    after: usize,
    furniture: bool,
}

impl Picture {
    fn bounds(&self) -> Bounds {
        let (x, y) = (self.at.x.to_pt(), self.at.y.to_pt());
        Bounds::around(
            self.to_page,
            x,
            y,
            x + self.size.x.to_pt(),
            y + self.size.y.to_pt(),
        )
    }
}

/// A box on a page, in points.
#[derive(Debug, Clone, Copy)]
struct Bounds {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl Bounds {
    fn around(t: Transform, x0: f64, y0: f64, x1: f64, y1: f64) -> Self {
        let mut bounds = Self {
            left: f64::INFINITY,
            top: f64::INFINITY,
            right: f64::NEG_INFINITY,
            bottom: f64::NEG_INFINITY,
        };
        for (x, y) in [(x0, y0), (x1, y0), (x0, y1), (x1, y1)] {
            let point = point(x, y).transform(t);
            bounds.add(Self {
                left: point.x.to_pt(),
                top: point.y.to_pt(),
                right: point.x.to_pt(),
                bottom: point.y.to_pt(),
            });
        }
        bounds
    }

    fn add(&mut self, other: Self) {
        self.left = self.left.min(other.left);
        self.top = self.top.min(other.top);
        self.right = self.right.max(other.right);
        self.bottom = self.bottom.max(other.bottom);
    }
}

fn point(x: f64, y: f64) -> Point {
    Point::new(Abs::pt(x), Abs::pt(y))
}

impl Run {
    /// The box of a letter on the page.
    fn bounds(&self, letter: &Letter) -> Bounds {
        let (x, baseline) = (f64::from(letter.x), f64::from(self.baseline));
        Bounds::around(
            self.to_page,
            x,
            baseline - f64::from(self.ascender),
            x + f64::from(letter.width),
            baseline + f64::from(self.descender),
        )
    }

    /// The baseline on the page under this place along a letter.
    fn baseline_at(&self, x: f32) -> f64 {
        let at = point(f64::from(x), f64::from(self.baseline)).transform(self.to_page);
        at.y.to_pt()
    }
}

/// One drawn line that holds text of the note.
struct Line {
    /// Indexes of its letters among those of the page, as drawn.
    items: Vec<usize>,
    /// Spaces of the note where the line wraps, which are not an end of it.
    trail: Vec<usize>,
    /// Around everything on it.
    bounds: Bounds,
    /// The left edge of its first letter of the note.
    note_left: f64,
    /// The right edge of what is not a space.
    right: f64,
    baseline: f64,
    size: f64,
    /// How many letters were drawn before the first thing on it.
    first: usize,
    furniture: bool,
    /// The furthest end of its letters of the note.
    reached: Option<usize>,
    /// The same, of those written where they are drawn.
    written: Option<usize>,
}

/// Something that takes part in building lines.
struct Thing {
    bounds: Bounds,
    baseline: f64,
    size: f64,
    furniture: bool,
    /// The letter it is, when it is one.
    letter: Option<usize>,
    /// How many letters were drawn before it.
    order: usize,
    /// Its bytes of the note, when it is a letter of the note.
    note: Option<Range<usize>>,
    /// Written where it is drawn, so that its bytes tell where it comes.
    placed: bool,
    /// A space of the note.
    space: bool,
}

/// The lines being built, and the order they were last written to.
#[derive(Default)]
struct Lines {
    lines: Vec<Line>,
    recent: Vec<usize>,
}

impl Lines {
    /// The place in `recent` of the line this goes on, when it goes on one.
    fn joined(&self, thing: &Thing, syntax: &Syntax) -> Option<usize> {
        let size = thing.size;
        let fits = |line: &Line| {
            let overlaps = thing.bounds.left < line.bounds.right - 0.1 * size
                && thing.bounds.right > line.bounds.left + 0.1 * size;
            let size = if overlaps {
                line.size.min(size)
            } else {
                line.size.max(size)
            };
            line.furniture == thing.furniture && (thing.baseline - line.baseline).abs() < 0.6 * size
        };
        // Letters come in drawing order, so only the last lines are looked
        // at. Every line would be quadratic in the letters.
        let mut recent = self.recent.iter().enumerate().rev().take(LOOK_BACK);
        let (at, &last) = recent.next()?;
        let line = &self.lines[last];
        // The line last written to goes on over any gap to its right, unless
        // a column break lies between.
        let broken = line
            .written
            .zip(thing.note.as_ref().filter(|_| thing.placed))
            .is_some_and(|(reached, note)| syntax.broken_between(reached, note.start));
        if fits(line) && thing.bounds.right >= line.bounds.left - size && !broken {
            return Some(at);
        }
        // An earlier one only when all that was drawn since lies in the gap
        // up to this letter, such as a fraction.
        let mut since = line.bounds;
        for (at, &index) in recent {
            let line = &self.lines[index];
            let slack = 0.5 * line.size.max(size);
            if fits(line)
                && since.left >= line.bounds.right - slack
                && since.right <= thing.bounds.left + slack
            {
                return Some(at);
            }
            since.add(line.bounds);
        }
        None
    }

    fn add(&mut self, thing: Thing, syntax: &Syntax) {
        let index = match self.joined(&thing, syntax) {
            Some(at) => {
                let index = self.recent.remove(at);
                let line = &mut self.lines[index];
                line.bounds.add(thing.bounds);
                if thing.size > line.size {
                    (line.size, line.baseline) = (thing.size, thing.baseline);
                }
                index
            }
            None => {
                self.lines.push(Line {
                    items: Vec::new(),
                    trail: Vec::new(),
                    bounds: thing.bounds,
                    note_left: f64::INFINITY,
                    right: f64::NEG_INFINITY,
                    baseline: thing.baseline,
                    size: thing.size,
                    first: usize::MAX,
                    furniture: thing.furniture,
                    reached: None,
                    written: None,
                });
                self.lines.len() - 1
            }
        };
        self.recent.push(index);
        let line = &mut self.lines[index];
        if !thing.space {
            line.right = line.right.max(thing.bounds.right);
        }
        line.first = line.first.min(thing.order);
        if let Some(letter) = thing.letter {
            line.items.push(letter);
        }
        if let Some(note) = thing.note {
            line.note_left = line.note_left.min(thing.bounds.left);
            line.reached = line.reached.max(Some(note.end));
            if thing.placed {
                line.written = line.written.max(Some(note.end));
            }
        }
    }
}

/// What one page shows.
#[derive(Default)]
struct Sheet {
    runs: Vec<Run>,
    /// Every letter, in drawing order.
    letters: Vec<Letter>,
    pictures: Vec<Picture>,
    /// The places of empty items and headings, as how many letters were drawn
    /// before each and which letter stands for it. These letters come after
    /// all the drawn ones.
    empties: Vec<(usize, usize)>,
    /// Whether the walk's budget ran out before the end of this page.
    cut: bool,
    /// The font of the runs from each index on.
    fonts: Vec<(u32, FontInstance)>,
    /// The left edge of the footer, which is the left margin.
    margin: Option<f64>,
    /// Made when a lookup first needs them.
    lines: OnceLock<Vec<Line>>,
}

impl Sheet {
    fn run(&self, letter: &Letter) -> &Run {
        &self.runs[letter.run as usize]
    }

    /// The width of a space beside this letter. Looked up only when asked,
    /// since a walk would ask for each run of each page.
    fn space(&self, letter: &Letter) -> f64 {
        let after = self
            .fonts
            .partition_point(|(first, _)| *first <= letter.run);
        let em = after
            .checked_sub(1)
            .and_then(|at| {
                let ttf = self.fonts[at].1.ttf();
                let advance = ttf.glyph_hor_advance(ttf.glyph_index(' ')?)?;
                Some(f64::from(advance) / f64::from(ttf.units_per_em()))
            })
            .unwrap_or(0.25);
        em * f64::from(self.run(letter).size)
    }

    /// The right edge and baseline of the generated text beside a place on
    /// the line that starts at this height: the number that starts at a
    /// heading, or the marker that ends just before an item. `marks` are the
    /// generated letters of the page as baseline, left and right, by
    /// baseline and then from the left. Each one looked at is taken from
    /// `left`.
    fn marker(
        marks: &[(f64, f64, f64)],
        (x, top): (f64, f64),
        numbered: bool,
        left: &mut usize,
    ) -> Option<(f64, f64)> {
        let wanted = top + CAP_HEIGHT * SIZE;
        let from = marks.partition_point(|mark| mark.0 < wanted - SIZE * 0.6);
        let mut found: Option<(f64, f64)> = None;
        // A number goes on for as long as its letters touch.
        let (mut line, mut reach) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &(baseline, start, end) in &marks[from..] {
            if baseline > wanted + SIZE * 0.6 || *left == 0 {
                break;
            }
            *left -= 1;
            if !numbered {
                if end <= x + 1.0
                    && end >= x - 3.0 * SIZE
                    && found.is_none_or(|found| end >= found.0)
                {
                    found = Some((end, baseline));
                }
                continue;
            }
            if baseline != line {
                (line, reach) = (baseline, x + 2.0 * SIZE);
            }
            if start >= x - 1.0 && start <= reach {
                reach = end + 0.5 * SIZE;
                found = Some((end, baseline));
            }
        }
        found
    }

    fn marks(&self) -> Vec<(f64, f64, f64)> {
        let mut marks: Vec<(f64, f64, f64)> = self
            .letters
            .iter()
            .filter_map(|letter| {
                let run = self.run(letter);
                (run.origin == Origin::Generated).then(|| {
                    let bounds = run.bounds(letter);
                    (run.baseline_at(letter.x), bounds.left, bounds.right)
                })
            })
            .collect();
        marks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        marks
    }

    /// A hyphen that Typst repeats at the start of a line, as Polish does,
    /// stands for the end of that line, so the letter drawn after it starts
    /// before it. It is no place of the note.
    ///
    /// A footnote is drawn after the body text that follows its call, so its
    /// letters are compared among themselves, and furniture not at all.
    fn drop_repeated_hyphens(&mut self, syntax: &Syntax) {
        let (mut body, mut footnote) = (None, None);
        for index in (0..self.letters.len()).rev() {
            let letter = self.letters[index];
            let run = &mut self.runs[letter.run as usize];
            if run.origin != Origin::Note || run.furniture {
                continue;
            }
            let next: &mut Option<u32> = if syntax.footnoted(letter.start as usize, usize::MAX) {
                &mut footnote
            } else {
                &mut body
            };
            if letter.added() && next.is_some_and(|next| next < letter.start) {
                run.origin = Origin::Generated;
                continue;
            }
            *next = Some(letter.start);
        }
    }

    /// Give an empty item or heading a place of its own.
    fn empty(
        &mut self,
        marks: &[(f64, f64, f64)],
        (at, to_page, after): (Point, Transform, usize),
        range: Range<usize>,
        size: f64,
        numbered: bool,
        left: &mut usize,
    ) {
        let Some(back) = to_page.invert().filter(|back| finite(*back)) else {
            return;
        };
        let place = at.transform(to_page);
        let top = place.y.to_pt();
        let mut x = place.x.to_pt();
        let mut baseline = top + CAP_HEIGHT * size;
        if let Some((right, line)) = Self::marker(marks, (x, top), numbered, left) {
            baseline = line;
            // A heading's place is left of its number.
            if numbered && right > x {
                x = right + 0.3 * size;
            }
        }
        let local = point(x, baseline).transform(back);
        let run = Run {
            to_page,
            back,
            baseline: local.y.to_pt() as f32,
            size: size as f32,
            ascender: (ASCENDER * size) as f32,
            descender: (DESCENDER * size) as f32,
            origin: Origin::Note,
            direct: true,
            placed: true,
            furniture: false,
            empty: true,
            text: false,
            gap: false,
        };
        self.empties.push((after, self.letters.len()));
        self.letters.push(Letter {
            x: local.x.to_pt() as f32,
            width: 0.0,
            start: range.start as u32,
            end: range.end as u32,
            run: self.runs.len() as u32,
        });
        self.runs.push(run);
    }

    /// Whether a letter is white space: a node of its own, looked up once,
    /// or a space between words inside a node of text.
    fn blank(&self, letter: &Letter, text: &str) -> bool {
        let run = self.run(letter);
        if run.gap || !run.text {
            return run.gap;
        }
        let range = letter.range();
        #[cfg(test)]
        TRIMMED.set(TRIMMED.get() + range.len());
        text.get(range)
            .is_some_and(|part| !part.is_empty() && part.trim().is_empty())
    }

    /// Group what is drawn into page lines, in drawing order. Lines with no
    /// letter of the note are dropped.
    fn make_lines(&self, text: &str, syntax: &Syntax) -> Vec<Line> {
        let space = |at: usize| {
            let letter = &self.letters[at];
            self.run(letter).origin == Origin::Note && self.blank(letter, text)
        };
        let mut lines = Lines::default();
        let mut pictures = self.pictures.iter().peekable();
        let letter_of = |index: usize, order: usize| {
            let letter = &self.letters[index];
            let run = self.run(letter);
            Thing {
                bounds: run.bounds(letter),
                baseline: run.baseline_at(letter.x),
                size: f64::from(run.size),
                furniture: run.furniture,
                letter: Some(index),
                order,
                note: (run.origin == Origin::Note).then(|| letter.range()),
                placed: run.placed,
                space: space(index),
            }
        };
        // In the order they were drawn, which the empty places are not in.
        let drawn = self.letters.len() - self.empties.len();
        let mut empties = self.empties.clone();
        empties.sort_unstable();
        let mut empties = empties.into_iter().peekable();
        for index in 0..=drawn {
            while let Some((after, empty)) = empties.next_if(|empty| empty.0 <= index) {
                lines.add(letter_of(empty, after), syntax);
            }
            while let Some(picture) = pictures.next_if(|picture| picture.after <= index) {
                if !picture.image {
                    continue;
                }
                let bounds = picture.bounds();
                let thing = Thing {
                    bounds,
                    baseline: bounds.bottom,
                    size: SIZE,
                    furniture: picture.furniture,
                    letter: None,
                    order: index,
                    note: None,
                    placed: false,
                    space: false,
                };
                lines.add(thing, syntax);
            }
            if index < drawn {
                lines.add(letter_of(index, index), syntax);
            }
        }
        let mut lines = lines.lines;
        lines.retain(|line| line.reached.is_some());
        // A space where a line wraps is not an end of that line.
        for line in &mut lines {
            while line.items.len() > 1 && line.items.last().is_some_and(|&at| space(at)) {
                line.trail.extend(line.items.pop());
            }
        }
        lines.sort_by(|a, b| {
            (a.baseline, a.bounds.left)
                .partial_cmp(&(b.baseline, b.bounds.left))
                .unwrap_or(Ordering::Equal)
        });
        lines
    }
}

/// A list whose end the walk has not reached, and how many of its item
/// bodies were met. A list can go on over a page break.
struct OpenList {
    location: Option<Location>,
    list: Content,
    next: usize,
}

impl OpenList {
    fn new(list: &Content) -> Self {
        Self {
            location: list.location(),
            list: list.clone(),
            next: 0,
        }
    }

    /// The span of the next item, read when its body asks.
    fn next(&mut self) -> Option<Span> {
        let at = self.next;
        self.next += 1;
        #[cfg(test)]
        SPANS_READ.set(SPANS_READ.get() + 1);
        if let Some(list) = self.list.to_packed::<ListElem>() {
            return list.children.get(at).map(|item| item.span());
        }
        let list = self.list.to_packed::<EnumElem>()?;
        list.children.get(at).map(|item| item.span())
    }
}

/// One node of the note.
#[derive(Debug, Clone, Copy)]
struct Node {
    /// The number of its span.
    span: u64,
    start: u32,
    end: u32,
    /// Whether glyphs add their offset to its start.
    text: bool,
    /// A node whose own glyphs are a number or a marker, not its text.
    marker: bool,
    /// White space between words or lines.
    gap: bool,
    /// A call that draws a shape.
    shape: bool,
}

#[cfg(test)]
thread_local! {
    /// The bytes read to tell whether a letter is white space.
    static TRIMMED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// The spans of list items read.
    static SPANS_READ: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Everything the lookups ask of the tree, in one walk of it.
fn index(node: &LinkedNode, syntax: &mut Syntax) {
    let range = node.range();
    syntax.place(node);
    syntax.empty(node);
    let shape = node.kind() == SyntaxKind::FuncCall
        && node.children().next().is_some_and(|callee| {
            matches!(
                callee.leaf_text().as_str(),
                "rect" | "square" | "circle" | "ellipse" | "line" | "polygon" | "curve" | "path"
            )
        });
    syntax.nodes.push(Node {
        shape,
        span: node.span().into_raw().get(),
        start: range.start as u32,
        end: range.end as u32,
        // A web address written bare draws what is written, as text does.
        text: matches!(
            node.kind(),
            SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link
        ),
        gap: matches!(
            node.kind(),
            SyntaxKind::Space | SyntaxKind::Parbreak | SyntaxKind::Linebreak
        ),
        marker: matches!(
            node.kind(),
            SyntaxKind::Heading
                | SyntaxKind::ListItem
                | SyntaxKind::EnumItem
                | SyntaxKind::TermItem
        ),
    });
    for child in node.children() {
        index(&child, syntax);
    }
}

/// What is known of the note's source, made once.
#[derive(Default)]
struct Syntax {
    /// Every node, by span number. `find` walks the siblings one by one, too
    /// slow to ask for each run of a long note.
    nodes: Vec<Node>,
    /// The equations, sorted and apart.
    equations: Vec<Range<usize>>,
    /// The bytes that are code, in order.
    code: Vec<Range<usize>>,
    /// Definitions and rules, whose content is drawn somewhere else.
    moved: Vec<Range<usize>>,
    /// The `header`, `footer`, `background` and `foreground` arguments of
    /// the page. Typst tags all but the foreground.
    furniture: Vec<Range<usize>>,
    /// The `footnote` calls. What is written in one is drawn at the foot of
    /// the page.
    footnotes: Vec<Range<usize>>,
    /// Whether the note can have more than one column.
    columned: bool,
    /// The left and top margins that the note's page rule writes as plain
    /// lengths, in points.
    margin: (Option<f64>, Option<f64>),
    /// The `table` and `grid` calls, whose cells are no columns of text.
    tables: Vec<Range<usize>>,
    /// Where each `pagebreak` and `colbreak` call starts, in order.
    breaks: Vec<usize>,
    /// Those of `breaks` that start a column and no page.
    column_breaks: Vec<usize>,
    /// Where each list item and heading with nothing in it starts and its
    /// line ends, in order, a heading with its level.
    empty_items: Vec<(usize, usize)>,
    empty_headings: Vec<(usize, usize, usize)>,
}

impl Syntax {
    fn new(source: &Source) -> Self {
        let root = LinkedNode::new(source.root());
        let mut syntax = Self::default();
        index(&root, &mut syntax);
        // Without columns a column break starts a page, as a page break does.
        if !syntax.columned {
            syntax.columned = !syntax.column_breaks.is_empty();
            syntax.column_breaks.clear();
        }
        // Numbers grow in source order, which an edit keeps, so this is one
        // pass over sorted nodes.
        syntax.nodes.sort_by_key(|node| node.span);
        // The end of each empty entry's line, looked for once for each line.
        let text = source.text();
        let mut last = 0;
        let mut ends = |start: usize| {
            if last <= start {
                last = source_line(text, start).1;
            }
            last
        };
        for item in &mut syntax.empty_items {
            item.1 = ends(item.0);
        }
        last = 0;
        for heading in &mut syntax.empty_headings {
            if last <= heading.0 {
                last = source_line(text, heading.0).1;
            }
            heading.1 = last;
        }
        code_ranges(&root, &mut syntax.code);
        merge(&mut syntax.code);
        merge(&mut syntax.moved);
        merge(&mut syntax.furniture);
        merge(&mut syntax.footnotes);
        merge(&mut syntax.equations);
        syntax
    }

    fn place(&mut self, node: &LinkedNode) {
        match node.kind() {
            SyntaxKind::Equation => self.equations.push(node.range()),
            SyntaxKind::LetBinding | SyntaxKind::SetRule | SyntaxKind::ShowRule => {
                self.moved.push(node.range());
                if let Some(rule) = node.cast::<ast::SetRule>() {
                    self.page_rule(rule);
                }
            }
            SyntaxKind::FuncCall => {
                let callee = node.children().next();
                match callee.as_ref().map(|callee| callee.leaf_text().as_str()) {
                    Some(call @ ("pagebreak" | "colbreak")) => {
                        if call == "colbreak" {
                            self.column_breaks.push(node.offset());
                        }
                        self.breaks.push(node.offset());
                    }
                    Some("footnote") => self.footnotes.push(node.range()),
                    Some("table" | "grid") => self.tables.push(node.range()),
                    _ => {}
                }
                // `columns.with(2)` calls `columns` too.
                let mut first = callee;
                while let Some(inner) = first.as_ref().and_then(|at| at.children().next()) {
                    first = Some(inner);
                }
                self.columned |= first.is_some_and(|first| first.leaf_text() == "columns");
            }
            SyntaxKind::Named => {
                let name = node.children().next();
                // `columns:` of the page; a table's is no column of text.
                if !self.columned
                    && name
                        .as_ref()
                        .is_some_and(|name| name.leaf_text() == "columns")
                {
                    let rule = node.parent().and_then(|args| args.parent());
                    self.columned = rule.is_some_and(|rule| {
                        let target = match rule.kind() {
                            SyntaxKind::SetRule => rule
                                .children()
                                .find(|child| child.kind() == SyntaxKind::Ident),
                            SyntaxKind::FuncCall => rule.children().next(),
                            _ => None,
                        };
                        target.is_some_and(|target| target.leaf_text() == "page")
                    });
                }
                if name.is_some_and(|name| {
                    matches!(
                        name.leaf_text().as_str(),
                        "header" | "footer" | "background" | "foreground"
                    )
                }) {
                    self.furniture.push(node.range());
                }
            }
            _ => {}
        }
    }

    /// Note a list item or a heading with nothing written in it.
    fn empty(&mut self, node: &LinkedNode) {
        let bare = || {
            !node.children().any(|child| {
                child.kind() == SyntaxKind::Markup && child.children().next().is_some()
            })
        };
        match node.kind() {
            SyntaxKind::ListItem | SyntaxKind::EnumItem if bare() => {
                self.empty_items.push((node.offset(), 0));
            }
            SyntaxKind::Heading if bare() => {
                let level = node
                    .children()
                    .find(|child| child.kind() == SyntaxKind::HeadingMarker)
                    .map_or(1, |marker| marker.len());
                self.empty_headings.push((node.offset(), 0, level));
            }
            _ => {}
        }
    }

    /// Whether what starts at this byte is drawn where it is written.
    /// The margins of `#set page(margin: ..)`, when written plainly: one
    /// length, or a dictionary of them. The last rule wins.
    fn page_rule(&mut self, rule: ast::SetRule) {
        if !matches!(rule.target(), ast::Expr::Ident(name) if name.as_str() == "page") {
            return;
        }
        for arg in rule.args().items() {
            let ast::Arg::Named(margin) = arg else {
                continue;
            };
            if margin.name().as_str() != "margin" {
                continue;
            }
            self.margin = match margin.expr() {
                ast::Expr::Dict(sides) => {
                    let side = |names: [&str; 3]| {
                        names.iter().find_map(|wanted| {
                            sides.items().find_map(|item| match item {
                                ast::DictItem::Named(side) if side.name().as_str() == *wanted => {
                                    points(side.expr())
                                }
                                _ => None,
                            })
                        })
                    };
                    (side(["left", "x", "rest"]), side(["top", "y", "rest"]))
                }
                all => (points(all), points(all)),
            };
        }
    }

    fn placed(&self, offset: usize) -> bool {
        !holds(&self.moved, offset)
    }

    /// Whether a footnote call that holds what starts here leaves this
    /// offset outside of it.
    fn footnoted(&self, start: usize, offset: usize) -> bool {
        let after = self.footnotes.partition_point(|call| call.start <= start);
        after.checked_sub(1).is_some_and(|at| {
            let call = &self.footnotes[at];
            start < call.end && !(call.start < offset && offset < call.end)
        })
    }

    /// Where the equation that holds this byte starts.
    fn equation_at(&self, offset: usize) -> Option<usize> {
        let after = self
            .equations
            .partition_point(|range| range.start <= offset);
        let equation = &self.equations[after.checked_sub(1)?];
        (offset < equation.end).then_some(equation.start)
    }

    fn in_furniture(&self, offset: usize) -> bool {
        holds(&self.furniture, offset)
    }

    /// Whether a page or column break is called from `from` to before `to`.
    fn broken_between(&self, from: usize, to: usize) -> bool {
        let first = self.breaks.partition_point(|&at| at < from);
        self.breaks.get(first).is_some_and(|&at| at < to)
    }

    /// How many pages the breaks called from `from` to before `to` start.
    fn pages_between(&self, from: usize, to: usize) -> usize {
        let start = self.column_breaks.partition_point(|&at| at < from);
        let end = self.column_breaks.partition_point(|&at| at < to);
        self.breaks_between(from, to).len() - end.saturating_sub(start)
    }

    /// Where the breaks called from `from` to before `to` start.
    fn breaks_between(&self, from: usize, to: usize) -> &[usize] {
        let start = self.breaks.partition_point(|&at| at < from);
        let end = self.breaks.partition_point(|&at| at < to);
        &self.breaks[start..end.max(start)]
    }

    fn node(&self, span: Span) -> Option<Node> {
        let span = span.into_raw().get();
        let at = self.nodes.binary_search_by_key(&span, |node| node.span);
        at.ok().map(|at| self.nodes[at])
    }

    /// Whether the byte at this offset is code.
    fn in_code(&self, offset: usize) -> bool {
        holds(&self.code, offset)
    }
}

/// Make the ranges sorted and apart, so that one search finds an offset.
/// A length written as a number with an absolute unit, in points.
fn points(expr: ast::Expr) -> Option<f64> {
    let ast::Expr::Numeric(number) = expr else {
        return None;
    };
    let (value, unit) = number.get();
    let one = match unit {
        ast::Unit::Pt => 1.0,
        ast::Unit::Mm => 72.0 / 25.4,
        ast::Unit::Cm => 72.0 / 2.54,
        ast::Unit::In => 72.0,
        _ => return None,
    };
    Some(value * one)
}

fn merge(ranges: &mut Vec<Range<usize>>) {
    ranges.sort_by_key(|range| range.start);
    ranges.dedup_by(|next, last| {
        let joins = next.start <= last.end;
        if joins {
            last.end = last.end.max(next.end);
        }
        joins
    });
}

/// Whether one of these ranges, sorted and apart, holds the offset.
fn holds(ranges: &[Range<usize>], offset: usize) -> bool {
    let after = ranges.partition_point(|range| range.start <= offset);
    after > 0 && offset < ranges[after - 1].end
}

/// The run of each line. A run is lines drawn one after another down the
/// page: it ends when the next one goes up by more than a row, such as at the
/// top of a column or of a table cell. The parts of one equation, such as a
/// numerator and what follows the fraction, are one run.
fn runs(lines: &[Line], syntax: &Syntax) -> Vec<usize> {
    let equation = |line: &Line| syntax.equation_at(line.reached?.checked_sub(1)?);
    let mut drawn: Vec<usize> = (0..lines.len()).collect();
    drawn.sort_by_key(|&at| lines[at].first);
    let mut runs = vec![0; lines.len()];
    let mut run = 0;
    for pair in drawn.windows(2) {
        let (last, next) = (&lines[pair[0]], &lines[pair[1]]);
        let up = next.baseline < last.baseline - 0.6 * next.size;
        let one = equation(last).is_some() && equation(last) == equation(next);
        // Columns can start at one height, where only the source tells.
        let broken = last
            .written
            .zip(next.written)
            .is_some_and(|(from, to)| syntax.broken_between(from, to));
        if broken || (up && !one) {
            run += 1;
        }
        runs[pair[1]] = run;
    }
    runs
}

/// The bytes that [`code_at`] calls code, all at once.
fn code_ranges(markup: &LinkedNode, found: &mut Vec<Range<usize>>) {
    let mut hash = None;
    for child in markup.children() {
        let kind = child.kind();
        if kind == SyntaxKind::Hash {
            hash = Some(child.range());
            continue;
        }
        let range = child.range();
        let marked = hash.take();
        let mut start = marked.as_ref().map_or(range.start, |hash| hash.start);
        match kind {
            SyntaxKind::FuncCall if marked.is_some() => {
                for block in trailing_blocks(&child) {
                    let inner = block.range();
                    found.push(start..inner.start);
                    code_ranges(&block, found);
                    start = inner.end;
                }
                found.push(start..range.end);
            }
            _ if marked.is_some() => found.push(start..range.end),
            SyntaxKind::Strong
            | SyntaxKind::Emph
            | SyntaxKind::Heading
            | SyntaxKind::ListItem
            | SyntaxKind::EnumItem
            | SyntaxKind::TermItem => {
                for part in child.children() {
                    if part.kind() == SyntaxKind::Markup {
                        code_ranges(&part, found);
                    }
                }
            }
            SyntaxKind::Text
            | SyntaxKind::Space
            | SyntaxKind::Parbreak
            | SyntaxKind::Linebreak
            | SyntaxKind::Escape
            | SyntaxKind::Shorthand
            | SyntaxKind::SmartQuote
            | SyntaxKind::Link => {}
            _ => found.push(start..range.end),
        }
    }
}

/// The text of a glyph, when its place can be told. A glyph counts its bytes
/// in sixteen bits, which a very long line fills up.
fn told<'a>(text: &'a TextItem, glyph: &Glyph) -> Option<&'a str> {
    let range = glyph.range();
    if range.end >= usize::from(u16::MAX) {
        return None;
    }
    text.text.get(range)
}

/// A character with its case taken away. One character can become several.
fn folded(c: char) -> impl Iterator<Item = char> {
    c.to_uppercase().flat_map(char::to_lowercase)
}

/// Every folded character of `text`, with the start and end of the character
/// it came from.
fn folds(text: &str) -> impl Iterator<Item = (char, usize, usize)> {
    text.char_indices()
        .flat_map(|(at, c)| folded(c).map(move |f| (f, at, at + c.len_utf8())))
}

/// The bytes of `source` that `drawn` is written with at its start, case
/// aside, else none. `looked` grows by the bytes compared.
fn written(source: &str, drawn: &str, looked: &mut usize) -> Option<usize> {
    if source.starts_with(drawn) {
        *looked += drawn.len();
        return Some(drawn.len());
    }
    let mut source = folds(source);
    let mut length = 0;
    for (wanted, ..) in folds(drawn) {
        let (_, _, end) = source.next().filter(|(found, ..)| *found == wanted)?;
        length = end;
        *looked += 1;
    }
    Some(length)
}

/// Where the last drawing of a node of text got to, and where its current
/// piece starts in it: a show rule cuts a node into pieces whose offsets all
/// count from zero.
#[derive(Clone, Copy)]
struct Drawn {
    covered: usize,
    base: usize,
}

/// Whether these glyphs are one hyphen on its own, as Typst draws the one it
/// adds at a line break.
fn alone_hyphen(text: &TextItem) -> bool {
    text.glyphs.len() == 1 && matches!(text.text.as_str(), "-" | "\u{ad}")
}

fn finite(t: Transform) -> bool {
    [t.sx.get(), t.ky.get(), t.kx.get(), t.sy.get()]
        .into_iter()
        .chain([t.tx.to_raw(), t.ty.to_raw()])
        .all(f64::is_finite)
}

/// The walk of all pages that carets, moves and rectangles read.
struct Collector<'a> {
    note: FileId,
    text: &'a str,
    syntax: &'a Syntax,
    /// The span last looked up, and its node.
    last: Option<(Span, Option<Node>)>,
    lists: Vec<OpenList>,
    /// The header, footer or background the walk is inside.
    furniture: Option<Location>,
    /// The footnote entry the walk is inside.
    entry: Option<Location>,
    /// The spans of the shapes met on this page. A drawing makes very many
    /// from one call, and the first stands for it.
    shaped: HashSet<Span>,
    /// How far each node of text has been drawn.
    drawn: HashMap<u64, Drawn>,
    /// What is left of [`MAX_SEARCHED`].
    searched: usize,
    sheet: Sheet,
    /// Empty bodies of list items of the note, with where they start.
    bodies: Vec<(usize, Point, Transform, usize)>,
    /// Where each heading starts in the note and on the page.
    headings: Vec<(usize, Point, Transform, usize)>,
    /// Whether the budget ran out.
    cut: bool,
    /// What is left of [`MAX_WALKED`].
    left: usize,
}

impl Collector<'_> {
    fn node(&mut self, span: Span) -> Option<Node> {
        match self.last {
            Some((last, node)) if last == span => node,
            _ => {
                let node = (span.id() == Some(self.note))
                    .then(|| self.syntax.node(span))
                    .flatten();
                self.last = Some((span, node));
                node
            }
        }
    }

    fn origin(&mut self, span: Span) -> (Origin, Option<Node>) {
        match span.id() {
            None => (Origin::Generated, None),
            Some(id) if id != self.note => (Origin::Other, None),
            Some(_) => match self.node(span) {
                Some(node) => (Origin::Note, Some(node)),
                None => (Origin::Generated, None),
            },
        }
    }

    /// The bytes of a text node that each glyph of a segment stands for. A
    /// segment is neighbouring glyphs whose ranges in their text item and
    /// offsets in their span go on together. The source decides where it is:
    /// the offset in the span is a hint, which counts from the start of a
    /// piece and runs out in a very long node. None when the node does not
    /// hold the text.
    fn parts(&mut self, node: Node, text: &TextItem, glyphs: &[Glyph]) -> Option<Vec<(u32, u32)>> {
        let ranges = glyphs.iter().map(Glyph::range);
        let from = ranges.clone().map(|range| range.start).min()?;
        let to = ranges.map(|range| range.end).max()?;
        let segment = text.text.get(from..to)?;
        // The hyphen Typst adds at a break, or repeats after one, is not in
        // the source, so the rest is looked for, and a hyphen that is there
        // is taken with it.
        let hyphen = |c: char| c == '-' || c == '\u{ad}';
        let core = segment.strip_suffix(hyphen).unwrap_or(segment);
        let core = core.strip_prefix(hyphen).unwrap_or(core);
        let lead = if core.is_empty() {
            0
        } else {
            segment.find(core).unwrap_or(0)
        };
        let source = self.text;
        let (start, end) = (node.start as usize, (node.end as usize).min(source.len()));
        let mut drawn = self.drawn.get(&node.span).copied().unwrap_or(Drawn {
            covered: start,
            base: 0,
        });
        // A hyphen alone stands for the place where the text got to, unless
        // one is written there.
        if core.is_empty() {
            let rest = source.get(drawn.covered..end)?;
            let at = drawn.covered + rest.len() - rest.trim_start().len();
            let typed = written(&source[at..end], segment, &mut 0);
            let range = typed.map_or((drawn.covered, drawn.covered), |length| (at, at + length));
            drawn.covered = range.1;
            self.drawn.insert(node.span, drawn);
            return Some(vec![(range.0 as u32, range.1 as u32); glyphs.len()]);
        }
        let hint = usize::from(glyphs[0].span.1);
        let expected = start + drawn.base + hint + lead;
        let mut looked = 0;
        let found = source
            .get(expected..end)
            .filter(|_| expected >= drawn.covered)
            .and_then(|rest| written(rest, core, &mut looked))
            .map(|length| (expected, length))
            .or_else(|| self.search(drawn.covered, end, core))
            // The node is drawn once more, as in an outline.
            .or_else(|| self.search(start, end, core));
        let (at, length) = found?;
        let after = at + length;
        let mut low = at;
        let mut high = after;
        if lead > 0 && source[start..at].ends_with(&segment[..lead]) {
            low -= lead;
        }
        let tail = &segment[lead + core.len()..];
        if source[after..end].starts_with(tail) {
            high += tail.len();
        }
        self.drawn.insert(
            node.span,
            Drawn {
                covered: high,
                base: at.saturating_sub(start + hint + lead),
            },
        );
        // Where each drawn byte of the core is written.
        let same = source[at..after] == *core;
        let table: Vec<(usize, usize, usize)> = if same {
            Vec::new()
        } else {
            let written = folds(&source[at..after]);
            folds(core)
                .zip(written)
                .map(|((_, drawn, _), (_, start, end))| (drawn, at + start, at + end))
                .collect()
        };
        let part = |range: Range<usize>| {
            let first = range.start - from;
            let last = range.end - from;
            // A hyphen beside the core stands at its end of it.
            if last <= lead {
                return (low, at);
            }
            if first >= lead + core.len() {
                return (after, high);
            }
            let (first, last) = (first.saturating_sub(lead), (last - lead).min(core.len()));
            if same {
                return (at + first, at + last);
            }
            let start = table.partition_point(|&(drawn, ..)| drawn < first);
            let end = table.partition_point(|&(drawn, ..)| drawn < last);
            let start = table.get(start).map_or(after, |entry| entry.1);
            let end = end.checked_sub(1).and_then(|at| table.get(at));
            (start, end.map_or(start, |entry| entry.2.max(start)))
        };
        Some(
            glyphs
                .iter()
                .map(|glyph| {
                    let (start, end) = part(glyph.range());
                    (start as u32, end as u32)
                })
                .collect(),
        )
    }

    /// The first place in these bytes of the note where `drawn` is written,
    /// with its length there.
    fn search(&mut self, from: usize, to: usize, drawn: &str) -> Option<(usize, usize)> {
        let rest = self.text.get(from..to)?;
        for (at, _) in rest.char_indices() {
            if self.searched == 0 {
                return None;
            }
            let mut looked = 1;
            let found = written(&rest[at..], drawn, &mut looked);
            self.searched = self.searched.saturating_sub(looked);
            if let Some(length) = found {
                return Some((from + at, length));
            }
        }
        None
    }

    fn text_item(&mut self, at: Point, text: &TextItem, to_page: Transform, back: Transform) {
        let size = text.size.to_pt();
        let metrics = text.font.metrics();
        let shared = Run {
            to_page,
            back,
            baseline: at.y.to_pt() as f32,
            size: size as f32,
            ascender: metrics.ascender.at(text.size).to_pt() as f32,
            descender: -metrics.descender.at(text.size).to_pt() as f32,
            origin: Origin::Generated,
            direct: false,
            placed: false,
            furniture: false,
            empty: false,
            text: false,
            gap: false,
        };
        let first = self.sheet.runs.len() as u32;
        self.sheet.fonts.push((first, text.font.clone()));
        let drawn = self.sheet.letters.len();
        let mut x = at.x.to_pt();
        let mut current: Option<(Span, Option<Node>)> = None;
        let glyphs = &text.glyphs[..text.glyphs.len().min(self.left)];
        // Where the glyphs of the current segment are written, and its first.
        let (mut segment, mut parts) = (0..0, None);
        for (index, glyph) in glyphs.iter().enumerate() {
            let width = glyph.x_advance.at(text.size).to_pt();
            let (span, within) = glyph.span;
            // A glyph whose place cannot be told takes no part.
            if told(text, glyph).is_none() {
                x += width;
                continue;
            };
            let node = match current {
                Some((last, node)) if last == span => node,
                _ => {
                    let (origin, node) = self.origin(span);
                    let mut run = Run {
                        origin,
                        furniture: self.furniture.is_some(),
                        ..shared
                    };
                    if let Some(found) = node {
                        let start = found.start as usize;
                        // The number of a footnote entry is made from the
                        // call, which has its own marker in the body.
                        let number = self.entry.is_some()
                            && self
                                .syntax
                                .footnotes
                                .binary_search_by_key(&start, |call| call.start)
                                .is_ok();
                        if found.marker || number {
                            run.origin = Origin::Generated;
                        }
                        run.text = found.text;
                        run.gap = found.gap;
                        run.direct = !self.syntax.in_code(start);
                        run.placed = self.syntax.placed(start);
                        run.furniture |= self.syntax.in_furniture(start);
                    }
                    self.sheet.runs.push(run);
                    current = Some((span, node));
                    node
                }
            };
            let (start, end) = match node {
                Some(node) if node.text => {
                    if !segment.contains(&index) {
                        let first = (glyph.range().start, usize::from(within));
                        let goes_on = |next: &&Glyph| {
                            let start = next.range().start;
                            let hint = usize::from(next.span.1);
                            next.span.0 == span
                                && told(text, next).is_some()
                                && start + first.1 == hint + first.0
                        };
                        let length = 1 + glyphs[index + 1..].iter().take_while(goes_on).count();
                        segment = index..index + length;
                        parts = self.parts(node, text, &glyphs[segment.clone()]);
                    }
                    // Text the node does not hold has no place of its own.
                    parts
                        .as_ref()
                        .map_or((node.start, node.end), |parts: &Vec<_>| {
                            parts[index - segment.start]
                        })
                }
                // The hyphen of a break, drawn alone, can take the span of
                // the space where its line ends.
                Some(node) if node.gap && alone_hyphen(text) => {
                    let at = (node.start + u32::from(within)).min(node.end);
                    (at, at)
                }
                Some(node) => (node.start, node.end),
                None => (0, 0),
            };
            let run = (self.sheet.runs.len() - 1) as u32;
            // Neighbouring glyphs of the same bytes are one occurrence.
            match self.sheet.letters[drawn..].last_mut() {
                Some(last) if (last.start, last.end, last.run) == (start, end, run) => {
                    last.width += width as f32;
                }
                _ => self.sheet.letters.push(Letter {
                    x: x as f32,
                    width: width as f32,
                    start,
                    end,
                    run,
                }),
            }
            x += width;
        }
        self.cut |= text.glyphs.len() > self.left;
        self.left = self.left.saturating_sub(text.glyphs.len());
    }

    fn picture(
        &mut self,
        node: Option<Node>,
        to_page: Transform,
        at: Point,
        size: Size,
        image: bool,
    ) {
        let source = node.map(|node| node.start as usize..node.end as usize);
        let furniture = self.furniture.is_some()
            || source
                .as_ref()
                .is_some_and(|source| self.syntax.in_furniture(source.start));
        self.sheet.pictures.push(Picture {
            to_page,
            at,
            size,
            source,
            image,
            after: self.sheet.letters.len(),
            furniture,
        });
    }

    /// The corner and size of a shape, from where it is drawn.
    fn shape_box(&mut self, geometry: &Geometry) -> (Point, Size) {
        let (min, max) = match geometry {
            Geometry::Line(to) => (
                Point::new(to.x.min(Abs::zero()), to.y.min(Abs::zero())),
                Point::new(to.x.max(Abs::zero()), to.y.max(Abs::zero())),
            ),
            Geometry::Rect(size) => (Point::zero(), Point::new(size.x, size.y)),
            Geometry::Curve(curve) => {
                self.left = self.left.saturating_sub(curve.0.len());
                if curve.0.len() > MAX_SEGMENTS {
                    return (Point::zero(), Size::zero());
                }
                let bounds = curve.bbox(None);
                (bounds.min, bounds.max)
            }
        };
        (min, Size::new(max.x - min.x, max.y - min.y))
    }

    fn frame(&mut self, frame: &Frame, to_page: Transform) {
        let Some(back) = to_page.invert().filter(|back| finite(*back)) else {
            return;
        };
        let mut items = frame.items().peekable();
        while let Some((at, item)) = items.next() {
            let Some(left) = self.left.checked_sub(1) else {
                self.cut = true;
                return;
            };
            self.left = left;
            match item {
                FrameItem::Group(group) => {
                    let inner = to_page
                        .pre_concat(Transform::translate(at.x, at.y))
                        .pre_concat(group.transform);
                    if finite(inner) {
                        self.frame(&group.frame, inner);
                    }
                }
                FrameItem::Text(text) => self.text_item(*at, text, to_page, back),
                FrameItem::Image(_, size, span) => {
                    let node = self.origin(*span).1;
                    self.picture(node, to_page, *at, *size, true);
                }
                FrameItem::Shape(shape, span) => {
                    if !span.is_detached()
                        && self.shaped.insert(*span)
                        && let Some(node) = self.origin(*span).1.filter(|node| node.shape)
                    {
                        let (from, size) = self.shape_box(&shape.geometry);
                        self.picture(Some(node), to_page, *at + from, size, false);
                    }
                }
                FrameItem::Tag(Tag::Start(content, _)) => match content.func().name() {
                    "list" | "enum" => self.lists.push(OpenList::new(content)),
                    "pdf-marker-tag"
                        if content
                            .to_packed::<PdfMarkerTag>()
                            .is_some_and(|tag| tag.kind == PdfMarkerTagKind::ListItemBody) =>
                    {
                        // One body for each item of the innermost list.
                        let span = self.lists.last_mut().and_then(OpenList::next);
                        // A body that ends as soon as it starts draws nothing.
                        if matches!(items.peek(), Some((_, FrameItem::Tag(Tag::End(..)))))
                            && let Some((_, Some(node))) = span.map(|span| self.origin(span))
                        {
                            let after = self.sheet.letters.len();
                            self.bodies.push((node.start as usize, *at, to_page, after));
                        }
                    }
                    "heading" => {
                        if let (_, Some(node)) = self.origin(content.span()) {
                            let after = self.sheet.letters.len();
                            self.headings
                                .push((node.start as usize, *at, to_page, after));
                        }
                    }
                    "entry" if content.to_packed::<FootnoteEntry>().is_some() => {
                        self.entry = self.entry.or(content.location());
                    }
                    "artifact" => {
                        let kind = content
                            .to_packed::<ArtifactElem>()
                            .map(|artifact| artifact.kind.get(StyleChain::default()));
                        // Other artifacts wrap line numbers and the like.
                        if matches!(kind, Some(ArtifactKind::Header | ArtifactKind::Footer)) {
                            let x = at.transform(to_page).x.to_pt();
                            self.sheet.margin.get_or_insert(x);
                        }
                        if matches!(
                            kind,
                            Some(
                                ArtifactKind::Header
                                    | ArtifactKind::Footer
                                    | ArtifactKind::Watermark
                                    | ArtifactKind::Background
                            )
                        ) {
                            self.furniture = self.furniture.or(content.location());
                        }
                    }
                    _ => {}
                },
                FrameItem::Tag(Tag::End(location, ..)) => {
                    let ended = |list: &OpenList| list.location == Some(*location);
                    if let Some(at) = self.lists.iter().rposition(ended) {
                        self.lists.truncate(at);
                    }
                    if self.furniture == Some(*location) {
                        self.furniture = None;
                    }
                    if self.entry == Some(*location) {
                        self.entry = None;
                    }
                }
                FrameItem::Link(..) => {}
            }
        }
    }
}

/// What a click met on its page. The last thing drawn wins.
struct Probe<'a> {
    click: Point,
    note: FileId,
    syntax: &'a Syntax,
    /// What the walk of all pages found on this one, which tells where each
    /// letter is written.
    sheet: &'a Sheet,
    /// A letter under the click, and a shape or image under it.
    letter: Option<Met>,
    other: Option<Met>,
    link: Option<&'a Destination>,
    /// Whether something under the click could not be told, so that no
    /// other place may stand for it.
    cut: bool,
    /// What is left of [`MAX_WALKED`].
    left: usize,
}

/// Something under a click that the source made.
#[derive(Clone)]
struct Met {
    file: FileId,
    /// Bytes of the note, when the file is the note.
    range: Range<usize>,
    /// How far along the letter the click was, from 0 to 1.
    along: f64,
}

impl<'a> Probe<'a> {
    /// A shape or an image of this span.
    fn drawing(&self, span: Span) -> Option<Met> {
        let file = span.id()?;
        let range = if file == self.note {
            // A number or a marker stands for no place of its own.
            let node = self.syntax.node(span).filter(|node| !node.marker)?;
            node.start as usize..node.end as usize
        } else {
            0..0
        };
        Some(Met {
            file,
            range,
            along: 0.0,
        })
    }

    /// The letter the walk of all pages made of a glyph drawn here, with its
    /// middle at this x of its text.
    fn letter(&self, to_page: Transform, baseline: f64, x: f64) -> Option<&'a Letter> {
        self.sheet.letters.iter().rev().find(|letter| {
            let run = self.sheet.run(letter);
            let from = f64::from(letter.x);
            !run.empty
                && run.baseline == baseline as f32
                && run.to_page == to_page
                && from - 0.01 <= x
                && x <= from + f64::from(letter.width) + 0.01
        })
    }

    fn frame(&mut self, frame: &'a Frame, to_page: Transform) {
        let Some(back) = to_page.invert().filter(|back| finite(*back)) else {
            return;
        };
        // In the coordinates of this frame.
        let local = self.click.transform(back);
        for (at, item) in frame.items() {
            let Some(left) = self.left.checked_sub(1) else {
                self.cut = true;
                return;
            };
            self.left = left;
            match item {
                FrameItem::Group(group) => {
                    let moved = to_page.pre_concat(Transform::translate(at.x, at.y));
                    let inner = moved.pre_concat(group.transform);
                    if !finite(inner) {
                        continue;
                    }
                    if let Some(clip) = &group.clip {
                        let Some(back) = moved.invert() else {
                            continue;
                        };
                        if !clip.contains(FillRule::NonZero, self.click.transform(back)) {
                            continue;
                        }
                    }
                    self.frame(&group.frame, inner);
                }
                FrameItem::Text(text) => self.text_item(local - *at, *at, to_page, text),
                FrameItem::Shape(shape, span) => {
                    if !span.is_detached() && under_shape(shape, local - *at, &mut self.left) {
                        self.other = self.drawing(*span).or(self.other.take());
                    }
                }
                FrameItem::Image(_, size, span) => {
                    if !span.is_detached() && inside(local, *at, *size) {
                        self.other = self.drawing(*span).or(self.other.take());
                    }
                }
                FrameItem::Link(destination, size) => {
                    if self.link.is_none() && inside(local, *at, *size) {
                        self.link = Some(destination);
                    }
                }
                FrameItem::Tag(_) => {}
            }
        }
    }

    /// `point` is counted from the start of the baseline of the text, which
    /// is at `at` of its frame.
    fn text_item(&mut self, point: Point, at: Point, to_page: Transform, text: &TextItem) {
        let metrics = text.font.metrics();
        let (x, y) = (point.x.to_pt(), point.y.to_pt());
        if y < -metrics.ascender.at(text.size).to_pt()
            || y > -metrics.descender.at(text.size).to_pt()
        {
            return;
        }
        let mut left = 0.0;
        for glyph in text.glyphs.iter().take(self.left) {
            let width = glyph.x_advance.at(text.size).to_pt();
            let under = x >= left && x <= left + width;
            let file = glyph.span.0.id().filter(|_| under);
            if let Some(file) = file {
                let along = if width > 0.0 { (x - left) / width } else { 0.0 };
                if file != self.note {
                    let range = 0..0;
                    self.letter = Some(Met { file, range, along });
                } else if let Some(letter) =
                    self.letter(to_page, at.y.to_pt(), at.x.to_pt() + left + width / 2.0)
                {
                    // A number or a marker stands for no place of its own.
                    if self.sheet.run(letter).origin == Origin::Note {
                        let range = letter.range();
                        self.letter = Some(Met { file, range, along });
                    }
                } else {
                    // What the walk could not tell, so that no other place
                    // may stand for it.
                    self.cut = true;
                }
            }
            left += width;
        }
        self.cut |= text.glyphs.len() > self.left;
        self.left = self.left.saturating_sub(text.glyphs.len());
    }
}

/// An occurrence of something on a page: the page and the letter.
type Spot = (usize, usize);

/// A caret place, with the letter it was derived from, when one was.
type Derived = (CaretPlace, Option<Spot>);

/// A letter or a picture beside an offset that draws nothing itself.
struct Side {
    page: usize,
    /// The letter, when it is one.
    spot: Option<Spot>,
    /// The caret before it and after it.
    left: CaretPlace,
    right: CaretPlace,
    /// Its place in the order of drawing on its page: the letter, or the
    /// count of letters drawn before a picture.
    drawn: usize,
    /// The baseline that lines below it, or above it, are counted from.
    above: f64,
    below: f64,
    /// Where a line that goes on under it starts.
    indent: f64,
    /// The box its column is told from.
    around: Bounds,
    /// The byte of the note that faces the offset.
    source: usize,
}

/// A place along a line that a move can end at.
struct Stop {
    x: f64,
    offset: usize,
    spot: Spot,
}

/// The last document that compiled, with the sources it was compiled from.
/// Lookups read these and never the newer buffer.
pub struct Shown {
    pub revision: u32,
    pub document: Arc<PagedDocument>,
    note: FileId,
    sources: HashMap<FileId, Source>,
    syntax: OnceLock<Syntax>,
    /// The letters of every page, walked at the first lookup and kept. A
    /// caret needs them all, since one source place can be drawn on several
    /// pages.
    sheets: OnceLock<Vec<Sheet>>,
    body: OnceLock<f64>,
    budget: usize,
    /// The most ranges times letters one selection lookup looks at.
    work: usize,
    /// How many ranges had their characters counted.
    #[cfg(test)]
    counted: std::sync::atomic::AtomicUsize,
    mark: Mark,
}

/// The start of the source line that holds the offset, and its end.
fn source_line(text: &str, offset: usize) -> (usize, usize) {
    let start = text.as_bytes()[..offset]
        .iter()
        .rposition(|&byte| byte == b'\n')
        .map_or(0, |at| at + 1);
    let end = text.as_bytes()[offset..]
        .iter()
        .position(|&byte| byte == b'\n')
        .map_or(text.len(), |at| offset + at);
    (start, end)
}

/// The number of the source line that holds the offset.
fn line_number(text: &str, offset: usize) -> usize {
    text.as_bytes()[..offset]
        .iter()
        .filter(|&&byte| byte == b'\n')
        .count()
}

impl Shown {
    /// `sources` holds the note and every other Typst file the compile read.
    pub fn new(
        revision: u32,
        document: Arc<PagedDocument>,
        note: FileId,
        sources: HashMap<FileId, Source>,
    ) -> Self {
        Self {
            revision,
            document,
            note,
            sources,
            syntax: OnceLock::new(),
            sheets: OnceLock::new(),
            body: OnceLock::new(),
            budget: MAX_WALKED,
            work: MAX_RECT_WORK,
            #[cfg(test)]
            counted: Default::default(),
            mark: Mark::default(),
        }
    }

    /// The same, for a note the page holds with this mark.
    pub fn marked(self, mark: Mark) -> Self {
        Self { mark, ..self }
    }

    pub fn note_source(&self) -> Option<&Source> {
        self.sources.get(&self.note)
    }

    fn text(&self) -> &str {
        self.note_source().map_or("", |source| source.text())
    }

    fn syntax(&self) -> &Syntax {
        self.syntax
            .get_or_init(|| self.note_source().map(Syntax::new).unwrap_or_default())
    }

    /// What every page shows.
    fn sheets(&self) -> &[Sheet] {
        self.sheets.get_or_init(|| {
            let text = self.text();
            let syntax = self.syntax();
            let (items, headings) = (&syntax.empty_items, &syntax.empty_headings);
            let mut collector = Collector {
                note: self.note,
                text,
                syntax,
                last: None,
                lists: Vec::new(),
                furniture: None,
                entry: None,
                shaped: HashSet::new(),
                drawn: HashMap::new(),
                searched: MAX_SEARCHED,
                sheet: Sheet::default(),
                bodies: Vec::new(),
                headings: Vec::new(),
                cut: false,
                left: self.budget,
            };
            let mut sheets = Vec::new();
            for page in self.document.pages() {
                collector.frame(&page.frame, Transform::identity());
                let mut sheet = std::mem::take(&mut collector.sheet);
                let bodies = std::mem::take(&mut collector.bodies);
                let found = std::mem::take(&mut collector.headings);
                sheet.cut = collector.cut;
                collector.shaped.clear();
                sheet.drop_repeated_hyphens(syntax);
                let marks = if bodies.is_empty() && found.is_empty() {
                    Vec::new()
                } else {
                    sheet.marks()
                };
                for (start, at, to_page, after) in bodies {
                    // Only an item written empty has a place of its own.
                    if let Ok(found) = items.binary_search_by_key(&start, |item| item.0) {
                        let end = items[found].1;
                        let left = &mut collector.left;
                        sheet.empty(&marks, (at, to_page, after), start..end, SIZE, false, left);
                    }
                }
                for (start, at, to_page, after) in found {
                    let Ok(found) = headings.binary_search_by_key(&start, |heading| heading.0)
                    else {
                        continue;
                    };
                    let size = SIZE
                        * match headings[found].2 {
                            1 => 1.4,
                            2 => 1.2,
                            _ => 1.0,
                        };
                    let end = headings[found].1;
                    let left = &mut collector.left;
                    sheet.empty(&marks, (at, to_page, after), start..end, size, true, left);
                }
                sheets.push(sheet);
            }
            sheets
        })
    }

    /// The lines of one page.
    fn lines(&self, page: usize) -> &[Line] {
        self.sheets().get(page).map_or(&[], |sheet| {
            sheet
                .lines
                .get_or_init(|| sheet.make_lines(self.text(), self.syntax()))
        })
    }

    fn item(&self, (page, index): Spot) -> (&Run, &Letter) {
        let sheet = &self.sheets()[page];
        let letter = &sheet.letters[index];
        (sheet.run(letter), letter)
    }

    /// Every letter of the note on every page.
    fn letters(&self) -> impl Iterator<Item = (Spot, &Letter)> {
        self.sheets().iter().enumerate().flat_map(|(page, sheet)| {
            sheet
                .letters
                .iter()
                .enumerate()
                .filter(|(_, letter)| sheet.run(letter).origin == Origin::Note)
                .map(move |(index, letter)| ((page, index), letter))
        })
    }

    /// Of several places of one source place, the one nearest to `near`,
    /// else the last one in the document.
    fn choose(&self, spots: &[Spot], near: Option<&PagePlace>) -> Option<Spot> {
        let Some(near) = near else {
            return spots.iter().copied().max();
        };
        spots.iter().copied().min_by(|&a, &b| {
            let far = |spot: Spot| {
                let (run, letter) = self.item(spot);
                let bounds = run.bounds(letter);
                let x = (bounds.left + bounds.right) / 2.0 - near.x;
                let y = (bounds.top + bounds.bottom) / 2.0 - near.y;
                (spot.0.abs_diff(near.page as usize), x * x + y * y)
            };
            far(a).partial_cmp(&far(b)).unwrap_or(Ordering::Equal)
        })
    }

    /// The caret at this part of the width of a letter.
    fn caret_on(&self, spot: Spot, part: f64) -> CaretPlace {
        let (_, letter) = self.item(spot);
        self.caret_beside(spot, f64::from(letter.width) * part)
    }

    /// The caret this far right of the left edge of a letter.
    fn caret_beside(&self, spot: Spot, along: f64) -> CaretPlace {
        let (run, letter) = self.item(spot);
        let x = f64::from(letter.x) + along;
        let baseline = f64::from(run.baseline);
        let top = point(x, baseline - f64::from(run.ascender)).transform(run.to_page);
        let bottom = point(x, baseline + f64::from(run.descender)).transform(run.to_page);
        CaretPlace {
            page: spot.0 as u32,
            x: top.x.to_pt(),
            y: top.y.to_pt(),
            height: (bottom.y - top.y).to_pt().abs(),
        }
    }

    /// How far the caret is from this point, the page first.
    fn away(caret: &CaretPlace, near: &PagePlace) -> (u32, f64) {
        let y = (caret.y - near.y)
            .max(near.y - caret.y - caret.height)
            .max(0.0);
        (caret.page.abs_diff(near.page), (caret.x - near.x).hypot(y))
    }

    /// The place drawn from exactly this offset.
    fn exact(&self, offset: usize, near: Option<&PagePlace>) -> Option<Derived> {
        let (mut starting, mut inside, mut ending) = (Vec::new(), Vec::new(), Vec::new());
        for (spot, letter) in self.letters() {
            let range = letter.range();
            if range.start == offset {
                starting.push(spot);
            } else if range.start < offset && offset < range.end {
                inside.push(spot);
            } else if range.end == offset {
                ending.push(spot);
            }
        }
        // The place of a break is before the next line's first letter and
        // after the hyphen.
        let start = |spot: Spot| {
            let part = if self.item(spot).1.added() { 1.0 } else { 0.0 };
            (self.caret_on(spot, part), Some(spot))
        };
        // The characters of a long call are counted once, not for each
        // letter it draws.
        let counted = RefCell::new(HashMap::new());
        let within = |spot: Spot| {
            let range = self.item(spot).1.range();
            let text = self.text().as_bytes();
            // Characters, not bytes: count the bytes that start one.
            let chars = |range: Range<usize>| {
                text[range]
                    .iter()
                    .filter(|&&byte| byte & 0xC0 != 0x80)
                    .count()
            };
            let part = *counted
                .borrow_mut()
                .entry((range.start, range.end))
                .or_insert_with(|| {
                    #[cfg(test)]
                    self.counted
                        .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    chars(range.start..offset) as f64 / chars(range.clone()).max(1) as f64
                });
            (self.caret_on(spot, part), Some(spot))
        };
        let end = |spot: Spot| (self.caret_on(spot, 1.0), Some(spot));
        let Some(near) = near else {
            return self
                .choose(&starting, None)
                .map(start)
                .or_else(|| self.choose(&inside, None).map(within))
                .or_else(|| self.choose(&ending, None).map(end));
        };
        // A break with no space has one offset and two places, so all count.
        // The caret before an added hyphen is not one of them: the hyphen
        // stands for the break, and the caret goes after it.
        ending.retain(|&(page, index)| {
            let sheet = &self.sheets()[page];
            let after = sheet.letters.get(index + 1);
            !after.is_some_and(|after| {
                after.added()
                    && after.range().start == offset
                    && sheet.run(after).origin == Origin::Note
            })
        });
        // The space swallowed where a line wraps is no second place either.
        if !starting.is_empty() {
            let text = self.text();
            ending.retain(|&(page, index)| {
                let sheet = &self.sheets()[page];
                !sheet.blank(&sheet.letters[index], text)
            });
        }
        starting
            .into_iter()
            .map(start)
            .chain(inside.into_iter().map(within))
            .chain(ending.into_iter().map(end))
            .min_by(|a, b| {
                Self::away(&a.0, near)
                    .partial_cmp(&Self::away(&b.0, near))
                    .unwrap_or(Ordering::Equal)
            })
    }

    /// The letters of the note on a line, without its wrapping spaces.
    fn noted<'a>(
        &'a self,
        page: usize,
        line: &'a Line,
    ) -> impl Iterator<Item = (Spot, &'a Run, &'a Letter)> + Clone {
        line.items.iter().filter_map(move |&index| {
            let (run, letter) = self.item((page, index));
            (run.origin == Origin::Note).then_some(((page, index), run, letter))
        })
    }

    /// The line that holds this letter.
    fn line_of(&self, (page, index): Spot) -> Option<&Line> {
        self.lines(page)
            .iter()
            .find(|line| line.items.contains(&index) || line.trail.contains(&index))
    }

    /// A caret with its baseline here, held inside the page.
    fn caret_at(&self, page: usize, x: f64, baseline: f64, size: f64) -> CaretPlace {
        let height = (ASCENDER + DESCENDER) * size;
        let bottom = self
            .document
            .pages()
            .get(page)
            .map_or(f64::MAX, |sheet| sheet.frame.height().to_pt());
        CaretPlace {
            page: page as u32,
            x,
            y: (baseline - ASCENDER * size).min(bottom - height).max(0.0),
            height,
        }
    }

    /// The baseline and text size of a letter.
    fn baseline_of(&self, spot: Spot) -> (f64, f64) {
        let (run, letter) = self.item(spot);
        (run.baseline_at(letter.x), f64::from(run.size))
    }

    /// The commonest size of the direct text of the body, told once for the
    /// shown document.
    fn body_size(&self) -> f64 {
        *self.body.get_or_init(|| {
            let mut sizes: HashMap<u32, usize> = HashMap::new();
            for (spot, _) in self.letters() {
                let run = self.item(spot).0;
                if run.direct && !run.furniture {
                    *sizes.entry(run.size.to_bits()).or_default() += 1;
                }
            }
            sizes
                .into_iter()
                .max_by_key(|&(size, count)| (count, size))
                .map_or(SIZE, |(size, _)| f64::from(f32::from_bits(size)))
        })
    }

    /// The place of an offset in direct text that nothing is drawn from, from
    /// its neighbours in the source and on the page.
    fn between(&self, offset: usize, near: Option<&PagePlace>) -> Option<Derived> {
        let text = self.text();
        let (start, end) = source_line(text, offset);
        let (mut before, mut after) = (Vec::new(), Vec::new());
        let (mut reached, mut begins) = (0, usize::MAX);
        // Neighbours are text of the body written where it is drawn, unless
        // the page has no direct text at all.
        let direct = self.letters().any(|(spot, _)| {
            let run = self.item(spot).0;
            run.direct && !run.furniture
        });
        for (spot, letter) in self.letters() {
            let run = self.item(spot).0;
            if direct && (!run.placed || run.furniture) {
                continue;
            }
            let range = letter.range();
            if self.syntax().footnoted(range.start, offset) {
                continue;
            }
            if range.end <= offset && range.end >= reached {
                if range.end > reached {
                    before.clear();
                    reached = range.end;
                }
                before.push(spot);
            }
            if range.start >= offset && range.start <= begins {
                if range.start < begins {
                    after.clear();
                    begins = range.start;
                }
                after.push(spot);
            }
        }
        let size = self.body_size();
        let mut prev = self
            .choose(&before, near)
            .map(|spot| self.side_of_letter(spot));
        let mut next = self
            .choose(&after, near)
            .map(|spot| self.side_of_letter(spot));
        // A picture or a shape that a call draws can be nearer in the source
        // than any letter.
        // Only the nearest one on each side is asked for its call, which is a
        // walk of the source: a note can draw very many.
        type Drawing<'a> = Option<(usize, usize, &'a Picture)>;
        let (mut last, mut first): (Drawing, Drawing) = (None, None);
        for (page, sheet) in self.sheets().iter().enumerate() {
            for picture in &sheet.pictures {
                let Some(own) = picture.source.as_ref() else {
                    continue;
                };
                if picture.furniture
                    || !self.syntax().placed(own.start)
                    || self.syntax().footnoted(own.start, offset)
                {
                    continue;
                }
                if own.end <= offset && own.start >= reached {
                    if last.is_none_or(|(at, ..)| own.start >= at) {
                        last = Some((own.start, page, picture));
                    }
                } else if own.start >= offset
                    && own.start < begins
                    && first.is_none_or(|(at, ..)| own.start < at)
                {
                    first = Some((own.start, page, picture));
                }
            }
        }
        let written = |picture: &Picture| {
            let own = picture.source.clone().unwrap_or_default();
            self.code_around(&own).unwrap_or(own)
        };
        if let Some((_, page, picture)) = last {
            let call = written(picture);
            if call.end <= offset && call.end > reached {
                reached = call.end;
                prev = Some(self.side_of_picture(page, picture, call.end, size));
            }
        }
        if let Some((_, page, picture)) = first {
            let call = written(picture);
            if call.start >= offset && call.start < begins {
                begins = call.start;
                next = Some(self.side_of_picture(page, picture, call.start, size));
            }
        }
        // After a page or column break the text goes on elsewhere. A weak
        // one with nothing after it draws no page, and then does not count.
        let mut from = 0;
        let breaks = self.syntax().breaks_between(reached, offset);
        if let Some(&at) = breaks.last() {
            // A break after the offset too leaves it apart from what follows.
            let apart = self.syntax().broken_between(offset, begins);
            if apart {
                next = None;
            }
            let first = line_number(text, at) + 1;
            if next.is_some() {
                (prev, from) = (None, first);
            } else {
                // The page of what is before, or the first, and one for each
                // page break since, as far as there are pages. There it has a
                // line for each blank line since the last break.
                let before = prev.as_ref().map_or(0, |prev| prev.page);
                let pages = self.document.pages().len();
                let page = (before + self.syntax().pages_between(reached, offset)).min(pages - 1);
                if prev.is_none() || page > before || apart {
                    let blank = text
                        .split('\n')
                        .take(line_number(text, offset))
                        .skip(first)
                        .filter(|line| line.trim().is_empty())
                        .count();
                    return Some((self.top_left(page, blank), None));
                }
            }
        }
        let gap = prev.as_ref().map_or("", |_| &text[reached..offset]);
        // After a `\` the caret is where the next page line starts.
        let trimmed = gap.trim_end();
        let broken = trimmed.ends_with('\\') && !trimmed.ends_with("\\\\");
        let lines_on = gap[trimmed.len()..].matches('\n').count();
        if broken && (lines_on == 0 || (lines_on == 1 && next.is_none())) {
            let prev = prev?;
            if let Some(next) = next {
                return Some((next.left, next.spot));
            }
            let baseline = prev.above + LINE * size;
            let place = self.caret_at(prev.page, prev.indent, baseline, size);
            return Some((place, None));
        }
        let prev_here = prev.as_ref().filter(|_| reached > start);
        let next_here = next.as_ref().filter(|_| begins <= end);
        if let Some(prev) = prev_here
            && let Some(spot) = prev.spot
            && !gap.is_empty()
            && gap.chars().all(|c| c == ' ' || c == '\t')
            && next_here.is_none()
        {
            // Spaces at the end of a line are not drawn, so add their width.
            let (_, letter) = self.item(spot);
            let space = self.sheets()[spot.0].space(letter);
            let along = f64::from(letter.width) + gap.len() as f64 * space;
            let mut caret = self.caret_beside(spot, along);
            let sheet = self.document.pages().get(spot.0);
            let right = sheet.map_or(f64::MAX, |sheet| sheet.frame.width().to_pt());
            caret.x = caret.x.min(right);
            return Some((caret, Some(spot)));
        }
        // An offset that touches a neighbour was answered before this, so here
        // both sides of a marker are the same place on the page.
        match (prev_here, next_here) {
            (_, Some(next)) => Some((next.left, next.spot)),
            (Some(prev), None) => {
                let place = match prev.spot {
                    Some(spot) => self.after_written(spot, gap),
                    // Spaces after a picture are not drawn either.
                    None => {
                        let mut caret = prev.right;
                        if gap.chars().all(|c| c == ' ' || c == '\t') {
                            let sheet = self.document.pages().get(prev.page);
                            let right = sheet.map_or(f64::MAX, |sheet| sheet.frame.width().to_pt());
                            caret.x = (caret.x + gap.len() as f64 * SPACE * size).min(right);
                        }
                        caret
                    }
                };
                Some((place, prev.spot))
            }
            (None, None) => {
                let caret = self.on_empty_line(offset, from, prev, next, size);
                Some((caret, None))
            }
        }
    }

    fn side_of_letter(&self, spot: Spot) -> Side {
        let (_, letter) = self.item(spot);
        let line = self.line_of(spot);
        let baseline = self.baseline_of(spot).0;
        let around = line.map_or_else(
            || {
                let (run, letter) = self.item(spot);
                run.bounds(letter)
            },
            |line| line.bounds,
        );
        Side {
            page: spot.0,
            spot: Some(spot),
            drawn: spot.1,
            left: self.caret_on(spot, 0.0),
            right: self.caret_on(spot, 1.0),
            above: baseline,
            below: baseline,
            indent: line.map_or_else(|| self.caret_on(spot, 0.0).x, |line| line.note_left),
            around,
            source: letter.start as usize,
        }
    }

    /// A picture stands beside an offset with a caret as high as a line of
    /// text, at its bottom. `source` is the edge of its call that faces the
    /// offset.
    fn side_of_picture(&self, page: usize, picture: &Picture, source: usize, size: f64) -> Side {
        let around = picture.bounds();
        let at = |x: f64| self.caret_at(page, x, around.bottom - DESCENDER * size, size);
        Side {
            page,
            spot: None,
            drawn: picture.after,
            left: at(around.left),
            right: at(around.right),
            above: around.bottom,
            below: around.top + ASCENDER * size,
            indent: around.left,
            around,
            source,
        }
    }

    /// The caret after `prev` and what follows it in the source. A reference
    /// or an image written there draws past the letter, and the caret is at
    /// its right edge.
    fn after_written(&self, prev: Spot, gap: &str) -> CaretPlace {
        let mut caret = self.caret_on(prev, 1.0);
        let written = gap.trim_end();
        if written.is_empty() {
            return caret;
        }
        if let Some(line) = self.line_of(prev)
            && line.right > caret.x + 0.5
        {
            caret.x = line.right;
        }
        // The spaces after what is written are not drawn: their width is
        // added, for those on the line of the letter.
        if !gap.contains('\n') {
            let (_, letter) = self.item(prev);
            let spaces = (gap.len() - written.len()) as f64;
            let width = self.document.pages().get(prev.0);
            let width = width.map_or(f64::MAX, |sheet| sheet.frame.width().to_pt());
            caret.x = (caret.x + spaces * self.sheets()[prev.0].space(letter)).min(width);
        }
        caret
    }

    /// The place on a source line that nothing is drawn from, with a caret of
    /// the size of the body text.
    /// `from` is the first source line to count when there is no `prev`.
    fn on_empty_line(
        &self,
        offset: usize,
        from: usize,
        prev: Option<Side>,
        next: Option<Side>,
        size: f64,
    ) -> CaretPlace {
        let text = self.text();
        let here = line_number(text, offset);
        let line_of = |side: &Side| line_number(text, side.source);
        let first = prev.as_ref().map_or(from, |side| line_of(side) + 1);
        let last = next.as_ref().map_or(usize::MAX, line_of);
        // The blank lines between the neighbours, and which of them this is.
        // A line of hidden marks or of code goes with the blank one above it.
        let (mut count, mut nth) = (0, None);
        for (number, line) in text.split('\n').enumerate().take(last).skip(first) {
            if line.trim().is_empty() {
                if number <= here {
                    nth = Some(count);
                }
                count += 1;
            } else if number == here && count == 0 {
                break;
            }
        }
        let Some(nth) = nth else {
            return match (prev, next) {
                // Spaces after what closes a line, as a block's `]`, are not
                // drawn either.
                (Some(prev), _) => {
                    let (start, _) = source_line(text, offset);
                    let before = &text[start..offset];
                    let closed = before.trim_end_matches([' ', '\t']);
                    let mut caret = prev.right;
                    if !closed.is_empty() {
                        let spaces = (before.len() - closed.len()) as f64;
                        let sheet = self.document.pages().get(prev.page);
                        let width = sheet.map_or(f64::MAX, |sheet| sheet.frame.width().to_pt());
                        caret.x = (caret.x + spaces * SPACE * size).min(width);
                    }
                    caret
                }
                (None, Some(next)) => next.left,
                (None, None) => self.top_left(0, 0),
            };
        };
        let step = f64::from(nth as u32 + 1);
        // What the line counts from: the one before it in the source, or
        // lower down what was drawn there for something else.
        let (low, reach) = self.lowest(offset, prev.as_ref(), next.as_ref());
        let from = match (&prev, low) {
            (Some(prev), Some(low)) if (low.0, low.1) > (prev.page, prev.above) => Some(low),
            (Some(prev), _) => Some((prev.page, prev.above, prev.around)),
            // With nothing before it, only what is on the page of what
            // follows and above it: a page break can lie between.
            (None, low) => low.filter(|low| {
                next.as_ref()
                    .is_some_and(|next| low.0 == next.page && low.1 < next.below)
            }),
        };
        match (from, next) {
            (Some((page, above, around)), next) => {
                let below = next
                    .filter(|next| next.page == page)
                    // What follows can reach far over its first letter, as
                    // limits and numerators do.
                    .map(|next| next.below.min(next.around.top.min(reach) + size))
                    .filter(|&below| below > above);
                let baseline = match below {
                    Some(below) => above + (below - above) * step / f64::from(count as u32 + 1),
                    None => above + LINE * size * step,
                };
                let left = self.blank_left(offset, page, around, above);
                self.caret_at(page, left, baseline, size)
            }
            (None, Some(next)) => {
                let below = next.below;
                // Where there is no room above, they stay with what follows.
                let top = self.top_left(next.page, 0).y + ASCENDER * size;
                let baseline =
                    (below - LINE * size * f64::from((count - nth) as u32)).max(top.min(below));
                let left = self.blank_left(offset, next.page, next.around, below);
                self.caret_at(next.page, left, baseline, size)
            }
            (None, None) => self.top_left(0, nth),
        }
    }

    /// The lowest letter or picture, on the page of the last one, among what
    /// the outermost call that holds `prev` drew and what was drawn after
    /// `prev` and before `next`, as the entries of an outline are. A call
    /// that holds the offset too is not asked, nor are footnotes and
    /// furniture. The page, the baseline or bottom edge, and the box. With it
    /// goes the top of what the call or equation that holds `next` drew on
    /// its page.
    fn lowest(
        &self,
        offset: usize,
        prev: Option<&Side>,
        next: Option<&Side>,
    ) -> (Option<(usize, f64, Bounds)>, f64) {
        let mut reach = f64::MAX;
        // The outermost call or equation that holds a neighbour.
        let holding = |side: &Side| {
            let source = self.note_source()?;
            // A picture stands at an end of its call.
            let cursor = if side.spot.is_some() {
                typst::syntax::Side::After
            } else {
                typst::syntax::Side::Before
            };
            let mut node = LinkedNode::new(source.root()).leaf_at(side.source, cursor);
            let mut held = None;
            while let Some(inner) = node {
                if matches!(inner.kind(), SyntaxKind::FuncCall | SyntaxKind::Equation)
                    && !inner.range().contains(&offset)
                {
                    held = Some(inner.range());
                }
                node = inner.parent().cloned();
            }
            held
        };
        let (mine, theirs) = (prev.and_then(holding), next.and_then(holding));
        // In the order of drawing: a letter, or a picture before it.
        let after = prev.map(|prev| (prev.page, prev.drawn));
        let before = next.map(|next| (next.page, next.drawn));
        let drawn_between = |at: (usize, usize)| {
            after.is_none_or(|after| after < at) && before.is_some_and(|before| at < before)
        };
        let inside = |held: &Option<Range<usize>>, start: usize| {
            held.as_ref().is_some_and(|held| held.contains(&start))
        };
        let mut found = Vec::new();
        for (page, sheet) in self.sheets().iter().enumerate() {
            for (index, letter) in sheet.letters.iter().enumerate() {
                let run = sheet.run(letter);
                let start = letter.start as usize;
                let noted = run.origin == Origin::Note;
                let outside = run.furniture
                    || run.origin == Origin::Generated
                    || noted && self.syntax().footnoted(start, offset);
                // What is drawn of the next neighbour is not before it.
                let later = noted && inside(&theirs, start);
                if later && next.is_some_and(|next| next.page == page) {
                    reach = reach.min(run.bounds(letter).top);
                }
                if !outside
                    && !later
                    && (noted && inside(&mine, start) || drawn_between((page, index)))
                {
                    let bounds = run.bounds(letter);
                    found.push((page, run.baseline_at(letter.x), bounds));
                }
            }
            for picture in &sheet.pictures {
                let start = picture.source.as_ref().map(|source| source.start);
                let outside = picture.furniture
                    || start.is_some_and(|start| self.syntax().footnoted(start, offset));
                if !outside
                    && !start.is_some_and(|start| inside(&theirs, start))
                    && (start.is_some_and(|start| inside(&mine, start))
                        || drawn_between((page, picture.after)))
                {
                    let bounds = picture.bounds();
                    found.push((page, bounds.bottom, bounds));
                }
            }
        }
        // In columns the last one tells the column too.
        let columned = self.syntax().columned;
        let lowest = found.last().and_then(|&(page, _, last)| {
            let middle = self.document.pages().get(page)?.frame.width().to_pt() / 2.0;
            found
                .iter()
                .copied()
                .filter(|&(at, _, bounds)| {
                    at == page && (!columned || (bounds.left < middle) == (last.left < middle))
                })
                .max_by(|a, b| a.1.total_cmp(&b.1))
        });
        (lowest, reach)
    }

    /// Where a blank line starts: with the lines of the block that holds it,
    /// such as an indented one, and else with its column.
    fn blank_left(&self, offset: usize, page: usize, of: Bounds, baseline: f64) -> f64 {
        let block = self
            .note_source()
            .and_then(|source| block_around(source, offset));
        // Beside one another only columns keep their lines apart.
        let columned = self.syntax().columned;
        let within = block.and_then(|block| {
            self.lines(page)
                .iter()
                .filter(|line| {
                    !line.furniture
                        && (!columned
                            || line.bounds.left <= of.right && of.left <= line.bounds.right)
                        && self
                            .noted(page, line)
                            .any(|(_, _, letter)| block.contains(&(letter.start as usize)))
                })
                .map(|line| line.bounds.left)
                .reduce(f64::min)
        });
        within.unwrap_or_else(|| self.column_left(page, of, baseline))
    }

    /// The left edge of the column that holds `of`, a box with this baseline.
    /// It is the page's margin in the first column, never the left of a
    /// centred line.
    fn column_left(&self, page: usize, of: Bounds, baseline: f64) -> f64 {
        let body = || {
            self.lines(page).iter().filter(|line| {
                !line.furniture && self.noted(page, line).any(|(_, run, _)| run.direct)
            })
        };
        // A later column has lines of an earlier one beside it or lower, or
        // one with a column break between.
        let own = body().find(|line| line.bounds.left == of.left && line.bounds.top == of.top);
        let later = self.syntax().columned
            && body().any(|line| {
                let broken = line
                    .written
                    .zip(own.and_then(|own| own.written))
                    .is_some_and(|(from, to)| self.syntax().broken_between(from, to));
                line.bounds.right <= of.left + 1.0
                    && (broken || line.baseline >= baseline - 0.6 * line.size)
            });
        if later {
            return body()
                .filter(|line| line.bounds.left <= of.right && of.left <= line.bounds.right)
                .map(|line| line.bounds.left)
                .fold(of.left, f64::min);
        }
        let Some(sheet) = self.document.pages().get(page) else {
            return of.left;
        };
        if let Some(margin) = self.sheets()[page].margin.or(self.syntax().margin.0) {
            return margin;
        }
        let size = sheet.frame.size();
        let default = size.x.min(size.y).to_pt() * 2.5 / 21.0;
        let middle = size.x.to_pt() / 2.0;
        let centred =
            |line: &Line| ((line.bounds.left + line.bounds.right) / 2.0 - middle).abs() < 2.0;
        let least = body().map(|line| line.bounds.left).reduce(f64::min);
        match least {
            Some(least) if least <= default || !body().all(centred) => least,
            _ => default,
        }
    }

    /// The first lines of the text area of a note with nothing drawn.
    fn top_left(&self, page: usize, line: usize) -> CaretPlace {
        let (left, top) = self.syntax().margin;
        let margin = self
            .sheets()
            .get(page)
            .and_then(|sheet| sheet.margin)
            .or(left)
            .unwrap_or_else(|| {
                let size = self
                    .document
                    .pages()
                    .get(page)
                    .map(|sheet| sheet.frame.size());
                size.map_or(0.0, |size| size.x.min(size.y).to_pt() * 2.5 / 21.0)
            });
        let baseline = top.unwrap_or(margin) + ASCENDER * SIZE + LINE * SIZE * line as f64;
        self.caret_at(page, margin, baseline, SIZE)
    }

    /// Where the caret for a place in the note goes.
    pub fn caret(&self, offset: u32, near: Option<&PagePlace>) -> PageCaret {
        let (caret, _) = self.derived(self.mark.inward(offset), near);
        self.mark.caret(caret)
    }

    /// [`Shown::caret`], with the letter its place was derived from.
    fn derived(&self, offset: u32, near: Option<&PagePlace>) -> (PageCaret, Option<Spot>) {
        let Some(source) = self.note_source() else {
            return Default::default();
        };
        let offset = offset as usize;
        if !source.text().is_char_boundary(offset) {
            return Default::default();
        }
        let code = code_at(source, offset);
        let mut place = self.exact(offset, near);
        if place.is_none() && code.is_none() {
            place = self.between(offset, near);
        }
        let caret = PageCaret {
            place: place.map(|derived| derived.0),
            code: code.map(source_range),
        };
        (caret, place.and_then(|derived| derived.1))
    }

    /// The code around something drawn from these bytes of the note.
    fn code_around(&self, range: &Range<usize>) -> Option<Range<usize>> {
        let source = self.note_source()?;
        code_at(source, range.start).or_else(|| code_at(source, range.start + 1))
    }

    fn file_name(&self, id: FileId) -> String {
        let path = id.vpath().get_without_slash();
        match id.root() {
            VirtualRoot::Package(package) => format!("{package}/{path}"),
            VirtualRoot::Project => path.to_string(),
        }
    }

    /// The target of a link, when it is a place that exists.
    fn target(&self, destination: &Destination) -> Option<PagePlace> {
        let position = match destination {
            Destination::Position(position) => *position,
            Destination::Location(location) => self.document.introspector().position(*location)?,
            Destination::Url(_) => return None,
        };
        let page = position.page.get() - 1;
        let (x, y) = (position.point.x.to_pt(), position.point.y.to_pt());
        if page >= self.document.pages().len() || !x.is_finite() || !y.is_finite() {
            return None;
        }
        Some(PagePlace {
            page: u32::try_from(page).ok()?,
            x,
            y,
        })
    }

    /// What a click at this point of this page leads to.
    pub fn hit(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let mut hit = self.clicked(page, x, y)?;
        hit.offset = hit.offset.map(|offset| self.mark.outward(offset));
        hit.code = hit
            .code
            .map(|code| self.mark.range(code.start as usize..code.end as usize));
        Some(hit)
    }

    fn clicked(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let index = page as usize;
        let sheet = self.document.pages().get(index)?;
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let mut probe = Probe {
            click: point(x, y),
            note: self.note,
            syntax: self.syntax(),
            sheet: self.sheets().get(index)?,
            letter: None,
            other: None,
            link: None,
            cut: false,
            left: self.budget,
        };
        probe.frame(&sheet.frame, Transform::identity());
        let mut hit = PageHit::default();
        match probe.link {
            Some(Destination::Url(url)) => hit.link = Some(url.as_str().to_string()),
            Some(other) => hit.target = self.target(other),
            None => {}
        }
        // A letter wins over any shape or image at the point.
        let letter = probe.letter.is_some();
        match probe.letter.or(probe.other) {
            Some(met) if met.file == self.note => {
                let offset = if letter {
                    self.nearest_stop(&met)
                } else {
                    met.range.start
                };
                hit.offset = Some(offset as u32);
                hit.code = self.code_around(&met.range).map(source_range);
            }
            Some(met) => hit.file = Some(self.file_name(met.file)),
            None if probe.cut => {}
            None => {
                hit.offset = self.nearest_end(index, x, y).map(|offset| offset as u32);
                hit.code = hit.offset.and_then(|offset| {
                    code_at(self.note_source()?, offset as usize).map(source_range)
                });
            }
        }
        let empty = hit.offset.is_none()
            && hit.file.is_none()
            && hit.link.is_none()
            && hit.target.is_none();
        (!empty).then_some(hit)
    }

    /// The offset a click on a letter of the note answers: the nearest of
    /// its ends, or of the places between the characters of a ligature.
    fn nearest_stop(&self, met: &Met) -> usize {
        let text = self.text().get(met.range.clone()).unwrap_or_default();
        let inner = ligature(text);
        if inner.is_empty() {
            return if met.along > 0.5 {
                met.range.end
            } else {
                met.range.start
            };
        }
        let nth = (met.along * inner.len() as f64).round() as usize;
        inner
            .get(nth)
            .map_or(met.range.end, |at| met.range.start + at)
    }

    /// The letters of a line that moves and clicks end at: those of direct
    /// text, or all of the note's when the line has none.
    fn chosen<'a>(
        &'a self,
        page: usize,
        line: &'a Line,
    ) -> impl Iterator<Item = (Spot, &'a Run, &'a Letter)> {
        let direct = self.noted(page, line).any(|(_, run, _)| run.direct);
        self.noted(page, line)
            .filter(move |(_, run, _)| run.direct || !direct)
    }

    /// The stops at the left and right ends of a line. When something not in
    /// the direct text is drawn past one of them, such as what a call or a
    /// reference draws, the end is on the far side of what is written there.
    fn ends(&self, page: usize, line: &Line) -> Option<(Stop, Stop)> {
        let left = self
            .chosen(page, line)
            .min_by(|a, b| a.1.bounds(a.2).left.total_cmp(&b.1.bounds(b.2).left))?;
        let right = self
            .chosen(page, line)
            .max_by(|a, b| a.1.bounds(a.2).right.total_cmp(&b.1.bounds(b.2).right))?;
        let stop = |spot: Spot, offset: usize, part: f64| Stop {
            x: self.caret_on(spot, part).x,
            offset,
            spot,
        };
        let range = left.2.range();
        let mut start = if left.1.empty || left.2.added() {
            stop(left.0, range.end, if left.1.empty { 0.0 } else { 1.0 })
        } else {
            stop(left.0, range.start, 0.0)
        };
        let part = if right.1.empty { 0.0 } else { 1.0 };
        let mut end = stop(right.0, right.2.range().end, part);
        let Some(source) = self.note_source() else {
            return Some((start, end));
        };
        let (text, syntax) = (source.text(), self.syntax());
        // The number of a footnote entry is drawn beside the footnote's text,
        // and the call it is made from is in the body.
        let entry = syntax.footnoted(range.start, usize::MAX);
        if !entry && left.1.direct && line.bounds.left < left.1.bounds(left.2).left - 0.5 {
            let (from, _) = source_line(text, range.start);
            let before = text[from..range.start].trim_end().len() + from;
            if before > from
                && syntax.in_code(before - 1)
                && let Some(code) = code_at(source, before - 1)
                && code.start >= from
            {
                (start.offset, start.x) = (code.start, line.bounds.left);
            }
        }
        if !entry && right.1.direct && line.right > right.1.bounds(right.2).right + 0.5 {
            let after = right.2.range().end;
            let (_, to) = source_line(text, after);
            let at = to - text[after..to].trim_start().len();
            if syntax.in_code(at)
                && let Some(code) = code_at(source, at + 1)
            {
                (end.offset, end.x) = (code.end, line.right);
            }
        }
        Some((start, end))
    }

    /// The lines of a page a click on nothing can answer with: those of the
    /// body that hold direct text.
    fn clickable(&self, page: usize) -> Vec<&Line> {
        self.lines(page)
            .iter()
            .filter(|line| self.is_clickable(page, line))
            .collect()
    }

    fn is_clickable(&self, page: usize, line: &Line) -> bool {
        !line.furniture && self.noted(page, line).any(|(_, run, _)| run.direct)
    }

    /// The end of the lowest line of the last run of a page.
    fn last_end(&self, page: usize) -> Option<usize> {
        let lines = self.lines(page);
        let runs = runs(lines, self.syntax());
        let last = lines
            .iter()
            .enumerate()
            .filter(|(_, line)| self.is_clickable(page, line))
            .map(|(at, line)| (runs[at], line))
            .max_by(|a, b| {
                (a.0, a.1.baseline)
                    .partial_cmp(&(b.0, b.1.baseline))
                    .unwrap_or(Ordering::Equal)
            })?
            .1;
        Some(self.ends(page, last)?.1.offset)
    }

    /// The nearer end of the nearest line of note text of a page, for a
    /// click on nothing. None when the walk's budget ran out before it could
    /// tell.
    fn nearest_end(&self, page: usize, x: f64, y: f64) -> Option<usize> {
        let cut = |from: usize| self.sheets().iter().skip(from).any(|sheet| sheet.cut);
        if self.sheets().get(page)?.cut {
            return None;
        }
        let lines = self.clickable(page);
        let below = lines.iter().all(|line| y > line.bounds.bottom);
        if below {
            let pages = self.document.pages().len();
            // A page with lines to click stays the answer while anything of
            // the body is drawn later, an equation or a figure too.
            let bare = |page: usize| {
                if lines.is_empty() {
                    return self.clickable(page).is_empty();
                }
                // Every letter counts, from whatever file: lines keep only
                // those of the note.
                let sheet = &self.sheets()[page];
                sheet.letters.iter().all(|l| sheet.run(l).furniture)
                    && sheet.pictures.iter().all(|picture| picture.furniture)
            };
            if (page + 1..pages).all(bare) {
                if cut(page + 1) {
                    return None;
                }
                return Some(self.text().len());
            }
            if lines.is_empty() {
                let earlier = (0..page).rev().find_map(|page| self.last_end(page));
                return earlier.or_else(|| {
                    (page + 1..pages).find_map(|page| {
                        let lines = self.clickable(page);
                        let first = lines.into_iter().min_by_key(|line| line.first)?;
                        Some(self.ends(page, first)?.0.offset)
                    })
                });
            }
            return self.last_end(page);
        }
        let beside = |line: &Line| {
            let above = (line.bounds.top - y).max(y - line.bounds.bottom).max(0.0);
            let aside = (line.bounds.left - x).max(x - line.bounds.right).max(0.0);
            (above * UPRIGHT).hypot(aside)
        };
        let line = lines
            .into_iter()
            .min_by(|a, b| beside(a).total_cmp(&beside(b)))?;
        let (start, end) = self.ends(page, line)?;
        Some(
            if (x - line.bounds.left).abs() <= (x - line.bounds.right).abs() {
                start.offset
            } else {
                end.offset
            },
        )
    }

    /// The places of a line a move can end at, from its letters.
    fn stops(&self, page: usize, line: &Line) -> Vec<Stop> {
        let text = self.text();
        let mut stops = Vec::new();
        for (spot, run, letter) in self.chosen(page, line) {
            let range = letter.range();
            let mut stop = |offset: usize, part: f64| {
                stops.push(Stop {
                    x: self.caret_on(spot, part).x,
                    offset,
                    spot,
                });
            };
            if run.empty {
                stop(range.end, 0.0);
                continue;
            }
            if letter.added() {
                stop(range.end, 1.0);
                continue;
            }
            // A ligature has a stop before each of its characters.
            let inner = text
                .get(range.clone())
                .filter(|_| run.text)
                .map(ligature)
                .unwrap_or_default();
            stop(range.start, 0.0);
            for (nth, at) in inner.iter().enumerate().skip(1) {
                stop(range.start + at, nth as f64 / inner.len() as f64);
            }
            stop(range.end, 1.0);
        }
        // The ends past what is written around the direct text.
        if let Some((start, end)) = self.ends(page, line) {
            stops.extend([start, end]);
        }
        stops
    }

    /// The caret after one step by the lines of the page.
    pub fn step(
        &self,
        offset: u32,
        step: MoveStep,
        x: Option<f64>,
        near: Option<&PagePlace>,
    ) -> PageMove {
        let mut moved = self.stepped(self.mark.inward(offset), step, x, near);
        moved.offset = self.mark.outward(moved.offset);
        moved
    }

    fn stepped(
        &self,
        offset: u32,
        step: MoveStep,
        x: Option<f64>,
        near: Option<&PagePlace>,
    ) -> PageMove {
        let (caret, spot) = self.derived(offset, near);
        let caret = caret.place;
        let keep = x.filter(|x| x.is_finite());
        let stay = PageMove {
            offset,
            x: keep.or(caret.map(|place| place.x)).unwrap_or(0.0),
            place: caret,
        };
        let Some(from) = caret else {
            return stay;
        };
        let page = from.page as usize;
        // The baseline of the caret, whatever its size.
        let baseline = from.y + from.height * ASCENDER / (ASCENDER + DESCENDER);
        let lines = self.lines(page);
        let apart = |line: &Line| {
            let aside = (line.bounds.left - from.x).max(from.x - line.bounds.right);
            ((line.baseline - baseline).abs(), aside.max(0.0))
        };
        // The line of the letter the caret came from, else one close to it.
        let own = spot.and_then(|(_, letter)| {
            lines
                .iter()
                .position(|line| line.items.contains(&letter) || line.trail.contains(&letter))
        });
        let near_by = lines
            .iter()
            .enumerate()
            .filter(|(_, line)| {
                let (below, aside) = apart(line);
                below < 0.6 * line.size && aside < line.size
            })
            .min_by(|a, b| {
                apart(a.1)
                    .partial_cmp(&apart(b.1))
                    .unwrap_or(Ordering::Equal)
            })
            .map(|(at, _)| at);
        let current = own.or(near_by);
        let on = |page: usize, line: &Line, stop: Stop| {
            let place = self.caret_on_line(page, line, &stop);
            PageMove {
                offset: stop.offset as u32,
                x: stay.x,
                place: Some(place),
            }
        };
        match step {
            MoveStep::LineStart | MoveStep::LineEnd => {
                // A caret with no letter of its own is on an empty line, and
                // the line near it is another.
                let Some(line) = own.map(|at| &lines[at]) else {
                    return self.beside_picture(offset, step, from).unwrap_or(stay);
                };
                let stop = self.ends(page, line).map(|(start, end)| {
                    if step == MoveStep::LineStart {
                        start
                    } else {
                        end
                    }
                });
                match stop {
                    Some(stop) => {
                        let x = stop.x;
                        PageMove {
                            x,
                            ..on(page, line, stop)
                        }
                    }
                    None => stay,
                }
            }
            MoveStep::Up | MoveStep::Down => {
                let up = step == MoveStep::Up;
                let target = self.line_beyond(up, page, (from.x, baseline), current, stay.x);
                match target {
                    Some((other, line, crossed)) => {
                        let stop = self
                            .stops(other, line)
                            .into_iter()
                            .min_by(|a, b| (a.x - stay.x).abs().total_cmp(&(b.x - stay.x).abs()));
                        let Some(stop) = stop else {
                            return stay;
                        };
                        let mut moved = on(other, line, stop);
                        // The place kept from a column is none of the next
                        // one: from there on the caret keeps to where it is.
                        if crossed && other == page && self.syntax().columned {
                            moved.x = moved.place.map_or(moved.x, |place| place.x);
                        }
                        moved
                    }
                    None => {
                        let edge = if up {
                            current
                                .and_then(|at| self.ends(page, &lines[at]))
                                .map(|(start, _)| start.offset)
                        } else {
                            Some(self.text().len())
                        };
                        let Some(edge) = edge else {
                            return stay;
                        };
                        let place = self.derived(edge as u32, near).0.place;
                        // The end of the note can be drawn above the caret,
                        // as above a footnote: down never goes up to it.
                        // By baselines: a bigger letter starts higher on
                        // the same line.
                        let higher = |place: CaretPlace| {
                            let below = place.height * ASCENDER / (ASCENDER + DESCENDER);
                            (place.page, place.y + below) < (from.page, baseline - 2.0)
                        };
                        if !up && place.is_some_and(higher) {
                            return stay;
                        }
                        PageMove {
                            offset: edge as u32,
                            x: stay.x,
                            place,
                        }
                    }
                }
            }
        }
    }

    /// Home or End right after a picture that ends a source line: on the
    /// page line that holds it, else the picture is the line.
    fn beside_picture(&self, offset: u32, step: MoveStep, from: CaretPlace) -> Option<PageMove> {
        let page = from.page as usize;
        let here = offset as usize;
        let (line_start, _) = source_line(self.text(), here);
        let middle = from.y + from.height * 0.5;
        let (source, bounds) = self
            .sheets()
            .get(page)?
            .pictures
            .iter()
            .find_map(|picture| {
                let source = picture.source.as_ref()?;
                let bounds = picture.bounds();
                let ends = source.end <= here && source.start >= line_start;
                (picture.image
                    && ends
                    && (bounds.right - from.x).abs() < 0.5
                    && bounds.top <= middle
                    && middle <= bounds.bottom + from.height)
                    .then_some((source, bounds))
            })?;
        let held = self.lines(page).iter().find(|line| {
            line.bounds.top <= bounds.top + 0.5
                && line.bounds.bottom >= bounds.bottom - 0.5
                && line.bounds.left <= bounds.left + 0.5
                && line.bounds.right >= bounds.right - 0.5
        });
        if let Some(line) = held {
            let (start, end) = self.ends(page, line)?;
            let stop = if step == MoveStep::LineStart {
                start
            } else {
                end
            };
            let place = self.caret_on_line(page, line, &stop);
            return Some(PageMove {
                offset: stop.offset as u32,
                x: stop.x,
                place: Some(place),
            });
        }
        if step == MoveStep::LineEnd {
            return None;
        }
        let call = self.code_around(source).unwrap_or_else(|| source.clone());
        let place = CaretPlace {
            x: bounds.left,
            ..from
        };
        Some(PageMove {
            offset: call.start as u32,
            x: place.x,
            place: Some(place),
        })
    }

    /// The line a step up or down goes to. It is the nearest line of the page
    /// in that direction that is under or over the current line or the kept
    /// place. Else the page goes on in another column: the next line drawn
    /// (or the one drawn before), and the top (or bottom) line of its column.
    /// Else the first column of the next page, or the last of the one before.
    /// With the line goes whether it is of another column than the caret.
    fn line_beyond(
        &self,
        up: bool,
        page: usize,
        (stands, baseline): (f64, f64),
        current: Option<usize>,
        x: f64,
    ) -> Option<(usize, &Line, bool)> {
        let across =
            |a: &Line, b: &Line| a.bounds.left <= b.bounds.right && b.bounds.left <= a.bounds.right;
        let lines = self.lines(page);
        // With no line of its own, the caret goes by the line nearest in
        // height, one under or over it before one of another column.
        let runs = runs(lines, self.syntax());
        let stood = current.or_else(|| {
            let far = |line: &Line| {
                // Where the caret stands, not the place kept from lines before.
                let aside = line.bounds.left > stands + 1.0 || line.bounds.right < stands - 1.0;
                (aside, (line.baseline - baseline).abs())
            };
            (0..lines.len()).min_by(|&a, &b| {
                let (a, b) = (far(&lines[a]), far(&lines[b]));
                a.partial_cmp(&b).unwrap_or(Ordering::Equal)
            })
        });
        let run = stood.map(|at| runs[at]);
        let current = current.map(|at| &lines[at]);
        let aside = |line: &Line| (line.bounds.left - x).max(x - line.bounds.right).max(0.0);
        let beyond = lines.iter().enumerate().filter(|(_, line)| {
            let past = if up {
                line.baseline < baseline - 2.0
            } else {
                line.baseline > baseline + 2.0
            };
            let same_row = current
                .is_some_and(|current| (line.baseline - current.baseline).abs() < 0.6 * line.size);
            past && !same_row && !line.furniture
        });
        // A line of the same run is under or over it wherever it stands, as
        // a centred one is.
        let under = beyond.filter(|&(at, line)| {
            aside(line) == 0.0
                || current.is_some_and(|current| across(current, line))
                || run == Some(runs[at])
        });
        let distance = |line: &Line| (line.baseline - baseline).abs();
        let nearest = under.min_by(|(_, a), (_, b)| {
            // Lines at one height count as equally near.
            let (a_far, b_far) = (distance(a), distance(b));
            if (a_far - b_far).abs() < 2.0 {
                aside(a).total_cmp(&aside(b))
            } else {
                a_far.total_cmp(&b_far)
            }
        });
        if let Some((at, line)) = nearest {
            // A line under or over the one the caret is on has not left
            // its column, whatever its run, as under an uneven table.
            let apart = stood.is_none_or(|stood| !across(&lines[stood], line));
            return Some((page, line, apart && run != Some(runs[at])));
        }
        // The line at this end of the column of the line drawn next.
        let column = |page: usize, next: &dyn Fn(usize, &Line) -> bool| {
            let lines = self.lines(page);
            let next = |&(at, line): &(usize, &Line)| !line.furniture && next(at, line);
            let body = lines.iter().enumerate().filter(next).map(|(_, line)| line);
            let drawn = if up {
                body.max_by_key(|line| line.first)
            } else {
                body.min_by_key(|line| line.first)
            }?;
            let column = lines
                .iter()
                .enumerate()
                .filter(next)
                .map(|(_, line)| line)
                .filter(|line| across(drawn, line));
            let end = if up {
                column.max_by(|a, b| a.baseline.total_cmp(&b.baseline))
            } else {
                column.min_by(|a, b| a.baseline.total_cmp(&b.baseline))
            }?;
            Some((page, end))
        };
        // Only a note with columns has another one. What stands apart in the
        // same run is still no column, as a centred equation, and nor is a
        // cell of a table that reaches into this one.
        let cell = |current: &Line, line: &Line| {
            let inside =
                |table: &Range<usize>, l: &Line| l.written.is_some_and(|at| table.contains(&at));
            self.syntax().tables.iter().any(|table| {
                inside(table, line)
                    && lines
                        .iter()
                        .any(|other| across(current, other) && inside(table, other))
            })
        };
        let split = stood.filter(|_| self.syntax().columned);
        let other_column = split.map(|at| &lines[at]).and_then(|current| {
            column(page, &|at, line| {
                !across(current, line)
                    && run != Some(runs[at])
                    && !cell(current, line)
                    && if up {
                        line.first < current.first
                    } else {
                        line.first > current.first
                    }
            })
        });
        let other_column = other_column.map(|(page, line)| (page, line, true));
        other_column.or_else(|| {
            let next = if up {
                (0..page)
                    .rev()
                    .find_map(|other| column(other, &|_, _| true))
            } else {
                (page + 1..self.document.pages().len())
                    .find_map(|other| column(other, &|_, _| true))
            };
            next.map(|(page, line)| (page, line, true))
        })
    }

    /// The caret of a stop of a line.
    fn caret_on_line(&self, page: usize, line: &Line, stop: &Stop) -> CaretPlace {
        let (run, letter) = self.item(stop.spot);
        let local = point(stop.x, line.baseline).transform(run.back);
        let mut caret = self.caret_beside(stop.spot, local.x.to_pt() - f64::from(letter.x));
        caret.x = stop.x;
        caret.page = page as u32;
        caret
    }

    /// The selection rectangles of each range, on pages `first..=last`, or
    /// none for more ranges or rectangles than one lookup takes.
    pub fn rects(
        &self,
        ranges: &[SourceRange],
        first: u32,
        last: u32,
    ) -> Option<Vec<Vec<PageRect>>> {
        if ranges.len() > MAX_RANGES {
            return None;
        }
        let mut left = MAX_RECTS;
        let length = self.text().len();
        // All the pages asked for: the limits here are of the rectangles and
        // the work, not of one answer's pictures.
        let count = self.document.pages().len();
        let pages = (first as usize).min(count)..(last as usize).saturating_add(1).min(count);
        // Each range looks at every letter and drawing of the pages in view.
        let looked_at: usize = pages
            .clone()
            .filter_map(|page| self.sheets().get(page))
            .map(|sheet| sheet.letters.len() + sheet.pictures.len())
            .sum();
        if ranges.len().saturating_mul(looked_at) > self.work {
            return None;
        }
        ranges
            .iter()
            .map(|range| {
                let inward = |offset| self.mark.inward(offset) as usize;
                let (start, end) = (inward(range.start), inward(range.end));
                let mut rects = Vec::new();
                if start >= end || end > length {
                    return Some(rects);
                }
                for page in pages.clone() {
                    self.page_rects(page, start..end, &mut rects);
                    if rects.len() > left {
                        return None;
                    }
                }
                left = left.checked_sub(rects.len())?;
                Some(rects)
            })
            .collect()
    }

    fn page_rects(&self, page: usize, range: Range<usize>, rects: &mut Vec<PageRect>) {
        let Some(sheet) = self.sheets().get(page) else {
            return;
        };
        let rect = |left: f64, right: f64, top: f64, bottom: f64| PageRect {
            page: page as u32,
            x: left,
            y: top,
            width: right - left,
            height: bottom - top,
        };
        let text = self.text();
        // The sides of each letter of a line, the selected part of it, and
        // none for one that is not selected. Kept to fill once for each line.
        let mut spans: Vec<Sides> = Vec::new();
        for line in self.lines(page) {
            spans.clear();
            for (_, run, letter) in self.noted(page, line) {
                if run.empty {
                    continue;
                }
                let own = letter.range();
                let bounds = run.bounds(letter);
                let selected = own.start < range.end && range.start < own.end;
                let part = selected.then(|| {
                    // A ligature gives the share of its selected characters.
                    let inner = text
                        .get(own.clone())
                        .filter(|_| run.text)
                        .map(ligature)
                        .unwrap_or_default();
                    if inner.is_empty() {
                        return (bounds.left, bounds.right);
                    }
                    let characters = |to: usize| {
                        let at = to.saturating_sub(own.start);
                        inner.iter().filter(|&&start| start < at).count() as f64
                    };
                    let one = (bounds.right - bounds.left) / inner.len() as f64;
                    (
                        bounds.left + one * characters(range.start),
                        bounds.left + one * characters(range.end),
                    )
                });
                spans.push((bounds.left, bounds.right, part));
            }
            // From the left: a letter that is not selected ends a rectangle.
            spans.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut open: Option<(f64, f64)> = None;
            let close = |open: &mut Option<(f64, f64)>, rects: &mut Vec<PageRect>| {
                if let Some((left, right)) = open.take().filter(|(left, right)| left < right) {
                    rects.push(rect(left, right, line.bounds.top, line.bounds.bottom));
                }
            };
            for &(_, _, part) in &spans {
                match part {
                    Some((left, right)) => {
                        let (from, to) = open.unwrap_or((left, right));
                        open = Some((from.min(left), to.max(right)));
                    }
                    None => close(&mut open, rects),
                }
            }
            close(&mut open, rects);
        }
        for picture in &sheet.pictures {
            let start = picture.source.as_ref().map(|source| source.start);
            if picture.image && start.is_some_and(|start| range.contains(&start)) {
                let bounds = picture.bounds();
                rects.push(rect(bounds.left, bounds.right, bounds.top, bounds.bottom));
            }
        }
    }
}

/// The left and right of a letter, and of its selected part when it has one.
type Sides = (f64, f64, Option<(f64, f64)>);

/// The most characters a ligature stands for.
const LIGATURE: usize = 16;

/// Where each character of a ligature starts, none for other text.
fn ligature(text: &str) -> Vec<usize> {
    let letters = text.len() <= 4 * LIGATURE
        && text.chars().all(char::is_alphabetic)
        && (2..=LIGATURE).contains(&text.chars().count());
    if !letters {
        return Vec::new();
    }
    text.char_indices().map(|(at, _)| at).collect()
}

fn source_range(range: Range<usize>) -> SourceRange {
    SourceRange {
        start: range.start as u32,
        end: range.end as u32,
    }
}

/// Whether a point is in the rectangle of this size at this position.
fn inside(point: Point, at: Point, size: Size) -> bool {
    point.x >= at.x && point.x <= at.x + size.x && point.y >= at.y && point.y <= at.y + size.y
}

/// Whether the point is on the fill or the stroke of the shape. The stroke is
/// tested without its dash pattern, which the note chooses and whose
/// expansion has no bound.
fn under_shape(shape: &Shape, point: Point, left: &mut usize) -> bool {
    let curve = || match &shape.geometry {
        Geometry::Line(to) => Cow::Owned(Curve(vec![
            CurveItem::Move(Point::zero()),
            CurveItem::Line(*to),
        ])),
        Geometry::Rect(size) => Cow::Owned(Curve::rect(*size)),
        Geometry::Curve(curve) => Cow::Borrowed(curve),
    };
    // Testing a curve costs as much as it has segments.
    let mut charge = |segments: usize| {
        let enough = segments <= *left;
        *left = left.saturating_sub(segments);
        enough
    };
    if shape.fill.is_some() {
        if let Geometry::Curve(curve) = &shape.geometry
            && !charge(curve.0.len())
        {
            return false;
        }
        let filled = match &shape.geometry {
            Geometry::Line(_) => false,
            Geometry::Rect(size) => inside(point, Point::zero(), *size),
            Geometry::Curve(curve) => curve.contains(shape.fill_rule, point),
        };
        if filled {
            return true;
        }
    }
    let Some(stroke) = &shape.stroke else {
        return false;
    };
    let curve = curve();
    if curve.0.len() > MAX_SEGMENTS || !charge(curve.0.len()) {
        return false;
    }
    let bounds = curve.bbox(None);
    // A miter reaches this far from the curve at most.
    let reach = stroke.thickness * stroke.miter_limit.get().max(1.0);
    let sane = |length: Abs| length.to_pt().abs() <= MAX_STROKED;
    if stroke.thickness.approx_empty()
        || !sane(stroke.thickness)
        || !sane(bounds.max.x - bounds.min.x)
        || !sane(bounds.max.y - bounds.min.y)
        || point.x < bounds.min.x - reach
        || point.x > bounds.max.x + reach
        || point.y < bounds.min.y - reach
        || point.y > bounds.max.y + reach
    {
        return false;
    }
    let solid = FixedStroke {
        dash: None,
        ..stroke.clone()
    };
    curve.stroke_contains(&solid, point)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::packages::PackageSource;
    use crate::page_pixels::HeldPicture;
    use crate::settings::PdfDefaults;
    use crate::typst_engine::{Engine, TypesetRequest, TypesetResult};
    use std::sync::atomic::AtomicBool;
    use typst_library::layout::Point;
    use typst_library::layout::{Frame, FrameItem};
    use typst_library::visualize::Geometry;

    /// One drawn glyph: its box on a page, its text and where it came from.
    #[derive(Debug, Clone)]
    struct Glyph {
        page: u32,
        x: f64,
        baseline: f64,
        width: f64,
        size: f64,
        text: String,
        file: Option<String>,
        offset: Option<usize>,
    }

    struct Seen {
        engine: Engine,
        dir: tempfile::TempDir,
        result: TypesetResult,
    }

    impl Seen {
        fn new(source: &str) -> Self {
            Self::with_files(source, &[])
        }

        fn with_files(source: &str, files: &[(&str, &str)]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            for (name, text) in files {
                std::fs::write(dir.path().join(name), text).unwrap();
            }
            let engine = Engine::new();
            let result = typeset(&engine, dir.path(), source, 1);
            Self {
                engine,
                dir,
                result,
            }
        }

        fn shown(&self) -> Arc<Shown> {
            self.engine.shown().expect("a shown document")
        }

        fn glyphs(&self) -> Vec<Glyph> {
            let shown = self.shown();
            let mut out = Vec::new();
            for (page, sheet) in shown.document.pages().iter().enumerate() {
                walk(&shown, &sheet.frame, page as u32, Point::zero(), &mut out);
            }
            out
        }

        /// The first glyph, on any page, that came from `offset` of the note.
        fn glyph_at(&self, offset: usize) -> Glyph {
            self.glyphs()
                .into_iter()
                .find(|glyph| glyph.file.is_none() && glyph.offset == Some(offset))
                .unwrap_or_else(|| panic!("no glyph from offset {offset}"))
        }

        /// A click in the left half of a glyph.
        fn click(&self, glyph: &Glyph) -> Option<PageHit> {
            self.click_at(
                glyph.page,
                glyph.x + glyph.width * 0.25,
                glyph.baseline - glyph.size * 0.3,
            )
        }

        fn click_at(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
            self.engine
                .page_hit(1, page, x, y)
                .expect("a shown revision")
        }
    }

    fn typeset(
        engine: &Engine,
        root: &std::path::Path,
        source: &str,
        revision: u32,
    ) -> TypesetResult {
        let request = TypesetRequest {
            source: source.to_string(),
            revision,
            last: u32::MAX,
            settled: true,
            ..TypesetRequest::default()
        };
        engine
            .typeset(root, "note.typ", &request, &PdfDefaults::default())
            .unwrap()
    }

    /// Positions follow group translations only, as the cases here need.
    fn walk(shown: &Shown, frame: &Frame, page: u32, origin: Point, out: &mut Vec<Glyph>) {
        for (pos, item) in frame.items() {
            let at = origin + *pos;
            match item {
                FrameItem::Group(group) => {
                    let moved = Point::new(group.transform.tx, group.transform.ty);
                    walk(shown, &group.frame, page, at + moved, out);
                }
                FrameItem::Text(text) => {
                    let mut x = at.x;
                    for glyph in &text.glyphs {
                        let width = glyph.x_advance.at(text.size);
                        let (span, within) = glyph.span;
                        let id = span.id();
                        out.push(Glyph {
                            page,
                            x: x.to_pt(),
                            baseline: at.y.to_pt(),
                            width: width.to_pt(),
                            size: text.size.to_pt(),
                            text: text.text[glyph.range()].to_string(),
                            file: id
                                .filter(|id| *id != shown.note)
                                .map(|id| id.vpath().get_without_slash().to_string()),
                            offset: id
                                .and_then(|id| shown.sources.get(&id))
                                .and_then(|source| source.find(span))
                                .map(|node| node.range().start + usize::from(within)),
                        });
                        x += width;
                    }
                }
                _ => {}
            }
        }
    }

    // Z(0) a(1) ż(2..4) ó(4..6) ł(6..8) ć(8..10) space(10) g(11).
    #[test]
    fn a_click_after_polish_letters_answers_with_the_byte_offset() {
        let seen = Seen::new("Zażółć gęślą\n");
        let g = seen.glyph_at(11);
        assert_eq!(g.text, "g");
        let hit = seen.click(&g).expect("a hit");
        assert_eq!(hit.offset, Some(11));
        assert_eq!(hit.file, None);
    }

    #[test]
    fn a_click_on_included_text_names_the_file() {
        let seen = Seen::with_files("#include \"part.typ\"\n", &[("part.typ", "Dalej.\n")]);
        let d = seen
            .glyphs()
            .into_iter()
            .find(|glyph| glyph.text == "D")
            .expect("the included letter");
        let hit = seen.click(&d).expect("a hit");
        assert_eq!(hit.file.as_deref(), Some("part.typ"));
        assert_eq!(hit.offset, None);
    }

    #[test]
    fn the_caret_is_on_the_page_that_holds_the_text() {
        let seen = Seen::new("Pierwsza.\n\n#pagebreak()\n\nDruga.\n");
        // "Druga" starts at byte 26.
        let caret = place(&seen, 26);
        assert_eq!(caret.page, 1);
        assert!(caret.x > 0.0 && caret.y > 0.0, "{caret:?}");
    }

    #[test]
    fn a_caret_asked_with_the_typeset_comes_back_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let request = TypesetRequest {
            source: "Pierwsza.\n\n#pagebreak()\n\nDruga.\n".to_string(),
            revision: 1,
            caret: Some(26),
            ..TypesetRequest::default()
        };
        let result = engine
            .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
            .unwrap();
        let caret = result.caret.and_then(|caret| caret.place);
        assert_eq!(caret.map(|place| place.page), Some(1));
    }

    #[test]
    fn a_one_letter_edit_sends_only_the_changed_pixels_of_its_page() {
        let before = "Pierwsza.\n\n#pagebreak()\n\nDruga.\n\n#pagebreak()\n\nTrzecia.\n";
        let after = "Pierwsza.\n\n#pagebreak()\n\nDrugaa.\n\n#pagebreak()\n\nTrzecia.\n";
        let seen = Seen::new(before);
        assert_eq!(seen.result.patches.len(), 3);
        let request = TypesetRequest {
            source: after.to_string(),
            revision: 2,
            held: seen
                .result
                .patches
                .iter()
                .map(|patch| HeldPicture {
                    page: patch.page,
                    hash: patch.hash.clone(),
                    density: patch.density,
                })
                .collect(),
            last: u32::MAX,
            ..TypesetRequest::default()
        };
        let result = seen
            .engine
            .typeset(
                seen.dir.path(),
                "note.typ",
                &request,
                &PdfDefaults::default(),
            )
            .unwrap();
        assert_eq!(result.pages.len(), 3);
        let sent: Vec<u32> = result.patches.iter().map(|patch| patch.page).collect();
        assert_eq!(sent, [1]);
    }

    #[test]
    fn pages_out_of_view_are_announced_without_a_picture() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let request = TypesetRequest {
            source: "A\n\n#pagebreak()\n\nB\n\n#pagebreak()\n\nC\n".to_string(),
            revision: 1,
            first: 1,
            last: 1,
            ..TypesetRequest::default()
        };
        let result = engine
            .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
            .unwrap();
        assert_eq!(result.pages.len(), 3);
        let sent: Vec<u32> = result.patches.iter().map(|patch| patch.page).collect();
        assert_eq!(sent, [1]);
    }

    /// The note of the criterion 9 table. `INCLUDED` is its included file.
    const CASES: &str = "#set heading(numbering: \"1.\")\n\
#outline()\n\
\n\
= Tytuł rozdziału\n\
\n\
Pierwsze słowo i Łódź oraz koniec \n\
\n\
\n\
- pozycja listy\n\
- \n\
\n\
= \n\
\n\
Przed *mocnym* słowem.\n\
\n\
#table(columns: (1fr, 1fr), [pełna], [])\n\
\n\
#image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><rect width='40' height='20'/></svg>\"), format: \"svg\", width: 2cm)\n\
\n\
#rect(width: 2cm, height: 1cm, fill: blue)\n\
\n\
#link(\"https://typst.app\")[odnośnik]\n\
\n\
+ numerowana\n\
\n\
#for i in range(2) [pętla ]\n\
\n\
#include \"included.typ\"\n";

    const INCLUDED: &str = "Tekst z pliku.\n";

    /// Byte offset of the `nth` (from 0) `needle`, plus `add`.
    fn at(needle: &str, nth: usize, add: usize) -> usize {
        CASES
            .match_indices(needle)
            .nth(nth)
            .unwrap_or_else(|| panic!("{needle}"))
            .0
            + add
    }

    fn describe(offset: usize, file: Option<&str>) -> String {
        let source = if file.is_some() { INCLUDED } else { CASES };
        let tail: String = source
            .get(offset..)
            .map(|rest| rest.chars().take(8).collect())
            .unwrap_or_default();
        let name = file.map(|file| format!(" in {file}")).unwrap_or_default();
        format!("offset {offset}{name}, before `{}`", tail.escape_debug())
    }

    fn describe_hit(hit: Option<PageHit>) -> String {
        match hit {
            None => "none".to_string(),
            Some(PageHit {
                offset: Some(offset),
                file,
                ..
            }) => describe(offset as usize, file.as_deref()),
            Some(PageHit {
                link: Some(link), ..
            }) => format!("link {link}"),
            Some(PageHit {
                target: Some(target),
                ..
            }) => format!(
                "place on page {} at {:.0}, {:.0}",
                target.page + 1,
                target.x,
                target.y
            ),
            Some(PageHit {
                file: Some(file), ..
            }) => format!("file {file}"),
            Some(_) => "empty".to_string(),
        }
    }

    fn describe_caret(shown: &Shown, offset: usize) -> String {
        let source = shown.sources.get(&shown.note).expect("the note");
        let places: Vec<String> = typst_ide::jump_from_cursor(&*shown.document, source, offset)
            .iter()
            .map(|position| {
                let (x, y) = (position.point.x.to_pt(), position.point.y.to_pt());
                format!("page {} at {x:.1}, {y:.1}", position.page)
            })
            .collect();
        if places.is_empty() {
            "none".to_string()
        } else {
            places.join("; ")
        }
    }

    /// The first filled shape or image box, as a point in its middle.
    fn middle_of(frame: &Frame, origin: Point, image: bool) -> Option<Point> {
        for (pos, item) in frame.items() {
            let at = origin + *pos;
            match item {
                FrameItem::Group(group) => {
                    let moved = Point::new(group.transform.tx, group.transform.ty);
                    if let Some(found) = middle_of(&group.frame, at + moved, image) {
                        return Some(found);
                    }
                }
                FrameItem::Image(_, size, _) if image => {
                    return Some(at + Point::new(size.x / 2.0, size.y / 2.0));
                }
                FrameItem::Shape(shape, _) if !image && shape.fill.is_some() => {
                    if let Geometry::Rect(size) = &shape.geometry {
                        return Some(at + Point::new(size.x / 2.0, size.y / 2.0));
                    }
                    if let Geometry::Curve(curve) = &shape.geometry {
                        let size = curve.bbox(None).size();
                        return Some(at + Point::new(size.x / 2.0, size.y / 2.0));
                    }
                }
                _ => {}
            }
        }
        None
    }

    /// Prints the table of spec 0027 criterion 9. It asserts nothing about
    /// the answers, only that the note compiled.
    #[test]
    #[ignore = "prints the jump table of the latency report"]
    fn typeset_jump_table() {
        let seen = Seen::with_files(CASES, &[("included.typ", INCLUDED)]);
        assert!(
            !seen.result.pages.is_empty(),
            "{:?}",
            seen.result.diagnostics
        );
        let shown = seen.shown();
        let glyphs = seen.glyphs();
        let from = |offset: usize| -> Vec<Glyph> {
            glyphs
                .iter()
                .filter(|glyph| glyph.file.is_none() && glyph.offset == Some(offset))
                .cloned()
                .collect()
        };
        // The body glyph of a source place: the last one, past the outline.
        let body = |offset: usize| from(offset).pop().expect("a glyph");
        // Just past the right edge of the glyph that came from `offset`.
        let after = |offset: usize, gap: f64| {
            let glyph = body(offset);
            (
                glyph.page,
                glyph.x + glyph.width + gap,
                glyph.baseline - glyph.size * 0.3,
            )
        };
        let click = |glyph: &Glyph| seen.click(glyph);
        let point = |(page, x, y): (u32, f64, f64)| seen.click_at(page, x, y);
        let shape = |image: bool| {
            let found = shown
                .document
                .pages()
                .iter()
                .enumerate()
                .find_map(|(page, sheet)| {
                    Some((page as u32, middle_of(&sheet.frame, Point::zero(), image)?))
                })
                .expect("a box");
            point((found.0, found.1.x.to_pt(), found.1.y.to_pt()))
        };
        let lettered = |letter: &str, file: &str| {
            glyphs
                .iter()
                .find(|g| g.text == letter && g.file.as_deref() == Some(file))
                .cloned()
                .expect("an included letter")
        };

        let word = at("Pierwsze", 0, 2);
        let polish = at("Łódź", 0, 0);
        let space = at("Łódź", 0, "Łódź".len());
        let trailing = at("koniec ", 0, "koniec ".len());
        let empty_line = trailing + 2;
        let after_dash = at("- \n", 0, 2);
        let after_equals = at("= \n", 0, 2);
        let after_star = at("*mocnym*", 0, 1);
        let cell = at("[])", 0, 1);
        let image = at("#image(", 0, 1);
        let rect = at("#rect(", 0, 1);
        let link = at("odnośnik", 0, 2);
        let heading = at("Tytuł", 0, 2);
        let item = at("numerowana", 0, 0);
        let item_marker = at("+ numerowana", 0, 0);
        let looped = at("pętla", 0, 0);
        let include = at("#include", 0, 1);

        // The list marker, the heading number and the item number have no
        // source text, so their glyphs are found by what they show.
        let bullets: Vec<&Glyph> = glyphs.iter().filter(|g| g.text == "•").collect();
        assert_eq!(bullets.len(), 2, "one marker per list item");
        let drawn = |text: &str, near: usize| {
            let line = body(near);
            glyphs
                .iter()
                .find(|g| {
                    g.page == line.page
                        && g.text == text
                        && g.x < line.x
                        && (g.baseline - line.baseline).abs() < 0.5
                })
                .cloned()
                .expect("a number beside the line")
        };
        // Between the text line and the list there is only paragraph spacing.
        let gap = {
            let above = body(word);
            let below = bullets[0];
            (
                above.page,
                above.x + 1.0,
                (above.baseline + below.baseline - below.size * 0.7) / 2.0,
            )
        };
        let empty_item = (
            bullets[1].page,
            bullets[1].x + 25.0,
            bullets[1].baseline - 3.0,
        );
        // The empty heading draws only its number, "2.".
        let empty_heading = {
            let list = bullets[1];
            let number = glyphs
                .iter()
                .find(|g| g.page == list.page && g.text == "2" && g.baseline > list.baseline)
                .expect("the number of the empty heading");
            (number.page, number.x + 30.0, number.baseline - 2.0)
        };
        // The right half of a table as wide as the text.
        let empty_cell = {
            let full = body(at("pełna", 0, 0));
            (full.page, full.x + 340.0, full.baseline - full.size * 0.3)
        };

        let outline_entry = from(at("Tytuł", 0, 0));
        assert_eq!(outline_entry.len(), 2, "the outline and the heading");

        let rows: Vec<(&str, usize, Option<PageHit>)> = vec![
            ("word (on `e` of `Pierwsze`)", word, click(&body(word))),
            ("Polish letter `Ł`", polish, click(&body(polish))),
            ("space between words", space, click(&body(space))),
            ("trailing space", trailing, point(after(trailing - 2, 2.0))),
            ("empty line", empty_line, point(gap)),
            ("after `- `", after_dash, point(empty_item)),
            ("after `= `", after_equals, point(empty_heading)),
            ("after `*`", after_star, click(&body(after_star))),
            ("empty table cell", cell, point(empty_cell)),
            ("image", image, shape(true)),
            ("shape (filled `rect`)", rect, shape(false)),
            ("link", link, click(&body(link))),
            ("outline entry", heading, click(&outline_entry[0])),
            (
                "the heading itself",
                heading,
                click(&body(at("Tytuł", 0, 0))),
            ),
            (
                "numbered item's number",
                item_marker,
                click(&drawn("1", item)),
            ),
            ("text from a loop", looped, click(&body(looped))),
            (
                "text from an included file",
                include,
                click(&lettered("T", "included.typ")),
            ),
        ];

        println!("| Case | Cursor offset | `jump_from_click` | `jump_from_cursor` |");
        println!("|---|---|---|---|");
        for (case, offset, hit) in rows {
            println!(
                "| {case} | {offset} | {} | {} |",
                describe_hit(hit),
                describe_caret(&shown, offset)
            );
        }

        println!();
        println!(
            "Glyph baselines of the heading text: {:?}",
            outline_entry
                .iter()
                .map(|glyph| (glyph.page + 1, glyph.baseline.round()))
                .collect::<Vec<_>>()
        );
        println!("Glyphs whose source place a plain frame walk cannot read:");
        let lost: String = glyphs
            .iter()
            .filter(|glyph| glyph.offset.is_none())
            .map(|glyph| glyph.text.as_str())
            .collect();
        println!("`{lost}`");
    }

    fn place(seen: &Seen, offset: u32) -> CaretPlace {
        seen.engine
            .page_caret(1, offset, None)
            .expect("a shown revision")
            .place
            .unwrap_or_else(|| panic!("no place for offset {offset}"))
    }

    fn code(seen: &Seen, offset: u32) -> Option<(u32, u32)> {
        seen.engine
            .page_caret(1, offset, None)
            .expect("a shown revision")
            .code
            .map(|range| (range.start, range.end))
    }

    #[track_caller]
    fn near(actual: f64, wanted: f64) {
        assert!((actual - wanted).abs() < 0.05, "{actual} is not {wanted}");
    }

    /// The caret is at this x and on the line of this glyph.
    #[track_caller]
    fn at_x(place: CaretPlace, x: f64, line: &Glyph) {
        near(place.x, x);
        assert_eq!(place.page, line.page);
        assert!(
            place.y < line.baseline && place.y + place.height > line.baseline,
            "{place:?} is not on the line at {}",
            line.baseline
        );
    }

    /// The baseline of a caret of Libertinus 11 pt, whose ascender is
    /// 9.834 pt.
    fn baseline(place: CaretPlace) -> f64 {
        place.y + 9.834
    }

    /// The left margin of an A4 page with the default 2.5 cm.
    const LEFT: f64 = 70.87;

    fn offset_of(hit: Option<PageHit>) -> Option<u32> {
        hit.and_then(|hit| hit.offset)
    }

    // covers: spec 0027 criterion 18, inside a word and on a space
    #[test]
    fn a_caret_inside_a_word_and_on_a_space_is_at_the_glyph_edge() {
        // Z(0) a(1) ż(2..4) ó(4..6) ł(6..8) ć(8..10) space(10) g(11).
        let seen = Seen::new("Zażółć gęślą\n");
        let o = seen.glyph_at(4);
        at_x(place(&seen, 4), o.x, &o);
        let space = seen.glyph_at(10);
        at_x(place(&seen, 10), space.x, &space);
        let g = seen.glyph_at(11);
        at_x(place(&seen, 11), g.x, &g);
        near(place(&seen, 4).height, 12.54);
    }

    // covers: spec 0027 criterion 18, inside a ligature
    #[test]
    fn a_caret_inside_a_ligature_takes_its_share_of_the_width() {
        let seen = Seen::new("fi c\n");
        let ligature = seen.glyph_at(0);
        assert_eq!(ligature.text, "fi");
        at_x(
            place(&seen, 1),
            ligature.x + ligature.width / 2.0,
            &ligature,
        );
    }

    // covers: spec 0027 criterion 18, a space swallowed at a soft wrap
    #[test]
    fn a_caret_around_a_wrapped_space_is_on_both_lines() {
        // The first line of the note is 38 bytes: a is 38..48, the space 48,
        // b is 49..59.
        let seen = Seen::new("#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n");
        let a = seen.glyph_at(47);
        let b = seen.glyph_at(49);
        assert!(b.baseline > a.baseline, "the note did not wrap");
        at_x(place(&seen, 48), a.x + a.width, &a);
        at_x(place(&seen, 49), b.x, &b);
    }

    // covers: spec 0027 criterion 18, trailing spaces
    #[test]
    fn a_typed_trailing_space_moves_the_caret_by_its_width() {
        let seen = Seen::new("ab   \n");
        let b = seen.glyph_at(1);
        let end = b.x + b.width;
        at_x(place(&seen, 2), end, &b);
        // A space of Libertinus 11 pt is 2.75 pt wide.
        at_x(place(&seen, 3), end + 2.75, &b);
        at_x(place(&seen, 5), end + 8.25, &b);
    }

    // covers: spec 0027 criterion 18, more spaces than the page is wide
    #[test]
    fn a_caret_after_many_trailing_spaces_stays_on_the_page() {
        let seen = Seen::new(&format!("a{}\n", " ".repeat(400)));
        // An A4 page is 595.28 pt wide.
        near(place(&seen, 401).x, 595.28);
    }

    // covers: spec 0027 criterion 18, both sides of a hidden marker
    #[test]
    fn a_caret_beside_a_marker_is_at_the_edge_of_the_letter_it_touches() {
        // a0 space1 *2 b3 c4 *5 space6 d7.
        let seen = Seen::new("a *bc* d\n");
        let (b, c) = (seen.glyph_at(3), seen.glyph_at(4));
        at_x(place(&seen, 2), b.x, &b);
        at_x(place(&seen, 3), b.x, &b);
        at_x(place(&seen, 5), c.x + c.width, &c);
        at_x(place(&seen, 6), c.x + c.width, &c);
    }

    // covers: spec 0027 criterion 18, a marker that opens a line
    #[test]
    fn a_caret_before_a_marker_that_opens_a_line_is_at_the_content() {
        for (source, letter) in [("= Ab\n", 2), ("- x\n", 2), ("+ y\n", 2), ("*z*\n", 1)] {
            let seen = Seen::new(source);
            let first = seen.glyph_at(letter);
            at_x(place(&seen, 0), first.x, &first);
            at_x(place(&seen, letter as u32 - 1), first.x, &first);
        }
    }

    // covers: spec 0027 criterion 18, after a `\` line break
    #[test]
    fn a_caret_after_a_line_break_is_at_the_start_of_the_next_line() {
        // a0 b1 space2 \3 newline4 c5.
        let seen = Seen::new("ab \\\ncd\n");
        let (a, c) = (seen.glyph_at(0), seen.glyph_at(5));
        at_x(place(&seen, 4), a.x, &c);
        at_x(place(&seen, 5), a.x, &c);

        let alone = Seen::new("ab \\\n");
        let a = alone.glyph_at(0);
        let caret = place(&alone, 4);
        near(caret.x, a.x);
        assert!(
            (baseline(caret) - a.baseline - 14.4).abs() < 1.0,
            "{caret:?}"
        );
    }

    // covers: spec 0027 criterion 18, `- ` with nothing typed yet
    #[test]
    fn an_empty_list_item_has_a_place_on_its_own_line() {
        // `- x` 0..3, newline 3, `- ` 4..6, newline 6, `- y` 7..10.
        let seen = Seen::new("- x\n- \n- y\n");
        let (x, y) = (seen.glyph_at(2), seen.glyph_at(9));
        let caret = place(&seen, 6);
        near(caret.x, x.x);
        near(baseline(caret), (x.baseline + y.baseline) / 2.0);

        let last = Seen::new("- x\n- ");
        let x = last.glyph_at(2);
        let caret = place(&last, 6);
        near(caret.x, x.x);
        assert!(baseline(caret) > x.baseline + 10.0, "{caret:?}");

        for only in ["- ", "+ "] {
            let seen = Seen::new(only);
            let caret = place(&seen, 2);
            assert!(caret.x > LEFT + 5.0 && caret.y < 90.0, "{only}: {caret:?}");
        }
    }

    // covers: spec 0027 criterion 18, an empty item that is never drawn
    #[test]
    fn an_empty_item_that_is_not_drawn_takes_no_place_from_a_drawn_one() {
        // `#let t = [` 0..10, `- ` 11..13, `]` 14, `- x` 16..19, `- ` 20..22,
        // `- y` 23..26.
        let seen = Seen::new("#let t = [\n- \n]\n- x\n- \n- y\n");
        let (x, y) = (seen.glyph_at(18), seen.glyph_at(25));
        let caret = place(&seen, 22);
        near(caret.x, x.x);
        near(baseline(caret), (x.baseline + y.baseline) / 2.0);
    }

    // covers: spec 0027 criterion 18, empty items at two depths
    #[test]
    fn empty_items_of_a_nested_and_an_outer_list_keep_their_own_places() {
        // `- a` 0..3, `  - ` 4..8, `  - b` 9..14, `- ` 15..17, `- c` 18..21.
        let seen = Seen::new("- a\n  - \n  - b\n- \n- c\n");
        let (a, b, c) = (seen.glyph_at(2), seen.glyph_at(13), seen.glyph_at(20));
        let inner = place(&seen, 8);
        near(inner.x, b.x);
        near(baseline(inner), (a.baseline + b.baseline) / 2.0);
        let outer = place(&seen, 17);
        near(outer.x, a.x);
        near(baseline(outer), (b.baseline + c.baseline) / 2.0);
    }

    // covers: spec 0027 criterion 18, a list that goes on to the next page
    #[test]
    fn an_empty_item_after_a_page_break_inside_its_list_has_its_place() {
        // The page holds three lines. `+ ` 12..14 is the fifth item.
        let items = "+ a\n+ b\n+ c\n+ d\n+ \n+ f\n";
        let source = format!("#set page(height: 100pt, margin: 25pt)\n{items}");
        let seen = Seen::new(&source);
        let list = source.find('+').unwrap();
        let (d, f) = (seen.glyph_at(list + 14), seen.glyph_at(list + 21));
        assert!(d.page > 0 && d.page == f.page, "{d:?} {f:?}");
        let caret = place(&seen, (list + 18) as u32);
        assert_eq!(caret.page, d.page);
        near(caret.x, d.x);
        near(baseline(caret), (d.baseline + f.baseline) / 2.0);
    }

    // covers: spec 0027 criterion 18, `= ` with nothing typed yet
    #[test]
    fn an_empty_heading_has_a_place_between_its_neighbours() {
        // a0, two newlines, `=` 3, space 4, two newlines, b7.
        let seen = Seen::new("a\n\n= \n\nb\n");
        let (a, b) = (seen.glyph_at(0), seen.glyph_at(7));
        let caret = place(&seen, 5);
        near(caret.x, a.x);
        assert!(
            baseline(caret) > a.baseline + 5.0 && baseline(caret) < b.baseline - 5.0,
            "{caret:?}"
        );
        let only = Seen::new("= ");
        let caret = place(&only, 2);
        near(caret.x, LEFT);
        assert!(caret.y < 90.0, "{caret:?}");
    }

    // covers: spec 0027 criterion 18, each of several empty lines
    #[test]
    fn several_empty_lines_are_spread_evenly_between_their_neighbours() {
        // a0, newlines 1 to 4, b5. The empty lines start at 2, 3 and 4.
        let seen = Seen::new("a\n\n\n\nb\n");
        let (a, b) = (seen.glyph_at(0), seen.glyph_at(5));
        let step = (b.baseline - a.baseline) / 4.0;
        for (offset, nth) in [(2, 1.0), (3, 2.0), (4, 3.0)] {
            let caret = place(&seen, offset);
            near(caret.x, a.x);
            near(baseline(caret), a.baseline + step * nth);
        }
    }

    // covers: spec 0027 criterion 18, empty lines at the end of the note
    #[test]
    fn empty_lines_at_the_end_go_down_one_line_each_and_stay_on_the_page() {
        let seen = Seen::new("a\n\n\n");
        let a = seen.glyph_at(0);
        for (offset, nth) in [(2, 1.0), (3, 2.0)] {
            let caret = place(&seen, offset);
            near(caret.x, a.x);
            assert!(
                (baseline(caret) - a.baseline - 14.4 * nth).abs() < 1.0,
                "{caret:?}"
            );
        }
        let source = format!("a\n{}", "\n".repeat(100));
        let long = Seen::new(&source);
        let caret = place(&long, source.len() as u32);
        assert_eq!(caret.page, 0);
        assert!(caret.y + caret.height <= 841.9, "{caret:?}");
    }

    // covers: spec 0027 criterion 18, an empty note and one with rules only
    #[test]
    fn a_note_with_no_text_has_its_caret_at_the_top_left_of_the_text_area() {
        for source in ["", "#set text(size: 11pt)\n"] {
            let seen = Seen::new(source);
            let caret = place(&seen, source.len() as u32);
            near(caret.x, LEFT);
            assert!((caret.y - LEFT).abs() < 2.0, "{source:?}: {caret:?}");
        }
    }

    // covers: spec 0027, offsets in code
    #[test]
    fn a_caret_in_code_gives_the_code_and_no_place_of_its_own() {
        let seen = Seen::new("#let a = 1\nb\n");
        assert_eq!(code(&seen, 5), Some((0, 10)));
        assert!(seen.engine.page_caret(1, 5, None).unwrap().place.is_none());
        // `#highlight[` is 11 bytes.
        let seen = Seen::new("#highlight[abc]\n");
        assert_eq!(code(&seen, 12), None);
        let b = seen.glyph_at(12);
        at_x(place(&seen, 12), b.x, &b);
    }

    // covers: spec 0027 criterion 18, asking changes nothing
    #[test]
    fn asking_for_carets_keeps_the_shown_document() {
        let seen = Seen::new("a\n\n\nb\n- \n");
        let before = seen.shown();
        for offset in 0..=9 {
            place(&seen, offset);
        }
        assert!(Arc::ptr_eq(&before.document, &seen.shown().document));
    }

    // covers: spec 0027 D19, one source text drawn twice
    #[test]
    fn a_heading_that_is_also_in_the_outline_takes_the_nearest_or_the_last() {
        // `#outline()` and two newlines are 12 bytes, so T is at 14.
        let seen = Seen::new("#outline()\n\n= Tytuł\n");
        let places: Vec<Glyph> = seen
            .glyphs()
            .into_iter()
            .filter(|glyph| glyph.offset == Some(15))
            .collect();
        assert_eq!(places.len(), 2, "the outline and the heading");
        let (entry, heading) = (&places[0], &places[1]);
        at_x(place(&seen, 15), heading.x, heading);
        let close = PagePlace {
            page: 0,
            x: entry.x,
            y: entry.baseline,
        };
        let caret = seen
            .engine
            .page_caret(1, 15, Some(&close))
            .unwrap()
            .place
            .expect("a place");
        at_x(caret, entry.x, entry);
    }

    // covers: spec 0027 criterion 17
    #[test]
    fn a_click_after_an_emoji_answers_with_the_byte_offset() {
        // The emoji is 0..4, space 4, z5, ł 6..8, space 8, a9.
        let seen = Seen::new("🙂 zł abc\n");
        let a = seen.glyph_at(9);
        assert_eq!(offset_of(seen.click(&a)), Some(9));
        let l = seen.glyph_at(6);
        let right = seen.click_at(0, l.x + l.width * 0.75, l.baseline - 3.0);
        assert_eq!(offset_of(right), Some(8));
    }

    // covers: spec 0027 criterion 19
    #[test]
    fn a_click_on_an_empty_part_takes_the_nearest_end_of_the_nearest_line() {
        // The first line is 0..11, the second 13..25.
        let seen = Seen::new("Ala ma kota\n\nDrugi akapit\n");
        let first = seen.glyph_at(0);
        let second = seen.glyph_at(13);
        let click = |x: f64, y: f64| offset_of(seen.click_at(0, x, y));
        assert_eq!(click(500.0, first.baseline - 3.0), Some(11));
        assert_eq!(click(10.0, second.baseline - 3.0), Some(13));
        assert_eq!(click(500.0, 10.0), Some(11), "above the first line");
        assert_eq!(click(10.0, 600.0), Some(26), "below the last line");
        assert_eq!(click(297.0, 802.0), Some(26), "on the page number");
    }

    // covers: spec 0027 criterion 19, below the last line of an earlier page
    #[test]
    fn a_click_below_the_text_of_an_earlier_page_takes_the_end_of_its_line() {
        // aaa 0..3, newline, #pagebreak() 4..16, newline, bbb 17..20.
        let seen = Seen::new("aaa\n#pagebreak()\nbbb\n");
        assert_eq!(offset_of(seen.click_at(0, 10.0, 600.0)), Some(3));
        assert_eq!(offset_of(seen.click_at(1, 10.0, 600.0)), Some(21));
    }

    // covers: spec 0027 criterion 19, a list marker is generated text
    #[test]
    fn a_click_on_a_list_marker_takes_the_start_of_its_line() {
        let seen = Seen::new("- abc\n");
        let a = seen.glyph_at(2);
        let marker = seen.click_at(0, LEFT + 1.0, a.baseline - 3.0);
        assert_eq!(offset_of(marker), Some(2));
    }

    // covers: spec 0027 criterion 19, lines that lie in code are not a target
    #[test]
    fn a_click_on_an_empty_part_prefers_a_line_of_direct_text() {
        // `#let x = [zzz]` 0..14, `#x` 15..17, ab 19..21.
        let seen = Seen::new("#let x = [zzz]\n#x\n\nab\n");
        let zzz = seen.glyph_at(10);
        let hit = seen.click_at(0, 500.0, zzz.baseline - 3.0);
        assert_eq!(offset_of(hit), Some(21));
    }

    // covers: spec 0027 criterion 19, pages with no text of the note
    #[test]
    fn a_page_with_no_note_text_answers_the_end_of_the_note() {
        // No line of direct text here or later: the end of the note.
        let drawing = Seen::new("#rect(width: 1cm, height: 1cm)\n");
        assert_eq!(offset_of(drawing.click_at(0, 500.0, 600.0)), Some(31));
        let empty = Seen::new("");
        assert_eq!(offset_of(empty.click_at(0, 500.0, 600.0)), Some(0));
    }

    // covers: spec 0027 criterion 20, text made by a loop or a function
    #[test]
    fn a_click_on_text_from_code_answers_with_the_outermost_expression() {
        // `#for i in range(2) [` is 20 bytes, `pętla ` 7, so the end is 28.
        let seen = Seen::new("#for i in range(2) [pętla ]\n");
        let p = seen.glyph_at(20);
        let hit = seen.click(&p).expect("a hit");
        assert_eq!(hit.offset, Some(20));
        assert_eq!(hit.code.map(|c| (c.start, c.end)), Some((0, 28)));
        // `#let f() = [fff]` is 16 bytes and f starts at 12.
        let seen = Seen::new("#let f() = [fff]\n#f()\n");
        let f = seen.glyph_at(12);
        let hit = seen.click(&f).expect("a hit");
        assert_eq!(hit.offset, Some(12));
        assert_eq!(hit.code.map(|c| (c.start, c.end)), Some((0, 16)));
    }

    // covers: spec 0027 criterion 17, a link and its text
    #[test]
    fn a_click_on_link_text_answers_with_the_address_and_the_offset() {
        // `#link("https://typst.app")[` is 27 bytes.
        let seen = Seen::new("#link(\"https://typst.app\")[Strona]\n");
        let s = seen.glyph_at(27);
        let hit = seen.click(&s).expect("a hit");
        assert_eq!(hit.link.as_deref(), Some("https://typst.app"));
        assert_eq!(hit.offset, Some(27));
        assert!(hit.code.is_none());
    }

    // covers: spec 0027 criterion 30, images and filled shapes
    #[test]
    fn a_click_on_an_image_or_a_filled_shape_answers_with_its_code() {
        let shape = Seen::new("#rect(width: 2cm, height: 1cm, fill: blue)\n");
        let hit = shape.click_at(0, 80.0, 80.0).expect("a hit");
        assert_eq!(hit.offset, Some(1));
        assert_eq!(hit.code.map(|c| (c.start, c.end)), Some((0, 42)));

        let source = "#image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>\"), format: \"svg\", width: 2cm)\n";
        let image = Seen::new(source);
        let hit = image.click_at(0, 80.0, 80.0).expect("a hit");
        assert_eq!(hit.offset, Some(1));
        assert_eq!(
            hit.code.map(|c| (c.start, c.end)),
            Some((0, source.trim_end().len() as u32))
        );
    }

    // covers: spec 0027 criterion 20, `.typ` without regard to case
    #[test]
    fn a_click_on_text_from_a_file_with_an_upper_case_ending_names_it() {
        let seen = Seen::with_files("#include \"Part.TYP\"\n", &[("Part.TYP", "Dalej.\n")]);
        let d = seen
            .glyphs()
            .into_iter()
            .find(|glyph| glyph.text == "D")
            .expect("the included letter");
        let hit = seen.click(&d).expect("a hit");
        assert_eq!(hit.file.as_deref(), Some("Part.TYP"));
        assert_eq!(hit.offset, None);
    }

    // covers: spec 0027 criterion 20, text of a package
    #[test]
    fn a_click_on_text_of_a_package_names_the_package() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let package = cache.path().join("preview").join("wysipkg").join("0.1.0");
        std::fs::create_dir_all(&package).unwrap();
        std::fs::write(
            package.join("typst.toml"),
            "[package]\nname = \"wysipkg\"\nversion = \"0.1.0\"\nentrypoint = \"lib.typ\"\n",
        )
        .unwrap();
        std::fs::write(package.join("lib.typ"), "#let greet = [Hello]\n").unwrap();
        let online = Arc::new(AtomicBool::new(false));
        let engine =
            Engine::with_packages(PackageSource::with_cache_dir(online, cache.path().into()));
        let source = "#import \"@preview/wysipkg:0.1.0\": greet\n\n#greet\n";
        typeset(&engine, dir.path(), source, 1);
        let shown = engine.shown().expect("a shown document");
        let mut glyphs = Vec::new();
        walk(
            &shown,
            &shown.document.pages()[0].frame,
            0,
            Point::zero(),
            &mut glyphs,
        );
        let h = glyphs.iter().find(|g| g.text == "H").expect("the letter");
        let hit = engine
            .page_hit(1, 0, h.x + 1.0, h.baseline - 3.0)
            .unwrap()
            .expect("a hit");
        assert_eq!(hit.offset, None);
        assert_eq!(hit.file.as_deref(), Some("@preview/wysipkg:0.1.0/lib.typ"));
    }

    // covers: spec 0027, `.typ` without regard to case
    #[test]
    fn a_note_with_an_upper_case_ending_answers_lookups() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let request = TypesetRequest {
            source: "Ala\n".to_string(),
            revision: 1,
            caret: Some(1),
            ..TypesetRequest::default()
        };
        let result = engine
            .typeset(dir.path(), "Note.TYP", &request, &PdfDefaults::default())
            .unwrap();
        assert!(result.caret.and_then(|caret| caret.place).is_some());
    }

    // covers: hostile input, a dash pattern is never expanded by a click
    #[test]
    fn a_click_on_a_line_with_a_tiny_dash_answers_quickly() {
        let seen = Seen::new("#line(length: 400pt, stroke: (thickness: 6pt, dash: (1e-9pt,)))\n");
        let started = std::time::Instant::now();
        let hit = seen.click_at(0, 200.0, 70.9);
        assert!(started.elapsed().as_secs() < 5);
        assert_eq!(offset_of(hit), Some(1));
    }

    // covers: spec 0027 criterion 19, a line drawn across the letters
    #[test]
    fn a_click_on_an_underline_inside_a_letter_box_takes_the_letter() {
        // `#underline[` 0..11, A 11, l 12.
        let seen = Seen::new("#underline[Ala]\n");
        let l = seen.glyph_at(12);
        // The line of Libertinus 11 pt is drawn just under the baseline.
        for below in [0.8, 1.1, 1.4, 1.7] {
            let hit = seen
                .click_at(l.page, l.x + l.width * 0.25, l.baseline + below)
                .expect("a hit");
            assert_eq!((hit.offset, hit.code), (Some(12), None), "{below}");
        }
    }

    // covers: spec 0027 criterion 19, a shape of the note over the letters
    #[test]
    fn a_letter_under_the_click_wins_over_a_line_drawn_across_it() {
        // A0, newline 3, `#place(` 4.., `line(` 32..; the line runs 5 pt under the top of
        // the text, across the letters and on past them.
        let source = "Ala\n#place(top + left, dy: 5pt, line(length: 200pt, stroke: 2pt))\n";
        let seen = Seen::new(source);
        let a = seen.glyph_at(0);
        let on_letter = seen
            .click_at(0, a.x + a.width * 0.25, LEFT + 5.0)
            .expect("a hit");
        assert_eq!((on_letter.offset, on_letter.code), (Some(0), None));
        let beside = seen.click_at(0, LEFT + 150.0, LEFT + 5.0).expect("a hit");
        assert_eq!(beside.offset, Some(32));
        assert!(beside.code.is_some());
    }

    // covers: hostile input, a page number chosen by the note
    #[test]
    fn a_link_to_a_page_that_does_not_exist_has_no_target() {
        // `a` is at 42 after a ten digit page number and at 33 after one digit.
        for (page, offset) in [("5000000000", 42), ("9", 33)] {
            let source = format!("#link((page: {page}, x: 0pt, y: 0pt))[a]\n");
            let seen = Seen::new(&source);
            let a = seen.glyph_at(offset);
            let hit = seen.click(&a).expect("a hit");
            assert!(hit.target.is_none(), "page {page}: {:?}", hit.target);
            assert_eq!(hit.offset, Some(offset as u32));
        }
        let seen = Seen::new("#link((page: 1, x: 3pt, y: 4pt))[a]\n");
        let a = seen.glyph_at(33);
        let target = seen.click(&a).expect("a hit").target.expect("a target");
        assert_eq!((target.page, target.x, target.y), (0, 3.0, 4.0));
    }

    fn step(seen: &Seen, offset: u32, step: MoveStep, x: Option<f64>) -> PageMove {
        seen.engine
            .page_move(1, offset, step, x, None)
            .expect("a shown revision")
    }

    // covers: spec 0027 criterion 22, up and down keep the horizontal place
    #[test]
    fn up_and_down_keep_the_horizontal_place_through_a_short_line() {
        // First line 0..9, cc 11..13, third line 15..24.
        let seen = Seen::new("aaaa aaaa\\\ncc\\\naaaa aaaa\n");
        let last = seen.glyph_at(8);
        let right = last.x + last.width;
        let one = step(&seen, 9, MoveStep::Down, None);
        assert_eq!(one.offset, 13);
        near(one.x, right);
        let two = step(&seen, one.offset, MoveStep::Down, Some(one.x));
        assert_eq!(two.offset, 24);
        near(two.x, right);
        let third = seen.glyph_at(23);
        at_x(two.place.expect("a place"), third.x + third.width, &third);
        let back = step(&seen, 24, MoveStep::Up, Some(two.x));
        assert_eq!(back.offset, 13);
        assert_eq!(step(&seen, 13, MoveStep::Up, Some(back.x)).offset, 9);
    }

    // covers: spec 0027 criterion 22, the first and the last line
    #[test]
    fn up_on_the_first_line_goes_to_its_start_and_down_on_the_last_to_the_end() {
        let seen = Seen::new("aaaa aaaa\\\ncc\\\naaaa aaaa\n");
        assert_eq!(step(&seen, 7, MoveStep::Up, None).offset, 0);
        assert_eq!(step(&seen, 17, MoveStep::Down, None).offset, 25);
    }

    // covers: spec 0027 criterion 22, Home and End take the page line
    #[test]
    fn line_start_and_line_end_go_to_the_ends_of_the_drawn_line() {
        let seen = Seen::new("aaaa aaaa\\\ncc\\\n");
        assert_eq!(step(&seen, 7, MoveStep::LineStart, None).offset, 0);
        assert_eq!(step(&seen, 2, MoveStep::LineEnd, None).offset, 9);
        assert_eq!(step(&seen, 13, MoveStep::LineStart, None).offset, 11);
        // The wrapped paragraph of one source line: a 38..48, b 49..59.
        let seen = Seen::new("#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n");
        assert_eq!(step(&seen, 40, MoveStep::LineEnd, None).offset, 48);
        assert_eq!(step(&seen, 55, MoveStep::LineStart, None).offset, 49);
        // The start is after the hidden marker.
        let seen = Seen::new("*bb* cc\n");
        assert_eq!(step(&seen, 6, MoveStep::LineStart, None).offset, 1);
    }

    // covers: spec 0027 criterion 22, what stays one line and what does not
    #[test]
    fn superscripts_fractions_and_justified_gaps_stay_one_line() {
        let end = |source: &str| {
            let seen = Seen::new(source);
            let first = seen
                .glyphs()
                .into_iter()
                .find(|g| g.text == "a")
                .expect("a");
            step(&seen, first.offset.unwrap() as u32, MoveStep::LineEnd, None).offset
        };
        assert_eq!(end("ab#super[2] cd\n"), 14);
        // A raised `2` with a baseline of its own ends at 30.
        assert_eq!(end("ab#super(typographic: false)[2]\n"), 30);
        assert_eq!(end("ab $1/2$ cd\n"), 11);
        // Two lines of 32 and 30 bytes of rules before `ab cd`.
        let wide = "#set par(justify: true)\n#set page(width: 200pt, margin: 10pt)\n";
        assert_eq!(
            end(&format!("{wide}ab cd {}\n", "e".repeat(36))),
            wide.len() as u32 + 5
        );
        // Two columns are two lines: `ab` ends at 26 + 2.
        assert_eq!(
            end("#set page(columns: 2)\n\nzz\nab\n#colbreak()\ncd\n"),
            28
        );
    }

    // covers: spec 0027 criterion 22, empty items are lines, empty lines not
    #[test]
    fn moves_stop_on_empty_items_and_leave_empty_lines() {
        // `- ab` 0..4, `- ` 5..7, `- cd` 8..12.
        let seen = Seen::new("- ab\n- \n- cd\n");
        let down = step(&seen, 4, MoveStep::Down, None);
        assert_eq!(down.offset, 7);
        let further = step(&seen, 7, MoveStep::Down, Some(down.x));
        assert_eq!(further.offset, 12);
        assert_eq!(step(&seen, 7, MoveStep::LineStart, None).offset, 7);
        let marker = seen.click_at(0, LEFT + 1.0, down.place.unwrap().y + 4.0);
        assert_eq!(offset_of(marker), Some(7));
        // ab 0..2, the empty line starts at 3, cd 4..6.
        let seen = Seen::new("ab\n\ncd\n");
        assert_eq!(step(&seen, 3, MoveStep::Up, Some(LEFT)).offset, 0);
        assert_eq!(step(&seen, 3, MoveStep::Down, Some(LEFT)).offset, 4);
    }

    // covers: spec 0027 criterion 22, moves cross pages
    #[test]
    fn up_and_down_cross_pages() {
        // aaa 0..3, #pagebreak() 4..16, aaa 17..20.
        let seen = Seen::new("aaa\n#pagebreak()\naaa\n");
        let down = step(&seen, 1, MoveStep::Down, None);
        assert_eq!(down.offset, 18);
        assert_eq!(down.place.expect("a place").page, 1);
        assert_eq!(step(&seen, 18, MoveStep::Up, Some(down.x)).offset, 1);
    }

    // covers: hostile input, shared frames that unfold into millions of letters
    #[test]
    fn lookups_past_the_walk_budget_find_what_was_collected() {
        let seen = Seen::new("abcdefghijklmnopqrstuvwxyz\n");
        let shown = seen.shown();
        let mut small = Shown::new(1, shown.document.clone(), shown.note, shown.sources.clone());
        small.budget = 12;
        let (first, last) = (seen.glyph_at(0), seen.glyph_at(25));
        let all = [SourceRange { start: 0, end: 26 }];
        let rect = small.rects(&all, 0, 0).unwrap()[0][0];
        near(rect.x, first.x);
        assert!(rect.x + rect.width < last.x, "{rect:?}");
        assert!(small.caret(26, None).place.is_some());
        let hit = small.hit(0, last.x + 1.0, last.baseline - 3.0);
        // What lies past the budget is not known, so nothing stands for it.
        assert!(offset_of(hit).is_none());

        // The budget of a click is for its page alone: here only the walk of
        // the pages runs out, on the second.
        let seen = Seen::new("abcdefgh\n#pagebreak()\nijklmnop\n");
        let shown = seen.shown();
        let mut small = Shown::new(1, shown.document.clone(), shown.note, shown.sources.clone());
        small.budget = 14;
        assert!(offset_of(small.hit(1, 500.0, 600.0)).is_none());
    }

    // covers: hostile input, a stroked curve of very many segments
    #[test]
    fn a_stroke_of_too_many_segments_is_not_a_click_target() {
        let click = |segments: usize| {
            let source = format!(
                "#curve(stroke: 6pt, ..range({segments}).map(i => \
                 curve.line((100pt + calc.rem(i, 2) * 1pt, 0pt))))\n"
            );
            let seen = Seen::new(&source);
            (offset_of(seen.click_at(0, LEFT + 50.0, 70.9)), source.len())
        };
        assert_eq!(click(20).0, Some(1));
        // Not on the stroke: the end of a note with no direct text.
        let (offset, end) = click(10_001);
        assert_eq!(offset, Some(end as u32));
    }

    // covers: spec 0027 criterion 18, a number of another column
    #[test]
    fn an_empty_heading_does_not_take_a_number_from_the_next_column() {
        let source = "#set page(columns: 2)\n= \n#colbreak()\n- abc\n";
        let seen = Seen::new(source);
        let empty = source.find("= \n").unwrap() + 2;
        let caret = place(&seen, empty as u32);
        near(caret.x, LEFT);
    }

    /// The offset of the first `needle`, counted in bytes.
    fn find(source: &str, needle: &str) -> u32 {
        source.find(needle).expect("the needle") as u32
    }

    // covers: spec 0027 criterion 22, a number is on its line
    #[test]
    fn a_heading_number_is_on_its_line_and_is_no_end() {
        let source = "#set heading(numbering: \"1.\")\n= Abc\n";
        let seen = Seen::new(source);
        let a = find(source, "Abc");
        let home = step(&seen, a + 2, MoveStep::LineStart, None);
        assert_eq!(home.offset, a);
        near(home.x, seen.glyph_at(a as usize).x);
    }

    // covers: spec 0027 criterion 22, a big title over a small line
    #[test]
    fn a_small_line_under_a_big_one_is_its_own_line() {
        let source = "#text(30pt)[Tytul] \\\nAutor\n";
        let seen = Seen::new(source);
        let author = find(source, "Autor");
        let home = step(&seen, author + 2, MoveStep::LineStart, None);
        assert_eq!(home.offset, author);
    }

    // covers: spec 0027 criterion 22, one line across a wide gap
    #[test]
    fn a_line_pushed_apart_is_one_line() {
        let source = "Lewo #h(1fr) prawo\n";
        let seen = Seen::new(source);
        let end = step(&seen, 1, MoveStep::LineEnd, None);
        assert_eq!(end.offset, find(source, "prawo") + 5);
    }

    // covers: spec 0027 criterion 22, columns with a narrow gutter
    #[test]
    fn columns_with_a_narrow_gutter_keep_their_own_lines() {
        let words = "aaaa bbbb ".repeat(120);
        let source = format!(
            "#set page(paper: \"a5\", columns: 2)\n#set columns(gutter: 6pt)\n\
             #set text(14pt)\n#set par(justify: true)\n{words}\n"
        );
        let seen = Seen::new(&source);
        let end = step(&seen, find(&source, "aaaa") + 1, MoveStep::LineEnd, None);
        assert!(end.x < 210.0, "{end:?}");

        // One line in each column, which only the column break tells.
        let source = "#set page(columns: 2)\nlewa\n#colbreak()\nprawa\n";
        let seen = Seen::new(source);
        let end = step(&seen, find(source, "lewa") + 1, MoveStep::LineEnd, None);
        assert_eq!(end.offset, find(source, "lewa") + 4);
    }

    // covers: spec 0027 criterion 18, the hyphen Typst adds at a break
    #[test]
    fn an_added_hyphen_stands_for_the_place_of_the_break() {
        let word = "niezapominajkowy ".repeat(8);
        let source = format!(
            "#set page(width: 130pt, margin: 10pt)\n\
             #set text(lang: \"pl\", hyphenate: true)\n#set par(justify: true)\n{word}\n"
        );
        let seen = Seen::new(&source);
        let start = find(&source, "niez");
        let glyphs = seen.glyphs();
        let at = glyphs
            .iter()
            .position(|glyph| glyph.text == "-" || glyph.text == "\u{ad}")
            .expect("a hyphenated line");
        let (hyphen, next) = (&glyphs[at], &glyphs[at + 1]);
        let break_at = next.offset.expect("a note letter") as u32;
        assert!(next.baseline > hyphen.baseline);

        let end = step(&seen, start + 1, MoveStep::LineEnd, None);
        assert_eq!(end.offset, break_at);
        near(end.x, hyphen.x + hyphen.width);
        let home = step(&seen, break_at + 2, MoveStep::LineStart, None);
        assert_eq!(home.offset, break_at);
        near(home.x, next.x);
        let first = PagePlace {
            page: 0,
            x: hyphen.x,
            y: hyphen.baseline - 3.0,
        };
        let shown = seen.shown();
        let place = shown.caret(break_at, Some(&first)).place.expect("a place");
        near(place.x, hyphen.x + hyphen.width);

        let lit = rects(&seen, &[(break_at, break_at + 3)], 0, 0);
        assert_eq!(lit[0].len(), 1, "{lit:?}");
        near(lit[0][0].y, next.baseline - 9.834);
    }

    // covers: spec 0027 criterion 22, a header and a footer are no lines to go to
    #[test]
    fn a_header_and_a_footer_are_no_target_of_a_move_or_a_click_beside() {
        // The header is written apart from the page rule, so only the tag
        // Typst gives it tells what it is.
        let source = "#let gora = [Naglowek]\n\
                      #set page(header: gora, footer: [Stopka], foreground: [Znak])\nAla\n";
        let seen = Seen::new(source);
        let ala = find(source, "Ala");
        let up = step(&seen, ala + 1, MoveStep::Up, None);
        assert_eq!(up.offset, ala);
        let down = step(&seen, ala + 1, MoveStep::Down, None);
        assert_eq!(down.offset, source.len() as u32);
        // Right under the header, far to the right of the text.
        assert_eq!(offset_of(seen.click_at(0, 500.0, 60.0)), Some(ala + 3));
        // The header's own letters still answer with what made them.
        let header = seen.glyph_at(find(source, "Naglowek") as usize);
        let hit = seen.click(&header).expect("a hit");
        assert!(hit.code.is_some(), "{hit:?}");
    }

    // covers: spec 0027 criterion 22, ends in text written in the line
    #[test]
    fn line_ends_are_in_the_text_written_on_the_line() {
        let source = "#let uwaga(b) = [Uwaga: #b]\n#uwaga[tresc]\n";
        let seen = Seen::new(source);
        let call = find(source, "#uwaga[");
        let inside = find(source, "tresc");
        let home = step(&seen, inside + 2, MoveStep::LineStart, None);
        assert!(home.offset == call || home.offset == inside, "{home:?}");
        near(home.x, LEFT);

        let source = "#let imie = \"Jan\"\nAla #imie\n\nDalej\n";
        let seen = Seen::new(source);
        let call = find(source, "#imie\n");
        let end = step(&seen, call - 3, MoveStep::LineEnd, None);
        assert_eq!(end.offset, call + 5);
        let jan = seen
            .glyphs()
            .into_iter()
            .filter(|glyph| glyph.text == "n")
            .map(|glyph| glyph.x + glyph.width)
            .next()
            .expect("the n of Jan");
        near(end.x, jan);
        // A click right of the line, and up from the line below.
        let beside = seen.click_at(0, 400.0, 75.0);
        assert_eq!(offset_of(beside), Some(call + 5));
    }

    // covers: spec 0027 criterion 22, one piece of one expression
    #[test]
    fn a_line_end_after_generated_words_is_at_their_right_edge() {
        let source = "Ala #lorem(3)\n";
        let seen = Seen::new(source);
        let last = seen.glyphs().into_iter().filter(|glyph| glyph.page == 0);
        let right = last
            .filter(|glyph| glyph.baseline < 100.0)
            .map(|glyph| glyph.x + glyph.width)
            .fold(0.0, f64::max);
        let end = step(&seen, 1, MoveStep::LineEnd, None);
        assert_eq!(end.offset, find(source, "(3)") + 3);
        near(end.x, right);
        // The words are one occurrence, which starts at the first of them.
        let first = seen.glyph_at(find(source, "lorem") as usize);
        near(place(&seen, find(source, "lorem")).x, first.x);
    }

    // covers: spec 0027 criterion 22, up and down in one column
    #[test]
    fn up_and_down_stay_in_their_column() {
        let source = "#set page(columns: 2)\naaa\n\nbbb\n#colbreak()\n#v(8pt)\nccc\n";
        let seen = Seen::new(source);
        let [a, b, c] = ["aaa", "bbb", "ccc"].map(|word| find(source, word));
        let down = step(&seen, a + 1, MoveStep::Down, None);
        assert_eq!(down.offset, b + 1);
        // The text goes on at the top of the next column.
        let next = step(&seen, b + 1, MoveStep::Down, Some(down.x));
        assert!((c..=c + 3).contains(&next.offset), "{next:?}");
        let back = step(&seen, c + 1, MoveStep::Up, None);
        assert!((b..=b + 3).contains(&back.offset), "{back:?}");
    }

    // covers: spec 0027 criterion 22, Home after many spaces
    #[test]
    fn line_start_works_after_any_number_of_trailing_spaces() {
        let source = format!("ab{}\n", " ".repeat(60));
        let seen = Seen::new(&source);
        let home = step(&seen, 62, MoveStep::LineStart, None);
        assert_eq!(home.offset, 0);
    }

    // covers: spec 0027 criterion 19, a click in the second column
    #[test]
    fn a_click_on_nothing_takes_the_line_nearest_in_both_directions() {
        let source = "#set page(columns: 2)\naaaa\n\nbbbb\n\ncccc\n#colbreak()\ndddd\n";
        let seen = Seen::new(source);
        let (c, d) = (
            seen.glyph_at(find(source, "cccc") as usize),
            seen.glyph_at(find(source, "dddd") as usize),
        );
        // In the second column, level with the third line of the first one.
        let hit = seen.click_at(0, d.x + 40.0, c.baseline - 3.0);
        assert_eq!(offset_of(hit), Some(find(source, "dddd") + 4));
    }

    // covers: spec 0027 criterion 18, neighbours written in the flow
    #[test]
    fn an_empty_line_is_placed_among_the_lines_of_the_body() {
        let source = "#let uwaga(b) = [Uwaga: #b]\n\nAla\n\n#uwaga[x]\n";
        let seen = Seen::new(source);
        let ala = seen.glyph_at(find(source, "Ala\n") as usize);
        let caret = place(&seen, 28);
        assert!(baseline(caret) < ala.baseline, "{caret:?}");

        let source = "#set page(height: 100pt, margin: 25pt, header: [Nag])\n\
                      a\n\nb\n\nc\n\nd\n\ne\n\n";
        let seen = Seen::new(source);
        let e = seen.glyph_at(source.rfind('e').unwrap());
        let caret = place(&seen, source.len() as u32);
        assert_eq!(caret.page, e.page);
        assert!(baseline(caret) > e.baseline, "{caret:?}");
    }

    // covers: spec 0027 criterion 18, after what a line ends in
    #[test]
    fn a_caret_after_a_reference_or_an_image_is_at_its_right_edge() {
        let source = "#set heading(numbering: \"1.\")\n= T <a>\n\npatrz @a\n";
        let seen = Seen::new(source);
        let at = find(source, "@a");
        let drawn = seen
            .glyphs()
            .into_iter()
            .filter(|glyph| (90.0..110.0).contains(&glyph.baseline))
            .map(|glyph| glyph.x + glyph.width)
            .fold(0.0, f64::max);
        near(place(&seen, at + 2).x, drawn);

        let source = "Ala #box(image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' \
                      width='200' height='10'/>\"), format: \"svg\"))\n";
        let seen = Seen::new(source);
        let a = seen.glyph_at(2);
        // The space is 2.75 pt and the picture 200 px, which is 150 pt.
        let caret = place(&seen, source.len() as u32 - 1);
        near(caret.x, a.x + a.width + 2.75 + 150.0);
    }

    // covers: spec 0027 criterion 18, after a break the text goes on there
    #[test]
    fn a_caret_after_a_page_break_is_where_the_text_will_go_on() {
        let source = "aaa\n#pagebreak()\n";
        let seen = Seen::new(source);
        let caret = place(&seen, 17);
        assert_eq!(caret.page, 1);
        near(caret.x, LEFT);
        assert!(caret.y < 90.0, "{caret:?}");

        let source = "aaa\n#pagebreak()\n\n\nbbb\n";
        let seen = Seen::new(source);
        let b = seen.glyph_at(find(source, "bbb") as usize);
        let caret = place(&seen, find(source, "\n\nbbb") + 1);
        assert_eq!(caret.page, b.page);
        assert!(baseline(caret) < b.baseline, "{caret:?}");

        let source = "aaa\n#pagebreak(weak: true)\n";
        let seen = Seen::new(source);
        assert_eq!(place(&seen, source.len() as u32).page, 0);
    }

    fn rects(seen: &Seen, ranges: &[(u32, u32)], first: u32, last: u32) -> Vec<Vec<PageRect>> {
        let ranges: Vec<SourceRange> = ranges
            .iter()
            .map(|&(start, end)| SourceRange { start, end })
            .collect();
        seen.engine
            .page_rects(1, &ranges, first, last)
            .expect("a shown revision")
    }

    #[track_caller]
    fn covers(rect: &PageRect, first: &Glyph, last: &Glyph) {
        assert_eq!(rect.page, first.page);
        near(rect.x, first.x);
        near(rect.x + rect.width, last.x + last.width);
        // Libertinus 11 pt is 12.54 pt from ascender to descender.
        near(rect.height, 12.54);
        near(rect.y, first.baseline - 9.834);
    }

    // covers: spec 0027 criterion 25, one rectangle for each page line
    #[test]
    fn a_selection_has_one_rectangle_for_each_page_line() {
        // a0 space1 *2 b3 *4, `\` 5, newline 6, c7 d8.
        let seen = Seen::new("a *b*\\\ncd\n");
        let got = rects(&seen, &[(0, 9), (7, 8)], 0, 9);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].len(), 2, "{got:?}");
        covers(&got[0][0], &seen.glyph_at(0), &seen.glyph_at(3));
        covers(&got[0][1], &seen.glyph_at(7), &seen.glyph_at(8));
        covers(&got[1][0], &seen.glyph_at(7), &seen.glyph_at(7));
    }

    // covers: spec 0027 criterion 25, across pages and within the view
    #[test]
    fn selection_rectangles_keep_to_the_asked_pages() {
        // aaa 0..3, #pagebreak() 4..16, bbb 17..20.
        let seen = Seen::new("aaa\n#pagebreak()\nbbb\n");
        let pages = |first, last| -> Vec<u32> {
            rects(&seen, &[(0, 20)], first, last)[0]
                .iter()
                .map(|rect| rect.page)
                .collect()
        };
        assert_eq!(pages(0, u32::MAX), [0, 1]);
        assert_eq!(pages(1, 1), [1]);
        assert_eq!(pages(0, 0), [0]);
    }

    // covers: spec 0027 criterion 25, ranges that select nothing
    #[test]
    fn a_reversed_empty_or_far_range_selects_nothing() {
        let seen = Seen::new("abc\n");
        let got = rects(&seen, &[(2, 1), (1, 1), (100, 200), (0, u32::MAX)], 0, 0);
        assert_eq!(got.len(), 4);
        assert!(got.iter().all(Vec::is_empty), "{got:?}");
        assert_eq!(rects(&seen, &[(0, 3)], 0, 0)[0].len(), 1);
    }

    // covers: spec 0027 criterion 25, pictures inside the range
    #[test]
    fn a_selected_image_has_its_rectangle() {
        let source = "#image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>\"), format: \"svg\", width: 40pt)\n";
        let seen = Seen::new(source);
        let got = rects(&seen, &[(0, source.len() as u32)], 0, 0);
        assert_eq!(got[0].len(), 1, "{got:?}");
        near(got[0][0].width, 40.0);
        near(got[0][0].height, 40.0);
        near(got[0][0].x, LEFT);
    }

    // covers: spec 0027, the code range
    #[test]
    fn code_is_the_outermost_expression_and_direct_text_is_none() {
        let at = |source: &str, offset: usize| {
            code_at(&Source::detached(source), offset).map(|r| (r.start, r.end))
        };
        // Direct text.
        for (source, offset) in [
            ("word", 2),
            ("= Title", 3),
            ("- item", 3),
            ("+ item", 3),
            ("/ Term: what", 8),
            ("a *bold* b", 4),
            ("a _soft_ b", 4),
            ("*a _b_*", 4),
            ("a \\* b", 3),
            ("a -- b", 3),
            ("a \"q\" b", 3),
            ("a \\\nb", 3),
            ("see https://typst.app now", 10),
            ("#highlight[abc]", 12),
            ("#link(\"x\")[abc]", 12),
            ("#strong[#emph[ab]]", 15),
            ("= #highlight[abc]", 14),
        ] {
            assert_eq!(at(source, offset), None, "{source} at {offset}");
        }
        // Code.
        for (source, offset, range) in [
            ("$x$", 1, (0, 3)),
            ("a `raw` b", 4, (2, 7)),
            ("#set text(red)", 6, (0, 14)),
            ("#show heading: set text(red)", 8, (0, 28)),
            ("#let v = [x]", 10, (0, 12)),
            ("#import \"a.typ\"", 10, (0, 15)),
            ("#include \"a.typ\"", 11, (0, 16)),
            ("#for i in (1,) [x]", 16, (0, 18)),
            ("#if true [x]", 10, (0, 12)),
            ("#{ let a = 1 }", 8, (0, 14)),
            ("#lorem(5)", 7, (0, 9)),
            ("#highlight[abc]", 3, (0, 15)),
            ("#table(columns: 1, [abc])", 21, (0, 25)),
            ("#grid[abc]", 7, (0, 10)),
            ("#figure[abc]", 9, (0, 12)),
            ("#highlight[#lorem(2)]", 14, (11, 20)),
            ("a // note", 6, (2, 9)),
            ("a /* note */ b", 6, (2, 12)),
            ("see @one now", 6, (4, 8)),
            ("x <here>", 4, (2, 8)),
        ] {
            assert_eq!(at(source, offset), Some(range), "{source} at {offset}");
        }
    }

    // covers: spec 0027, the edges of code and a mark just typed
    #[test]
    fn an_offset_beside_code_is_outside_it_and_a_lone_mark_is_code() {
        let at = |source: &str, offset: usize| {
            code_at(&Source::detached(source), offset).map(|r| (r.start, r.end))
        };
        assert_eq!(at("a $x$ b", 2), None);
        assert_eq!(at("a $x$ b", 5), None);
        assert_eq!(at("a $x$ b", 3), Some((2, 5)));
        assert_eq!(at("#lorem(5) b", 0), None);
        assert_eq!(at("#lorem(5) b", 9), None);
        for source in ["a $", "a #", "a `"] {
            assert_eq!(at(source, 3), Some((2, 3)), "{source}");
        }
    }

    // covers: hostile input, drawn text that differs in length from its source
    #[test]
    fn replaced_or_recased_text_answers_every_lookup_without_a_panic() {
        for source in [
            "#upper[stra\u{df}e \u{fb01}] ab\n",
            "#show \"a\": [\u{17c}\u{f3}\u{142}w]\nxa ya a\n",
            "#show \"abc\": \"z\"\nabc \u{17c} abc\n",
            "#lower[\u{130}A] b\n",
        ] {
            let seen = Seen::new(source);
            let end = source.len() as u32;
            for offset in (0..=end).filter(|&at| source.is_char_boundary(at as usize)) {
                seen.engine.page_caret(1, offset, None).unwrap();
                for way in [MoveStep::Down, MoveStep::LineStart, MoveStep::LineEnd] {
                    let moved = step(&seen, offset, way, None).offset as usize;
                    assert!(source.is_char_boundary(moved), "{source}: {moved}");
                }
            }
            seen.engine
                .page_rects(1, &[SourceRange { start: 0, end }], 0, 0)
                .unwrap();
            for x in 70..200 {
                let hit = seen.click_at(0, f64::from(x), 75.0);
                if let Some(offset) = offset_of(hit) {
                    assert!(
                        source.is_char_boundary(offset as usize),
                        "{source}: {offset}"
                    );
                }
            }
        }
    }

    /// A lecture note with what a real one has.
    const LECTURE: &str = r#"#set text(lang: "pl")
#set page(width: 260pt, height: 400pt, margin: 30pt)
#set heading(numbering: "1.")
#set par(justify: true)

#align(center)[Notatki z wykładu]

= Wstęp

Pierwszy akapit z dłuższym zdaniem, które na pewno złamie się na kilka wierszy wąskiej strony, bo jest długie. Zobacz https://typst.app teraz, a nad miastem powiewa duża flaga biało-czerwona i jeszcze jedna czerwono-biało-czerwona.

- punkt pierwszy
  - punkt zagnieżdżony
- punkt drugi

+ krok pierwszy
+ krok drugi

Wzór w tekście $a^2 + b^2$ oraz osobno:

$ E = m c^2 $

#image(bytes("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><rect width='40' height='20'/></svg>"), format: "svg", width: 3cm)

#figure(rect(width: 2cm, height: 1cm), caption: [Podpis rysunku])

Zdanie z przypisem.#footnote[Treść przypisu.]

Wymuszone \
złamanie wiersza.

#pagebreak()

== Druga część

Tekst po łamaniu strony.

"#;

    /// Equations that reach above their line, each before a short line, and a
    /// figure alone on the last page.
    const EQUATIONS: &str = r#"#set page(width: 300pt, height: 500pt, margin: 30pt)

Tekst przed wzorem, który jest dość długi, aby wypełnić cały wiersz strony i jeszcze trochę.

$ a/b = c $

Dalej

$ sum_(i=1)^n i = n $

Potem

$ mat(1, 0; 0, 1) $

Krótko

$ f = cases(1 "dla" x, 0 "inaczej") $

Koniec tej części z długim zdaniem, które też wypełni cały wiersz strony i jeszcze trochę.

#pagebreak()

#figure(table(columns: 2, [a], [b]), caption: [Tabela])
"#;

    /// Columns of different length.
    const COLUMNS: &str = "#set page(width: 300pt, height: 300pt, columns: 2)\n\
        aaaa\n\nbbbb\n\ncccc\n#colbreak()\ndddd\n";

    /// One line in the first column.
    const SHORT_COLUMN: &str = "#set page(width: 300pt, height: 300pt, columns: 2)\n\
        a\n#colbreak()\nb\n\nc\n";

    /// A header, a footer and a paragraph with a footnote that goes on over
    /// the page break.
    const ENGLISH: &str = r#"#set page(width: 260pt, height: 200pt, margin: 30pt, header: [Head], footer: [Foot])
#set par(justify: true)

The first paragraph is a long one with a note#footnote[The note.] in it, and it goes on and on so that it fills the page and then some more of the next one. It has a second sentence that is also quite long, and a third sentence that is long enough to cross over to the following page of this document. Then a fourth one follows with even more words to be sure.

Last words.
"#;

    /// The rules of a whole note, each break of one in words.
    fn swept(source: &str) -> Vec<String> {
        swept_with(source, &[])
    }

    fn swept_with(source: &str, files: &[(&str, &str)]) -> Vec<String> {
        // In columns the text goes on up and to the right.
        let columns = source.contains("columns: 2)\n");
        let seen = Seen::with_files(source, files);
        let shown = seen.shown();
        let pages = shown.document.pages();
        let parsed = shown.note_source().unwrap();
        let footnotes: Vec<Range<usize>> = source
            .match_indices("#footnote[")
            .map(|(at, _)| at..at + source[at..].find(']').unwrap() + 1)
            .collect();
        let in_footnote =
            |offset: usize| footnotes.iter().any(|f| f.start < offset && offset < f.end);
        // A quote's attribution is written before the words and drawn under
        // them.
        let attributed = |offset: usize| {
            source.match_indices("attribution: [").any(|(at, _)| {
                let close = at + source[at..].find(']').unwrap();
                at < offset && offset <= close + 1
            })
        };
        let excerpt = |offset: usize| {
            let rest: String = source[offset..].chars().take(12).collect();
            format!("{offset} `{}`", rest.replace('\n', "~"))
        };
        let at = |caret: &CaretPlace| format!("p{} {:.0},{:.0}", caret.page, caret.x, caret.y);
        let near = |caret: &CaretPlace| PagePlace {
            page: caret.page,
            x: caret.x,
            y: caret.y,
        };
        let row = |a: &CaretPlace, b: &CaretPlace| {
            a.page == b.page
                && ((a.y + a.height * 0.5) - (b.y + b.height * 0.5)).abs()
                    < 0.5 * a.height.max(b.height)
        };
        let mut found = Vec::new();

        // 1 and 2: every offset of direct text, in order.
        let direct: Vec<usize> = (0..=source.len())
            .filter(|&at| source.is_char_boundary(at) && code_at(parsed, at).is_none())
            .collect();
        let mut last: Option<CaretPlace> = None;
        for &offset in &direct {
            let Some(place) = shown.caret(offset as u32, None).place else {
                found.push(format!("1 no place at {}", excerpt(offset)));
                continue;
            };
            let size = pages[place.page as usize].frame.size();
            let (width, height) = (size.x.to_pt(), size.y.to_pt());
            if place.x < -0.5
                || place.x > width + 0.5
                || place.y < -0.5
                || place.y + place.height > height + 0.5
            {
                found.push(format!("1 outside at {}: {}", excerpt(offset), at(&place)));
            }
            if in_footnote(offset) || attributed(offset) {
                continue;
            }
            if let Some(last) = last
                && (place.page < last.page
                    || (place.page == last.page
                        && place.y < last.y - last.height.max(place.height)
                        && !(columns && place.x > last.x)))
            {
                found.push(format!(
                    "2 back at {}: {} after {}",
                    excerpt(offset),
                    at(&place),
                    at(&last)
                ));
            }
            last = Some(place);

            // 5: a click there. Nothing is drawn on a blank line, on the line
            // of a page break or after the last space of a line: there a
            // click answers with an end of the nearest line (criterion 19).
            let start = source[..offset].rfind('\n').map_or(0, |at| at + 1);
            let line = source[start..].split('\n').next().unwrap_or_default();
            let trailing = source[..offset].ends_with(' ')
                && matches!(source[offset..].split('\n').next(), Some("" | "\\"));
            let blank = line.trim().is_empty() || line.starts_with("#pagebreak") || trailing;
            let y = place.y + place.height * 0.5;
            // A hair to the right: the caret's x is rounded from the edge of
            // its letter, and may fall just short of it.
            let hit = shown.hit(place.page, place.x + 0.01, y);
            // Beside what code draws, a click that misses it answers in the
            // nearest line of direct text.
            let left = source[..offset].trim_end().len();
            let right = source.len() - source[offset..].trim_start().len();
            let beside_code = (left > 0 && code_at(parsed, left - 1).is_some())
                || code_at(parsed, (right + 1).min(source.len())).is_some();
            match hit.and_then(|hit| hit.offset) {
                _ if blank || beside_code => {}
                None => found.push(format!(
                    "5 no answer at {}: {}",
                    excerpt(offset),
                    at(&place)
                )),
                // A click on what a call draws answers in the call, whose
                // caret is in the code editor and not on the page.
                Some(answer) if code_at(parsed, answer as usize).is_some() => {}
                Some(answer) => {
                    let point = PagePlace {
                        page: place.page,
                        x: place.x,
                        y,
                    };
                    let again = shown.caret(answer, Some(&point)).place;
                    if !again
                        .is_some_and(|again| row(&again, &place) && (again.x - place.x).abs() < 1.0)
                    {
                        found.push(format!(
                            "5 click at {} {} answers {} at {}",
                            excerpt(offset),
                            at(&place),
                            excerpt(answer as usize),
                            again.map_or("none".into(), |again| at(&again))
                        ));
                    }
                }
            }

            // 4: Home and End stay on their line.
            let go = |offset: u32, step: MoveStep, from: &CaretPlace| {
                shown.step(offset, step, None, Some(&near(from)))
            };
            for (first, then) in [
                (MoveStep::LineStart, MoveStep::LineEnd),
                (MoveStep::LineEnd, MoveStep::LineStart),
            ] {
                let one = go(offset as u32, first, &place);
                let two = one.place.map(|p| (p, go(one.offset, then, &p)));
                let ok = two.and_then(|(p, two)| two.place.map(|q| (p, q)));
                // A line of an equation can hold several baselines.
                let line = |a: &CaretPlace, b: &CaretPlace| {
                    let held = |line: &Line, c: &CaretPlace| {
                        let middle = c.y + c.height * 0.5;
                        line.bounds.top <= middle && middle <= line.bounds.bottom
                    };
                    let both = |line: &Line| held(line, a) && held(line, b);
                    row(a, b) || shown.lines(a.page as usize).iter().any(both)
                };
                if !ok.is_some_and(|(p, q)| line(&place, &p) && line(&p, &q)) {
                    found.push(format!(
                        "4 {first:?} from {} {}: {:?}",
                        excerpt(offset),
                        at(&place),
                        ok.map(|(p, q)| (at(&p), at(&q)))
                    ));
                }
            }
        }

        // 5 strictly: a click on the left half of a drawn letter answers the
        // offset of that very character. A run of letters that the note
        // holds once says where it is.
        let mut words: Vec<Vec<Glyph>> = Vec::new();
        for glyph in seen.glyphs() {
            if !glyph.text.chars().all(char::is_alphanumeric) || glyph.text.is_empty() {
                words.push(Vec::new());
                continue;
            }
            match words.last_mut() {
                Some(word)
                    if word.last().is_some_and(|last| {
                        last.page == glyph.page
                            && last.baseline == glyph.baseline
                            && (last.x + last.width - glyph.x).abs() < 0.1
                    }) =>
                {
                    word.push(glyph)
                }
                _ => words.push(vec![glyph]),
            }
        }
        for word in words {
            let drawn: String = word.iter().map(|glyph| glyph.text.as_str()).collect();
            let mut places = source.match_indices(&drawn);
            let (Some((mut at, _)), None) = (places.next(), places.next()) else {
                continue;
            };
            if drawn.chars().count() < 3 || code_at(parsed, at).is_some() {
                continue;
            }
            for glyph in word {
                let part = 0.25f64.min(0.25 / glyph.text.chars().count() as f64);
                let y = glyph.baseline - glyph.size * 0.3;
                let hit = shown.hit(glyph.page, glyph.x + glyph.width * part, y);
                let answer = hit.and_then(|hit| hit.offset);
                if answer != Some(at as u32) {
                    found.push(format!(
                        "5s click on {} of `{drawn}` answers {answer:?} for {at}",
                        glyph.text
                    ));
                }
                at += glyph.text.len();
            }
        }

        // 10: the caret of a blank line overlaps no line and no picture of its
        // column. A caret is higher than the space between two paragraphs, so
        // only more than half of it counts. One blank line between two of text
        // is asked: several share the space there is.
        let middle = pages[0].frame.width().to_pt() / 2.0;
        let mut start = 0;
        let rows: Vec<&str> = source.split('\n').collect();
        for (number, line) in rows.iter().enumerate() {
            let alone = |at: Option<usize>| {
                at.and_then(|at| rows.get(at))
                    .is_some_and(|row| !row.trim().is_empty())
            };
            if line.trim().is_empty()
                && alone(number.checked_sub(1))
                && alone(Some(number + 1))
                && code_at(parsed, start).is_none()
                && let Some(caret) = shown.caret(start as u32, None).place
            {
                let page = caret.page as usize;
                let lines = shown.lines(page).iter();
                let lines = lines.filter(|l| !l.furniture).map(|l| l.bounds);
                let pictures = shown.sheets()[page].pictures.iter();
                let pictures = pictures.filter(|p| !p.furniture).map(|p| p.bounds());
                let all: Vec<Bounds> = lines.chain(pictures).collect();
                // Above the first thing of a page there can be no room.
                let top = all.iter().map(|b| b.top).fold(f64::MAX, f64::min);
                let over = all.iter().find(|bounds| {
                    let beside = !columns || (bounds.left < middle) == (caret.x < middle);
                    let shared =
                        bounds.bottom.min(caret.y + caret.height) - bounds.top.max(caret.y);
                    beside && shared > 0.5 * caret.height && bounds.top > top + 0.5
                });
                if let Some(over) = over {
                    found.push(format!(
                        "10 blank at {} {} is over {:.0}..{:.0}",
                        excerpt(start),
                        at(&caret),
                        over.top,
                        over.bottom
                    ));
                }
            }
            start += line.len() + 1;
        }

        // 11: a space typed at the end of a line of the body moves the caret
        // there to the right.
        let mut start = 0;
        for line in source.split('\n') {
            let end = start + line.len();
            start = end + 1;
            let body = !line.trim().is_empty()
                && ![
                    "#set",
                    "#show",
                    "#let",
                    "#pagebreak",
                    "#colbreak",
                    "#include",
                ]
                .iter()
                .any(|rule| line.starts_with(rule))
                && !line.ends_with([' ', '\\', '[', '('])
                && code_at(parsed, end).is_none();
            if !body {
                continue;
            }
            let typed = format!("{} {}", &source[..end], &source[end..]);
            // The same engine: a new one reads every font again.
            typeset(&seen.engine, seen.dir.path(), &typed, 1);
            let old = shown.caret(end as u32, None).place;
            let new = seen.shown().caret(end as u32 + 1, None).place;
            if let (Some(old), Some(new)) = (old, new)
                && new.page == old.page
                && new.y < old.y + 1.0
                && new.x < old.x + 0.5
            {
                found.push(format!(
                    "11 a space at {} leaves the caret at {}",
                    excerpt(end),
                    at(&new)
                ));
            }
        }

        // 6: the caret walks right and left, each place fed back as `near`.
        let letters: Vec<(Spot, Range<usize>)> = shown
            .letters()
            .filter(|&(spot, letter)| {
                let run = shown.item(spot).0;
                run.direct
                    && !run.furniture
                    && !letter.added()
                    && letter.width > 0.0
                    && !source[letter.range()].trim().is_empty()
            })
            .map(|(spot, letter)| (spot, letter.range()))
            .collect();
        for back in [false, true] {
            let mut walk: Vec<usize> = direct.clone();
            if back {
                walk.reverse();
            }
            let mut last: Option<(usize, CaretPlace)> = None;
            for &offset in &walk {
                let from = last.map(|(_, place)| near(&place));
                let Some(place) = shown.caret(offset as u32, from.as_ref()).place else {
                    continue;
                };
                let way = if back { "left" } else { "right" };
                if let Some((before, old)) = last {
                    let (low, high) = (before.min(offset), before.max(offset));
                    let over = letters
                        .iter()
                        .any(|(_, range)| range.start <= low && high <= range.end);
                    if over && old == place {
                        found.push(format!("6 {way} stays at {}", excerpt(offset)));
                    }
                }
                let starting: Vec<Spot> = letters
                    .iter()
                    .filter(|(_, range)| range.start == offset)
                    .map(|(spot, _)| *spot)
                    .collect();
                // A break with no space has a second place, after the letter
                // that ends on the line above.
                let broken = letters.iter().any(|&(spot, ref range)| {
                    range.end == offset && row(&shown.caret_on(spot, 1.0), &place)
                });
                if !starting.is_empty()
                    && !broken
                    && !starting.iter().any(|&spot| {
                        let there = shown.caret_on(spot, 0.0);
                        row(&there, &place) && (there.x - place.x).abs() < 0.5
                    })
                {
                    found.push(format!(
                        "6 {way} is not at the letter of {}: {}",
                        excerpt(offset),
                        at(&place)
                    ));
                }
                last = Some((offset, place));
            }
        }

        // 7: a click under the last line of a page stays on that page.
        for (page, sheet) in pages.iter().enumerate() {
            let blank = (page + 1..pages.len()).all(|page| {
                shown.lines(page).iter().all(|line| line.furniture)
                    && shown.sheets()[page].pictures.iter().all(|p| p.furniture)
            });
            if shown.clickable(page).is_empty() {
                continue;
            }
            let size = sheet.frame.size();
            for x in [10.0, size.x.to_pt() / 2.0, size.x.to_pt() - 10.0] {
                let hit = shown.hit(page as u32, x, size.y.to_pt() - 1.0);
                let Some(answer) = hit.and_then(|hit| hit.offset) else {
                    found.push(format!("7 no answer under page {page} at {x:.0}"));
                    continue;
                };
                if answer as usize == source.len() && blank {
                    continue;
                }
                let point = PagePlace {
                    page: page as u32,
                    x,
                    y: size.y.to_pt() - 1.0,
                };
                let there = shown.caret(answer, Some(&point)).place;
                if there.is_some_and(|there| there.page != page as u32) {
                    found.push(format!(
                        "7 under page {page} at {x:.0} answers {}",
                        excerpt(answer as usize)
                    ));
                }
            }
        }

        // 9: two blank lines that follow each other are two places, as long
        // as the page has room.
        let mut start = 0;
        let mut above: Option<CaretPlace> = None;
        for line in source.split('\n') {
            let blank = line.trim().is_empty() && code_at(parsed, start).is_none();
            let place = blank
                .then(|| shown.caret(start as u32, None).place)
                .flatten();
            if let (Some(a), Some(b)) = (above, place)
                && a.page == b.page
                && (a.x - b.x).abs() < 0.1
                && (a.y - b.y).abs() < 0.1
                && b.y + b.height < pages[b.page as usize].frame.height().to_pt() - 1.0
            {
                found.push(format!(
                    "9 one place for two blank lines at {}: {}",
                    excerpt(start),
                    at(&b)
                ));
            }
            above = place;
            start += line.len() + 1;
        }

        // 3: down to the end, and up again. 8: a move that stays in its
        // column keeps the x it was given.
        let mut lines: Vec<(usize, f64, f64)> = (0..pages.len())
            .flat_map(|page| {
                shown
                    .lines(page)
                    .iter()
                    .filter(|line| !line.furniture)
                    .map(move |line| (page, line.baseline, line.size))
            })
            .collect();
        lines.sort_by(|a, b| (a.0, a.1).partial_cmp(&(b.0, b.1)).unwrap());
        let right = pages[0].frame.width().to_pt();
        for (step, start, kept) in [
            (MoveStep::Down, 0, None),
            (MoveStep::Down, 0, Some(right)),
            (MoveStep::Up, source.len(), None),
            (MoveStep::Up, source.len(), Some(right)),
        ] {
            let up = step == MoveStep::Up;
            let first = direct.iter().copied().find(|&a| a >= start).unwrap() as u32;
            let mut offset = first;
            let mut place = shown.caret(offset, None).place.unwrap();
            let mut x = kept;
            let mut visited = vec![place];
            let mut ended = false;
            for _ in 0..200 {
                let moved = shown.step(offset, step, x, Some(&near(&place)));
                let Some(to) = moved.place else {
                    found.push(format!(
                        "3 {step:?} no place from {}",
                        excerpt(offset as usize)
                    ));
                    break;
                };
                if moved.offset == offset && to == place {
                    ended = true;
                    break;
                }
                if visited.contains(&to) {
                    found.push(format!(
                        "3 {step:?} repeats {} from {}",
                        at(&to),
                        excerpt(offset as usize)
                    ));
                    break;
                }
                let back = if up {
                    to.page > place.page
                        || (to.page == place.page
                            && to.y > place.y + 2.0
                            && !(columns && to.x < place.x))
                } else {
                    to.page < place.page
                        || (to.page == place.page
                            && to.y < place.y - 2.0
                            && !(columns && to.x > place.x))
                };
                if back {
                    found.push(format!(
                        "3 {step:?} turns from {} {} to {}",
                        excerpt(offset as usize),
                        at(&place),
                        at(&to)
                    ));
                }
                let middle = pages[0].frame.width().to_pt() / 2.0;
                let same_column =
                    !columns || (to.page == place.page && (to.x < middle) == (place.x < middle));
                let given = x.unwrap_or(place.x);
                if same_column && (moved.x - given).abs() > 0.01 {
                    found.push(format!(
                        "8 {step:?} from {} {} turns x {given:.0} into {:.0}",
                        excerpt(offset as usize),
                        at(&place),
                        moved.x
                    ));
                }
                visited.push(to);
                (offset, place, x) = (moved.offset, to, Some(moved.x));
            }
            // A footnote is drawn under the end of the note: down can end in
            // it, and up from that end does not meet it.
            let goal = if up { 0 } else { source.len() };
            if !ended || (!up && offset as usize != goal && !in_footnote(offset as usize)) {
                found.push(format!("3 {step:?} ends at {}", excerpt(offset as usize)));
            }
            for &(page, baseline, size) in &lines {
                let foot = up
                    && shown.lines(page).iter().any(|line| {
                        line.baseline == baseline
                            && shown
                                .noted(page, line)
                                .all(|(_, _, letter)| in_footnote(letter.start as usize))
                    });
                // Down and up keep to one column of a table, and a walk
                // that starts under a line, as in a quote's attribution,
                // does not go up to it.
                let cells: Vec<Range<usize>> = shown
                    .syntax()
                    .tables
                    .iter()
                    .filter(|table| source[table.start..table.end].starts_with("table"))
                    .cloned()
                    .collect();
                let in_table = shown.lines(page).iter().any(|line| {
                    line.baseline == baseline
                        && line
                            .written
                            .is_some_and(|at| cells.iter().any(|t| t.contains(&at)))
                });
                let start_of_walk = visited[0].y + visited[0].height;
                let above = !up
                    && visited[0].page as usize == page
                    && baseline < start_of_walk
                    && source.contains("attribution");
                if foot || in_table || above {
                    continue;
                }
                let met = visited.iter().any(|caret| {
                    let line = caret.y + caret.height * ASCENDER / (ASCENDER + DESCENDER);
                    caret.page as usize == page && (line - baseline).abs() < 0.6 * size
                });
                if !met {
                    found.push(format!("3 {step:?} misses p{page} line at {baseline:.0}"));
                }
            }
        }
        found
    }

    // covers: spec 0027 criteria 17 to 22, over one whole note
    #[test]
    fn a_whole_lecture_note_keeps_the_rules_of_places_and_moves() {
        // The note does break a compound word after its hyphen.
        let glyphs = Seen::new(LECTURE).glyphs();
        assert!(
            glyphs
                .iter()
                .any(|g| g.text == "-" && (g.x - 30.0).abs() < 0.1),
            "no repeated hyphen"
        );
        let found: Vec<String> = [
            ("lecture", LECTURE),
            ("equations", EQUATIONS),
            ("columns", COLUMNS),
            ("short column", SHORT_COLUMN),
            ("english", ENGLISH),
        ]
        .into_iter()
        .flat_map(|(name, source)| {
            swept(source)
                .into_iter()
                .map(move |broken| format!("{name}: {broken}"))
        })
        .collect();
        assert!(found.is_empty(), "{}\n{}", found.len(), found.join("\n"));
    }

    /// The pieces of the matrix of notes.
    const FRAGMENTS: [(&str, &str); 30] = [
        (
            "paragraph",
            "Ten akapit jest na tyle długi, że wypełnia kilka wierszy strony, a potem pisze się go \
             jeszcze trochę dalej, aby ostatni wiersz był krótszy.",
        ),
        ("short", "Krótko"),
        ("heading", "== Nagłówek"),
        ("list", "- raz\n  - w środku\n- dwa"),
        ("enum", "+ krok\n+ drugi krok"),
        ("equation", "$ E = m c^2 $"),
        ("fraction", "$ a/b = c $"),
        ("cases", "$ f = cases(1 \"dla\" x, 0 \"inaczej\") $"),
        ("image", "#image(\"a.svg\", width: 2cm)"),
        (
            "figure",
            "#figure(rect(width: 2cm, height: 1cm), caption: [Podpis])",
        ),
        ("table", "#table(columns: 2, [a], [dwa \\ wiersze])"),
        ("footnote", "Zdanie z przypisem.#footnote[Przypis.]"),
        ("centred", "#align(center)[na środku]"),
        (
            "block",
            "#block(inset: (left: 2em))[\n  wcięty\n\n  dalej\n]",
        ),
        ("line", "#line(length: 100%)"),
        ("include", "#include \"part.typ\""),
        ("url", "Zobacz https://typst.app teraz."),
        (
            "compound",
            "Nad miastem powiewa flaga biało-czerwono-biało-czerwona.",
        ),
        ("backslash", "Wiersz złamany \\"),
        ("blanks", "\n"),
        ("pagebreak", "#pagebreak()"),
        ("colbreak", "#colbreak()"),
        ("math", "Wzór $a^2 + b^2$ w tekście."),
        ("uneven", "#table(columns: 2, [raz \\ dwa \\ trzy], [b])"),
        ("outline", "#outline()"),
        (
            "quote",
            "#quote(block: true, attribution: [Autorka])[Słowa cytatu]",
        ),
        (
            "caption",
            "#figure(caption: figure.caption(position: top, [Góra]), table(columns: 2, [c], [d]))",
        ),
        ("bold", "Finał *grubo*"),
        ("code", "Kres `kodem`"),
        ("inline", "Suma $x + y$"),
    ];

    /// A note of the matrix: two fragments, with a short line before,
    /// between and after them, or with nothing before and after.
    fn matrix_note(first: &str, then: &str, columns: bool, bare: bool) -> String {
        let fragment = |name: &str| {
            let found = FRAGMENTS.iter().find(|(own, _)| *own == name);
            found.unwrap_or_else(|| panic!("no fragment {name}")).1
        };
        let columns = if columns { ", columns: 2" } else { "" };
        let mut parts = vec![fragment(first), "Środek", fragment(then)];
        if !bare {
            parts.insert(0, "Początek");
            parts.push("Koniec");
        }
        format!(
            "#set page(width: 300pt, height: 500pt, margin: 30pt{columns})\n\n{}\n",
            parts.join("\n\n")
        )
    }

    fn matrix_swept((first, then, columns, bare): (&str, &str, bool, bool)) -> Vec<String> {
        let source = matrix_note(first, then, columns, bare);
        let columns = if columns { 2 } else { 1 };
        let bare = if bare { " bare" } else { "" };
        note_swept(&format!("{first}+{then} {columns}{bare}"), &source)
    }

    fn note_swept(name: &str, source: &str) -> Vec<String> {
        let files = [("a.svg", PICTURE), ("part.typ", "Z innego pliku.")];
        let found = std::panic::catch_unwind(|| swept_with(source, &files))
            .unwrap_or_else(|_| vec!["0 panic".into()]);
        found
            .into_iter()
            .map(|broken| format!("{name}: {broken}"))
            .collect()
    }

    /// Rules and settings a note can open with.
    const HEADS: [(&str, &str); 3] = [
        ("strong", "#show \"kilka\": strong"),
        ("regex", "#show regex(\" [aiouwz] \"): it => it"),
        ("margin", "#set page(margin: 2cm)"),
    ];

    /// A note with one of the heads and a fragment, alone or between two
    /// short lines.
    fn headed_swept((head, name, between): (&str, &str, bool)) -> Vec<String> {
        let rule = HEADS.iter().find(|(own, _)| *own == head).unwrap().1;
        let fragment = FRAGMENTS.iter().find(|(own, _)| *own == name).unwrap().1;
        let body = if between {
            format!("Początek\n\n{fragment}\n\nKoniec")
        } else {
            fragment.to_string()
        };
        let source =
            format!("#set page(width: 300pt, height: 500pt, margin: 30pt)\n{rule}\n\n{body}\n");
        let between = if between { " between" } else { "" };
        note_swept(&format!("{head}+{name}{between}"), &source)
    }

    // covers: spec 0027 criteria 17 to 22, over notes built from fragments
    #[test]
    #[ignore = "more than a thousand notes, run by hand"]
    fn every_pair_of_fragments_keeps_the_rules_of_places_and_moves() {
        type Note<'a> = Box<dyn Fn() -> Vec<String> + Send + Sync + 'a>;
        let pair = |note: (&'static str, &'static str, bool, bool)| -> Note {
            Box::new(move || matrix_swept(note))
        };
        let mut notes: Vec<Note> = Vec::new();
        for columns in [false, true] {
            let names = FRAGMENTS
                .iter()
                .map(|(name, _)| *name)
                .filter(|&name| columns || name != "colbreak");
            for first in names.clone() {
                for then in names.clone() {
                    notes.push(pair((first, then, columns, false)));
                    if [first, then].iter().any(|name| name.ends_with("break")) {
                        notes.push(pair((first, then, columns, true)));
                    }
                }
            }
        }
        for (head, _) in HEADS {
            for (name, _) in FRAGMENTS.iter().filter(|(name, _)| *name != "colbreak") {
                for between in [false, true] {
                    notes.push(Box::new(move || headed_swept((head, name, between))));
                }
            }
        }
        let next = std::sync::atomic::AtomicUsize::new(0);
        let found = std::sync::Mutex::new(Vec::new());
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    while let Some(note) =
                        notes.get(next.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
                    {
                        let broken = note();
                        found.lock().unwrap().extend(broken);
                    }
                });
            }
        });
        let mut found = found.into_inner().unwrap();
        found.sort();
        println!("{} notes, {} broken rules", notes.len(), found.len());
        assert!(found.is_empty(), "{}", found.join("\n"));
    }

    // covers: spec 0027 criteria 17 to 22, over a few notes of the matrix
    #[test]
    fn some_pairs_of_fragments_keep_the_rules_of_places_and_moves() {
        let found: Vec<String> = [
            ("footnote", "short", false, false),
            ("pagebreak", "fraction", false, true),
            ("fraction", "equation", true, false),
            ("centred", "backslash", true, false),
            ("list", "heading", false, false),
            ("include", "table", true, false),
            ("blanks", "short", false, false),
        ]
        .into_iter()
        .flat_map(matrix_swept)
        .collect();
        assert!(found.is_empty(), "{}\n{}", found.len(), found.join("\n"));
    }

    /// A narrow page on which a compound word breaks after its hyphen.
    const HYPHEN: &str =
        "#set page(width: 100pt, height: 200pt, margin: 10pt)\nzz zz\\\naaaaaaaa biało-czerwony\n";

    // covers: spec 0027 criterion 22, the hyphen Polish repeats
    #[test]
    fn a_hyphen_repeated_at_a_line_start_is_no_stop() {
        let source =
            format!("#set text(lang: \"pl\")\n{HYPHEN}").replace("wony", "wony i dalej dalej");
        let seen = Seen::new(&source);
        let c = find(&source, "czerwony");
        let (b, first) = (
            seen.glyph_at(find(&source, "biało") as usize),
            seen.glyph_at(c as usize),
        );
        assert!(first.baseline > b.baseline, "the word does not break");
        let home = step(&seen, c + 3, MoveStep::LineStart, None);
        assert_eq!(home.offset, c);
        near(home.x, first.x);
        near(place(&seen, c).x, first.x);
        // A click left of the line, and the line below the one above.
        let beside = seen.click_at(0, 2.0, first.baseline - 3.0);
        assert_eq!(offset_of(beside), Some(c));
        let down = step(&seen, find(&source, "aaaa"), MoveStep::Down, None);
        assert_eq!(down.offset, c);
    }

    // covers: spec 0027 criterion 22, a break with no space
    #[test]
    fn up_goes_on_through_a_break_with_no_space() {
        let source = HYPHEN;
        let seen = Seen::new(source);
        let shown = seen.shown();
        let c = find(source, "czerwony");
        let near_to = |place: CaretPlace| PagePlace {
            page: place.page,
            x: place.x,
            y: place.y,
        };
        let from = place(&seen, c + 8);
        let one = shown.step(c + 8, MoveStep::Up, Some(95.0), Some(&near_to(from)));
        assert_eq!(one.offset, c, "the end of the upper line");
        let upper = one.place.unwrap();
        assert!(upper.y < from.y && upper.x > from.x - 20.0, "{upper:?}");
        let two = shown.step(c, MoveStep::Up, Some(one.x), Some(&near_to(upper)));
        assert!(two.place.unwrap().y < upper.y, "{two:?}");
    }

    // covers: spec 0027 criterion 18, a footnote ends a paragraph
    #[test]
    fn a_caret_beside_a_footnote_call_stays_in_the_body() {
        let source = "Zdanie.#footnote[Zrodlo.]\n\nDalej\n";
        let seen = Seen::new(source);
        let z = seen.glyph_at(0);
        let d = seen.glyph_at(find(source, "Dalej") as usize);
        let after = place(&seen, 25);
        assert!((baseline(after) - z.baseline).abs() < 5.0, "{after:?}");
        assert!(after.x > seen.glyph_at(6).x + 3.0, "{after:?}");
        let blank = place(&seen, 26);
        assert!(
            baseline(blank) > z.baseline && baseline(blank) < d.baseline,
            "{blank:?}"
        );
    }

    const PICTURE: &str = "<svg xmlns='http://www.w3.org/2000/svg' width='200pt' height='150pt'><rect width='200' height='150'/></svg>";

    // covers: spec 0027 criterion 18, a picture on a line of its own
    #[test]
    fn a_caret_beside_a_picture_of_its_own_line_is_at_the_picture() {
        let source = "Tekst\n\n#image(\"a.svg\")\n\n";
        let seen = Seen::with_files(source, &[("a.svg", PICTURE)]);
        let picture = seen.shown().sheets()[0].pictures[0].bounds();
        let height = 1.14 * 11.0;
        for (offset, x) in [(7, picture.left), (22, picture.right)] {
            let caret = place(&seen, offset);
            near(caret.x, x);
            near(caret.height, height);
            near(caret.y + caret.height, picture.bottom);
        }
        let one = place(&seen, 23);
        let two = place(&seen, 24);
        assert!(baseline(one) > picture.bottom, "{one:?}");
        assert!(two.y > one.y, "{two:?}");
    }

    // covers: spec 0027 criterion 18, a shape a call draws
    #[test]
    fn a_caret_before_a_rule_on_its_own_line_is_at_its_left_edge() {
        let source = "Tekst\n\n#line(length: 100%)\n\n";
        let seen = Seen::new(source);
        let text = seen.glyph_at(0);
        let caret = place(&seen, 7);
        near(caret.x, LEFT);
        let rule = seen.shown().sheets()[0].pictures[0].bounds();
        near(caret.y + caret.height, rule.bottom);
        assert!(rule.bottom > text.baseline, "{caret:?}");
        assert!(place(&seen, source.len() as u32).y > caret.y);
    }

    // covers: spec 0027 criterion 18, the left edge of a blank line
    #[test]
    fn a_blank_line_starts_at_the_left_of_its_column() {
        for source in [
            "Wzor:\n\n$ E = m c^2 $\n\nDalej\n",
            "Wzor:\n\n$ E = m c^2 $\n\n",
            "#align(center)[Tytul]\n\n",
            "- punkt\n\n",
        ] {
            let seen = Seen::new(source);
            let blank = source.find("\n\nDalej").unwrap_or(source.len() - 1) + 1;
            let caret = place(&seen, blank as u32);
            near(caret.x, LEFT);
            near(caret.height, 1.14 * 11.0);
        }
        let source = "#set page(columns: 2)\naaaa\n\nbbbb\n#colbreak()\ncccc\n\n\n";
        let seen = Seen::new(source);
        let c = seen.glyph_at(find(source, "cccc") as usize);
        near(place(&seen, source.len() as u32 - 1).x, c.x);
    }

    // covers: spec 0027 criterion 22, a centred line is not stepped over
    #[test]
    fn down_and_up_meet_a_centred_line() {
        let source = "a\n\n#align(center)[middle]\n\nb\n";
        let seen = Seen::new(source);
        let down = step(&seen, 0, MoveStep::Down, None);
        let middle = find(source, "middle");
        assert!((middle..=middle + 6).contains(&down.offset), "{down:?}");
        let up = step(&seen, find(source, "b\n"), MoveStep::Up, None);
        assert!((middle..=middle + 6).contains(&up.offset), "{up:?}");

        // Cells of one, two and three lines.
        let source = "a\n\n#table(columns: 3, [x], [y \\ y], [z \\ z \\ z])\n\nb\n";
        let seen = Seen::new(source);
        let down = step(&seen, 0, MoveStep::Down, None);
        assert_eq!(down.offset, find(source, "x]"));

        // Two columns with a centred line in the first.
        let source = "#set page(columns: 2)\na\n\n#align(center)[middle]\n\nb\n\
                      #colbreak()\nprawa\n\ndalej\n";
        let seen = Seen::new(source);
        let down = step(&seen, find(source, "a\n"), MoveStep::Down, None);
        let middle = find(source, "middle");
        assert!((middle..=middle + 6).contains(&down.offset), "{down:?}");
    }

    // covers: spec 0027 criterion 19, a page with no line of direct text
    #[test]
    fn a_click_on_a_page_with_no_lines_answers_the_end_of_the_note() {
        let source = "aaa\n#pagebreak()\n";
        let seen = Seen::new(source);
        assert_eq!(
            offset_of(seen.click_at(1, 100.0, 100.0)),
            Some(source.len() as u32)
        );
        let source = "#set text(lang: \"pl\")\n";
        let seen = Seen::new(source);
        assert_eq!(
            offset_of(seen.click_at(0, 100.0, 100.0)),
            Some(source.len() as u32)
        );
    }

    // covers: spec 0027 criterion 19, below the text of a page
    #[test]
    fn a_click_below_the_text_takes_the_lowest_line() {
        let source = "a\n\n- \n\nb\n#pagebreak()\nc\n";
        let seen = Seen::new(source);
        assert_eq!(
            offset_of(seen.click_at(0, 100.0, 600.0)),
            Some(find(source, "b\n") + 1)
        );
    }

    // covers: spec 0027 criterion 17, inside a bare web address
    #[test]
    fn a_click_inside_a_bare_url_answers_inside_it() {
        let source = "Zobacz https://typst.app teraz\n";
        let seen = Seen::new(source);
        // The `t` of typst.
        let t = seen.glyph_at(7);
        let glyphs = seen.glyphs();
        let dot = glyphs.iter().find(|glyph| glyph.text == ".").unwrap();
        let hit = seen.click_at(0, dot.x + dot.width * 0.25, t.baseline - 3.0);
        assert_eq!(offset_of(hit), Some(find(source, ".app")));
    }

    // covers: hostile input, a line longer than a glyph can count
    #[test]
    fn a_line_too_long_for_its_glyphs_to_count_answers_without_a_panic() {
        let source = format!("#set page(width: auto)\n{}\n", "ó".repeat(40_000));
        let seen = Seen::new(&source);
        let start = find(&source, "ó");
        assert!(
            seen.engine
                .page_caret(1, start + 2, None)
                .unwrap()
                .place
                .is_some()
        );
        // What cannot be told has no place, and never a made up one.
        let beyond = start + 70_000;
        let caret = seen.engine.page_caret(1, beyond, None).unwrap();
        if let Some(place) = caret.place {
            assert!(place.x > 60_000.0, "{place:?}");
        }
        let x = seen.shown().document.pages()[0].frame.width().to_pt() - 100.0;
        let y = place(&seen, start).y + 5.0;
        if let Some(offset) = offset_of(seen.click_at(0, x, y)) {
            assert!(offset > 70_000, "{offset}");
        }
    }

    // covers: spec 0027 criterion 22, a break between words of two places
    #[test]
    fn words_from_a_definition_do_not_split_at_an_earlier_break() {
        let source = "#set page(columns: 2)\n#let k = [Uwaga:]\na\n#colbreak()\nb\n\n#k tekst\n";
        let seen = Seen::new(source);
        let home = step(&seen, find(source, "tekst") + 2, MoveStep::LineStart, None);
        assert_eq!(home.offset, find(source, "#k tekst"));
    }

    // covers: spec 0027 criterion 19, on a heading number
    #[test]
    fn a_click_on_the_right_half_of_a_heading_number_is_at_the_heading_start() {
        let source = "#set heading(numbering: \"1.\")\n= Abc\n";
        let seen = Seen::new(source);
        let one = seen.glyphs().into_iter().find(|g| g.text == "1").unwrap();
        let hit = seen.click_at(0, one.x + one.width * 0.75, one.baseline - 3.0);
        assert_eq!(offset_of(hit), Some(find(source, "Abc")));
    }

    // covers: spec 0027 criterion 18, two page breaks
    #[test]
    fn a_caret_after_two_page_breaks_is_on_the_third_page() {
        let source = "aaa\n#pagebreak()\n#pagebreak()\n";
        let seen = Seen::new(source);
        assert_eq!(place(&seen, source.len() as u32).page, 2);
    }

    // covers: spec 0027 criterion 17, a click inside a ligature
    #[test]
    fn a_click_inside_a_ligature_answers_between_its_letters() {
        let source = "a fi\n";
        let seen = Seen::new(source);
        let fi = seen.glyph_at(2);
        assert_eq!(fi.text, "fi", "no ligature");
        let hit = seen.click_at(0, fi.x + fi.width * 0.45, fi.baseline - 3.0);
        assert_eq!(offset_of(hit), Some(3));
    }

    // covers: spec 0027 criterion 22, Home on a line that draws nothing
    #[test]
    fn line_start_and_end_stay_on_an_empty_line() {
        let source = "= Abc\n\nDalej\n";
        let seen = Seen::new(source);
        for way in [MoveStep::LineStart, MoveStep::LineEnd] {
            assert_eq!(step(&seen, 6, way, None).offset, 6);
        }
    }

    // covers: hostile input, very many definitions
    #[test]
    fn the_ranges_a_run_is_looked_up_in_are_sorted_and_apart() {
        let source = Source::detached("#let a = {\n  let b = [x]\n  b\n}\n#let c = 1\n");
        let syntax = Syntax::new(&source);
        assert_eq!(syntax.moved.len(), 2, "{:?}", syntax.moved);
    }

    // covers: hostile input, very many empty items on one line
    #[test]
    fn looking_for_a_number_is_charged_to_the_budget() {
        let marks: Vec<(f64, f64, f64)> = (0..100)
            .map(|at| (80.0, f64::from(at) * 3.0, f64::from(at) * 3.0 + 3.0))
            .collect();
        let mut left = 1000;
        let found = Sheet::marker(&marks, (0.0, 73.0), true, &mut left);
        assert_eq!((found.map(|found| found.0), left), (Some(300.0), 900));
        let mut left = 10;
        let found = Sheet::marker(&marks, (0.0, 73.0), true, &mut left);
        assert_eq!((found.map(|found| found.0), left), (Some(30.0), 0));
    }

    // covers: hostile input, very many uses of a long name
    #[test]
    fn a_name_that_draws_a_word_is_not_split_into_stops() {
        let source = "#let nazwisko = type(1)\n#nazwisko\n";
        let seen = Seen::new(source);
        let shown = seen.shown();
        let line = &shown.lines(0)[0];
        let mut stops: Vec<usize> = shown
            .stops(0, line)
            .iter()
            .map(|stop| stop.offset)
            .collect();
        stops.sort_unstable();
        stops.dedup();
        assert_eq!(stops.len(), 2, "{stops:?}");
    }

    // covers: hostile input, very many strokes under one point
    #[test]
    fn testing_a_curve_for_a_click_is_charged_to_the_budget() {
        let mut curve = Curve(vec![CurveItem::Move(Point::zero())]);
        curve.0.resize(50, CurveItem::Line(Point::zero()));
        let shape = Shape {
            geometry: Geometry::Curve(curve),
            fill: None,
            fill_rule: FillRule::NonZero,
            stroke: Some(FixedStroke::default()),
        };
        let mut left = 100;
        under_shape(&shape, Point::zero(), &mut left);
        assert_eq!(left, 50);
        let mut left = 10;
        assert!(!under_shape(&shape, Point::zero(), &mut left));
        assert_eq!(left, 0);
    }

    // covers: hostile input, very many ranges over a full page
    #[test]
    fn a_selection_that_asks_too_much_work_is_refused() {
        let seen = Seen::new("abcdefghijklmnopqrstuvwxyz\n");
        let shown = seen.shown();
        let mut small = Shown::new(1, shown.document.clone(), shown.note, shown.sources.clone());
        small.work = 100;
        let ranges = vec![SourceRange { start: 0, end: 3 }; 4];
        assert!(small.rects(&ranges[..3], 0, 0).is_some());
        assert!(small.rects(&ranges, 0, 0).is_none());
    }

    // covers: spec 0027 criterion 8, a drawing of very many shapes
    #[test]
    fn a_call_that_draws_many_shapes_is_kept_once_on_a_page() {
        let source = "#for i in range(50) { rect(height: 1pt) }\n";
        let seen = Seen::new(source);
        assert_eq!(seen.shown().sheets()[0].pictures.len(), 1);
    }

    // covers: spec 0027 criterion 22, right over a soft wrap
    #[test]
    fn right_over_a_soft_wrap_goes_to_the_lower_line() {
        let source = "#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n";
        let seen = Seen::new(source);
        let shown = seen.shown();
        let b = seen.glyph_at(49);
        let from = place(&seen, 48);
        let near = PagePlace {
            page: from.page,
            x: from.x,
            y: from.y,
        };
        let to = shown.caret(49, Some(&near)).place.expect("a place");
        at_x(to, b.x, &b);
    }

    // covers: spec 0027 criterion 19, under a page before pages of code only
    #[test]
    fn a_click_under_a_page_stays_on_it_when_later_pages_draw_only_code() {
        let seen = Seen::new("aaa\n#pagebreak()\n$ x $\n");
        assert_eq!(offset_of(seen.click_at(0, 10.0, 600.0)), Some(3));
    }

    // covers: spec 0027 criterion 22, a line after a tall equation
    #[test]
    fn down_meets_the_short_line_after_an_equation_with_a_fraction() {
        let full = "slowo ".repeat(30);
        for equation in ["$ a/b = c $", "$ sum_(i=1)^n i = n $"] {
            let source = format!("{full}\n\n{equation}\n\nDalej\n\n{full}\n");
            let seen = Seen::new(&source);
            let (short, after) = (find(&source, "Dalej"), find(&source, "Dalej") + 5);
            let mut offset = 0;
            let mut met = false;
            for _ in 0..8 {
                offset = step(&seen, offset, MoveStep::Down, Some(400.0)).offset;
                met |= (short..=after).contains(&offset);
            }
            assert!(met, "{equation}");
        }
    }

    // covers: spec 0027 criterion 22, columns that start at one height
    #[test]
    fn up_and_down_go_through_a_column_that_starts_at_the_same_height() {
        let source = "#set page(columns: 2)\na\n#colbreak()\nb\n\nc\n";
        let seen = Seen::new(source);
        let (a, b) = (find(source, "a\n#"), find(source, "b\n\n"));
        let down = step(&seen, a, MoveStep::Down, None);
        assert!((b..=b + 1).contains(&down.offset), "{down:?}");
        let up = step(&seen, b, MoveStep::Up, None);
        assert!((a..=a + 1).contains(&up.offset), "{up:?}");
    }

    // covers: spec 0027 criterion 18, a blank line between two page breaks
    #[test]
    fn a_blank_line_between_two_page_breaks_is_on_the_page_between() {
        let seen = Seen::new("a\n#pagebreak()\n\n#pagebreak()\nb\n");
        let caret = place(&seen, 15);
        assert_eq!(caret.page, 1);
        near(caret.x, LEFT);
        assert!(caret.y < 100.0, "{caret:?}");
    }

    // covers: spec 0027 criterion 18, a drawing inside a footnote
    #[test]
    fn a_drawing_in_a_footnote_is_no_neighbour_outside_it() {
        let source = "A#footnote[#rect(width: 1cm, height: 1cm)]\n\nB\n";
        let seen = Seen::new(source);
        let (a, b) = (
            seen.glyph_at(0),
            seen.glyph_at(find(source, "B\n") as usize),
        );
        let caret = place(&seen, find(source, "\nB"));
        assert!(
            baseline(caret) > a.baseline && baseline(caret) < b.baseline,
            "{caret:?}"
        );
    }

    // covers: spec 0027 criterion 18, spaces after a picture
    #[test]
    fn spaces_after_a_picture_move_the_caret() {
        let source = "#image(\"a.svg\")   ";
        let seen = Seen::with_files(source, &[("a.svg", PICTURE)]);
        let picture = seen.shown().sheets()[0].pictures[0].bounds();
        // A space of the body text is a quarter of its 11 pt.
        near(
            place(&seen, source.len() as u32).x,
            picture.right + 3.0 * 2.75,
        );
    }

    // covers: spec 0027 criterion 22, a word cut by the end of a page
    #[test]
    fn a_hyphen_at_the_end_of_a_page_is_not_taken_for_a_repeated_one() {
        let word = "niezapominajkowy ".repeat(40);
        // The heights are tried until a page ends inside a word.
        let (seen, hyphen) = (100..220)
            .find_map(|height| {
                let source = format!(
                    "#set page(width: 130pt, height: {height}pt, margin: 10pt)\n\
                     #set text(lang: \"pl\", hyphenate: true)\n#set par(justify: true)\n\
                     A#footnote[B] {word}\n"
                );
                let seen = Seen::new(&source);
                let body = seen.glyphs().into_iter().filter(|glyph| {
                    glyph.page == 0
                        && glyph.size > 10.0
                        && glyph.baseline < f64::from(height) - 5.0
                        && !glyph.text.trim().is_empty()
                });
                let last =
                    body.max_by(|a, b| (a.baseline, a.x).partial_cmp(&(b.baseline, b.x)).unwrap())?;
                matches!(last.text.as_str(), "-" | "\u{ad}").then_some((seen, last))
            })
            .expect("a height at which a page ends inside a word");
        let start = seen
            .glyphs()
            .into_iter()
            .find(|glyph| glyph.page == 0 && glyph.baseline == hyphen.baseline);
        let offset = start.and_then(|glyph| glyph.offset).expect("a letter") as u32;
        let end = step(&seen, offset + 1, MoveStep::LineEnd, None);
        near(end.x, hyphen.x + hyphen.width);
    }

    // covers: spec 0027 criterion 17, a hyphen typed on its own
    #[test]
    fn a_click_on_a_lone_hyphen_answers_in_it() {
        let source = "#set page(footer: [Stopka])\n#table(columns: 2, [a], [-])\n";
        let seen = Seen::new(source);
        let hyphen = find(source, "-]");
        let glyph = seen.glyph_at(hyphen as usize);
        assert_eq!(offset_of(seen.click(&glyph)), Some(hyphen));
    }

    // covers: spec 0027 criterion 18, a blank line of an indented block
    #[test]
    fn a_blank_line_in_an_indented_block_starts_with_its_lines() {
        let source = "#block(inset: 1cm)[Tekst\n\nDalej]\n";
        let seen = Seen::new(source);
        near(
            place(&seen, find(source, "\nDalej")).x,
            seen.glyph_at(find(source, "Tekst") as usize).x,
        );
    }

    // covers: hostile input, very many letters drawn from one long call
    #[test]
    fn the_characters_of_a_range_are_counted_once() {
        let source = "#let f(b) = b\n#f[#{ \"a \" * 200 /* długi komentarz */ }]\n";
        let seen = Seen::new(source);
        let shown = seen.shown();
        let near = PagePlace {
            page: 0,
            x: 0.0,
            y: 0.0,
        };
        shown.counted.store(0, std::sync::atomic::Ordering::Relaxed);
        shown.caret(find(source, "komentarz"), Some(&near));
        assert_eq!(shown.counted.load(std::sync::atomic::Ordering::Relaxed), 1);
    }

    // covers: hostile input, very long white space drawn many times
    #[test]
    fn white_space_is_told_without_reading_it_for_each_letter() {
        let spaces = " ".repeat(10_000);
        let source = format!("#let x = [a{spaces}b]\n#x #x #x\n");
        let seen = Seen::new(&source);
        let shown = seen.shown();
        let near = PagePlace {
            page: 0,
            x: 0.0,
            y: 0.0,
        };
        shown.lines(0);
        TRIMMED.set(0);
        shown.caret(find(&source, "b]"), Some(&near));
        assert!(TRIMMED.get() < 100, "{} bytes", TRIMMED.get());
    }

    // covers: spec 0027 criterion 18, the size of the body text
    #[test]
    fn the_body_size_is_the_commonest_size_of_direct_text() {
        let seen = Seen::new("#set text(size: 14pt)\n= Tytul\nZwykly dluzszy tekst.\n");
        near(seen.shown().body_size(), 14.0);
    }

    // covers: hostile input, very many `columns:` arguments
    #[test]
    fn only_the_page_as_a_target_makes_columns() {
        let columned = |source: &str| Syntax::new(&Source::detached(source)).columned;
        assert!(columned("#set page(columns: 2)\n"));
        assert!(columned("#page(columns: 2)[a]\n"));
        assert!(!columned("#let page = (columns: 2)\n"));
    }

    // covers: hostile input, very many ranges over a page of drawings
    #[test]
    fn drawings_count_in_the_work_of_a_selection() {
        let seen = Seen::new("abc\n#rect()\n#rect()\n#rect()\n#rect()\n");
        let shown = seen.shown();
        let mut small = Shown::new(1, shown.document.clone(), shown.note, shown.sources.clone());
        small.work = 16;
        let ranges = [SourceRange { start: 0, end: 3 }; 4];
        assert!(small.rects(&ranges[..2], 0, 0).is_some());
        assert!(small.rects(&ranges, 0, 0).is_none());
    }

    // covers: spec 0027 criterion 22, the kept x over lines that do not overlap
    #[test]
    fn down_in_one_column_of_two_keeps_x_past_lines_that_do_not_overlap() {
        let source = "#set page(columns: 2)\nWzor:\n\n$ E = m c^2 $\n\n\
            Ten akapit wypełnia kilka całych wierszy kolumny, bo jest dość długi.\n";
        let seen = Seen::new(source);
        let start = place(&seen, 22);
        let first = step(&seen, 22, MoveStep::Down, None);
        near(first.x, start.x);
        let second = step(&seen, first.offset, MoveStep::Down, Some(first.x));
        near(second.x, start.x);
    }

    // covers: spec 0027 criterion 22, a blank line at the bottom of a column
    #[test]
    fn down_from_a_blank_line_before_a_column_break_goes_to_the_next_column() {
        let source = "#set page(columns: 2)\naaaa\n\n#colbreak()\ndddd\n";
        let seen = Seen::new(source);
        let d = seen.glyph_at(find(source, "dddd") as usize);
        let moved = step(&seen, 27, MoveStep::Down, None);
        let first = find(source, "dddd");
        assert!(
            (first..=first + 4).contains(&moved.offset),
            "{}",
            moved.offset
        );
        let caret = moved.place.expect("a place");
        assert!(caret.x >= d.x - 0.05, "{caret:?}");
    }

    // covers: spec 0027 criterion 19, a click above a page of an included file
    #[test]
    fn a_click_under_the_text_stays_when_an_included_file_is_drawn_later() {
        let source = "aaa\n#pagebreak()\n#include \"part.typ\"\n";
        let seen = Seen::with_files(source, &[("part.typ", "Z innego pliku.")]);
        let hit = seen.click_at(0, 100.0, 700.0).expect("a hit");
        assert_eq!(hit.offset, Some(3));
    }

    // covers: spec 0027 criterion 18, a blank line under a centred equation
    #[test]
    fn a_blank_line_after_an_equation_starts_at_the_margin_not_at_it() {
        let source = "#text(size: 12pt)[Wzor:\n\n$ E = m c^2 $\n\nDalej]\n";
        let seen = Seen::new(source);
        near(place(&seen, find(source, "\nDalej")).x, LEFT);
    }

    // covers: spec 0027 criterion 18, blank lines between page breaks
    #[test]
    fn a_blank_line_after_a_page_break_at_the_start_is_on_the_second_page() {
        let seen = Seen::new("#pagebreak()\n\n#pagebreak()\nb\n");
        assert_eq!(place(&seen, 13).page, 1);
    }

    // covers: spec 0027 criterion 18, two blank lines between page breaks
    #[test]
    fn two_blank_lines_between_page_breaks_are_two_places() {
        let source = "a\n#pagebreak()\n\n\n#pagebreak()\nb";
        let seen = Seen::new(source);
        let at = find(source, "\n\n\n#pagebreak") + 1;
        let (first, second) = (place(&seen, at), place(&seen, at + 1));
        assert_eq!((first.page, second.page), (1, 1));
        near(first.x, LEFT);
        assert!(second.y > first.y + 10.0, "{first:?} {second:?}");
    }

    // covers: spec 0027 criterion 18, a column break before a page break
    #[test]
    fn a_blank_line_between_a_column_break_and_a_page_break_stays_on_its_page() {
        let source = "#set page(columns: 2)\na\n#colbreak()\n\n#pagebreak()\nb";
        let seen = Seen::new(source);
        assert_eq!(place(&seen, find(source, "\n#pagebreak")).page, 0);
    }

    // covers: spec 0027 criterion 22, down from the foot of a fraction
    #[test]
    fn down_from_the_denominator_of_the_last_equation_does_not_go_up() {
        let source = "aaaa\n\n$ a/b = c $\n";
        let seen = Seen::new(source);
        let b = find(source, "b =");
        let below = place(&seen, b);
        let caret = step(&seen, b, MoveStep::Down, None).place.expect("a place");
        assert!(caret.y > below.y, "{caret:?} from {below:?}");
    }

    // covers: spec 0027 criterion 22, down from a footnote on the last page
    #[test]
    fn down_from_the_last_footnote_does_not_go_up_to_the_end_of_the_note() {
        let source = "Zdanie.#footnote[Przypis.]\n\nKoniec\n";
        let seen = Seen::new(source);
        let note = find(source, "zypis");
        let from = place(&seen, note);
        let moved = step(&seen, note, MoveStep::Down, None);
        assert_eq!(moved.offset, note);
        assert_eq!(moved.place, Some(from));
    }

    // covers: spec 0027 criterion 22, down at the end under a centred equation
    #[test]
    fn down_at_the_end_under_a_centred_equation_of_a_column_stays() {
        let source = "#set page(columns: 2)\nSrodek\n\n$ E = m c^2 $\n";
        let seen = Seen::new(source);
        let end = source.len() as u32;
        assert_eq!(step(&seen, end, MoveStep::Down, None).offset, end);
    }

    /// The offset a click on the left of the first letter of `drawn`
    /// answers, where the pages draw it for the `nth` time.
    #[track_caller]
    fn click_on(seen: &Seen, drawn: &str, nth: usize) -> u32 {
        let glyphs = seen.glyphs();
        let mut text = String::new();
        let starts: Vec<usize> = glyphs
            .iter()
            .map(|glyph| {
                let at = text.len();
                text.push_str(&glyph.text);
                at
            })
            .collect();
        let (at, _) = text.match_indices(drawn).nth(nth).expect("drawn text");
        let glyph = &glyphs[starts.binary_search(&at).expect("a glyph")];
        offset_of(seen.click(glyph)).expect("an offset")
    }

    // covers: spec 0027 criterion 17, text that a show rule cuts into pieces
    #[test]
    fn a_click_after_a_show_rule_match_answers_the_letter_under_it() {
        for (source, words) in [
            (
                "#show \"Typst\": strong\nKurs Typst na wydziale\n",
                &["Kurs", "Typst", "na", "wydziale"][..],
            ),
            (
                "#show regex(\" [aiouwz] \"): it => it\nJan i Ola w domu o zmroku\n",
                &["Jan", "Ola", "domu", "zmroku"][..],
            ),
            (
                "#show \"kot\": strong\nkot ma psa i kota\n",
                &["ma", "psa", "kota"][..],
            ),
        ] {
            let seen = Seen::new(source);
            for word in words {
                let at = source.rfind(word).unwrap() as u32;
                assert_eq!(click_on(&seen, word, 0), at, "{word} in {source:?}");
            }
        }
    }

    // covers: spec 0027 criterion 17, a caret after a show rule match
    #[test]
    fn a_caret_after_a_show_rule_match_is_at_its_letter() {
        let source = "#show \"Typst\": strong\nKurs Typst na wydziale\n";
        let seen = Seen::new(source);
        let w = seen.glyphs().into_iter().find(|g| g.text == "w").unwrap();
        near(place(&seen, find(source, "wydziale")).x, w.x);
    }

    // covers: spec 0027 criterion 17, a heading drawn twice and cut by a rule
    #[test]
    fn a_heading_with_a_match_answers_both_in_the_outline_and_in_place() {
        let source = "#show \"ala\": emph\n#outline()\n\n= Tu ala dom\n";
        let seen = Seen::new(source);
        for nth in [0, 1] {
            for word in ["Tu", "ala", "dom"] {
                assert_eq!(
                    click_on(&seen, word, nth),
                    source.rfind(word).unwrap() as u32,
                    "{word} {nth}"
                );
            }
        }
    }

    // covers: spec 0027 criterion 17, matches side by side in one node
    #[test]
    fn a_click_on_each_of_matches_side_by_side_answers_its_own_letter() {
        let source = "#show \"o\": strong\nzooo\n";
        let seen = Seen::new(source);
        let found: Vec<u32> = seen
            .glyphs()
            .iter()
            .filter(|glyph| glyph.text == "o")
            .map(|glyph| offset_of(seen.click(glyph)).unwrap())
            .collect();
        let z = find(source, "zooo");
        assert_eq!(found, [z + 1, z + 2, z + 3]);
    }

    // covers: spec 0027 criterion 17, a paragraph longer than a span counts
    #[test]
    fn a_click_far_into_a_very_long_paragraph_answers_the_letter() {
        let filler = "ab ".repeat(11_400);
        let source = format!("Start {filler}Middle {filler}Koniec\n");
        assert!(source.len() > 68_000);
        let seen = Seen::new(&source);
        for word in ["Start", "Middle", "Koniec"] {
            assert_eq!(click_on(&seen, word, 0), find(&source, word), "{word}");
        }
        // A word the paragraph repeats is the one drawn there, not the first.
        let last = find(&source, "Koniec") - 3;
        assert_eq!(click_on(&seen, "ab", 22_799), last);
    }

    // covers: spec 0027 criterion 17, recased text
    #[test]
    fn a_click_on_recased_text_answers_the_letter_it_came_from() {
        for (source, drawn, from) in [
            (
                "#upper[za\u{17c}\u{f3}\u{142}\u{107} g\u{119}\u{15b}l\u{105}]\n",
                "G\u{118}\u{15a}",
                "g\u{119}\u{15b}",
            ),
            (
                "#upper[za\u{17c}\u{f3}\u{142}\u{107} g\u{119}\u{15b}l\u{105}]\n",
                "\u{118}\u{15a}",
                "\u{119}\u{15b}",
            ),
            ("#upper[stra\u{df}e \u{fb01}] ab\n", "E", "e "),
            ("#upper[stra\u{df}e \u{fb01}] ab\n", "ab", "ab"),
            ("#lower[\u{130}AB] c\n", "b", "B"),
            ("#lower[\u{130}AB] c\n", "c", "c\n"),
            ("#show \"a\": [\u{17c}\u{f3}\u{142}w]\nxa ya a\n", "y", "ya"),
            (
                "#show \"abc\": \"z\"\nabc \u{17c} abc\n",
                "\u{17c}",
                "\u{17c}",
            ),
        ] {
            let seen = Seen::new(source);
            assert_eq!(
                click_on(&seen, drawn, 0),
                find(source, from),
                "{drawn} of {source:?}"
            );
        }
    }

    // covers: spec 0027 criterion 18, a blank line under what a call drew
    #[test]
    fn a_blank_line_after_a_call_is_under_all_that_it_drew() {
        for (source, lowest) in [
            ("#table(columns: 2, [raz \\ dwa \\ trzy], [b])\n\n", "trzy"),
            (
                "#figure(caption: figure.caption(position: top, [Napis]), table(columns: 2, [c], [dol]))\n\n",
                "dol",
            ),
            (
                "#quote(block: true, attribution: [Autorka])[Cytat]\n\n",
                "Autorka",
            ),
        ] {
            let seen = Seen::new(source);
            let caret = place(&seen, source.len() as u32 - 1);
            let glyphs = seen.glyphs();
            // The page number at the foot is no line of the body.
            let body = glyphs.iter().filter(|g| g.baseline < 700.0);
            let low = body.map(|g| g.baseline).fold(0.0, f64::max);
            assert!(
                !glyphs.is_empty() && caret.y > low,
                "{lowest}: {caret:?} {low}"
            );
        }
    }

    // covers: spec 0027 criterion 18, a blank line under an outline
    #[test]
    fn a_blank_line_after_an_outline_is_between_its_entries_and_what_follows() {
        let source = "#outline()\n\n= Jeden\n\n= Dwa\n\n= Trzy\n";
        let seen = Seen::new(source);
        let glyphs = seen.glyphs();
        let lines = |first: &str| {
            let found = glyphs.iter().filter(|g| g.text == first);
            found.map(|g| g.baseline).collect::<Vec<_>>()
        };
        // The last entry and, under it, the first heading.
        let (entry, heading) = (lines("T")[0], lines("J")[1]);
        let caret = place(&seen, find(source, "\n= Jeden"));
        assert!(
            entry < caret.y && caret.y < heading,
            "{caret:?} {entry} {heading}"
        );
    }

    // covers: spec 0027 criterion 18, spaces after a hidden closing marker
    #[test]
    fn a_space_after_a_closing_marker_moves_the_caret() {
        for source in ["*abc*   ", "`abc`   ", "$a b$   ", "#align(center)[abc]   "] {
            let seen = Seen::new(source);
            let end = source.len() as u32;
            for offset in end - 2..=end {
                let (before, after) = (place(&seen, offset - 1), place(&seen, offset));
                assert!(after.x > before.x + 1.0, "{source:?} {offset}: {after:?}");
            }
        }
    }

    // covers: hostile input, very many copies of a long list
    #[test]
    fn a_list_reads_an_item_only_when_its_body_is_drawn() {
        let source = "- a\n".repeat(500);
        let seen = Seen::new(&source);
        let shown = seen.shown();
        let mut small = Shown::new(1, shown.document.clone(), shown.note, shown.sources.clone());
        small.budget = 50;
        SPANS_READ.set(0);
        small.caret(0, None);
        assert!(SPANS_READ.get() <= 50, "{} spans", SPANS_READ.get());
    }

    // covers: spec 0027 criterion 22, a table in a note without columns
    #[test]
    fn down_at_the_end_of_a_table_does_not_go_up_to_its_other_cell() {
        for source in [
            "#table(columns: 2, [raz \\ dwa \\ trzy], [b])\n",
            "#stack(dir: ltr, spacing: 40pt, [raz \\ dwa \\ trzy], [b])\n",
        ] {
            let seen = Seen::new(source);
            let three = find(source, "trzy");
            let from = place(&seen, three);
            let caret = step(&seen, three, MoveStep::Down, None).place.unwrap();
            assert!(caret.y >= from.y, "{caret:?} from {from:?}");
        }
    }

    // covers: spec 0027 criterion 22, the kept x under an uneven table
    #[test]
    fn down_under_an_uneven_table_in_columns_keeps_x() {
        let source = "#set page(columns: 2)\n\
            #table(columns: 2, [raz \\ dwa \\ trzy], [b])\n\nkoniec\n";
        let seen = Seen::new(source);
        let three = find(source, "trzy");
        let moved = step(&seen, three, MoveStep::Down, Some(100.0));
        assert!(moved.offset >= find(source, "koniec"), "{}", moved.offset);
        near(moved.x, 100.0);
    }

    // covers: spec 0027 criterion 22, down on a line of two sizes
    #[test]
    fn down_from_a_small_word_before_a_big_one_goes_to_the_end_of_the_note() {
        let source = "maly #text(20pt)[Duzy]";
        let seen = Seen::new(source);
        let moved = step(&seen, 1, MoveStep::Down, None);
        assert_eq!(moved.offset, source.len() as u32);
    }

    // covers: spec 0027 criterion 18, an empty page with margins of its own
    #[test]
    fn an_empty_note_starts_at_the_margins_of_its_page_rule() {
        for (rule, left, top) in [
            ("margin: 2cm", 56.69, 56.69),
            ("numbering: none, margin: 2cm", 56.69, 56.69),
            ("margin: (x: 30pt, y: 1in)", 30.0, 72.0),
            ("margin: (left: 10mm, top: 40pt, rest: 90pt)", 28.35, 40.0),
        ] {
            let source = format!("#set page({rule})\n\n");
            let seen = Seen::new(&source);
            // The first of the two empty lines.
            let caret = place(&seen, source.len() as u32 - 1);
            near(caret.x, left);
            assert!((caret.y - top).abs() < 2.0, "{rule}: {caret:?}");
        }
    }

    // covers: spec 0027 criterion 22, columns made by a rule over the whole note
    #[test]
    fn a_show_rule_with_columns_makes_columns() {
        let columned = |source: &str| Syntax::new(&Source::detached(source)).columned;
        assert!(columned("#show: columns.with(2)\n"));
    }

    // covers: spec 0027 criterion 25, words between two letters of one source
    #[test]
    fn a_selection_leaves_out_the_words_between_what_it_selects() {
        let source = "#let v = [A]\n#v keep #v\n";
        let seen = Seen::new(source);
        let a = find(source, "A]");
        let word = seen.glyphs().into_iter().find(|g| g.text == "k").unwrap();
        let found = &rects(&seen, &[(a, a + 1)], 0, 0)[0];
        assert_eq!(found.len(), 2, "{found:?}");
        assert!(
            found
                .iter()
                .all(|r| r.x + r.width <= word.x + 0.05 || r.x > word.x + 10.0)
        );
    }

    // covers: spec 0027 criterion 25, a part of a ligature
    #[test]
    fn a_selection_inside_a_ligature_takes_its_share() {
        let source = "ofis\n";
        let seen = Seen::new(source);
        let joined = seen.glyphs().into_iter().find(|g| g.text == "fi").unwrap();
        let found = &rects(&seen, &[(1, 2)], 0, 0)[0];
        assert_eq!(found.len(), 1);
        near(found[0].x, joined.x);
        near(found[0].width, joined.width / 2.0);
    }

    // covers: spec 0027 criterion 25, more pages than one picture answer
    #[test]
    fn a_selection_covers_all_the_pages_asked_for() {
        let source = "a\n#pagebreak()\n".repeat(40);
        let seen = Seen::new(&source);
        let found = &rects(&seen, &[(0, source.len() as u32)], 0, u32::MAX)[0];
        assert_eq!(found.len(), 40);
    }

    // covers: spec 0027 criterion 22, a line that ends in a picture
    #[test]
    fn home_works_after_a_picture_that_ends_a_line() {
        // A picture is a block of its own, one in a box is part of the line.
        for (source, start) in [
            ("Ala #image(\"a.svg\", width: 1cm)", 4),
            ("Ala #box(image(\"a.svg\", width: 1cm))", 0),
        ] {
            let seen = Seen::with_files(source, &[("a.svg", PICTURE)]);
            let end = source.len() as u32;
            let home = step(&seen, end, MoveStep::LineStart, None);
            assert_eq!(home.offset, start, "{source}");
            assert!(home.place.unwrap().x < place(&seen, end).x, "{source}");
        }
    }

    // covers: spec 0027 criterion 22, a table in a note with columns
    #[test]
    fn down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell() {
        let source =
            "#set page(columns: 2)\nSrodek\n\n#table(columns: 2, [raz \\ dwa \\ trzy], [b])\n";
        let seen = Seen::new(source);
        let end = source.len() as u32;
        assert_eq!(step(&seen, end, MoveStep::Down, None).offset, end);
        let three = find(source, "trzy");
        let from = place(&seen, three);
        let caret = step(&seen, three, MoveStep::Down, None).place.unwrap();
        assert!(caret.y >= from.y, "{caret:?} from {from:?}");
    }

    // covers: spec 0027 criterion 18, spaces after a block closed on its own line
    #[test]
    fn a_space_after_the_closing_line_of_a_block_moves_the_caret() {
        let source = "#block[\n  dom\n]   ";
        let seen = Seen::new(source);
        let end = source.len() as u32;
        for offset in end - 2..=end {
            let (before, after) = (place(&seen, offset - 1), place(&seen, offset));
            assert!(after.x > before.x + 1.0, "{offset}: {after:?}");
        }
    }
}
