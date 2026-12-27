//! What `typst-render` would have to allocate to draw a page, looked at before
//! it draws.
//!
//! The note chooses the sizes of images, gradients and tiles. A failed
//! allocation ends the process in every build, which no `catch_unwind` can
//! stop, so a page that asks for too much is not drawn at all. The sizes here
//! follow `typst-render` 0.15.1 (`image.rs`, `paint.rs`, `render_group`).
//! The same walk counts what `typst-render` leaves in the memoized caches, so
//! they can be freed.

use std::collections::HashMap;

use typst_layout::Page;
use typst_library::layout::{Abs, Axes, Frame, FrameItem, FrameKind, Point, Ratio, Size};
use typst_library::text::TextItem;
use typst_library::text::color::glyph_frame;
use typst_library::visualize::{
    Geometry, Gradient, Image, ImageKind, Paint, RelativeTo, Shape, Tiling,
};
use typst_utils::hash128;

/// The most bytes the buffers a page needs beside its picture may take.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Any one buffer, and the tiles and clip masks held at the same time.
    pub one: u64,
    /// All the buffers that stay cached after the page is drawn.
    pub all: u64,
}

pub const LIMITS: Limits = Limits {
    one: 512 << 20,
    all: 1 << 30,
};

/// The most tiles that may be drawn one inside another.
const MAX_TILINGS: u32 = 4;

/// What drawing a page leaves in the caches.
pub struct Buffers {
    /// Textures and gradients, each by its cache key and its bytes.
    pub cached: HashMap<u128, u64>,
    /// Roughly the bytes of the glyph bitmaps.
    pub glyphs: u64,
}

/// Why a page is not handed to `typst-render` at a density.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    /// It needs more than the limits allow.
    TooLarge,
    /// A tile of it has no pixel to draw into, on which the renderer fails.
    Nothing,
}

/// Whether drawing this page at this density stays within the limits.
#[cfg(test)]
pub fn fits(page: &Page, density: f64, limits: Limits) -> bool {
    buffers(page, density, limits).is_ok()
}

/// What drawing this page at this density caches.
pub fn buffers(page: &Page, density: f64, limits: Limits) -> Result<Buffers, Refused> {
    let ppp = density as f32;
    let size = page.frame.size();
    let canvas = u64::from(pixels(size.x.to_pt() as f32, ppp))
        .saturating_mul(u64::from(pixels(size.y.to_pt() as f32, ppp)));
    let mut walk = Walk {
        ppp,
        limits,
        cached: 0,
        nothing: false,
        buffers: Buffers {
            cached: HashMap::new(),
            glyphs: 0,
        },
    };
    let place = Place {
        linear: Linear([ppp, 0.0, 0.0, ppp]),
        size,
        canvas,
        clips: 0,
        held: 0,
        tiles: 0,
    };
    let fits = page
        .fill_or_white()
        .is_none_or(|fill| walk.paint(&fill, false, size, None, place))
        && walk.frame(&page.frame, place);
    match fits {
        true => Ok(walk.buffers),
        false if walk.nothing => Err(Refused::Nothing),
        false => Err(Refused::TooLarge),
    }
}

/// A side in pixels, as `typst-render` rounds it.
fn pixels(points: f32, ppp: f32) -> u32 {
    (points * ppp).round().max(0.0) as u32
}

/// The offset and mirroring of a gradient, as `typst-render` passes them.
type GradientMap = Option<(Point, Axes<Ratio>)>;

/// The linear part of a transform as `sx, ky, kx, sy`.
#[derive(Clone, Copy)]
struct Linear([f32; 4]);

impl Linear {
    fn then(self, [sx, ky, kx, sy]: [f32; 4]) -> Self {
        let [a, b, c, d] = self.0;
        Self([
            a * sx + c * ky,
            b * sx + d * ky,
            a * kx + c * sy,
            b * kx + d * sy,
        ])
    }
}

/// Where the walk is.
#[derive(Clone, Copy)]
struct Place {
    linear: Linear,
    /// The size of the nearest hard frame.
    size: Size,
    /// Pixels of the pixmap drawn into.
    canvas: u64,
    /// Clips around, each of which holds a mask as large as the pixmap.
    clips: u64,
    /// Bytes of the tiles around, this pixmap's among them, and of their
    /// masks. All of it stays while this one is drawn.
    held: u64,
    /// Tiles around.
    tiles: u32,
}

