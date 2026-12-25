//! Bitmap pictures of the shown pages (spec 0027, criterion 52).
//!
//! The engine keeps the last pixels it sent for the pages near the window.
//! The page says which picture it holds for each page, and gets the rectangle
//! that differs from exactly that picture, or the whole page.

use serde::{Deserialize, Serialize};
use specta::Type;

/// The most pixels one page picture may have. A denser request is drawn at a
/// lower density.
pub const MAX_PAGE_PIXELS: u64 = 1 << 25;

/// One picture the page holds on screen.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct HeldPicture {
    pub page: u32,
    pub hash: String,
    /// Pixels per point, as the patch that drew it said.
    pub density: f64,
}

/// A rectangle of RGBA pixels of one page. Lengths are pixels.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PagePatch {
    pub page: u32,
    /// The hash of the page once the rectangle is in place.
    pub hash: String,
    /// The hash of the picture the rectangle goes over, or none when the
    /// rectangle is the whole page.
    pub base: Option<String>,
    /// The pixels per point the page asked for, as Rust read them.
    pub density: f64,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub page_width: u32,
    pub page_height: u32,
}

/// Pictures of shown pages. `pixels` holds the rectangles of `patches` one
/// after another and travels beside the JSON, never inside it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct PagePictures {
    pub revision: u32,
    pub patches: Vec<PagePatch>,
    #[serde(skip)]
    pub pixels: Vec<u8>,
}
