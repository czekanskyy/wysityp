//! Bitmap pictures of the shown pages (spec 0027, criterion 52).
//!
//! The engine keeps the last pixels it sent for the pages near the window.
//! The page says which picture it holds for each page, and gets the rectangle
//! that differs from exactly that picture, or the whole page.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::panic::{AssertUnwindSafe, catch_unwind};

use serde::{Deserialize, Serialize};
use specta::Type;
use specta::datatype::DataType;
use tauri::ipc::{InvokeResponseBody, IpcResponse};
use typst_layout::{Page, PagedDocument};
use typst_library::layout::Abs;
use typst_render::{RenderOptions, render};
use typst_utils::Scalar;

use crate::page_guard::{Buffers, LIMITS, Refused, buffers};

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
/// The densities tried, as parts of the wanted one, on a page the renderer
/// fails on. Its `unwrap`s depend on how lengths round to pixels.
const TRIES: [f64; 4] = [1.0, 1.015, 0.985, 1.03];
/// The longest side of a page, in points, that is drawn. Far past it, sides
/// stop being finite in the `f32` that `typst-render` counts in.
const MAX_PAGE_POINTS: f64 = 1e6;
/// The most bytes of pictures kept between answers.
const MAX_KEPT_BYTES: usize = 1 << 28;
/// The most bytes of textures, gradients and glyph bitmaps that drawing adds
/// to the memoized caches before the old entries are freed.
const MAX_CACHED_BYTES: u64 = 1 << 28;
/// The evictions an unused entry outlives. The caches are aged once for each
/// whole budget of new bytes, the rest is dropped from the count, so what stays
/// can reach nearly twice four budgets. The compiler's caches are aged by the
/// same call. At 1 or less the next compile of the heavy fixture took 700 ms in
/// place of 40. At 3 one or two evictions cost nothing, but four with no compile
/// between them still throw the compiler's entries out.
const SPARED_AGE: usize = 3;

/// One picture the page holds on screen.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct HeldPicture {
    pub page: u32,
    pub hash: String,
    /// Pixels per point, as the patch that drew it said.
    pub density: f64,
}

/// Why a page was not drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum UndrawnReason {
    /// It asks for too much memory or is too large.
    TooLarge,
    /// The renderer failed on it.
    Renderer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct Undrawn {
    pub page: u32,
    pub reason: UndrawnReason,
}

