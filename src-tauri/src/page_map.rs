//! Places between the typeset page and the note source (spec 0027).
//!
//! The prototype hands back what `typst-ide` answers and nothing more.
//! Offsets are UTF 8 bytes in the compiled source, lengths are points and
//! page numbers count from 0.

use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use specta::Type;
use typst::World;
use typst::introspection::PagedPosition;
use typst_ide::{IdeWorld, Jump};
use typst_kit::fonts::FontStore;
use typst_layout::PagedDocument;
use typst_library::Library;
use typst_library::diag::{FileError, FileResult};
use typst_library::foundations::{Bytes, Datetime, Duration};
use typst_library::layout::{Abs, Point};
use typst_library::text::{Font, FontBook};
use typst_syntax::{FileId, Source};
use typst_utils::LazyHash;

/// A point on one page.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PagePlace {
    pub page: u32,
    pub x: f64,
    pub y: f64,
}

/// What a click on the page found. At most one of `offset`, `link` and
/// `target` is set.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PageHit {
    /// A place in the note, or in `file` when that is set.
    pub offset: Option<u32>,
    /// The included file the clicked text comes from.
    pub file: Option<String>,
    /// The web address of a clicked link.
    pub link: Option<String>,
    /// The place in the document a clicked link leads to.
    pub target: Option<PagePlace>,
}

/// The last document that compiled, with the sources it was compiled from.
/// Lookups read these and never the newer buffer.
pub struct Shown {
    pub revision: u32,
    pub document: Arc<PagedDocument>,
    note: FileId,
    sources: HashMap<FileId, Source>,
    library: LazyHash<Library>,
    fonts: Arc<FontStore>,
}

impl Shown {
    /// `sources` holds the note and every other Typst file the compile read.
    pub fn new(
        revision: u32,
        document: Arc<PagedDocument>,
        note: FileId,
        sources: HashMap<FileId, Source>,
        library: LazyHash<Library>,
        fonts: Arc<FontStore>,
    ) -> Self {
        Self {
            revision,
            document,
            note,
            sources,
            library,
            fonts,
        }
    }

    /// What a click at this point of this page leads to.
    pub fn hit(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let position = PagedPosition {
            page: NonZeroUsize::new(page as usize + 1)?,
            point: Point::new(Abs::pt(x), Abs::pt(y)),
        };
        let jump = typst_ide::jump_from_click(self, &*self.document, &position)?;
        Some(match jump {
            Jump::File(id, offset) => PageHit {
                offset: Some(offset as u32),
                file: (id != self.note).then(|| id.vpath().get_without_slash().to_string()),
                ..PageHit::default()
            },
            Jump::Url(url) => PageHit {
                link: Some(url.as_str().to_string()),
                ..PageHit::default()
            },
            Jump::Position(target) => PageHit {
                target: Some(place(&target)),
                ..PageHit::default()
            },
        })
    }

    /// Where the caret for a place in the note goes. `typst-ide` answers
    /// with the start of the run of text that holds the place, once per page.
    /// The last one is taken, which skips an outline entry.
    pub fn caret(&self, offset: u32) -> Option<PagePlace> {
        let source = self.sources.get(&self.note)?;
        typst_ide::jump_from_cursor(&*self.document, source, offset as usize)
            .last()
            .map(place)
    }
}

fn place(position: &PagedPosition) -> PagePlace {
    PagePlace {
        page: position.page.get() as u32 - 1,
        x: position.point.x.to_pt(),
        y: position.point.y.to_pt(),
    }
}

impl World for Shown {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        self.fonts.book()
    }

    fn main(&self) -> FileId {
        self.note
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        self.sources
            .get(&id)
            .cloned()
            .ok_or_else(|| FileError::NotFound(id.vpath().get_without_slash().into()))
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        Err(FileError::NotFound(id.vpath().get_without_slash().into()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.font(index)
    }

    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        None
    }
}

impl IdeWorld for Shown {
    fn upcast(&self) -> &dyn World {
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::page_pixels::HeldPicture;
    use crate::settings::PdfDefaults;
    use crate::typst_engine::{Engine, TypesetRequest, TypesetResult};
    use typst_library::layout::{Frame, FrameItem};
    use typst_library::{WorldExt, visualize::Geometry};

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
            self.engine.page_hit(1, page, x, y)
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
                            offset: shown
                                .range(span)
                                .map(|range| range.start + usize::from(within)),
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
        assert_eq!(hit.offset, Some(0));
    }

    #[test]
    fn a_click_on_a_web_link_answers_with_the_address_and_no_offset() {
        let seen = Seen::new("#link(\"https://typst.app\")[Strona]\n");
        let s = seen
            .glyphs()
            .into_iter()
            .find(|glyph| glyph.text == "S")
            .expect("the link text");
        let hit = seen.click(&s).expect("a hit");
        assert_eq!(hit.link.as_deref(), Some("https://typst.app"));
        assert_eq!(hit.offset, None);
    }

    #[test]
    fn the_caret_is_on_the_page_that_holds_the_text() {
        let seen = Seen::new("Pierwsza.\n\n#pagebreak()\n\nDruga.\n");
        // "Druga" starts at byte 26.
        let caret = seen.engine.page_caret(1, 26).expect("a place");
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
        assert_eq!(result.caret.map(|caret| caret.page), Some(1));
    }

    #[test]
    fn lookups_find_nothing_for_a_revision_that_is_not_shown() {
        let seen = Seen::new("Zażółć gęślą\n");
        let g = seen.glyph_at(11);
        let (x, y) = (g.x + 1.0, g.baseline - 1.0);
        assert!(seen.engine.page_hit(2, 0, x, y).is_none());
        assert!(seen.engine.page_caret(2, 11).is_none());
    }

    #[test]
    fn a_failed_compile_keeps_the_last_document_for_lookups() {
        let seen = Seen::new("Zażółć gęślą\n");
        let g = seen.glyph_at(11);
        let broken = typeset(&seen.engine, seen.dir.path(), "#brak()\n", 2);
        assert!(broken.pages.is_empty());
        assert!(
            broken
                .diagnostics
                .iter()
                .any(|diag| diag.severity == "error")
        );
        assert_eq!(seen.click(&g).and_then(|hit| hit.offset), Some(11));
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
            Some(_) => "empty".to_string(),
        }
    }

    fn describe_caret(shown: &Shown, offset: usize) -> String {
        let source = shown.sources.get(&shown.note).expect("the note");
        let places: Vec<String> = typst_ide::jump_from_cursor(&*shown.document, source, offset)
            .iter()
            .map(|position| {
                let place = place(position);
                format!("page {} at {:.1}, {:.1}", place.page + 1, place.x, place.y)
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
}
