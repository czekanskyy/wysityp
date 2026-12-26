use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration as StdDuration, Instant};

use serde::{Deserialize, Serialize};
use specta::Type;
use typst::{LibraryExt, World};
use typst_kit::datetime::Time;
use typst_kit::files::{FileLoader, FileStore, FsRoot, SystemFiles};
use typst_kit::fonts::FontStore;
use typst_kit::packages::SystemPackages;
use typst_layout::PagedDocument;
use typst_library::diag::{FileResult, Severity, SourceDiagnostic};
use typst_library::foundations::{Bytes, Datetime, Duration};
use typst_library::layout::{Frame, FrameItem};
use typst_library::text::{Font, FontBook};
use typst_library::{Library, WorldExt};
use typst_syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst_utils::LazyHash;

use crate::error::{AppError, AppResult};
use crate::packages::PackageSource;
use crate::page_map::{PageHit, PagePlace, Shown};
use crate::settings::PdfDefaults;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RenderDiagnostic {
    pub severity: String,
    pub file: String,
    pub start: u32,
    pub end: u32,
    pub message: String,
    pub hints: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct RenderResult {
    pub revision: u32,
    pub pages: Vec<String>,
    pub diagnostics: Vec<RenderDiagnostic>,
}

/// What the page sends to typeset the open note. Offsets are UTF 8 bytes
/// in `source`, page numbers count from 0.
#[derive(Debug, Clone, Default)]
pub struct TypesetRequest {
    pub source: String,
    pub revision: u32,
    pub caret: Option<u32>,
    /// Hashes of the pages the page already has a picture of.
    pub have: Vec<String>,
    /// First and last page in view.
    pub first: u32,
    pub last: u32,
}

/// One page of the typeset note. Sizes are in points.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PageInfo {
    pub hash: String,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PageSvg {
    pub page: u32,
    pub svg: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct TypesetResult {
    pub revision: u32,
    pub pages: Vec<PageInfo>,
    /// Pictures of the pages in view that the page does not have yet.
    pub svgs: Vec<PageSvg>,
    /// Where the requested caret offset is on the page.
    pub caret: Option<PagePlace>,
    pub diagnostics: Vec<RenderDiagnostic>,
    pub timings: TypesetTimings,
}

/// Where the time of one typeset went in Rust, for the latency report.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct TypesetTimings {
    pub compile_ms: f64,
    /// Hashing the pages and writing the SVG of the changed ones.
    pub svg_ms: f64,
    /// The whole call, with waiting for a running compile.
    pub total_ms: f64,
}

fn millis(duration: StdDuration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

/// The bundled font families come first, so they win over a system
/// family with the same name. They are the families Typst itself
/// ships: Libertinus Serif and New Computer Modern for text,
/// New Computer Modern Math for math, and Deja Vu Sans Mono for code.
/// Each ships under an open licence that allows bundling it in an app.
/// System fonts found on the machine come after the bundled set.
pub fn build_fonts() -> FontStore {
    let mut store = FontStore::new();
    store.extend(typst_kit::fonts::embedded());
    store.extend(typst_kit::fonts::system());
    store
}

/// The virtual path of the in memory main file a PDF export compiles.
/// It is never written to disk.
const PDF_MAIN_PATH: &str = "/.wysityp-pdf-main.typ";

struct BufferLoader {
    main_id: FileId,
    buffer: String,
    pdf_main_id: FileId,
    /// The PDF main file while an export compiles, otherwise `None`.
    pdf_main: Option<String>,
    system: SystemFiles,
}

impl FileLoader for BufferLoader {
    fn load(&self, id: FileId) -> FileResult<Bytes> {
        if id == self.main_id {
            Ok(Bytes::from_string(self.buffer.clone()))
        } else if id == self.pdf_main_id
            && let Some(main) = &self.pdf_main
        {
            Ok(Bytes::from_string(main.clone()))
        } else {
            self.system.load(id)
        }
    }
}

/// The Typst paper name for a stored `pdf_paper` value.
fn typst_paper(paper: &str) -> &'static str {
    match paper {
        "A5" => "a5",
        "Letter" => "us-letter",
        _ => "a4",
    }
}

/// A Typst string literal holding `text`.
fn typst_string(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            ch if ch.is_control() => out.push_str(&format!("\\u{{{:x}}}", ch as u32)),
            ch => out.push(ch),
        }
    }
    out.push('"');
    out
}

/// The in memory main file of a PDF export. It sets the page defaults and
/// then includes the note, so the note's own `#set page` rules come later
/// and win. The note keeps its own file id, so its relative paths and its
/// diagnostics stay its own.
fn pdf_main_source(note_path: &str, defaults: &PdfDefaults) -> String {
    let numbering = if defaults.numbers { "\"1\"" } else { "none" };
    format!(
        "#set page(paper: \"{}\", margin: {}cm, numbering: {})\n#include {}\n",
        typst_paper(&defaults.paper),
        defaults.margin_cm,
        numbering,
        typst_string(&format!("/{note_path}")),
    )
}

struct NoteWorld {
    library: LazyHash<Library>,
    fonts: Arc<FontStore>,
    files: FileStore<BufferLoader>,
    main_id: FileId,
    time: Time,
    root: PathBuf,
    note_path: String,
    last_document: Option<Arc<PagedDocument>>,
    /// Source that `last_document` was compiled from.
    /// Export reuses that document when the editor still has this source,
    /// so the PDF keeps the date pinned for that compile.
    compiled_source: Option<String>,
    /// The PDF main file `last_document` was compiled from, or `None` when
    /// it came from a render. Export reuses only a document compiled with
    /// the same PDF defaults.
    compiled_main: Option<String>,
}

impl NoteWorld {
    fn new(
        fonts: Arc<FontStore>,
        packages: SystemPackages,
        root: &Path,
        note_path: &str,
        source: &str,
    ) -> AppResult<Self> {
        // An empty path is the editor buffer while a template is open.
        // It is not a file in the notes folder. Includes still resolve there.
        let virtual_name = if note_path.is_empty() {
            "/.wysityp-buffer.typ".to_string()
        } else {
            format!("/{note_path}")
        };
        let vpath = VirtualPath::new(virtual_name)
            .map_err(|err| AppError::Message(format!("bad note path: {err}")))?;
        let main_id = FileId::new(RootedPath::new(VirtualRoot::Project, vpath));
        let pdf_vpath = VirtualPath::new(PDF_MAIN_PATH)
            .map_err(|err| AppError::Message(format!("bad main path: {err}")))?;
        let pdf_main_id = FileId::new(RootedPath::new(VirtualRoot::Project, pdf_vpath));
        let system = SystemFiles::new(FsRoot::new(root.to_path_buf()), packages);
        Ok(Self {
            library: LazyHash::new(Library::builder().build()),
            fonts,
            files: FileStore::new(BufferLoader {
                main_id,
                buffer: source.to_string(),
                pdf_main_id,
                pdf_main: None,
                system,
            }),
            main_id,
            time: Time::system(),
            root: root.to_path_buf(),
            note_path: note_path.to_string(),
            last_document: None,
            compiled_source: None,
            compiled_main: None,
        })
    }