fn undrawn(page: usize, reason: UndrawnReason) -> Undrawn {
    Undrawn {
        page: page as u32,
        reason,
    }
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
    pub undrawn: Vec<Undrawn>,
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

/// The density a page is drawn at and the pixels of its picture, or none for
/// a page whose size cannot be drawn.
fn measure(page: &Page, wanted: f64) -> Option<(f64, u64)> {
    let size = page.frame.size();
    let (width, height) = (size.x.to_pt(), size.y.to_pt());
    let sane = |side: f64| side > 0.0 && side <= MAX_PAGE_POINTS;
    if !sane(width) || !sane(height) {
        return None;
    }
    let density = drawn_density(wanted, width, height);
    Some((density, pixel_count(page, density)))
}

/// The pixels of the picture of a page at this density.
fn pixel_count(page: &Page, density: f64) -> u64 {
    let size = page.frame.size();
    // Each side is rounded as `render` rounds it, in `f32`.
    let side = |length: Abs| (density as f32 * length.to_pt() as f32).round().max(1.0) as u64;
    side(size.x) * side(size.y)
}

/// What drawing the page caches, or why it is not drawn.
fn inspect(page: &Page, density: f64) -> Result<Buffers, Refused> {
    catch_unwind(AssertUnwindSafe(|| buffers(page, density, LIMITS)))
        .unwrap_or(Err(Refused::TooLarge))
}

/// The picture of a page as opaque RGBA. A page with no fill is put on white,
/// as a PDF viewer shows it.
///
/// There is none when `typst-render` panics on the page. It has `unwrap`s that
/// note content reaches, a tile under one pixel or a transform that flattens
/// among them.
fn picture(page: &Page, density: f64) -> Option<(u32, u32, Vec<u8>)> {
    // `render` only reads the page, and its memoized caches take a result
    // only once it is whole.
    catch_unwind(AssertUnwindSafe(|| opaque(page, density))).ok()
}

fn opaque(page: &Page, density: f64) -> (u32, u32, Vec<u8>) {
    let options = RenderOptions {
        pixel_per_pt: Scalar::new(density),
        ..RenderOptions::default()
    };
    let pixmap = render(page, &options);
    let (width, height) = (pixmap.width(), pixmap.height());
    let mut rgba = pixmap.take();
    for pixel in rgba.as_chunks_mut::<4>().0 {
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

/// A picture with what drawing it cached, or why there is none.
type Attempt = Result<Picture, UndrawnReason>;

/// A picture as one try drew it.
struct Picture {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
    buffers: Buffers,
    /// Which of [`TRIES`] drew it.
    part: usize,
}

/// The last pixels sent for one page.
struct Kept {
    hash: String,
    density: f64,
    width: u32,
    rgba: Vec<u8>,
    /// Which of [`TRIES`] drew it.
    part: usize,
}

/// What one drawing of pages brings.
#[derive(Default)]
pub struct Drawn {
    pub patches: Vec<PagePatch>,
    /// The rectangles of `patches`, one after another.
    pub pixels: Vec<u8>,
    /// Pages that could not be drawn.
    pub undrawn: Vec<Undrawn>,
}

/// The last pictures of the pages near the window, by page index.
pub struct Pictures {
    kept: HashMap<usize, Kept>,
    budget: usize,
    /// The textures and gradients in the caches, by their keys.
    cached: HashSet<u128>,
    /// Their bytes, and roughly those of the glyph bitmaps.
    cached_bytes: u64,
    cache_budget: u64,
    freed: usize,
    /// The most pixels one answer draws.
    answer_budget: u64,
    /// The densities a test makes the renderer fail at.
    #[cfg(test)]
    pub refused: fn(f64) -> bool,
    /// The density of each try, with how often the caches were freed before.
    #[cfg(test)]
    pub tried: Vec<(f64, usize)>,
}

impl Default for Pictures {
    fn default() -> Self {
        Self {
            kept: HashMap::new(),
            budget: MAX_KEPT_BYTES,
            cached: HashSet::new(),
            cached_bytes: 0,
            cache_budget: MAX_CACHED_BYTES,
            freed: 0,
            answer_budget: MAX_ANSWER_PIXELS,
            #[cfg(test)]
            refused: |_| false,
            #[cfg(test)]
            tried: Vec::new(),
        }
    }
}

impl Pictures {
    /// A store that keeps at most this many bytes of pictures.
    #[cfg(test)]
    pub fn with_budget(bytes: usize) -> Self {
        Self {
            budget: bytes,
            ..Self::default()
        }
    }

    /// A store that frees the draw caches past this many bytes of buffers.
    #[cfg(test)]
    pub fn with_cache_budget(bytes: u64) -> Self {
        Self {
            cache_budget: bytes,
            ..Self::default()
        }
    }

    /// A store that draws at most this many pixels in one answer.
    #[cfg(test)]
    pub fn with_answer_budget(pixels: u64) -> Self {
        Self {
            answer_budget: pixels,
            ..Self::default()
        }
    }

    /// How often the draw caches were freed.
    #[cfg(test)]
    pub fn freed(&self) -> usize {
        self.freed
    }

    /// The pages a picture is kept for, in order.
    #[cfg(test)]
    pub fn kept_pages(&self) -> Vec<usize> {
        let mut pages: Vec<usize> = self.kept.keys().copied().collect();
        pages.sort_unstable();
        pages
    }

    /// Count what drawing a page left in the memoized caches, and free the old
    /// entries once that passes the budget. `typst-render`'s caches cannot be
    /// freed apart from those of the compiler.
    /// Glyphs are counted for pages drawn whole: what typing redraws is
    /// freed by the eviction after each compile.
    fn count(&mut self, buffers: Buffers, whole: bool) {
        for (key, bytes) in buffers.cached {
            if self.cached.insert(key) {
                self.cached_bytes = self.cached_bytes.saturating_add(bytes);
            }
        }
        if whole {
            self.cached_bytes = self.cached_bytes.saturating_add(buffers.glyphs);
        }
        if self.cached_bytes > self.cache_budget {
            // A page of several budgets ages them as far as several pages.
            let budgets = self.cached_bytes / self.cache_budget.max(1);
            for _ in 0..budgets.min(SPARED_AGE as u64 + 1) {
                comemo::evict(SPARED_AGE);
            }
            self.cached.clear();
            self.cached_bytes = 0;
            self.freed += 1;
        }
    }

    /// The picture of a page at `density`, or at one close to it, each tried
    /// within the pixel bounds and past the guard. The try `first` goes
    /// before the others, and a density already tried is left out.
    /// What a failed try cached is counted before the next one, so that the
    /// tries never hold several times the limit, and the pixels of each are
    /// added to `answer`.
    fn attempt(&mut self, page: &Page, density: f64, first: usize, answer: &mut u64) -> Attempt {
        let size = page.frame.size();
        let bound = drawn_density(f64::MAX, size.x.to_pt(), size.y.to_pt());
        let mut rendered = false;
        let mut before = Vec::new();
        let others = (0..TRIES.len()).filter(|&part| part != first);
        for part in std::iter::once(first).chain(others) {
            let density = (density * TRIES[part]).min(bound);
            if before.contains(&density) {
                continue;
            }
            before.push(density);
            let buffers = match inspect(page, density) {
                Ok(buffers) => buffers,
                Err(refused) => {
                    rendered |= refused == Refused::Nothing;
                    continue;
                }
            };
            #[cfg(test)]
            self.tried.push((density, self.freed));
            *answer += pixel_count(page, density);
            let drawn = picture(page, density);
            #[cfg(test)]
            let drawn = drawn.filter(|_| !(self.refused)(density));
            match drawn {
                Some((width, height, rgba)) => {
                    return Ok(Picture {
                        width,
                        height,
                        rgba,
                        buffers,
                        part,
                    });
                }
                None => {
                    rendered = true;
                    self.count(buffers, true);
                }
            }
        }
        Err(if rendered {
            UndrawnReason::Renderer
        } else {
            UndrawnReason::TooLarge
        })
    }

    /// What brings the page's pictures of `pages` up to date: nothing for a
    /// page it already holds, the changed rectangle when it holds the picture
    /// kept here, and the whole page otherwise. A page that cannot be drawn is
    /// named, and its kept picture stays. `pages` come from [`view`] or
    /// [`chosen`].
    pub fn draw(
        &mut self,
        document: &PagedDocument,
        pages: &[usize],
        density: f64,
        held: &[HeldPicture],
    ) -> Drawn {
        let wanted = wanted_density(density);
        let held: HashMap<u32, (&str, f64)> = held
            .iter()
            .map(|h| (h.page, (h.hash.as_str(), wanted_density(h.density))))
            .collect();
        let (mut out, mut drawn) = (Drawn::default(), 0);
        for &index in pages {
            let Some(page) = document.pages().get(index) else {
                continue;
            };
            let hash = page_hash(page);
            let on_screen = held.get(&(index as u32)).copied();
            if on_screen == Some((hash.as_str(), wanted)) {
                continue;
            }
            let Some((used, count)) = measure(page, wanted) else {
                out.undrawn.push(undrawn(index, UndrawnReason::TooLarge));
                continue;
            };
            if drawn + count > self.answer_budget {
                break;
            }
            // Typing on a page a later try drew starts from that try, and so
            // does its picture asked again, which then is the same picture.
            let first = self.kept.get(&index).filter(|kept| {
                kept.density == wanted
                    && (kept.hash == hash || on_screen == Some((kept.hash.as_str(), kept.density)))
            });
            let first = first.map_or(0, |kept| kept.part);
            let picture = match self.attempt(page, used, first, &mut drawn) {
                Ok(picture) => picture,
                Err(reason) => {
                    out.undrawn.push(undrawn(index, reason));
                    continue;
                }
            };
            let Picture {
                width,
                height,
                rgba,
                buffers,
                part,
            } = picture;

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
            let whole = base.is_none();
            for line in y..y + h {
                let at = (line as usize * width as usize + x as usize) * 4;
                out.pixels.extend_from_slice(&rgba[at..at + w as usize * 4]);
            }
            out.patches.push(PagePatch {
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
            self.count(buffers, whole);
            self.kept.insert(
                index,
                Kept {
                    hash,
                    density: wanted,
                    width,
                    rgba,
                    part,
                },
            );
        }
        out
    }

    /// Forget the pictures of pages far from every one of `pages`, and then
    /// the farthest ones until the rest fit the byte budget.
    pub fn keep_near(&mut self, pages: &[usize]) {
        if pages.is_empty() {
            return;
        }
        let distance = |page: usize| pages.iter().map(|&asked| page.abs_diff(asked)).min();
        let mut near: Vec<(usize, usize)> = self
            .kept
            .keys()
            .filter_map(|&page| Some((distance(page)?, page)))
            .filter(|&(away, _)| away <= NEAR as usize)
            .collect();
        near.sort_unstable();
        let mut bytes = 0;
        let keep: Vec<usize> = near
            .into_iter()
            .map(|(_, page)| page)
            .take_while(|page| {
                bytes += self.kept[page].rgba.len();
                bytes <= self.budget
            })
            .collect();
        self.kept.retain(|page, _| keep.contains(page));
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
