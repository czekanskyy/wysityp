//! The source laid out by cosmic-text, in physical pixels, and the drawing of
//! its visual rows. Only the lines in view are shaped and coloured. No Slint
//! types.

use std::ops::Range;

use cosmic_text::{
    Attrs, AttrsList, Buffer, BufferLine, CacheKey, Color, Cursor, Family, FontSystem,
    LayoutCursor, LayoutLine, LayoutRun, LineEnding, Metrics, Motion, Scroll, Shaping, Style,
    SwashCache, SwashContent, Weight, Wrap,
};

use super::colour::{self, ERROR, FAINT, TEXT, WARNING};
use super::doc::{Doc, Lines};
use super::rows::{Glyph, Row, Wave, over};

/// Sizes of today's editor, in logical pixels.
const FONT: f32 = 13.0;
const LINE: f32 = 1.55;
const PAD: f32 = 8.0;
/// The gutter holds at least this many digits.
const DIGITS: usize = 3;

pub struct Fonts {
    pub system: FontSystem,
    swash: SwashCache,
    pub family: &'static str,
}

impl Fonts {
    /// `wanted` when the system has it, else `Consolas`.
    pub fn new(wanted: &'static str) -> Self {
        let system = FontSystem::new();
        let has = system
            .db()
            .faces()
            .any(|face| face.families.iter().any(|(name, _)| name == wanted));
        Self {
            system,
            swash: SwashCache::new(),
            family: if has { wanted } else { "Consolas" },
        }
    }
}