    /// Load a new buffer and pin a new date for the next compile.
    fn update(&mut self, source: &str) {
        self.load(source, None);
        self.time.reset();
    }

    /// Load a new buffer and keep the pinned date. `pdf_main` is the PDF
    /// main file for an export compile, or `None` for the note itself.
    fn load(&mut self, source: &str, pdf_main: Option<String>) {
        let loader = self.files.loader_mut();
        loader.buffer = source.to_string();
        loader.pdf_main = pdf_main;
        self.files.reset();
    }
}

impl World for NoteWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        self.fonts.book()
    }

    fn main(&self) -> FileId {
        let loader = self.files.loader();
        if loader.pdf_main.is_some() {
            loader.pdf_main_id
        } else {
            self.main_id
        }
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        self.files.source(id)
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.files.file(id)
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.font(index)
    }

    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        self.time.today(offset)
    }
}

fn map_diagnostic(world: &NoteWorld, diagnostic: &SourceDiagnostic) -> RenderDiagnostic {
    let range = world.range(diagnostic.span);
    RenderDiagnostic {
        severity: match diagnostic.severity {
            Severity::Error => "error".to_string(),
            Severity::Warning => "warning".to_string(),
        },
        file: diagnostic
            .span
            .id()
            .map(|id| id.vpath().get_without_slash().to_string())
            .unwrap_or_default(),
        start: range.as_ref().map(|range| range.start as u32).unwrap_or(0),
        end: range.map(|range| range.end as u32).unwrap_or(0),
        message: diagnostic.message.to_string(),
        hints: diagnostic
            .hints
            .iter()
            .map(|hint| hint.v.to_string())
            .collect(),
    }
}

/// One engine for the app. It holds the font set and the world for the
/// open note, so work from one compile can help the next one.
pub struct Engine {
    fonts: Arc<FontStore>,
    packages: PackageSource,
    world: Mutex<Option<NoteWorld>>,
    gate: Mutex<()>,
    /// The last typeset document. It has its own lock, so a click never
    /// waits for a running compile.
    shown: Mutex<Option<Arc<Shown>>>,
}

impl Engine {
    pub fn new() -> Self {
        Self::with_packages(PackageSource::new(Arc::new(AtomicBool::new(true))))
    }

    /// An engine whose package downloads follow `packages`' online flag.
    pub fn with_packages(packages: PackageSource) -> Self {
        Self {
            fonts: Arc::new(build_fonts()),
            packages,
            world: Mutex::new(None),
            gate: Mutex::new(()),
            shown: Mutex::new(None),
        }
    }

    pub fn render(
        &self,
        root: &Path,
        note_path: &str,
        source: &str,
        revision: u32,
    ) -> AppResult<RenderResult> {
        // The gate guards nothing but turn taking, so a panicked
        // compile must not disable every later render: take it back.
        let _gate = self.gate.lock().unwrap_or_else(|err| err.into_inner());
        let mut world = self.take_world(root, note_path, source)?;
        world.update(source);

        let warned = typst::compile::<PagedDocument>(&world as &dyn World);
        let mut diagnostics: Vec<RenderDiagnostic> = warned
            .warnings
            .iter()
            .map(|diag| map_diagnostic(&world, diag))
            .collect();
        let pages = match warned.output {
            Ok(document) => {
                let pages: Vec<String> = document
                    .pages()
                    .iter()
                    .map(|page| typst_svg::svg(page, &typst_svg::SvgOptions::default()))
                    .collect();
                world.compiled_source = Some(source.to_string());
                world.compiled_main = None;
                world.last_document = Some(Arc::new(document));
                pages
            }
            Err(errors) => {
                diagnostics.extend(errors.iter().map(|diag| map_diagnostic(&world, diag)));
                world.compiled_source = None;
                world.compiled_main = None;
                world.last_document = None;
                Vec::new()
            }
        };
        comemo::evict(30);

        self.put_world(world)?;
        Ok(RenderResult {
            revision,
            pages,
            diagnostics,
        })
    }

    /// The world of this note, kept from the last compile or built anew.
    fn take_world(&self, root: &Path, note_path: &str, source: &str) -> AppResult<NoteWorld> {
        let mut slot = self
            .world
            .lock()
            .map_err(|_| AppError::Message("world lock was poisoned".to_string()))?;
        match slot.take() {
            Some(existing) if existing.root == root && existing.note_path == note_path => {
                Ok(existing)
            }
            _ => NoteWorld::new(
                self.fonts.clone(),
                self.packages.build(),
                root,
                note_path,
                source,
            ),
        }
    }

    fn put_world(&self, world: NoteWorld) -> AppResult<()> {
        let mut slot = self
            .world
            .lock()
            .map_err(|_| AppError::Message("world lock was poisoned".to_string()))?;
        *slot = Some(world);
        Ok(())
    }

    pub(crate) fn shown(&self) -> Option<Arc<Shown>> {
        // A poisoned lock still holds a whole document or nothing.
        self.shown
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone()
    }

    /// The document the last successful typeset compiled.
    #[cfg(test)]
    pub fn shown_document(&self) -> Option<Arc<PagedDocument>> {
        self.shown().map(|shown| shown.document.clone())
    }

    /// What a click on the shown page leads to. A revision that is not the
    /// shown one finds nothing.
    pub fn page_hit(&self, revision: u32, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let shown = self.shown().filter(|shown| shown.revision == revision)?;
        shown.hit(page, x, y)
    }

    /// Where a note offset is on the shown page.
    pub fn page_caret(&self, revision: u32, offset: u32) -> Option<PagePlace> {
        let shown = self.shown().filter(|shown| shown.revision == revision)?;
        shown.caret(offset)
    }