impl Place {
    fn masks(&self) -> u64 {
        self.canvas.saturating_mul(self.clips)
    }
}

struct Walk {
    ppp: f32,
    limits: Limits,
    cached: u64,
    /// Whether a tile with no pixel stopped the walk.
    nothing: bool,
    buffers: Buffers,
}

impl Walk {
    fn frame(&mut self, frame: &Frame, place: Place) -> bool {
        frame.items().all(|(_, item)| match item {
            FrameItem::Group(group) => {
                let t = group.transform;
                let mut inner = place;
                inner.linear = place.linear.then([
                    t.sx.get() as f32,
                    t.ky.get() as f32,
                    t.kx.get() as f32,
                    t.sy.get() as f32,
                ]);
                if group.frame.kind() == FrameKind::Hard {
                    inner.size = group.frame.size();
                }
                if group.clip.is_some() {
                    inner.clips += 1;
                    if inner.held.saturating_add(inner.masks()) > self.limits.one {
                        return false;
                    }
                }
                self.frame(&group.frame, inner)
            }
            FrameItem::Text(text) => self.text(text, place),
            FrameItem::Shape(shape, _) => {
                let fill = shape.fill.as_ref().is_none_or(|fill| {
                    let item = shape.bbox(false).size();
                    let map = self.gradient_map(shape, item);
                    self.paint(fill, false, item, map, place)
                });
                fill && shape.stroke.as_ref().is_none_or(|stroke| {
                    let gradient = matches!(stroke.paint, Paint::Gradient(_));
                    let item = shape.bbox(gradient).size();
                    let map = self.gradient_map(shape, item);
                    self.paint(&stroke.paint, false, item, map, place)
                })
            }
            FrameItem::Image(image, size, _) => self.image(image, *size, place.linear),
            FrameItem::Link(..) | FrameItem::Tag(_) => true,
        })
    }

    fn text(&mut self, text: &TextItem, place: Place) -> bool {
        let painted = self.paint(&text.fill, true, Size::zero(), None, place)
            && text.stroke.as_ref().is_none_or(|stroke| {
                // An outlined glyph keeps the tile of its fill while the one
                // of its stroke is drawn.
                let mut beside = place;
                if let Paint::Tiling(tiling) = &text.fill {
                    beside.held = beside.held.saturating_add(self.tile(tiling).2 * 4);
                }
                self.paint(&stroke.paint, true, Size::zero(), None, beside)
            });
        // `typst-render` keeps a bitmap for each glyph it draws small enough.
        let ppem = (text.size.to_pt() as f32 * place.linear.0[3]).abs();
        if ppem <= 100.0 {
            let side = ppem.ceil() as u64;
            let bitmaps = (side * side + 128).saturating_mul(text.glyphs.len() as u64);
            self.buffers.glyphs = self.buffers.glyphs.saturating_add(bitmaps);
        }
        // Colour glyphs are drawn as images of the text's size.
        let scale = (text.size.to_pt() / text.font.units_per_em()) as f32;
        let mut inner = place;
        inner.linear = place.linear.then([scale, 0.0, 0.0, scale]);
        // Only a font with pictures for glyphs can have one to look at. For its
        // other glyphs `glyph_frame` answers a small box, which passes.
        let tables = text.font.ttf().tables();
        let pictured = tables.colr.is_some()
            || tables.svg.is_some()
            || tables.sbix.is_some()
            || tables.cbdt.is_some()
            || tables.ebdt.is_some()
            || tables.bdat.is_some();
        painted
            && (!pictured
                || text.glyphs.iter().all(|glyph| {
                    glyph_frame(&text.font, glyph.id)
                        .is_none_or(|drawn| self.frame(&drawn.into(), inner))
                }))
    }

    fn paint(
        &mut self,
        paint: &Paint,
        on_text: bool,
        item: Size,
        map: GradientMap,
        place: Place,
    ) -> bool {
        match paint {
            Paint::Solid(_) => true,
            Paint::Gradient(gradient) => self.gradient(gradient, on_text, item, map, place.size),
            Paint::Tiling(tiling) => self.tiling(tiling, place),
        }
    }

