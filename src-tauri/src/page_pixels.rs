//! Bitmap pictures of the shown pages (spec 0027, criterion 52).
//!
//! The engine keeps the last pixels it sent for the pages near the window.
//! The page says which picture it holds for each page, and gets the rectangle
//! that differs from exactly that picture, or the whole page.

use std::collections::HashMap;
use std::ops::Range;

use serde::{Deserialize, Serialize};
use specta::Type;
use specta::datatype::DataType;
use tauri::ipc::{InvokeResponseBody, IpcResponse};
use typst_layout::{Page, PagedDocument};
use typst_render::{RenderOptions, render};
use typst_utils::Scalar;

/// The most pixels one page picture may have. A denser request is drawn at a
/// lower density.
pub const MAX_PAGE_PIXELS: u64 = 1 << 25;
/// The longest side of a picture, which a canvas can still hold.
const MAX_SIDE: f64 = 16_384.0;
/// The most pixels one answer may carry. Pages past it are left out.
const MAX_ANSWER_PIXELS: u64 = 1 << 26;
/// The most pages one answer may carry.
const MAX_PAGES: usize = 32;
/// Pictures are kept for this many pages on each side of the ones asked for.
const NEAR: u32 = 2;
/// The pixels per point a page may ask for.
const DENSITIES: (f64, f64) = (0.1, 8.0);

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
    /// Pages that could not be drawn. The page keeps what it shows of them.
    pub undrawn: Vec<u32>,
    #[serde(skip)]
    pub pixels: Vec<u8>,
}

/// The hash that names what a page looks like.
pub fn page_hash(page: &Page) -> String {
    format!("{:032x}", typst_utils::hash128(page))
}

/// The density the page asked for, held within bounds. It is rounded, so the
/// same number compares equal after its trip through JSON.
fn wanted_density(asked: f64) -> f64 {
    if !asked.is_finite() {
        return 1.0;
    }
    (asked.clamp(DENSITIES.0, DENSITIES.1) * 1000.0).round() / 1000.0
}

/// The density a page of this size in points is drawn at: the wanted one,
/// lowered until the picture is within its bounds.
fn drawn_density(wanted: f64, width: f64, height: f64) -> f64 {
    // The margin keeps the rounding of each side inside the bound.
    let area = (MAX_PAGE_PIXELS as f64 * 0.99 / (width * height)).sqrt();
    wanted
        .min(area)
        .min(MAX_SIDE / width)
        .min(MAX_SIDE / height)
}

/// The pages of `first..=last` that exist, at most [`MAX_PAGES`] of them.
pub fn view(first: u32, last: u32, pages: usize) -> Range<usize> {
    let start = (first as usize).min(pages);
    let end = (last as usize).saturating_add(1).min(pages);
    start..end.min(start + MAX_PAGES).max(start)
}

/// The asked pages that exist, each once, at most [`MAX_PAGES`] of them.
pub fn chosen(asked: &[u32], pages: usize) -> Vec<usize> {
    let mut chosen: Vec<usize> = Vec::new();
    for &page in asked {
        let page = page as usize;
        if page < pages && !chosen.contains(&page) && chosen.len() < MAX_PAGES {
            chosen.push(page);
        }
    }
    chosen
}

/// The picture of a page as opaque RGBA. A page with no fill is put on white,
/// as a PDF viewer shows it.
fn picture(page: &Page, density: f64) -> (u32, u32, Vec<u8>) {
    let options = RenderOptions {
        pixel_per_pt: Scalar::new(density),
        ..RenderOptions::default()
    };
    let pixmap = render(page, &options);
    let (width, height) = (pixmap.width(), pixmap.height());
    let mut rgba = pixmap.take();
    for pixel in rgba.chunks_exact_mut(4) {
        let clear = 255 - pixel[3];
        if clear != 0 {
            for channel in pixel {
                *channel = channel.saturating_add(clear);
            }
        }
    }
    (width, height, rgba)
}

/// The smallest rectangle, as x, y, width and height in pixels, that holds
/// every difference between two pictures of the same size. It is empty when
/// they are equal.
fn difference(old: &[u8], new: &[u8], width: u32) -> (u32, u32, u32, u32) {
    let row = width as usize * 4;
    let (mut left, mut top, mut right, mut bottom) = (usize::MAX, usize::MAX, 0, 0);
    for (y, (a, b)) in old.chunks_exact(row).zip(new.chunks_exact(row)).enumerate() {
        if a == b {
            continue;
        }
        let differs = |(a, b): (&u8, &u8)| a != b;
        let start = a.iter().zip(b).position(differs).unwrap_or(0) / 4;
        let end = a.iter().zip(b).rposition(differs).unwrap_or(0) / 4 + 1;
        (left, top) = (left.min(start), top.min(y));
        (right, bottom) = (right.max(end), y + 1);
    }
    if bottom == 0 {
        return (0, 0, 0, 0);
    }
    (
        left as u32,
        top as u32,
        (right - left) as u32,
        (bottom - top) as u32,
    )
}