    /// Compile the note through the PDF main file, so the page is the PDF.
    /// Only the pages in view that the page has no picture of come back as
    /// SVG. An export of the same source with the same defaults writes this
    /// very document.
    pub fn typeset(
        &self,
        root: &Path,
        note_path: &str,
        request: &TypesetRequest,
        defaults: &PdfDefaults,
    ) -> AppResult<TypesetResult> {
        let started = Instant::now();
        let _gate = self.gate.lock().unwrap_or_else(|err| err.into_inner());
        let mut world = self.take_world(root, note_path, &request.source)?;

        // A template buffer has no path, so it is included by its virtual one.
        let included = if note_path.is_empty() {
            world.main_id.vpath().get_without_slash()
        } else {
            note_path
        };
        let main = pdf_main_source(included, defaults);
        world.load(&request.source, Some(main.clone()));
        world.time.reset();

        let compiling = Instant::now();
        let warned = typst::compile::<PagedDocument>(&world as &dyn World);
        let compile_ms = millis(compiling.elapsed());
        let mut result = TypesetResult {
            revision: request.revision,
            ..TypesetResult::default()
        };
        result
            .diagnostics
            .extend(warned.warnings.iter().map(|d| map_diagnostic(&world, d)));
        match warned.output {
            Ok(document) => {
                let document = Arc::new(document);
                world.compiled_source = Some(request.source.clone());
                world.compiled_main = Some(main);
                world.last_document = Some(document.clone());

                let drawing = Instant::now();
                let have: HashSet<&str> = request.have.iter().map(String::as_str).collect();
                for (index, page) in document.pages().iter().enumerate() {
                    let index = index as u32;
                    let hash = format!("{:032x}", typst_utils::hash128(page));
                    if (request.first..=request.last).contains(&index)
                        && !have.contains(hash.as_str())
                    {
                        result.svgs.push(PageSvg {
                            page: index,
                            svg: typst_svg::svg(page, &typst_svg::SvgOptions::default()),
                        });
                    }
                    result.pages.push(PageInfo {
                        hash,
                        width: page.frame.width().to_pt(),
                        height: page.frame.height().to_pt(),
                    });
                }
                result.timings.svg_ms = millis(drawing.elapsed());

                let shown = Arc::new(Shown::new(
                    request.revision,
                    document,
                    world.main_id,
                    typst_sources(&mut world),
                    world.library.clone(),
                    self.fonts.clone(),
                ));
                result.caret = request.caret.and_then(|offset| shown.caret(offset));
                *self.shown.lock().unwrap_or_else(|err| err.into_inner()) = Some(shown);
            }
            Err(errors) => {
                result
                    .diagnostics
                    .extend(errors.iter().map(|d| map_diagnostic(&world, d)));
                world.compiled_source = None;
                world.compiled_main = None;
                world.last_document = None;
            }
        }
        comemo::evict(30);
        self.put_world(world)?;
        result.timings.compile_ms = compile_ms;
        result.timings.total_ms = millis(started.elapsed());
        Ok(result)
    }

    /// Compile the editor source and return PDF bytes.
    ///
    /// The compile starts from an in memory main file that sets the page
    /// defaults and includes the note (see [`pdf_main_source`]). When this
    /// engine already compiled that exact source with the same defaults, the
    /// kept document is exported and the pinned date stays. Otherwise one
    /// fresh compile runs first and its date is pinned for this export. This
    /// function does not write a file.
    pub fn export_pdf(
        &self,
        root: &Path,
        note_path: &str,
        source: &str,
        defaults: &PdfDefaults,
    ) -> AppResult<Vec<u8>> {
        let _gate = self.gate.lock().unwrap_or_else(|err| err.into_inner());
        let mut world = self.take_world(root, note_path, source)?;

        let result = export_from_world(&mut world, source, defaults);
        comemo::evict(30);
        self.put_world(world)?;
        result
    }

    /// Compile one tiny formula document. Does not touch the open note's world.
    ///
    /// A panic inside Typst becomes an error string. The note preview keeps
    /// the engine gate between formulas, so a bad formula cannot take it down.
    pub fn render_math_source(
        &self,
        root: &Path,
        note_path: &str,
        source: &str,
    ) -> Result<TinyRender, String> {
        let _gate = self.gate.lock().unwrap_or_else(|err| err.into_inner());
        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            compile_tiny(&self.fonts, self.packages.build(), root, note_path, source)
        })) {
            Ok(result) => result,
            Err(_) => Err("Typst panicked while compiling a formula".to_string()),
        }
    }
}

/// Pixel size of one compiled formula. The baseline is measured from the top.
#[derive(Debug, Clone)]
pub struct TinyRender {
    pub svg: String,
    pub width_px: f64,
    pub height_px: f64,
    pub baseline_px: f64,
}

fn pt_to_px(pt: f64) -> f64 {
    pt * 96.0 / 72.0
}

fn compile_tiny(
    fonts: &Arc<FontStore>,
    packages: SystemPackages,
    root: &Path,
    note_path: &str,
    source: &str,
) -> Result<TinyRender, String> {
    let world = NoteWorld::new(fonts.clone(), packages, root, note_path, source)
        .map_err(|err| err.to_string())?;
    let warned = typst::compile::<PagedDocument>(&world as &dyn World);
    let document = match warned.output {
        Ok(document) => document,
        Err(errors) => return Err(short_errors(&world, &errors)),
    };
    let page = document
        .pages()
        .first()
        .ok_or_else(|| "Typst produced no page".to_string())?;
    let frame = &page.frame;
    let width_px = pt_to_px(frame.width().to_pt());
    let height_px = pt_to_px(frame.height().to_pt());
    if !width_px.is_finite() || !height_px.is_finite() || width_px < 0.5 || height_px < 0.5 {
        return Err("Typst produced an empty formula".to_string());
    }
    let baseline_pt = formula_baseline(frame).unwrap_or(frame.height().to_pt());
    let mut baseline_px = pt_to_px(baseline_pt);
    if !baseline_px.is_finite() || baseline_px < 0.0 {
        baseline_px = height_px;
    }
    if baseline_px > height_px {
        baseline_px = height_px;
    }
    let svg = typst_svg::svg(page, &typst_svg::SvgOptions::default());
    Ok(TinyRender {
        svg,
        width_px,
        height_px,
        baseline_px,
    })
}