fn attrs(family: &'static str) -> Attrs<'static> {
    let [red, green, blue] = TEXT;
    Attrs::new()
        .family(Family::Name(family))
        .color(Color::rgb(red, green, blue))
}

fn source_line(text: &str, family: &'static str) -> BufferLine {
    BufferLine::new(
        text,
        LineEnding::Lf,
        AttrsList::new(&attrs(family)),
        Shaping::Advanced,
    )
}

/// The visual row of a source line that holds `index`. At a wrap that is the
/// row that starts there.
fn row_of(layout: &[LayoutLine], index: usize) -> usize {
    layout
        .iter()
        .rposition(|row| {
            let start = row.glyphs.iter().map(|glyph| glyph.start).min();
            start.is_some_and(|start| start <= index)
        })
        .unwrap_or(0)
}

pub struct Layout {
    pub buffer: Buffer,
    family: &'static str,
    factor: f32,
    /// The view in physical pixels.
    size: (u32, u32),
    line_height: i32,
    advance: f32,
    digits: Vec<CacheKey>,
    /// The baseline of a row of the font, for a row with no glyph to say it.
    baseline: f32,
    /// Where the text starts, right of the gutter.
    text_x: f32,
}

impl Layout {
    pub fn new(fonts: &mut Fonts, text: &str, factor: f32, size: (u32, u32)) -> Self {
        let family = fonts.family;
        let line_height = (FONT * factor * LINE).round();
        let metrics = Metrics::new(FONT * factor, line_height);
        let mut digits = Buffer::new(&mut fonts.system, metrics);
        digits.set_text("0123456789", &attrs(family), Shaping::Advanced, None);
        digits.shape_until_scroll(&mut fonts.system, false);
        let baseline = digits
            .layout_runs()
            .next()
            .map_or(line_height * 0.75, |run| run.line_y - run.line_top);
        let glyphs: Vec<_> = digits
            .layout_runs()
            .flat_map(|run| run.glyphs.to_vec())
            .collect();
        let advance = glyphs.first().map_or(FONT * factor, |glyph| glyph.w);
        let digits = glyphs
            .iter()
            .map(|glyph| glyph.physical((-glyph.x, 0.0), 1.0).cache_key)
            .collect();

        let mut buffer = Buffer::new_empty(metrics);
        buffer.set_wrap(Wrap::WordOrGlyph);
        buffer.lines = text
            .split('\n')
            .map(|line| source_line(line, family))
            .collect();
        let mut layout = Self {
            buffer,
            family,
            factor,
            size,
            line_height: line_height as i32,
            advance,
            digits,
            baseline: baseline.round(),
            text_x: 0.0,
        };
        layout.resize(size);
        layout
    }

    fn pad(&self) -> f32 {
        (PAD * self.factor).round()
    }

    /// The gutter is as wide as the number of the last line needs.
    pub fn resize(&mut self, size: (u32, u32)) {
        self.size = size;
        let digits = self.buffer.lines.len().to_string().len().max(DIGITS);
        self.text_x = (digits as f32 * self.advance).ceil() + 3.0 * self.pad();
        let wide = (size.0 as f32 - self.margins()).max(self.advance);
        self.buffer.set_size(Some(wide), Some(size.1 as f32));
    }

    #[cfg(test)]
    pub fn text_x(&self) -> f32 {
        self.text_x
    }

    /// The width of one character of the font.
    #[cfg(test)]
    pub fn advance(&self) -> f32 {
        self.advance
    }

    /// The width that the gutter and the margins leave out of the text.
    pub fn margins(&self) -> f32 {
        self.text_x + self.pad()
    }

    pub fn line_height(&self) -> i32 {
        self.line_height
    }

    /// The size of the picture of a row.
    pub fn picture(&self) -> (u32, u32) {
        (self.size.0, self.line_height as u32)
    }

    pub fn factor(&self) -> f32 {
        self.factor
    }

    pub fn size(&self) -> (u32, u32) {
        self.size
    }

    /// Take a change of the text over, touching only its lines.
    pub fn edit(&mut self, text: &str, lines: Lines) {
        let Lines { first, old, new } = lines;
        for (at, line) in text.split('\n').skip(first).take(new).enumerate() {
            if at < old {
                let plain = AttrsList::new(&attrs(self.family));
                self.buffer.lines[first + at].set_text(line, LineEnding::Lf, plain);
            } else {
                let line = source_line(line, self.family);
                self.buffer.lines.insert(first + at, line);
            }
        }
        if old > new {
            self.buffer.lines.drain(first + new..first + old);
        }
        // Lines that came or went above the view do not move it.
        let mut scroll = self.buffer.scroll();
        if first < scroll.line {
            scroll.line = (scroll.line + new).saturating_sub(old).max(first);
            self.buffer.set_scroll(scroll);
        }
        self.resize(self.size);
    }

    /// The byte where a source line starts.
    fn line_start(&self, line: usize) -> usize {
        self.buffer.lines[..line]
            .iter()
            .map(|line| line.text().len() + 1)
            .sum()
    }

    /// The source line of an offset, and the byte in it.
    fn place_of(&self, offset: usize) -> (usize, usize) {
        let mut start = 0;
        for (line, held) in self.buffer.lines.iter().enumerate() {
            let end = start + held.text().len();
            if offset <= end {
                return (line, offset - start);
            }
            start = end + 1;
        }
        let last = self.buffer.lines.len() - 1;
        (last, self.buffer.lines[last].text().len())
    }

    fn layout_of(&mut self, fonts: &mut Fonts, line: usize) -> &[LayoutLine] {
        self.buffer
            .line_layout(&mut fonts.system, line)
            .expect("the line is there")
    }

    /// The rows that a view can show, and one more each way.
    fn rows_in_view(&self) -> usize {
        (self.size.1 as i32 / self.line_height) as usize + 2
    }

    /// Give these source lines their colours. Answers with whether one of them
    /// has new ones, and so has to be shaped again.
    fn colour_lines(&mut self, doc: &Doc, lines: Range<usize>) -> bool {
        let lines =
            lines.start.min(self.buffer.lines.len())..lines.end.min(self.buffer.lines.len());
        if lines.is_empty() {
            return false;
        }
        let mut start = self.line_start(lines.start);
        let end = start
            + self.buffer.lines[lines.clone()]
                .iter()
                .map(|line| line.text().len() + 1)
                .sum::<usize>();
        let spans = colour::spans(doc.source().root(), start..end);
        let plain = attrs(self.family);
        let mut changed = false;
        for line in &mut self.buffer.lines[lines] {
            let next = start + line.text().len() + 1;
            let mut list = AttrsList::new(&plain);
            for (range, style) in colour::line_styles(start..next - 1, &spans) {
                let [red, green, blue] = style.colour;
                let mut with = plain.clone().color(Color::rgb(red, green, blue));
                if style.bold {
                    with = with.weight(Weight::BOLD);
                }
                if style.italic {
                    with = with.style(Style::Italic);
                }
                list.add_span(range, &with);
            }
            changed |= line.set_attrs_list(list);
            start = next;
        }
        changed
    }

    /// Colour the lines that may come into view, and the caret's, before they
    /// are shaped, so that they are shaped once.
    pub fn colour(&mut self, doc: &Doc) {
        let first = self.buffer.scroll().line;
        self.colour_lines(doc, first..first + self.rows_in_view());
        let (caret, _) = self.place_of(doc.caret);
        self.colour_lines(doc, caret..caret + 1);
    }

    /// Make `shape_until_scroll` look at the lines again: it does not see a
    /// line that was never shaped.
    fn shape_again(&mut self, fonts: &mut Fonts) {
        let scroll = self.buffer.scroll();
        for horizontal in [1.0, 0.0] {
            self.buffer.set_scroll(Scroll {
                horizontal,
                ..scroll
            });
        }
        self.buffer.shape_until_scroll(&mut fonts.system, false);
    }

    /// The first and the last source line in view.
    fn lines_in_view(&self) -> Range<usize> {
        let mut runs = self.buffer.layout_runs();
        let Some(first) = runs.next() else {
            return 0..0;
        };
        let last = runs.last().map_or(first.line_i, |run| run.line_i);
        first.line_i..last + 1
    }

    /// Wrap and shape what is in view, with its colours.
    pub fn shape(&mut self, fonts: &mut Fonts, doc: &Doc) {
        self.shape_again(fonts);
        // A scroll upwards shows lines that had no colours yet.
        for _ in 0..3 {
            if !self.colour_lines(doc, self.lines_in_view()) {
                break;
            }
            self.shape_again(fonts);
        }
    }

    /// The bytes of the source lines in view.
    pub fn visible(&self) -> Range<usize> {
        let lines = self.lines_in_view();
        let start = self.line_start(lines.start);
        let length: usize = self.buffer.lines[lines]
            .iter()
            .map(|line| line.text().len() + 1)
            .sum();
        start..start + length
    }

    /// The rows in view, each with its top.
    pub fn rows(&self, doc: &Doc) -> Vec<(Row, i32)> {
        let mut rows = Vec::new();
        let lines = self.lines_in_view();
        let mut line = lines.start;
        let mut start = self.line_start(line);
        for run in self.buffer.layout_runs() {
            while line < run.line_i {
                start += self.buffer.lines[line].text().len() + 1;
                line += 1;
            }
            // cosmic-text puts the baseline of an empty line in its middle.
            let base = if run.glyphs.is_empty() {
                self.baseline
            } else {
                (run.line_y - run.line_top).round()
            };
            let mut row = Row::default();
            // The number stands beside the first row of a source line.
            if run
                .glyphs
                .iter()
                .map(|glyph| glyph.start)
                .min()
                .is_none_or(|first| first == 0)
            {
                let mut number = run.line_i + 1;
                let mut x = self.text_x - 2.0 * self.pad();
                while number > 0 {
                    x -= self.advance;
                    row.glyphs.push(Glyph {
                        key: self.digits[number % 10],
                        x: x.round() as i32,
                        y: base as i32,
                        colour: FAINT,
                    });
                    number /= 10;
                }
            }
            for glyph in run.glyphs {
                let physical = glyph.physical((self.text_x, base), 1.0);
                let colour = glyph
                    .color_opt
                    .map_or(TEXT, |colour| [colour.r(), colour.g(), colour.b()]);
                row.glyphs.push(Glyph {
                    key: physical.cache_key,
                    x: physical.x,
                    y: physical.y,
                    colour,
                });
            }
            row.waves = self.waves(&run, start, doc, base);
            rows.push((row, run.line_top.round() as i32));
        }
        rows
    }

    /// Height and thickness of a wave.
    fn wave(&self) -> (i32, i32) {
        let height = (2.0 * self.factor).round().max(2.0);
        (height as i32, self.factor.round().max(1.0) as i32)
    }

    fn waves(&self, run: &LayoutRun, start: usize, doc: &Doc, base: f32) -> Vec<Wave> {
        let (height, thick) = self.wave();
        let y = (base as i32 + height).min(self.line_height - height - thick);
        let mut waves = Vec::new();
        for mark in &doc.marks {
            let from = mark.start.saturating_sub(start);
            let to = mark.end.saturating_sub(start).min(run.text.len());
            if from >= to {
                continue;
            }
            let cursor = |index| Cursor::new(run.line_i, index);
            for (x, width) in run.highlight(cursor(from), cursor(to)) {
                waves.push(Wave {
                    from: (self.text_x + x).round() as i32,
                    to: (self.text_x + x + width).round() as i32,
                    y,
                    colour: if mark.error { ERROR } else { WARNING },
                });
            }
        }
        waves
    }

    /// Draw a row on a clear picture of premultiplied RGBA.
    pub fn paint(&self, fonts: &mut Fonts, row: &Row, pixels: &mut [u8]) {
        let (width, height) = self.picture();
        let (width, height) = (width as i32, height as i32);
        pixels.fill(0);
        let mut put = |x: i32, y: i32, colour: [u8; 4]| {
            if x >= 0 && x < width && y >= 0 && y < height {
                let at = (y * width + x) as usize * 4;
                over(&mut pixels[at..at + 4], colour);
            }
        };
        // Under the glyphs.
        let (rise, thick) = self.wave();
        for wave in &row.waves {
            let [red, green, blue] = wave.colour;
            for x in wave.from..wave.to {
                let phase = x.rem_euclid(2 * rise);
                let top = wave.y + phase.min(2 * rise - phase);
                for y in top..top + thick {
                    put(x, y, [red, green, blue, 255]);
                }
            }
        }
        for glyph in &row.glyphs {
            let Some(image) = fonts.swash.get_image(&mut fonts.system, glyph.key) else {
                continue;
            };
            let left = glyph.x + image.placement.left;
            let top = glyph.y - image.placement.top;
            let wide = image.placement.width as i32;
            let count = wide * image.placement.height as i32;
            for index in 0..count {
                let (x, y) = (left + index % wide, top + index / wide);
                let at = index as usize;
                let times = |colour: u8, alpha: u8| {
                    ((u32::from(colour) * u32::from(alpha) + 127) / 255) as u8
                };
                match image.content {
                    SwashContent::Mask => {
                        let alpha = image.data[at];
                        let [red, green, blue] = glyph.colour.map(|colour| times(colour, alpha));
                        put(x, y, [red, green, blue, alpha]);
                    }
                    SwashContent::Color => {
                        let mut pixel = [0; 4];
                        pixel.copy_from_slice(&image.data[at * 4..at * 4 + 4]);
                        // Swash composes the layers of a colour outline, which
                        // is what Segoe UI Emoji is, premultiplied. A font of
                        // colour bitmaps would come straight and look wrong.
                        put(x, y, pixel);
                    }
                    SwashContent::SubpixelMask => {}
                }
            }
        }
    }

    pub fn scroll_by(&mut self, pixels: f32) {
        let mut scroll = self.buffer.scroll();
        scroll.vertical += pixels.round();
        self.buffer.set_scroll(scroll);
    }

    /// The top of a row in the view. A row far out of it is just outside.
    fn top_of(&mut self, fonts: &mut Fonts, line: usize, row: usize) -> i32 {
        let scroll = self.buffer.scroll();
        if line < scroll.line {
            return -self.line_height;
        }
        if line > scroll.line + self.rows_in_view() {
            return self.size.1 as i32;
        }
        let rows: usize = (scroll.line..line)
            .map(|line| self.layout_of(fonts, line).len())
            .sum();
        (rows + row) as i32 * self.line_height - scroll.vertical.round() as i32
    }

    /// Scroll so that the row of an offset is in view, or in its middle.
    pub fn reveal(&mut self, fonts: &mut Fonts, offset: usize, middle: bool) {
        let (line, index) = self.place_of(offset);
        let row = row_of(self.layout_of(fonts, line), index);
        let mut scroll = self.buffer.scroll();
        let (height, line_height) = (self.size.1 as i32, self.line_height);
        let above = (row as i32 * line_height) as f32;
        if middle {
            scroll.line = line;
            scroll.vertical = above - ((height - line_height) / 2) as f32;
        } else if line < scroll.line {
            (scroll.line, scroll.vertical) = (line, above);
        } else if line > scroll.line + self.rows_in_view() {
            scroll.line = line;
            scroll.vertical = above + (line_height - height) as f32;
        } else {
            let top = self.top_of(fonts, line, row);
            if top < 0 {
                scroll.vertical += top as f32;
            } else if top + line_height > height {
                scroll.vertical += (top + line_height - height) as f32;
            }
        }
        self.buffer.set_scroll(scroll);
    }

    /// Where the caret of an offset stands, from the left and top of the view.
    pub fn caret(&mut self, fonts: &mut Fonts, offset: usize) -> (f32, i32) {
        let (line, index) = self.place_of(offset);
        let layout = self.layout_of(fonts, line);
        let row = row_of(layout, index);
        let held = &layout[row];
        let run = LayoutRun {
            line_i: line,
            glyphs: &held.glyphs,
            decorations: &held.decorations,
            text: "",
            rtl: false,
            line_y: 0.0,
            line_top: 0.0,
            line_height: 0.0,
            line_w: held.w,
        };
        // A position inside a cluster needs the text, which is borrowed above.
        let inside = held
            .glyphs
            .iter()
            .find(|glyph| glyph.start < index && index < glyph.end);
        let x = match inside {
            Some(glyph) => Some(glyph.x),
            None => run.cursor_position(&Cursor::new(line, index)),
        };
        let top = self.top_of(fonts, line, row);
        (self.text_x + x.unwrap_or(0.0), top)
    }

    /// The rectangles of the selection in view: left, top and width.
    pub fn selection(&self, doc: &Doc) -> Vec<(f32, i32, f32)> {
        let (start, end) = doc.selection();
        if start == end {
            return Vec::new();
        }
        let cursor = |offset| {
            let (line, index) = self.place_of(offset);
            Cursor::new(line, index)
        };
        let (start, end) = (cursor(start), cursor(end));
        let mut found = Vec::new();
        for run in self.buffer.layout_runs() {
            if run.line_i >= start.line && run.line_i <= end.line {
                for (x, width) in run.highlight(start, end) {
                    found.push((self.text_x + x, run.line_top.round() as i32, width));
                }
            }
        }
        found
    }

    /// The same line and index, or the closest one before it that is still on
    /// `row`: the offset at a wrap stands on the row after.
    fn stay_on(&mut self, fonts: &mut Fonts, line: usize, row: usize, mut index: usize) -> usize {
        while index > 0 && row_of(self.layout_of(fonts, line), index) > row {
            let text = self.buffer.lines[line].text();
            index = text[..index]
                .char_indices()
                .next_back()
                .map_or(0, |(at, _)| at);
        }
        self.line_start(line) + index
    }

    /// The offset at a point of the view.
    pub fn hit(&mut self, fonts: &mut Fonts, x: f32, y: f32) -> usize {
        let Some(cursor) = self.buffer.hit(x - self.text_x, y) else {
            return 0;
        };
        let under = self.buffer.layout_runs().find_map(|run| {
            let here = y >= run.line_top && y < run.line_top + run.line_height;
            let start = run.glyphs.iter().map(|glyph| glyph.start).min();
            (here && run.line_i == cursor.line).then(|| start.unwrap_or(0))
        });
        match under {
            Some(start) => {
                let row = row_of(self.layout_of(fonts, cursor.line), start);
                self.stay_on(fonts, cursor.line, row, cursor.index)
            }
            None => self.line_start(cursor.line) + cursor.index,
        }
    }

    /// One character or word left or right, over line breaks too.
    pub fn step(&mut self, fonts: &mut Fonts, offset: usize, motion: Motion) -> usize {
        let (line, index) = self.place_of(offset);
        self.buffer
            .cursor_motion(&mut fonts.system, Cursor::new(line, index), None, motion)
            .map_or(offset, |(cursor, _)| {
                self.line_start(cursor.line) + cursor.index
            })
    }

    /// The offset of the glyph `column` of a visual row, or of the row's end.
    fn on_row(&mut self, fonts: &mut Fonts, line: usize, row: usize, column: usize) -> usize {
        let target = Motion::LayoutCursor(LayoutCursor::new(line, row, column));
        let index = self
            .buffer
            .cursor_motion(&mut fonts.system, Cursor::new(line, 0), None, target)
            .map_or(0, |(cursor, _)| cursor.index);
        self.stay_on(fonts, line, row, index)
    }

    /// The start or the end of the visual row of an offset.
    pub fn row_edge(&mut self, fonts: &mut Fonts, offset: usize, end: bool) -> usize {
        let (line, index) = self.place_of(offset);
        let row = row_of(self.layout_of(fonts, line), index);
        self.on_row(fonts, line, row, if end { usize::MAX } else { 0 })
    }

    /// Move by visual rows. The goal column is the glyph of the row that the
    /// first of these moves started at.
    pub fn vertical(
        &mut self,
        fonts: &mut Fonts,
        offset: usize,
        rows: isize,
        goal: Option<usize>,
    ) -> (usize, usize) {
        let (mut line, index) = self.place_of(offset);
        let layout = self.layout_of(fonts, line);
        let mut row = row_of(layout, index);
        let goal = goal.unwrap_or_else(|| {
            let glyphs = layout[row].glyphs.iter();
            glyphs.filter(|glyph| glyph.start < index).count()
        });
        for _ in 0..rows.unsigned_abs() {
            if rows > 0 {
                if row + 1 < self.layout_of(fonts, line).len() {
                    row += 1;
                } else if line + 1 < self.buffer.lines.len() {
                    (line, row) = (line + 1, 0);
                }
            } else if row > 0 {
                row -= 1;
            } else if line > 0 {
                line -= 1;
                row = self.layout_of(fonts, line).len() - 1;
            }
        }
        (self.on_row(fonts, line, row, goal), goal)
    }

    /// The rows of the source line of an offset.
    pub fn rows_of(&mut self, fonts: &mut Fonts, offset: usize) -> usize {
        let (line, _) = self.place_of(offset);
        self.layout_of(fonts, line).len()
    }

    /// Whether a source line has been shaped.
    #[cfg(test)]
    pub fn shaped(&self, line: usize) -> bool {
        self.buffer.lines[line].shape_opt().is_some()
    }

    /// A build from nothing of `text` with the same view and scroll.
    pub fn fresh(&self, fonts: &mut Fonts, text: &str) -> Self {
        let mut fresh = Self::new(fonts, text, self.factor, self.size);
        fresh.buffer.set_scroll(self.buffer.scroll());
        fresh
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::source::rows::{Held, update};

    /// The rows in view with their pictures, drawn from nothing.
    fn pictured(layout: &mut Layout, fonts: &mut Fonts, doc: &Doc) -> Vec<(i32, Vec<u8>)> {
        layout.shape(fonts, doc);
        let (width, height) = layout.picture();
        let rows = layout.rows(doc);
        rows.into_iter()
            .map(|(row, top)| {
                let mut pixels = vec![0; width as usize * height as usize * 4];
                layout.paint(fonts, &row, &mut pixels);
                (top, pixels)
            })
            .collect()
    }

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
        assert_eq!(pictured(&mut layout, &mut fonts, &doc).len(), 2);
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
        pictured(&mut layout, &mut fonts, &Doc::new(text));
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
    fn end_and_a_click_past_a_broken_word_stay_on_its_row() {
        let mut fonts = Fonts::new("Consolas");
        // One word of 14 letters: 10 of them fill the first row, 18 bytes.
        let text = "żółwżółwżółwżó";
        let mut layout = narrow(&mut fonts, text, 5);
        pictured(&mut layout, &mut fonts, &Doc::new(text));
        // Before the 10th letter: the offset after it stands on the next row.
        assert_eq!(layout.row_edge(&mut fonts, 0, true), 16);
        assert_eq!(layout.hit(&mut fonts, 399.0, 10.0), 16);
    }

    #[test]
    fn the_number_of_an_empty_line_stands_where_the_others_do() {
        let mut fonts = Fonts::new("Consolas");
        let text = "a\n\nb";
        let mut layout = Layout::new(&mut fonts, text, 1.0, (400, 100));
        let doc = Doc::new(text);
        layout.shape(&mut fonts, &doc);
        let rows = layout.rows(&doc);
        // The first glyph of a row is its number.
        let baselines: Vec<i32> = rows.iter().map(|(row, _)| row.glyphs[0].y).collect();
        assert_eq!(baselines, [baselines[0]; 3]);
    }

    #[test]
    fn only_the_lines_in_view_are_shaped() {
        let mut fonts = Fonts::new("Consolas");
        let text = "x\n".repeat(200);
        let mut layout = Layout::new(&mut fonts, &text, 1.0, (400, 100));
        pictured(&mut layout, &mut fonts, &Doc::new(&text));
        assert!(layout.shaped(0));
        assert!(layout.shaped(4));
        assert!(!layout.shaped(100));
    }

    #[test]
    fn after_many_edits_the_view_is_that_of_a_fresh_build() {
        let mut fonts = Fonts::new("Consolas");
        let mut doc = Doc::new("= Żółć\n*ala* ma #text(red)[kota]\n$a + b$\n\nkoniec");
        let mut layout = Layout::new(&mut fonts, doc.text(), 1.0, (260, 120));
        // The rows kept as the editor keeps them.
        let mut held: Vec<Held<Vec<u8>>> = Vec::new();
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
            layout.shape(&mut fonts, &doc);
            let (width, height) = layout.picture();
            update(&mut held, layout.rows(&doc), |row| {
                let mut pixels = vec![0; width as usize * height as usize * 4];
                layout.paint(&mut fonts, row, &mut pixels);
                pixels
            });
            let kept: Vec<(i32, Vec<u8>)> = held
                .iter()
                .map(|held| (held.top, held.picture.clone()))
                .collect();
            let mut fresh = layout.fresh(&mut fonts, doc.text());
            assert!(
                kept == pictured(&mut fresh, &mut fonts, &doc),
                "after step {step}"
            );
        }
        doc.replace(0, doc.text().len(), "Żółć");
        assert_eq!(doc.text(), "Żółć");
        let mut fresh = layout.fresh(&mut fonts, doc.text());
        let rows = pictured(&mut fresh, &mut fonts, &doc);
        assert_eq!(rows.len(), 1);
        assert!(rows[0].1.iter().any(|&byte| byte != 0));
    }
}
