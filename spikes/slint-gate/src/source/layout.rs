//! The source laid out by cosmic-text, in physical pixels, and the drawing of
//! its visual rows. No Slint types.

use super::doc::{Doc, Lines};

pub struct Fonts {}

impl Fonts {
    pub fn new(_wanted: &str) -> Self {
        Self {}
    }
}

/// One visual row: what its picture shows and where its top is in the view.
#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub top: i32,
    pub pixels: Vec<u8>,
}

pub struct Layout {}

impl Layout {
    pub fn new(_fonts: &mut Fonts, _text: &str, _factor: f32, _size: (u32, u32)) -> Self {
        Self {}
    }

    pub fn resize(&mut self, _size: (u32, u32)) {}

    pub fn text_x(&self) -> f32 {
        0.0
    }

    /// The width of one character of the font.
    pub fn advance(&self) -> f32 {
        0.0
    }

    /// The width that the gutter and the margins leave to the text.
    pub fn margins(&self) -> f32 {
        0.0
    }

    pub fn edit(&mut self, _text: &str, _lines: Lines) {}

    /// Colour and shape what is in view and draw each of its rows.
    pub fn rows(&mut self, _fonts: &mut Fonts, _doc: &Doc) -> Vec<Row> {
        Vec::new()
    }

    pub fn scroll_by(&mut self, _pixels: f32) {}

    /// Where the caret of an offset stands, from the left and top of the view.
    pub fn caret(&mut self, _fonts: &mut Fonts, _offset: usize) -> (f32, i32) {
        (0.0, 0)
    }

    /// The start or the end of the visual row of an offset.
    pub fn row_edge(&mut self, _fonts: &mut Fonts, _offset: usize, _end: bool) -> usize {
        0
    }

    /// Move by visual rows, keeping the goal column.
    pub fn vertical(
        &mut self,
        _fonts: &mut Fonts,
        _offset: usize,
        _rows: isize,
        _goal: Option<usize>,
    ) -> (usize, usize) {
        (0, 0)
    }

    /// Whether a source line has been shaped.
    pub fn shaped(&self, _line: usize) -> bool {
        false
    }

    /// The same view of another text or of this one, laid out from nothing.
    pub fn fresh(&self, _fonts: &mut Fonts, _text: &str) -> Self {
        Self {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A view of Consolas at 13 px in which 10 characters fit on a row. Rows
    /// are 20 px high (13 x 1.55).
    fn narrow(fonts: &mut Fonts, text: &str, rows: u32) -> Layout {
        let mut layout = Layout::new(fonts, text, 1.0, (400, rows * 20));
        let width = layout.margins() + 10.5 * layout.advance();
        layout.resize((width.ceil() as u32, rows * 20));
        layout
    }

    #[test]
    fn a_caret_at_a_wrap_stands_at_the_start_of_the_next_row() {
        let mut fonts = Fonts::new("Consolas");
        let text = "aaaa bbbb cccc";
        let mut layout = narrow(&mut fonts, text, 5);
        let doc = Doc::new(text);
        assert_eq!(layout.rows(&mut fonts, &doc).len(), 2);
        let left = layout.text_x();
        assert_eq!(layout.caret(&mut fonts, 10), (left, 20));
        let (x, top) = layout.caret(&mut fonts, 9);
        assert_eq!(top, 0);
        assert!(x > left + 60.0, "{x}");
    }

    #[test]
    fn home_end_up_and_down_go_by_visual_rows_and_keep_the_column() {
        let mut fonts = Fonts::new("Consolas");
        let text = "aaaa bbbb cc\nd\neeeeeee";
        let mut layout = narrow(&mut fonts, text, 5);
        layout.rows(&mut fonts, &Doc::new(text));
        // End of the first row stays on it, before the blank that ends it.
        assert_eq!(layout.row_edge(&mut fonts, 2, true), 9);
        assert_eq!(layout.row_edge(&mut fonts, 11, false), 10);
        assert_eq!(layout.row_edge(&mut fonts, 11, true), 12);
        // Down from column 7: the short rows end early, then column 7 again.
        let (at, goal) = layout.vertical(&mut fonts, 7, 1, None);
        assert_eq!((at, goal), (12, 7));
        let (at, goal) = layout.vertical(&mut fonts, at, 1, Some(goal));
        assert_eq!((at, goal), (14, 7));
        let (at, _) = layout.vertical(&mut fonts, at, 1, Some(goal));
        assert_eq!(at, 22);
        let (at, _) = layout.vertical(&mut fonts, at, -3, Some(goal));
        assert_eq!(at, 7);
    }

    #[test]
    fn only_the_lines_in_view_are_shaped() {
        let mut fonts = Fonts::new("Consolas");
        let text = "x\n".repeat(200);
        let mut layout = Layout::new(&mut fonts, &text, 1.0, (400, 100));
        layout.rows(&mut fonts, &Doc::new(&text));
        assert!(layout.shaped(0));
        assert!(layout.shaped(4));
        assert!(!layout.shaped(100));
    }

    #[test]
    fn after_many_edits_the_view_is_that_of_a_fresh_build() {
        let mut fonts = Fonts::new("Consolas");
        let mut doc = Doc::new("= Żółć\n*ala* ma #text(red)[kota]\n$a + b$\n\nkoniec");
        let mut layout = Layout::new(&mut fonts, doc.text(), 1.0, (260, 120));
        layout.rows(&mut fonts, &doc);
        // A fixed series that looks random: typing, breaks and deletions.
        let mut seed = 7u64;
        let pieces = ["a", "ż", " ", "\n", "*", "$", "słowo ", "#f(1)", "", ""];
        for step in 0..120 {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            let pick = (seed >> 33) as usize;
            let mut start = pick % (doc.text().len() + 1);
            while !doc.text().is_char_boundary(start) {
                start -= 1;
            }
            let piece = pieces[step % pieces.len()];
            let mut end = start;
            if piece.is_empty() {
                end = (start + 1 + pick % 5).min(doc.text().len());
                while !doc.text().is_char_boundary(end) {
                    end += 1;
                }
            }
            let lines = doc.replace(start, end, piece);
            layout.edit(doc.text(), lines);
            if step % 17 == 0 {
                layout.scroll_by(if step % 34 == 0 { 45.0 } else { -20.0 });
            }
            let rows = layout.rows(&mut fonts, &doc);
            let again = layout.fresh(&mut fonts, doc.text()).rows(&mut fonts, &doc);
            assert_eq!(rows, again, "after step {step}");
        }
        doc.replace(0, doc.text().len(), "Żółć");
        assert_eq!(doc.text(), "Żółć");
        let rows = layout.fresh(&mut fonts, doc.text()).rows(&mut fonts, &doc);
        assert_eq!(rows.len(), 1);
        assert!(rows[0].pixels.iter().any(|&byte| byte != 0));
    }
}