fn short_errors(world: &NoteWorld, errors: &[SourceDiagnostic]) -> String {
    if errors.is_empty() {
        return "Typst could not compile this formula".to_string();
    }
    errors
        .iter()
        .map(|diagnostic| {
            let mapped = map_diagnostic(world, diagnostic);
            if mapped.hints.is_empty() {
                mapped.message
            } else {
                format!("{} ({})", mapped.message, mapped.hints.join("; "))
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The deepest frame baseline, in points from the top of `frame`.
fn formula_baseline(frame: &Frame) -> Option<f64> {
    fn walk(frame: &Frame, origin: f64) -> Option<f64> {
        let mut found = frame
            .has_baseline()
            .then(|| origin + frame.baseline().to_pt());
        for (pos, item) in frame.items() {
            let FrameItem::Group(group) = item else {
                continue;
            };
            let y = origin + pos.y.to_pt() + group.transform.ty.to_pt();
            if let Some(child) = walk(&group.frame, y) {
                found = Some(child);
                break;
            }
        }
        found
    }
    walk(frame, 0.0)
}

/// The Typst files the last compile read, as it read them.
fn typst_sources(world: &mut NoteWorld) -> HashMap<FileId, Source> {
    let (_, read) = world.files.dependencies();
    let ids: Vec<FileId> = read
        .filter(|id| id.vpath().get_without_slash().ends_with(".typ"))
        .collect();
    ids.into_iter()
        .filter_map(|id| Some((id, world.files.source(id).ok()?)))
        .collect()
}

fn export_from_world(
    world: &mut NoteWorld,
    source: &str,
    defaults: &PdfDefaults,
) -> AppResult<Vec<u8>> {
    let main = pdf_main_source(&world.note_path, defaults);
    let same_source = world.compiled_source.as_deref() == Some(source);
    if same_source
        && world.compiled_main.as_deref() == Some(main.as_str())
        && let Some(document) = world.last_document.as_ref()
    {
        return pdf_bytes(world, document);
    }

    // The page defaults change the layout, so a document from a render is
    // compiled again. When the render had this same source, its pinned date
    // stays, so the PDF and the page agree on the date.
    world.load(source, Some(main.clone()));
    if !same_source {
        world.time.reset();
    }
    let warned = typst::compile::<PagedDocument>(world as &dyn World);
    let result = match warned.output {
        Ok(document) => {
            let bytes = pdf_bytes(world, &document);
            world.compiled_source = Some(source.to_string());
            world.compiled_main = Some(main);
            world.last_document = Some(Arc::new(document));
            bytes
        }
        Err(errors) => {
            world.compiled_source = None;
            world.compiled_main = None;
            world.last_document = None;
            Err(AppError::Message(format_diagnostics(world, &errors)))
        }
    };
    // The next render compiles the note itself again, not the PDF main file.
    world.files.loader_mut().pdf_main = None;
    world.files.reset();
    result
}

fn pdf_bytes(world: &NoteWorld, document: &PagedDocument) -> AppResult<Vec<u8>> {
    match typst_pdf::pdf(document, &typst_pdf::PdfOptions::default()) {
        Ok(bytes) if !bytes.is_empty() && bytes.starts_with(b"%PDF") => Ok(bytes),
        Ok(_) => Err(AppError::Message("Typst did not produce a PDF".to_string())),
        Err(errors) => Err(AppError::Message(format_diagnostics(world, &errors))),
    }
}

fn format_diagnostics(world: &NoteWorld, errors: &[SourceDiagnostic]) -> String {
    if errors.is_empty() {
        return format!("{}: Typst could not compile this note", world.note_path);
    }
    errors
        .iter()
        .map(|diagnostic| {
            let mapped = map_diagnostic(world, diagnostic);
            let file = if mapped.file.is_empty() {
                world.note_path.clone()
            } else {
                mapped.file
            };
            let mut line = format!("{file}:{}-{}: {}", mapped.start, mapped.end, mapped.message);
            if !mapped.hints.is_empty() {
                line.push(' ');
                line.push_str(&mapped.hints.join(" "));
            }
            line
        })
        .collect::<Vec<_>>()
        .join("\n")
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::SAMPLE_TEXT;
    use typst_library::visualize::{CurveItem, Geometry};

    #[test]
    fn renders_polish_and_math_to_svg() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = engine
            .render(dir.path(), "note.typ", SAMPLE_TEXT, 1)
            .unwrap();
        assert_eq!(
            result.pages.len(),
            1,
            "diagnostics: {:?}",
            result.diagnostics
        );
        let svg = &result.pages[0];
        assert!(svg.contains("<svg"), "svg should be a page image");
        assert!(
            svg.contains("<path"),
            "glyphs and the figure should be drawn as paths"
        );
        assert!(
            !svg.contains("file://"),
            "the page must not read files by itself"
        );
    }

    #[test]
    fn error_after_polish_letters_marks_the_right_place() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Łódź ąę\n\n#brak()\n";
        let expected = source.find("brak").unwrap() as u32;
        let result = engine.render(dir.path(), "note.typ", source, 1).unwrap();
        assert!(result.pages.is_empty());
        assert!(
            result.diagnostics.iter().any(|diag| diag.start == expected),
            "expected a diagnostic at byte {expected}, got {:?}",
            result.diagnostics
        );
    }

    // covers: proof 4, the revision comes back untouched
    #[test]
    fn returns_the_revision_untouched_with_one_image_per_page() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = engine
            .render(
                dir.path(),
                "note.typ",
                "= One\n\n#pagebreak()\n\n= Two\n",
                42,
            )
            .unwrap();
        assert_eq!(result.revision, 42);
        assert_eq!(result.pages.len(), 2);
    }

    // covers: proof 7, an error carries its file, range and own words
    #[test]
    fn a_diagnostic_carries_file_range_and_words() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Łódź ąę\n\n#brak()\n";
        let expected = source.find("brak").unwrap() as u32;
        let result = engine.render(dir.path(), "note.typ", source, 1).unwrap();
        let diag = result
            .diagnostics
            .iter()
            .find(|diag| diag.start == expected)
            .expect("a diagnostic at the bad word");
        assert_eq!(diag.severity, "error");
        assert_eq!(diag.file, "note.typ");
        assert!(diag.end > diag.start);
        assert!(
            diag.message.contains("brak"),
            "message was: {}",
            diag.message
        );
    }

    #[test]
    fn an_empty_path_compiles_the_buffer_and_includes_from_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("included.typ"), "= Included\n").unwrap();
        let engine = Engine::new();
        let result = engine
            .render(dir.path(), "", "#include \"included.typ\"\n", 1)
            .unwrap();
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diag| diag.severity != "error"),
            "diagnostics: {:?}",
            result.diagnostics
        );
        assert_eq!(result.pages.len(), 1);
        assert!(!dir.path().join(".wysityp-buffer.typ").exists());
    }

    // covers: proof 4, included files come from disk inside the folder
    #[test]
    fn reads_an_included_file_from_inside_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("included.typ"),
            "= From the included file\n",
        )
        .unwrap();
        let engine = Engine::new();
        let result = engine
            .render(dir.path(), "note.typ", "#include \"included.typ\"\n", 1)
            .unwrap();
        assert_eq!(
            result.pages.len(),
            1,
            "diagnostics: {:?}",
            result.diagnostics
        );
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diag| diag.severity != "error"),
            "diagnostics: {:?}",
            result.diagnostics
        );
    }

    // covers: the root rule, Typst reads cannot climb out of the folder
    #[test]
    fn an_included_file_outside_the_folder_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("root");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(dir.path().join("outside.typ"), "= Outside\n").unwrap();
        let engine = Engine::new();
        let result = engine
            .render(&root, "note.typ", "#include \"../outside.typ\"\n", 1)
            .unwrap();
        assert!(result.pages.is_empty(), "pages: {:?}", result.pages);
        assert!(
            result
                .diagnostics
                .iter()
                .any(|diag| diag.severity == "error"),
            "diagnostics: {:?}",
            result.diagnostics
        );
    }

    // covers: proof 4, a world that stays alive still uses the new buffer
    #[test]
    fn a_second_render_uses_the_new_buffer() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = engine.render(dir.path(), "note.typ", "= One\n", 1).unwrap();
        assert_eq!(first.pages.len(), 1);
        let second = engine
            .render(dir.path(), "note.typ", "= One\n\n#brak()\n", 2)
            .unwrap();
        assert_eq!(second.revision, 2);
        assert!(second.pages.is_empty());
        assert!(
            second
                .diagnostics
                .iter()
                .any(|diag| diag.severity == "error")
        );
    }

    #[test]
    fn exports_pdf_bytes_for_a_valid_note() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let bytes = engine
            .export_pdf(
                dir.path(),
                "notes/lecture.typ",
                SAMPLE_TEXT,
                &PdfDefaults::default(),
            )
            .unwrap();
        assert!(!bytes.is_empty());
        assert!(bytes.starts_with(b"%PDF"));
        assert!(
            std::fs::read_dir(dir.path()).unwrap().next().is_none(),
            "exporting bytes must not touch the folder"
        );
    }

    fn defaults(paper: &str, margin_cm: f64, numbers: bool) -> PdfDefaults {
        PdfDefaults {
            paper: paper.to_string(),
            margin_cm,
            numbers,
            open: false,
        }
    }

    /// One page of the document the last export compiled.
    struct ShownPage {
        width_mm: f64,
        height_mm: f64,
        numbered: bool,
        left_mm: f64,
    }

    fn exported_pages(engine: &Engine) -> Vec<ShownPage> {
        let slot = engine.world.lock().unwrap();
        let world = slot.as_ref().expect("a world");
        assert!(
            world.compiled_main.is_some(),
            "the last compile was an export"
        );
        world
            .last_document
            .as_ref()
            .expect("a document")
            .pages()
            .iter()
            .map(|page| ShownPage {
                width_mm: page.frame.width().to_mm(),
                height_mm: page.frame.height().to_mm(),
                numbered: page.numbering.is_some(),
                left_mm: page
                    .frame
                    .items()
                    .map(|(pos, _)| pos.x.to_mm())
                    .fold(f64::INFINITY, f64::min),
            })
            .collect()
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.5
    }

    // covers: feature 12, export reuses the kept document for the same source
    // and the same defaults
    #[test]
    fn export_reuses_its_document_when_source_and_defaults_are_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("inc.typ"), "= Included\n").unwrap();
        let engine = Engine::new();
        let source = "#include \"inc.typ\"\n";
        let first = defaults("A4", 2.5, true);
        engine
            .export_pdf(dir.path(), "note.typ", source, &first)
            .unwrap();
        // Break the included file on disk. A recompile would now fail,
        // so a good export proves the kept document was reused.
        std::fs::write(dir.path().join("inc.typ"), "#brak()\n").unwrap();
        let bytes = engine
            .export_pdf(dir.path(), "note.typ", source, &first)
            .unwrap();
        assert!(bytes.starts_with(b"%PDF"));
        // Other defaults change the layout, so the note compiles again.
        assert!(
            engine
                .export_pdf(dir.path(), "note.typ", source, &defaults("A5", 2.5, true))
                .is_err()
        );
    }

    // covers: spec 0010 AC-28, a rendered document is compiled again with
    // the page defaults
    #[test]
    fn export_after_a_render_uses_the_page_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= One\n";
        engine.render(dir.path(), "note.typ", source, 1).unwrap();
        engine
            .export_pdf(dir.path(), "note.typ", source, &defaults("A5", 1.0, false))
            .unwrap();
        let pages = exported_pages(&engine);
        assert!(close(pages[0].width_mm, 148.0), "{}", pages[0].width_mm);
        assert!(close(pages[0].height_mm, 210.0), "{}", pages[0].height_mm);
        // The render still shows the note without the PDF main file.
        let again = engine.render(dir.path(), "note.typ", source, 2).unwrap();
        assert_eq!(again.pages.len(), 1);
        assert!(again.diagnostics.is_empty(), "{:?}", again.diagnostics);
    }

    // covers: spec 0010 AC-28, paper, margin, and numbering come from the
    // defaults when the note sets nothing
    #[test]
    fn export_applies_paper_margin_and_numbering_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Wykład\n\nTekst notatki.\n";
        engine
            .export_pdf(dir.path(), "note.typ", source, &defaults("A5", 1.0, true))
            .unwrap();
        let pages = exported_pages(&engine);
        assert_eq!(pages.len(), 1);
        assert!(close(pages[0].width_mm, 148.0), "{}", pages[0].width_mm);
        assert!(close(pages[0].height_mm, 210.0), "{}", pages[0].height_mm);
        assert!(pages[0].numbered);
        assert!(close(pages[0].left_mm, 10.0), "{}", pages[0].left_mm);

        engine
            .export_pdf(
                dir.path(),
                "note.typ",
                source,
                &defaults("Letter", 4.0, false),
            )
            .unwrap();
        let pages = exported_pages(&engine);
        assert!(close(pages[0].width_mm, 215.9), "{}", pages[0].width_mm);
        assert!(close(pages[0].height_mm, 279.4), "{}", pages[0].height_mm);
        assert!(!pages[0].numbered);
        assert!(close(pages[0].left_mm, 40.0), "{}", pages[0].left_mm);

        engine
            .export_pdf(dir.path(), "note.typ", source, &PdfDefaults::default())
            .unwrap();
        let pages = exported_pages(&engine);
        assert!(close(pages[0].width_mm, 210.0), "{}", pages[0].width_mm);
        assert!(close(pages[0].height_mm, 297.0), "{}", pages[0].height_mm);
        assert!(pages[0].numbered);
        assert!(close(pages[0].left_mm, 25.0), "{}", pages[0].left_mm);
    }

    // covers: spec 0010 AC-28, the note's own page rules win
    #[test]
    fn the_notes_own_page_rules_win_over_the_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#set page(paper: \"a4\", numbering: none, margin: 3cm)\n\n= Wykład\n";
        engine
            .export_pdf(dir.path(), "note.typ", source, &defaults("A5", 1.0, true))
            .unwrap();
        let pages = exported_pages(&engine);
        assert!(close(pages[0].width_mm, 210.0), "{}", pages[0].width_mm);
        assert!(close(pages[0].height_mm, 297.0), "{}", pages[0].height_mm);
        assert!(!pages[0].numbered);
        assert!(close(pages[0].left_mm, 30.0), "{}", pages[0].left_mm);

        // A note that sets only its paper keeps the default numbering.
        let source = "#set page(paper: \"a4\")\n\n= Wykład\n";
        engine
            .export_pdf(dir.path(), "note.typ", source, &defaults("A5", 1.0, true))
            .unwrap();
        let pages = exported_pages(&engine);
        assert!(close(pages[0].width_mm, 210.0), "{}", pages[0].width_mm);
        assert!(pages[0].numbered);
    }

    // covers: spec 0010 AC-28, a document rule and a show rule still work
    // when the note is included
    #[test]
    fn a_note_with_document_and_show_rules_still_exports() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#set document(title: [Wykład])\n#show heading: set text(red)\n\n= Wykład\n\n#outline()\n";
        let bytes = engine
            .export_pdf(dir.path(), "note.typ", source, &PdfDefaults::default())
            .unwrap();
        assert!(bytes.starts_with(b"%PDF"));
    }

    // covers: spec 0010 invariant, relative imports and images resolve from
    // the note, and the export writes nothing
    #[test]
    fn relative_imports_and_images_resolve_from_the_note() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path().join("notes");
        std::fs::create_dir_all(notes.join("lib")).unwrap();
        std::fs::create_dir_all(notes.join("img")).unwrap();
        std::fs::write(
            notes.join("lib").join("defs.typ"),
            "#let greet = [Dzień dobry]\n",
        )
        .unwrap();
        std::fs::write(
            notes.join("img").join("dot.svg"),
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"><rect width=\"10\" height=\"10\"/></svg>",
        )
        .unwrap();
        std::fs::write(notes.join("part.typ"), "Część.\n").unwrap();
        let source = "#import \"lib/defs.typ\": greet\n\n#greet\n\n#image(\"img/dot.svg\")\n\n#include \"part.typ\"\n";
        std::fs::write(notes.join("lecture.typ"), source).unwrap();
        let before = std::fs::read_dir(&notes).unwrap().count();
        let engine = Engine::new();
        let bytes = engine
            .export_pdf(
                dir.path(),
                "notes/lecture.typ",
                source,
                &PdfDefaults::default(),
            )
            .unwrap();
        assert!(bytes.starts_with(b"%PDF"));
        assert_eq!(
            std::fs::read_to_string(notes.join("lecture.typ")).unwrap(),
            source
        );
        assert_eq!(std::fs::read_dir(&notes).unwrap().count(), before);
        assert!(!dir.path().join(".wysityp-pdf-main.typ").exists());
    }

    // covers: spec 0010 AC-28, an error points at the note's own line
    #[test]
    fn an_export_error_points_at_the_notes_own_line() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Wykład\n\nPierwsza linia.\n#brak()\n";
        let start = source.find("brak").unwrap();
        let message = engine
            .export_pdf(
                dir.path(),
                "notes/lecture.typ",
                source,
                &defaults("A5", 2.0, true),
            )
            .unwrap_err()
            .to_string();
        assert!(
            message.starts_with(&format!("notes/lecture.typ:{start}-")),
            "{message}"
        );
        assert!(!message.contains("wysityp-pdf-main"), "{message}");
        // The byte offset lands on line 4 of the note, counted from 1.
        assert_eq!(source[..start].matches('\n').count() + 1, 4);
    }

    // covers: spec 0010 AC-30, the PDF page keeps Typst's own fill
    #[test]
    fn the_pdf_page_has_no_page_colour() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        engine
            .export_pdf(dir.path(), "note.typ", "= One\n", &PdfDefaults::default())
            .unwrap();
        let slot = engine.world.lock().unwrap();
        let document = slot.as_ref().unwrap().last_document.as_ref().unwrap();
        assert!(document.pages()[0].fill.is_auto());
        let main = slot.as_ref().unwrap().compiled_main.clone().unwrap();
        assert!(!main.contains("fill"), "{main}");
    }

    #[test]
    fn the_pdf_main_file_quotes_the_note_path() {
        let main = pdf_main_source("notes/a \"b\" \\ c.typ", &defaults("Letter", 1.5, false));
        assert_eq!(
            main,
            "#set page(paper: \"us-letter\", margin: 1.5cm, numbering: none)\n#include \"/notes/a \\\"b\\\" \\\\ c.typ\"\n"
        );
        let main = pdf_main_source("x.typ", &PdfDefaults::default());
        assert_eq!(
            main,
            "#set page(paper: \"a4\", margin: 2.5cm, numbering: \"1\")\n#include \"/x.typ\"\n"
        );
    }

    // covers: feature 12, a changed source is compiled again on export
    #[test]
    fn export_recompiles_when_the_source_changed() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        engine.render(dir.path(), "note.typ", "= One\n", 1).unwrap();
        let message = engine
            .export_pdf(
                dir.path(),
                "note.typ",
                "= One\n\n#brak()\n",
                &PdfDefaults::default(),
            )
            .unwrap_err()
            .to_string();
        assert!(message.contains("brak"), "{message}");
        let bytes = engine
            .export_pdf(dir.path(), "note.typ", "= Two\n", &PdfDefaults::default())
            .unwrap();
        assert!(bytes.starts_with(b"%PDF"));
    }

    // covers: feature 12, a failed render clears the kept document
    #[test]
    fn export_after_a_failed_render_recompiles_instead_of_reusing() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("inc.typ"), "= Included\n").unwrap();
        let engine = Engine::new();
        let source = "#include \"inc.typ\"\n";
        engine.render(dir.path(), "note.typ", source, 1).unwrap();
        let failed = engine
            .render(dir.path(), "note.typ", "#brak()\n", 2)
            .unwrap();
        assert!(failed.pages.is_empty());
        // With the cache cleared, exporting the good source compiles
        // again and meets the now broken included file.
        std::fs::write(dir.path().join("inc.typ"), "#brak()\n").unwrap();
        assert!(
            engine
                .export_pdf(dir.path(), "note.typ", source, &PdfDefaults::default())
                .is_err()
        );
    }

    // covers: feature 12, export never reuses a document from another note
    #[test]
    fn export_for_another_note_does_not_reuse_the_first_document() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        engine.render(dir.path(), "a.typ", "= One\n", 1).unwrap();
        assert!(
            engine
                .export_pdf(dir.path(), "b.typ", "#brak()\n", &PdfDefaults::default())
                .is_err()
        );
        let bytes = engine
            .export_pdf(dir.path(), "b.typ", "= Two\n", &PdfDefaults::default())
            .unwrap();
        assert!(bytes.starts_with(b"%PDF"));
    }

    #[test]
    fn a_broken_note_fails_with_the_place_in_the_source() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Łódź ąę\n\n#brak()\n";
        let expected = source.find("brak").unwrap().to_string();
        let message = engine
            .export_pdf(
                dir.path(),
                "notes/lecture.typ",
                source,
                &PdfDefaults::default(),
            )
            .unwrap_err()
            .to_string();
        assert!(message.contains(&expected), "{message}");
        assert!(message.contains("brak"), "{message}");
        assert!(message.contains("notes/lecture.typ"), "{message}");
        assert!(
            std::fs::read_dir(dir.path()).unwrap().next().is_none(),
            "a failed export must not touch the folder"
        );
    }

    fn offline_engine(cache: &Path) -> (Engine, Arc<AtomicBool>) {
        let online = Arc::new(AtomicBool::new(false));
        let source = PackageSource::with_cache_dir(online.clone(), cache.to_path_buf());
        (Engine::with_packages(source), online)
    }

    // covers: spec 0010 AC-31, off and uncached gives a diagnostic and no request
    #[test]
    fn an_uncached_package_gives_a_diagnostic_while_downloads_are_off() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let (engine, _online) = offline_engine(cache.path());
        let source = "#import \"@preview/wysityp-no-such-package:0.1.0\": thing