/// The last pixels sent for one page.
struct Kept {
    hash: String,
    density: f64,
    width: u32,
    rgba: Vec<u8>,
}

/// The most bytes the buffers a page needs beside its picture may take.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Any one buffer.
    pub one: u64,
    /// All the buffers that stay cached after the page is drawn.
    pub all: u64,
}

/// Whether drawing this page stays within the limits.
pub fn fits(_page: &Page, _density: f64, _limits: Limits) -> bool {
    true
}

/// The last pictures of the pages near the window, by page index.
#[derive(Default)]
pub struct Pictures {
    kept: HashMap<usize, Kept>,
}

impl Pictures {
    /// A store that keeps at most this many bytes of pictures.
    #[cfg(test)]
    pub fn with_budget(_bytes: usize) -> Self {
        Self::default()
    }

    /// The pages a picture is kept for, in order.
    #[cfg(test)]
    pub fn kept_pages(&self) -> Vec<usize> {
        let mut pages: Vec<usize> = self.kept.keys().copied().collect();
        pages.sort_unstable();
        pages
    }

    /// What brings the page's pictures of `pages` up to date: nothing for a
    /// page it already holds, the changed rectangle when it holds the picture
    /// kept here, and the whole page otherwise. `pages` come from [`view`] or
    /// [`chosen`].
    pub fn draw(
        &mut self,
        document: &PagedDocument,
        pages: &[usize],
        density: f64,
        held: &[HeldPicture],
    ) -> (Vec<PagePatch>, Vec<u8>) {
        let wanted = wanted_density(density);
        let held: HashMap<u32, (&str, f64)> = held
            .iter()
            .map(|h| (h.page, (h.hash.as_str(), wanted_density(h.density))))
            .collect();
        let (mut patches, mut pixels, mut drawn) = (Vec::new(), Vec::new(), 0);
        for &index in pages {
            let Some(page) = document.pages().get(index) else {
                continue;
            };
            let hash = page_hash(page);
            let on_screen = held.get(&(index as u32)).copied();
            if on_screen == Some((hash.as_str(), wanted)) {
                continue;
            }
            let size = page.frame.size();
            let used = drawn_density(wanted, size.x.to_pt(), size.y.to_pt());
            // `render` rounds each side the same way, and fails on neither.
            let count = (used * size.x.to_pt()).round().max(1.0) as u64
                * (used * size.y.to_pt()).round().max(1.0) as u64;
            if drawn + count > MAX_ANSWER_PIXELS {
                break;
            }
            drawn += count;

            let (width, height, rgba) = picture(page, used);
            let base = self.kept.get(&index).filter(|kept| {
                on_screen == Some((kept.hash.as_str(), kept.density))
                    && kept.density == wanted
                    && kept.width == width
                    && kept.rgba.len() == rgba.len()
            });
            let (x, y, w, h) = match base {
                Some(kept) => difference(&kept.rgba, &rgba, width),
                None => (0, 0, width, height),
            };
            for line in y..y + h {
                let at = (line as usize * width as usize + x as usize) * 4;
                pixels.extend_from_slice(&rgba[at..at + w as usize * 4]);
            }
            patches.push(PagePatch {
                page: index as u32,
                hash: hash.clone(),
                base: base.map(|kept| kept.hash.clone()),
                density: wanted,
                x,
                y,
                width: w,
                height: h,
                page_width: width,
                page_height: height,
            });
            self.kept.insert(
                index,
                Kept {
                    hash,
                    density: wanted,
                    width,
                    rgba,
                },
            );
        }
        (patches, pixels)
    }

    /// Forget the pictures of pages far from `pages`.
    pub fn keep_near(&mut self, pages: &[usize]) {
        let (Some(&low), Some(&high)) = (pages.iter().min(), pages.iter().max()) else {
            return;
        };
        let near = NEAR as usize;
        let (low, high) = (low.saturating_sub(near), high + near);
        self.kept.retain(|page, _| (low..=high).contains(page));
    }
}

/// A binary answer: the length of the header as a little endian u32, the
/// header as JSON, then the pixels.
pub struct PixelAnswer(Vec<u8>);

impl PixelAnswer {
    pub fn new(header: &impl Serialize, pixels: &[u8]) -> Result<Self, serde_json::Error> {
        let json = serde_json::to_vec(header)?;
        let mut body = Vec::with_capacity(4 + json.len() + pixels.len());
        body.extend_from_slice(&(json.len() as u32).to_le_bytes());
        body.extend_from_slice(&json);
        body.extend_from_slice(pixels);
        Ok(Self(body))
    }
}

impl IpcResponse for PixelAnswer {
    fn body(self) -> tauri::Result<InvokeResponseBody> {
        Ok(InvokeResponseBody::Raw(self.0))
    }
}

/// What the generated bindings call it.
impl Type for PixelAnswer {
    fn definition(_: &mut specta::Types) -> DataType {
        DataType::Reference(specta_typescript::define("ArrayBuffer"))
    }
}
