//! A sheet as a column of strips. A changed rectangle touches only some of
//! them, and only those are uploaded again.

use slint::{Rgba8Pixel, SharedPixelBuffer};

/// Rows of pixels in one strip. The last strip of a sheet may be shorter.
pub const STRIP_ROWS: u32 = 64;

pub struct Strips {
    pub width: u32,
    pub height: u32,
    pub rows: u32,
    pub buffers: Vec<SharedPixelBuffer<Rgba8Pixel>>,
}

impl Strips {
    pub fn new(width: u32, height: u32, rows: u32) -> Self {
        let buffers = (0..height.div_ceil(rows))
            .map(|index| SharedPixelBuffer::new(width, rows.min(height - index * rows)))
            .collect();
        Self {
            width,
            height,
            rows,
            buffers,
        }
    }

    /// Put a rectangle of RGBA pixels on the sheet. Answers with the strips it
    /// touched. A buffer that the UI still shows is copied first.
    pub fn apply(&mut self, x: u32, y: u32, width: u32, height: u32, pixels: &[u8]) -> Vec<usize> {
        let line = width as usize * 4;
        let mut touched = Vec::new();
        if width == 0 || height == 0 {
            return touched;
        }
        let first = y / self.rows;
        let last = (y + height - 1) / self.rows;
        for index in first..=last {
            let top = index * self.rows;
            let from = y.max(top);
            let to = (y + height).min(top + self.rows);
            let target = self.buffers[index as usize].make_mut_bytes();
            for row in from..to {
                let at = ((row - top) as usize * self.width as usize + x as usize) * 4;
                let source = (row - y) as usize * line;
                target[at..at + line].copy_from_slice(&pixels[source..source + line]);
            }
            touched.push(index as usize);
        }
        touched
    }

    /// The whole picture, row after row.
    pub fn bytes(&self) -> Vec<u8> {
        self.buffers
            .iter()
            .flat_map(|buffer| buffer.as_bytes().iter().copied())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The first byte of each pixel, row by row, of one strip.
    fn reds(strips: &Strips, index: usize) -> Vec<u8> {
        strips.buffers[index]
            .as_bytes()
            .iter()
            .step_by(4)
            .copied()
            .collect()
    }

    #[test]
    fn a_sheet_ends_with_a_shorter_strip() {
        let strips = Strips::new(2, 5, 2);
        let heights: Vec<u32> = strips.buffers.iter().map(|b| b.height()).collect();
        assert_eq!(heights, [2, 2, 1]);
        assert_eq!(strips.bytes().len(), 40);
    }

    #[test]
    fn a_rectangle_across_a_strip_border_changes_both_strips_and_no_other() {
        let mut strips = Strips::new(3, 5, 2);
        // Two rows of two pixels at column 1, rows 1 and 2.
        let pixels = [1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 4, 0, 0, 0];
        assert_eq!(strips.apply(1, 1, 2, 2, &pixels), [0, 1]);
        assert_eq!(reds(&strips, 0), [0, 0, 0, 0, 1, 2]);
        assert_eq!(reds(&strips, 1), [0, 3, 4, 0, 0, 0]);
        assert_eq!(reds(&strips, 2), [0, 0, 0]);
    }

    #[test]
    fn a_rectangle_reaches_the_last_shorter_strip() {
        let mut strips = Strips::new(2, 5, 2);
        let pixels = [7, 0, 0, 0, 8, 0, 0, 0];
        assert_eq!(strips.apply(0, 4, 2, 1, &pixels), [2]);
        assert_eq!(reds(&strips, 2), [7, 8]);
    }

    #[test]
    fn an_empty_rectangle_changes_nothing() {
        let mut strips = Strips::new(2, 5, 2);
        assert_eq!(strips.apply(0, 0, 0, 0, &[]), Vec::<usize>::new());
    }
}