#thing()
";
        let result = engine.render(dir.path(), "note.typ", source, 1).unwrap();
        assert!(result.pages.is_empty());
        let shown = result
            .diagnostics
            .iter()
            .find(|diag| diag.message.contains(crate::packages::OFFLINE_REASON))
            .unwrap_or_else(|| panic!("diagnostics: {:?}", result.diagnostics));
        assert_eq!(shown.file, "note.typ");
        assert_eq!(shown.start, source.find("\"@preview").unwrap() as u32);
        assert!(
            std::fs::read_dir(cache.path()).unwrap().next().is_none(),
            "nothing may be fetched into the cache"
        );
    }

    // covers: spec 0010 AC-31, a cached package still works while downloads are off
    #[test]
    fn a_cached_package_still_works_while_downloads_are_off() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let package = cache.path().join("preview").join("wysipkg").join("0.1.0");
        std::fs::create_dir_all(&package).unwrap();
        std::fs::write(
            package.join("typst.toml"),
            "[package]
name = \"wysipkg\"
version = \"0.1.0\"
entrypoint = \"lib.typ\"
",
        )
        .unwrap();
        std::fs::write(
            package.join("lib.typ"),
            "#let greet() = [Hello from the cache]
",
        )
        .unwrap();
        let (engine, _online) = offline_engine(cache.path());
        let source = "#import \"@preview/wysipkg:0.1.0\": greet

