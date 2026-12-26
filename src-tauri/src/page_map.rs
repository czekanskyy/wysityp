//! Places between the typeset page and the note source (spec 0027).
//!
//! Offsets are UTF 8 bytes in the compiled source, lengths are points and
//! page numbers count from 0.

use std::collections::HashMap;
use std::ops::Range;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use specta::Type;
use typst_layout::PagedDocument;
use typst_syntax::{FileId, Source};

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

/// The outermost code expression that holds the offset, or none in direct
/// text.
pub fn code_at(_source: &Source, _offset: usize) -> Option<Range<usize>> {
    None
}

/// The last document that compiled, with the sources it was compiled from.
/// Lookups read these and never the newer buffer.
pub struct Shown {
    pub revision: u32,
    pub document: Arc<PagedDocument>,
    note: FileId,
    sources: HashMap<FileId, Source>,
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
        }
    }

    pub fn note_source(&self) -> Option<&Source> {
        self.sources.get(&self.note)
    }

    /// What a click at this point of this page leads to.
    pub fn hit(&self, _page: u32, _x: f64, _y: f64) -> Option<PageHit> {
        None
    }

    /// Where the caret for a place in the note goes.
    pub fn caret(&self, _offset: u32, _near: Option<&PagePlace>) -> PageCaret {
        PageCaret::default()
    }

    /// The caret after one step by the lines of the page.
    pub fn step(
        &self,
        _offset: u32,
        _step: MoveStep,
        _x: Option<f64>,
        _near: Option<&PagePlace>,
    ) -> PageMove {
        PageMove::default()
    }

    /// The selection rectangles of each range, on pages `first..=last`.
    pub fn rects(&self, _ranges: &[SourceRange], _first: u32, _last: u32) -> Vec<Vec<PageRect>> {
        Vec::new()
    }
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
    fn a_page_with_no_note_text_answers_nothing_except_the_empty_note() {
        let drawing = Seen::new("#rect(width: 1cm, height: 1cm)\n");
        assert!(drawing.click_at(0, 500.0, 600.0).is_none());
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

    // covers: spec 0027 criterion 20, a link and its text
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

    // covers: spec 0027 criterion 20, images and filled shapes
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

    // covers: hostile input, a dash pattern is never expanded by a click
    #[test]
    fn a_click_on_a_line_with_a_tiny_dash_answers_quickly() {
        let seen = Seen::new("#line(length: 400pt, stroke: (thickness: 6pt, dash: (1e-9pt,)))\n");
        let started = std::time::Instant::now();
        let hit = seen.click_at(0, 200.0, 70.9);
        assert!(started.elapsed().as_secs() < 5);
        assert_eq!(offset_of(hit), Some(1));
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
        // a0 *1 b2 *3, `\` 4, newline 5, c6 d7.
        let seen = Seen::new("a*b*\\\ncd\n");
        let got = rects(&seen, &[(0, 8), (6, 7)], 0, 9);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].len(), 2, "{got:?}");
        covers(&got[0][0], &seen.glyph_at(0), &seen.glyph_at(2));
        covers(&got[0][1], &seen.glyph_at(6), &seen.glyph_at(7));
        covers(&got[1][0], &seen.glyph_at(6), &seen.glyph_at(6));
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
}
