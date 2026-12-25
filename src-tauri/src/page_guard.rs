//! What `typst-render` would have to allocate to draw a page, looked at before
//! it draws.
//!
//! The note chooses the sizes of images, gradients and tiles. A failed
//! allocation ends the process in every build, which no `catch_unwind` can
//! stop, so a page that asks for too much is not drawn at all. The sizes here
//! follow `typst-render` 0.15.1 (`image.rs`, `paint.rs`, `render_group`).

use std::collections::HashSet;

use typst_layout::Page;
use typst_library::layout::{Frame, FrameItem, FrameKind, Size};
use typst_library::text::TextItem;
use typst_library::text::color::glyph_frame;
use typst_library::visualize::{Gradient, Image, ImageKind, Paint, RelativeTo, Tiling};
use typst_utils::hash128;

/// The most bytes the buffers a page needs beside its picture may take.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Any one buffer.
    pub one: u64,
    /// All the buffers that stay cached after the page is drawn.
    pub all: u64,
}

pub const LIMITS: Limits = Limits {
    one: 512 << 20,
    all: 1 << 30,
};

/// Whether drawing this page at this density stays within the limits.
pub fn fits(page: &Page, density: f64, limits: Limits) -> bool {
    let ppp = density as f32;
    let size = page.frame.size();
    let canvas = u64::from(pixels(size.x.to_pt() as f32, ppp))
        .saturating_mul(u64::from(pixels(size.y.to_pt() as f32, ppp)));
    let mut walk = Walk {
        ppp,
        limits,
        cached: 0,
        seen: HashSet::new(),
    };
    let place = Place {
        linear: Linear([ppp, 0.0, 0.0, ppp]),
        size,
        canvas,
        clips: 0,
    };
    page.fill_or_white()
        .is_none_or(|fill| walk.paint(&fill, false, size, size))
        && walk.frame(&page.frame, place)
}

/// A side in pixels, as `typst-render` rounds it.
fn pixels(points: f32, ppp: f32) -> u32 {
    (points * ppp).round().max(0.0) as u32
}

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
}

struct Walk {
    ppp: f32,
    limits: Limits,
    cached: u64,
    seen: HashSet<u128>,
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
                    if inner.canvas.saturating_mul(inner.clips) > self.limits.one {
                        return false;
                    }
                }
                self.frame(&group.frame, inner)
            }
            FrameItem::Text(text) => self.text(text, place),
            FrameItem::Shape(shape, _) => {
                let fill = shape.fill.as_ref().is_none_or(|fill| {
                    self.paint(fill, false, shape.bbox(false).size(), place.size)
                });
                fill && shape.stroke.as_ref().is_none_or(|stroke| {
                    let gradient = matches!(stroke.paint, Paint::Gradient(_));
                    self.paint(
                        &stroke.paint,
                        false,
                        shape.bbox(gradient).size(),
                        place.size,
                    )
                })
            }
            FrameItem::Image(image, size, _) => self.image(image, *size, place.linear),
            FrameItem::Link(..) | FrameItem::Tag(_) => true,
        })
    }

    fn text(&mut self, text: &TextItem, place: Place) -> bool {
        let painted = self.paint(&text.fill, true, Size::zero(), place.size)
            && text
                .stroke
                .as_ref()
                .is_none_or(|stroke| self.paint(&stroke.paint, true, Size::zero(), place.size));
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

    fn paint(&mut self, paint: &Paint, on_text: bool, item: Size, parent: Size) -> bool {
        match paint {
            Paint::Solid(_) => true,
            Paint::Gradient(gradient) => self.gradient(gradient, on_text, item, parent),
            Paint::Tiling(tiling) => self.tiling(tiling),
        }
    }

    fn gradient(&mut self, gradient: &Gradient, on_text: bool, item: Size, parent: Size) -> bool {
        let size = match gradient.unwrap_relative(on_text) {
            RelativeTo::Self_ => item,
            RelativeTo::Parent => parent,
        };
        let side = |length: f64| {
            let length = (length as f32).abs() * self.ppp;
            (length.ceil() as u32).max(self.ppp.ceil() as u32)
        };
        let (width, height) = (side(size.x.to_pt()), side(size.y.to_pt()));
        self.keep(hash128(&(gradient, width, height)), width, height, 0)
    }

    fn tiling(&mut self, tiling: &Tiling) -> bool {
        let cell = tiling.size() + tiling.spacing();
        let width = pixels(cell.x.to_pt() as f32, self.ppp);
        let height = pixels(cell.y.to_pt() as f32, self.ppp);
        let count = u64::from(width).saturating_mul(u64::from(height));
        if count == 0 || count.saturating_mul(4) > self.limits.one {
            return false;
        }
        let place = Place {
            linear: Linear([self.ppp, 0.0, 0.0, self.ppp]),
            size: tiling.size(),
            canvas: count,
            clips: 0,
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
        if self.seen.insert(key) {
            self.cached = self.cached.saturating_add(bytes);
        }
        self.cached <= self.limits.all
    }
}