#greet()
";
        let result = engine.render(dir.path(), "note.typ", source, 1).unwrap();
        assert_eq!(
            result.pages.len(),
            1,
            "diagnostics: {:?}",
            result.diagnostics
        );
    }

    // covers: spec 0016 AC-12, AC-13, generated tables compile cleanly in Typst
    #[test]
    fn generated_tables_compile_cleanly() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let max_row_cells = (0..12).map(|_| "[x]").collect::<Vec<_>>().join(", ");
        let max_body = (0..39)
            .map(|_| format!("  {max_row_cells},"))
            .collect::<Vec<_>>()
            .join("\n");
        let max_table = format!(
            "#table(\n  columns: 12,\n  table.header({}),\n{max_body}\n)\n",
            (1..=12)
                .map(|n| format!("[*Kol. {n}*]"))
                .collect::<Vec<_>>()
                .join(", ")
        );
        let samples: Vec<String> = vec![
            // 1x1 header only, grid border
            "#table(\n  columns: 1,\n  table.header([*Kol. 1*]),\n)\n".to_string(),
            // 1x1 headerCol only, none border
            "#table(\n  columns: 1,\n  stroke: none,\n  [*W. 1*],\n)\n".to_string(),
            // horizontal border + both headers + escaped special cells (brackets, backslashes, slashes, quotes, math, Polish)
            "#table(\n  columns: 3,\n  stroke: (x: none),\n  table.header([*Kol. 1*], [*Kol. 2*], [*Kol. 3*]),\n  [*W. 1*], [a\\[b\\]], [a\\\\],\n  [*W. 2*], [a\\//b a\\/\\//c a\\/\\/*d*], [\"quoted\" $x^2 + alpha$ zażółć],\n)\n"
                .to_string(),
            // no headers, grid border, plain body cells + string cells
            "#table(\n  columns: 2,\n  [a], \"b \\\"c\\\"\",\n  [\\*raw\\*], [https://typst.app],\n)\n"
                .to_string(),
            // no headers, horizontal border
            "#table(\n  columns: 2,\n  stroke: (x: none),\n  [1], [2],\n)\n".to_string(),
            // headerRow only, none border
            "#table(\n  columns: 2,\n  stroke: none,\n  table.header([*Col. 1*], [*Col. 2*]),\n  [], [],\n)\n"
                .to_string(),
            // 1-column tuple + align
            "#table(\n  columns: (1fr,),\n  align: center,\n  [single],\n)\n".to_string(),
            // maximum bounds 40x12
            max_table,
        ];
        for (idx, source) in samples.iter().enumerate() {
            let result = engine
                .render(dir.path(), "tables.typ", source, (idx + 1) as u32)
                .unwrap();
            assert!(
                !result.pages.is_empty(),
                "sample {idx} produced no pages: {:?}",
                result.diagnostics
            );
            assert!(
                result
                    .diagnostics
                    .iter()
                    .all(|diag| diag.severity != "error"),
                "sample {idx} had errors: {:?}",
                result.diagnostics
            );
        }
    }

    const HEAVY: &str = include_str!("../fixtures/heavy-30-pages.typ");

    /// An engine that refuses every package download.
    fn packageless_engine() -> Engine {
        Engine::with_packages(PackageSource::new(Arc::new(AtomicBool::new(false))))
    }

    /// Longest single paths and the image count of one frame and its groups.
    fn count_drawn(frame: &Frame, long_paths: &mut usize, images: &mut usize) {
        for (_, item) in frame.items() {
            match item {
                FrameItem::Group(group) => count_drawn(&group.frame, long_paths, images),
                FrameItem::Shape(shape, _) => {
                    if let Geometry::Curve(curve) = &shape.geometry {
                        let segments = curve
                            .0
                            .iter()
                            .filter(|item| {
                                matches!(item, CurveItem::Line(_) | CurveItem::Cubic(..))
                            })
                            .count();
                        if segments >= 1000 {
                            *long_paths += 1;
                        }
                    }
                }
                FrameItem::Image(..) => *images += 1,
                _ => {}
            }
        }
    }

    // covers: spec 0027 criterion 7
    #[test]
    fn the_heavy_fixture_is_thirty_pages_of_drawings_and_text_without_packages() {
        let dir = tempfile::tempdir().unwrap();
        let engine = packageless_engine();
        let request = TypesetRequest {
            source: HEAVY.to_string(),
            revision: 1,
            ..TypesetRequest::default()
        };
        let result = engine
            .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
            .unwrap();
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diag| diag.severity != "error"),
            "diagnostics: {:?}",
            result.diagnostics
        );
        assert!(result.pages.len() >= 30, "pages: {}", result.pages.len());

        let document = engine.shown_document().expect("a shown document");
        let (mut long_paths, mut images) = (0, 0);
        for page in document.pages() {
            count_drawn(&page.frame, &mut long_paths, &mut images);
        }
        assert!(long_paths >= 12, "drawings of 1000 segments: {long_paths}");
        assert_eq!(images, 1);

        for letter in ["ą", "ć", "ę", "ł", "ń", "ó", "ś", "ź", "ż"] {
            assert!(HEAVY.contains(letter), "no {letter}");
        }
        let lf = HEAVY.replace("\r\n", "\n");
        assert!(lf.contains("\n\n\n\n"), "no run of empty lines");
        assert!(lf.contains("#table("), "no table");
        assert!(lf.contains("$ "), "no formula");
        assert!(
            lf.contains("image(bytes("),
            "the image is written in the note"
        );
        assert!(!lf.contains("image(\""), "no image file");
        assert!(!lf.contains("#import"), "no import");
    }

    // covers: spec 0027 criterion 11
    #[test]
    fn an_export_after_typesetting_writes_that_very_document() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "= Wykład\n\nPierwsza.\n\n#pagebreak()\n\nDruga.\n";
        let page = defaults("A5", 2.0, true);
        let request = TypesetRequest {
            source: source.to_string(),
            revision: 1,
            ..TypesetRequest::default()
        };
        let typed = engine
            .typeset(dir.path(), "note.typ", &request, &page)
            .unwrap();
        assert_eq!(typed.pages.len(), 2, "{:?}", typed.diagnostics);
        for sheet in &typed.pages {
            // A5 is 148 by 210 mm.
            assert!((sheet.width - 419.53).abs() < 0.01, "{}", sheet.width);
            assert!((sheet.height - 595.28).abs() < 0.01, "{}", sheet.height);
        }
        let shown = engine.shown_document().expect("a shown document");

        engine
            .export_pdf(dir.path(), "note.typ", source, &page)
            .unwrap();

        let slot = engine.world.lock().unwrap();
        let exported = slot
            .as_ref()
            .and_then(|world| world.last_document.clone())
            .expect("an exported document");
        assert!(
            Arc::ptr_eq(&shown, &exported),
            "the export compiled a second document"
        );
        assert_eq!(exported.pages().len(), 2);
    }

    /// Median, 95th percentile (nearest rank) and maximum.
    fn spread(values: &[f64]) -> String {
        let mut sorted = values.to_vec();
        sorted.sort_by(f64::total_cmp);
        let rank = |part: f64| sorted[((sorted.len() as f64 * part).ceil() as usize).max(1) - 1];
        format!(
            "median {:.1} ms, p95 {:.1} ms, max {:.1} ms",
            rank(0.5),
            rank(0.95),
            rank(1.0)
        )
    }

    /// The Rust half of spec 0027 criterion 8. It prints numbers and asserts
    /// none.
    #[test]
    #[ignore = "timing, run in a release build"]
    fn typeset_latency_on_the_heavy_fixture() {
        const LETTERS: &str = "zażółć gęślą jaźń ";
        let dir = tempfile::tempdir().unwrap();
        for (name, before) in [
            ("first", "Notatki z całego semestru"),
            ("middle", "W części 11.1 "),
            ("last", "Koniec notatek. "),
        ] {
            let engine = packageless_engine();
            let mut source = HEAVY.replace("\r\n", "\n");
            let mut at = source.find(before).expect("a place to type") + before.len();
            let mut request = TypesetRequest {
                source: source.clone(),
                revision: 1,
                caret: Some(at as u32),
                ..TypesetRequest::default()
            };
            let typeset = |request: &TypesetRequest| {
                engine
                    .typeset(dir.path(), "note.typ", request, &PdfDefaults::default())
                    .unwrap()
            };
            let opened = typeset(&request);
            let page = opened.caret.expect("a caret place").page;
            (request.first, request.last) = (page, page);
            request.have = opened.pages.iter().map(|page| page.hash.clone()).collect();
            request.have.remove(page as usize);
            let first = typeset(&request);
            println!(
                "{name}: page {} of {}, open {:.0} ms, SVG of that page {} KB",
                page + 1,
                opened.pages.len(),
                opened.timings.total_ms,
                first.svgs.first().map_or(0, |svg| svg.svg.len() / 1024),
            );

            let (mut compile, mut svg, mut total) = (Vec::new(), Vec::new(), Vec::new());
            let mut pictures = 0;
            let mut hashes: Vec<String> = first.pages.iter().map(|p| p.hash.clone()).collect();
            let mut changed = 0;
            for letter in LETTERS.chars().cycle().take(240) {
                source.insert(at, letter);
                at += letter.len_utf8();
                request.source = source.clone();
                request.revision += 1;
                request.caret = Some(at as u32);
                request.have = hashes.clone();
                let result = typeset(&request);
                compile.push(result.timings.compile_ms);
                svg.push(result.timings.svg_ms);
                total.push(result.timings.total_ms);
                pictures += result.svgs.len();
                let next: Vec<String> = result.pages.iter().map(|p| p.hash.clone()).collect();
                changed += next.iter().filter(|hash| !hashes.contains(hash)).count();
                hashes = next;
            }
            println!("  compile: {}", spread(&compile));
            println!("  hash and SVG: {}", spread(&svg));
            println!("  whole call: {}", spread(&total));
            println!(
                "  240 keystrokes: {pictures} pictures sent, {:.1} pages changed per keystroke",
                changed as f64 / 240.0
            );
        }
    }
}