    /// How `typst-render` mirrors the gradient of a rectangle of negative
    /// size. It is part of the key the gradient's buffer is cached under.
    fn gradient_map(&self, shape: &Shape, item: Size) -> GradientMap {
        let Geometry::Rect(rect) = shape.geometry else {
            return None;
        };
        let offset = |side: Abs, length: Abs| {
            if side.signum() < 0.0 {
                -length
            } else {
                Abs::zero()
            }
        };
        Some((
            Point::new(offset(rect.x, item.x), offset(rect.y, item.y)) * f64::from(self.ppp),
            Axes::new(Ratio::new(rect.x.signum()), Ratio::new(rect.y.signum())),
        ))
    }

    fn gradient(
        &mut self,
        gradient: &Gradient,
        on_text: bool,
        item: Size,
        map: GradientMap,
        parent: Size,
    ) -> bool {
        let (size, map) = match gradient.unwrap_relative(on_text) {
            RelativeTo::Self_ => (item, map),
            RelativeTo::Parent => (parent, None),
        };
        let side = |length: f64| {
            let length = (length as f32).abs() * self.ppp;
            (length.ceil() as u32).max(self.ppp.ceil() as u32)
        };
        let (width, height) = (side(size.x.to_pt()), side(size.y.to_pt()));
        self.keep(hash128(&(gradient, width, height, map)), width, height, 0)
    }

    /// The width, height and pixel count of the pixmap of one tile.
    fn tile(&self, tiling: &Tiling) -> (u32, u32, u64) {
        let cell = tiling.size() + tiling.spacing();
        let width = pixels(cell.x.to_pt() as f32, self.ppp);
        let height = pixels(cell.y.to_pt() as f32, self.ppp);
        // Bounded, so that four bytes a pixel still fit.
        let count = u64::from(width).saturating_mul(u64::from(height));
        (width, height, count.min(u64::MAX / 4))
    }

    fn tiling(&mut self, tiling: &Tiling, around: Place) -> bool {
        let (_, _, count) = self.tile(tiling);
        let held = around
            .held
            .saturating_add(around.masks())
            .saturating_add(count * 4);
        if count == 0 {
            self.nothing = true;
            return false;
        }
        if held > self.limits.one || around.tiles == MAX_TILINGS {
            return false;
        }
        let place = Place {
            linear: Linear([self.ppp, 0.0, 0.0, self.ppp]),
            size: tiling.size(),
            canvas: count,
            clips: 0,
            held,
            tiles: around.tiles + 1,
        };
        self.frame(tiling.frame(), place)
    }

    fn image(&mut self, image: &Image, size: Size, linear: Linear) -> bool {
        let [sx, _, kx, _] = linear.0;
        let (view_width, view_height) = (size.x.to_pt() as f32, size.y.to_pt() as f32);
        let aspect = image.width() as f32 / image.height() as f32;
        let width = (sx.hypot(kx) * view_width.max(aspect * view_height)).ceil() as u32;
        let height = (width as f32 / aspect).ceil() as u32;
        // A resized raster image passes through four floats a pixel, as wide
        // as the source and as tall as the result.
        let passing = match image.kind() {
            ImageKind::Raster(raster) if (width, height) != (raster.width(), raster.height()) => {
                u64::from(raster.width())
                    .saturating_mul(u64::from(height))
                    .saturating_mul(16)
            }
            _ => 0,
        };
        self.keep(hash128(&(image, width, height)), width, height, passing)
    }

    /// Count a buffer of `width` by `height` pixels that stays cached, made
    /// by way of a buffer of `passing` bytes.
    fn keep(&mut self, key: u128, width: u32, height: u32, passing: u64) -> bool {
        let bytes = u64::from(width)
            .saturating_mul(u64::from(height))
            .saturating_mul(4);
        if bytes.max(passing) > self.limits.one {
            return false;
        }
        if self.buffers.cached.insert(key, bytes).is_none() {
            self.cached = self.cached.saturating_add(bytes);
        }
        self.cached <= self.limits.all
    }
}
