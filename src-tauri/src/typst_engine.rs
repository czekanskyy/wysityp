use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, MutexGuard};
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
use crate::page_map::{
    Mark, MoveStep, PageCaret, PageHit, PageMove, PagePlace, PageRect, Shown, SourceRange, code_at,
};
use crate::page_pixels::{self, Drawn, HeldPicture, PagePatch, PagePictures, Pictures, Undrawn};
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
    /// First and last page in view.
    pub first: u32,
    pub last: u32,
    /// The pictures the page has on screen.
    pub held: Vec<HeldPicture>,
    /// The pixels per point the page wants its pictures at.
    pub density: f64,
    /// Where the caret was last, or the click: it picks among places that
    /// come from one source place.
    pub near: Option<PagePlace>,
    /// False for a compile made during typing, which downloads nothing.
    pub settled: bool,
    /// [`Engine::ticket`] taken before the path was checked. None is now.
    pub ticket: Option<u64>,
}

/// One page of the typeset note. Sizes are in points.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PageInfo {
    pub hash: String,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct TypesetResult {
    pub revision: u32,
    pub pages: Vec<PageInfo>,
    /// The requested caret offset on the page, whether or not it compiled.
    pub caret: Option<PageCaret>,
    pub diagnostics: Vec<RenderDiagnostic>,
    pub timings: TypesetTimings,
    /// What changed in the pictures of the pages in view.
    pub patches: Vec<PagePatch>,
    /// Pages in view that could not be drawn.
    pub undrawn: Vec<Undrawn>,
    /// The pixels of `patches`, one after another.
    #[serde(skip)]
    pub pixels: Vec<u8>,
}

/// Where the time of one typeset went in Rust, for the latency report.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
pub struct TypesetTimings {
    pub compile_ms: f64,
    /// Hashing the pages, drawing the changed ones and comparing them.
    pub draw_ms: f64,
    /// Finding the place of the caret; 0 when none was asked for.
    pub caret_ms: f64,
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

/// A folder as one text, whatever its case, its separators or a verbatim
/// prefix: the rule of `settings::same_folder_path`, which this module cannot
/// use.
fn folder_key(path: &Path) -> String {
    let forward = path.to_string_lossy().replace('\\', "/");
    let lower = forward.to_ascii_lowercase();
    let plain = match lower.strip_prefix("//?/unc/") {
        Some(share) => format!("//{share}"),
        None => lower.strip_prefix("//?/").unwrap_or(&lower).to_string(),
    };
    plain.trim_end_matches('/').to_string()
}

/// The last typeset document and the folders closed since the app started.
#[derive(Default)]
struct ShownSlot {
    /// The document, with the folder it was compiled in.
    page: Option<(String, Arc<Shown>)>,
    /// How many folders were closed.
    closes: u64,
    /// The count at the last close of each folder.
    closed: HashMap<String, u64>,
}

impl ShownSlot {
    /// Whether the folder was closed after this ticket was taken.
    fn closed_since(&self, folder: &str, ticket: u64) -> bool {
        self.closed.get(folder).is_some_and(|&at| at > ticket)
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
    shown: Mutex<ShownSlot>,
    pictures: Mutex<Pictures>,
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
            shown: Mutex::default(),
            pictures: Mutex::new(Pictures::default()),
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
        self.slot().page.as_ref().map(|(_, shown)| shown.clone())
    }

    fn slot(&self) -> MutexGuard<'_, ShownSlot> {
        // A poisoned lock still holds a whole document or nothing.
        self.shown.lock().unwrap_or_else(|err| err.into_inner())
    }

    /// The shown document, when it is the one of this revision.
    fn current(&self, revision: u32) -> AppResult<Arc<Shown>> {
        self.shown()
            .filter(|shown| shown.revision == revision)
            .ok_or(AppError::StaleRevision)
    }

    /// Answer from the shown document of this revision, when it still is the
    /// shown one by then: its folder may close while the answer is made.
    fn on_shown<T>(&self, revision: u32, answer: impl FnOnce(&Shown) -> T) -> AppResult<T> {
        let shown = self.current(revision)?;
        let answer = answer(&shown);
        self.shown()
            .filter(|now| Arc::ptr_eq(now, &shown))
            .map(|_| answer)
            .ok_or(AppError::StaleRevision)
    }

    /// The document the last successful typeset compiled.
    #[cfg(test)]
    pub fn shown_document(&self) -> Option<Arc<PagedDocument>> {
        self.shown().map(|shown| shown.document.clone())
    }

    /// A mark to take before a path is checked, see [`TypesetRequest::ticket`].
    pub fn ticket(&self) -> u64 {
        self.slot().closes
    }

    /// Drop the shown document of a folder that was closed or switched.
    pub fn close_folder(&self, folder: &Path) {
        let mut slot = self.slot();
        slot.closes += 1;
        let closes = slot.closes;
        let folder = folder_key(folder);
        slot.page.take_if(|(root, _)| *root == folder);
        slot.closed.insert(folder, closes);
    }

    /// Whole pictures of shown pages, drawn without a compile.
    pub fn page_pixels(
        &self,
        revision: u32,
        pages: &[u32],
        density: f64,
    ) -> AppResult<PagePictures> {
        let drawn = self.on_shown(revision, |shown| {
            let pages = page_pixels::chosen(pages, shown.document.pages().len());
            self.draw(&shown.document, &pages, density, &[])
        })?;
        Ok(PagePictures {
            revision,
            patches: drawn.patches,
            undrawn: drawn.undrawn,
            pixels: drawn.pixels,
        })
    }

    fn draw(
        &self,
        document: &PagedDocument,
        pages: &[usize],
        density: f64,
        held: &[HeldPicture],
    ) -> Drawn {
        // A poisoned lock still holds whole pictures, and the page names the
        // one it has before any of them is used.
        let mut pictures = self.pictures.lock().unwrap_or_else(|err| err.into_inner());
        let drawn = pictures.draw(document, pages, density, held);
        pictures.keep_near(pages);
        drawn
    }

    /// What a click on the shown page leads to.
    pub fn page_hit(&self, revision: u32, page: u32, x: f64, y: f64) -> AppResult<Option<PageHit>> {
        self.on_shown(revision, |shown| shown.hit(page, x, y))
    }

    /// Where a note offset is on the shown page.
    pub fn page_caret(
        &self,
        revision: u32,
        offset: u32,
        near: Option<&PagePlace>,
    ) -> AppResult<PageCaret> {
        self.on_shown(revision, |shown| shown.caret(offset, near))
    }

    /// The caret after one step by the lines of the shown page.
    pub fn page_move(
        &self,
        revision: u32,
        offset: u32,
        step: MoveStep,
        x: Option<f64>,
        near: Option<&PagePlace>,
    ) -> AppResult<PageMove> {
        self.on_shown(revision, |shown| shown.step(offset, step, x, near))
    }

    /// The selection rectangles of each range on the shown pages.
    pub fn page_rects(
        &self,
        revision: u32,
        ranges: &[SourceRange],
        first: u32,
        last: u32,
    ) -> AppResult<Vec<Vec<PageRect>>> {
        self.on_shown(revision, |shown| shown.rects(ranges, first, last))?
            .ok_or(AppError::TooManyRects)
    }

    /// Compile the note through the PDF main file, so the page is the PDF.
    /// Only what changed in the pictures of the pages in view comes back, as
    /// pixels. An export of the same source with the same defaults writes this
    /// very document.
    pub fn typeset(
        &self,
        root: &Path,
        note_path: &str,
        request: &TypesetRequest,
        defaults: &PdfDefaults,
    ) -> AppResult<TypesetResult> {
        let started = Instant::now();
        let ticket = request.ticket.unwrap_or_else(|| self.ticket());
        let _gate = self.gate.lock().unwrap_or_else(|err| err.into_inner());
        // Dropped before the gate, so every other compile is a settled one.
        let _typing = (!request.settled).then(|| self.packages.typing());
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
        // Offsets of the note's diagnostics count its mark, as the page does.
        let mark = Mark::of(&request.source);
        let note = world.main_id.vpath().get_without_slash().to_string();
        let marked = |mut found: RenderDiagnostic| {
            if found.file == note && found.end > 0 {
                (found.start, found.end) = (mark.outward(found.start), mark.outward(found.end));
            }
            found
        };
        result.diagnostics.extend(
            warned
                .warnings
                .iter()
                .map(|d| marked(map_diagnostic(&world, d))),
        );
        match warned.output {
            Ok(document) => {
                let document = Arc::new(document);
                world.compiled_source = Some(request.source.clone());
                world.compiled_main = Some(main);
                world.last_document = Some(document.clone());

                let drawing = Instant::now();
                for page in document.pages() {
                    result.pages.push(PageInfo {
                        hash: page_pixels::page_hash(page),
                        width: page.frame.width().to_pt(),
                        height: page.frame.height().to_pt(),
                    });
                }
                let view: Vec<usize> =
                    page_pixels::view(request.first, request.last, result.pages.len()).collect();
                let drawn = self.draw(&document, &view, request.density, &request.held);
                (result.patches, result.pixels) = (drawn.patches, drawn.pixels);
                result.undrawn = drawn.undrawn;
                result.timings.draw_ms = millis(drawing.elapsed());

                let shown = Arc::new(
                    Shown::new(
                        request.revision,
                        document,
                        world.main_id,
                        typst_sources(&mut world),
                    )
                    .marked(mark),
                );
                if let Some(offset) = request.caret {
                    let finding = Instant::now();
                    result.caret = Some(shown.caret(offset, request.near.as_ref()));
                    result.timings.caret_ms = millis(finding.elapsed());
                }
                let mut slot = self.slot();
                // Its folder may have closed while this compiled.
                let folder = folder_key(root);
                if !slot.closed_since(&folder, ticket) {
                    slot.page = Some((folder, shown));
                }
            }
            Err(errors) => {
                result
                    .diagnostics
                    .extend(errors.iter().map(|d| marked(map_diagnostic(&world, d))));
                // The code around the caret comes from the syntax alone.
                result.caret = request.caret.map(|offset| {
                    let source = Source::detached(Mark::strip(&request.source));
                    let offset = offset.saturating_sub(mark.outward(0));
                    let code = code_at(&source, offset as usize);
                    PageCaret {
                        place: None,
                        code: code.map(|range| mark.range(range)),
                    }
                });
                world.compiled_source = None;
                world.compiled_main = None;
                world.last_document = None;
            }
        }
        comemo::evict(30);
        self.put_world(world)?;
        // Nothing of a closed folder goes back to the page.
        if self.slot().closed_since(&folder_key(root), ticket) {
            return Err(AppError::StaleRevision);
        }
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
        .filter(|id| {
            let path = id.vpath().get_without_slash().to_ascii_lowercase();
            path.ends_with(".typ")
        })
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
    use crate::page_guard::{Limits, fits};
    use crate::page_pixels::{MAX_PAGE_PIXELS, Pictures, UndrawnReason};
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

    fn typed(engine: &Engine, root: &Path, request: &TypesetRequest) -> TypesetResult {
        engine
            .typeset(root, "note.typ", request, &PdfDefaults::default())
            .unwrap()
    }

    fn request(source: &str, revision: u32, density: f64) -> TypesetRequest {
        TypesetRequest {
            source: source.to_string(),
            revision,
            density,
            ..TypesetRequest::default()
        }
    }

    /// The page says it holds the picture this patch left on screen.
    fn holding(patch: &PagePatch) -> HeldPicture {
        HeldPicture {
            page: patch.page,
            hash: patch.hash.clone(),
            density: patch.density,
        }
    }

    /// The patch of one page and its pixels.
    fn patch_of<'a>(
        patches: &'a [PagePatch],
        pixels: &'a [u8],
        page: u32,
    ) -> Option<(&'a PagePatch, &'a [u8])> {
        let mut at = 0;
        for patch in patches {
            let end = at + (patch.width * patch.height * 4) as usize;
            if patch.page == page {
                return Some((patch, &pixels[at..end]));
            }
            at = end;
        }
        None
    }

    /// Put a rectangle over a picture, as the canvas does.
    fn put(canvas: &mut [u8], patch: &PagePatch, pixels: &[u8]) {
        let row = (patch.width * 4) as usize;
        for line in 0..patch.height {
            let to = (((patch.y + line) * patch.page_width + patch.x) * 4) as usize;
            let from = line as usize * row;
            canvas[to..to + row].copy_from_slice(&pixels[from..from + row]);
        }
    }

    /// The picture of a shown page, drawn by `typst-render` itself.
    fn drawn(engine: &Engine, page: usize, density: f64) -> Vec<u8> {
        let document = engine.shown_document().expect("a shown document");
        let options = typst_render::RenderOptions {
            pixel_per_pt: typst_utils::Scalar::new(density),
            ..Default::default()
        };
        typst_render::render(&document.pages()[page], &options).take()
    }

    const TWO_LINES: &str = "= Wykład\n\nPierwsza linia.\n\nOstatnia linia";

    // covers: spec 0027 criterion 52
    #[test]
    fn a_one_letter_edit_sends_a_rectangle_that_rebuilds_the_new_picture() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = typed(&engine, dir.path(), &request(TWO_LINES, 1, 1.5));
        assert_eq!(first.patches.len(), 1, "{:?}", first.diagnostics);
        let (whole, pixels) = patch_of(&first.patches, &first.pixels, 0).expect("page 1");
        assert_eq!(whole.base, None);
        // A4 is 595.28 by 841.89 pt, at 1.5 pixels per point.
        assert_eq!((whole.page_width, whole.page_height), (893, 1263));
        assert_eq!(
            (whole.x, whole.y, whole.width, whole.height),
            (0, 0, 893, 1263)
        );
        let mut canvas = pixels.to_vec();

        let mut edit = request(&format!("{TWO_LINES} ż"), 2, 1.5);
        edit.held = vec![holding(whole)];
        let second = typed(&engine, dir.path(), &edit);
        let (patch, pixels) = patch_of(&second.patches, &second.pixels, 0).expect("page 1");

        assert_eq!(patch.base.as_ref(), Some(&whole.hash));
        assert!(patch.width > 0 && patch.width < 100, "{}", patch.width);
        assert!(patch.height > 0 && patch.height < 100, "{}", patch.height);
        assert_eq!(second.pixels.len(), pixels.len());
        put(&mut canvas, patch, pixels);
        assert!(canvas == drawn(&engine, 0, 1.5), "not the new picture");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_that_did_not_change_sends_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = typed(&engine, dir.path(), &request(TWO_LINES, 1, 1.0));
        assert_eq!(first.patches.len(), 1);

        let mut again = request(TWO_LINES, 2, 1.0);
        again.held = vec![holding(&first.patches[0])];
        let second = typed(&engine, dir.path(), &again);

        assert_eq!(second.pages.len(), 1);
        assert!(second.patches.is_empty(), "{:?}", second.patches);
        assert!(second.pixels.is_empty());
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_lost_answer_is_followed_by_the_whole_page() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = typed(&engine, dir.path(), &request(TWO_LINES, 1, 1.0));
        assert_eq!(first.patches.len(), 1);
        let held = vec![holding(&first.patches[0])];

        // The answer to this edit never reaches the page.
        let mut lost = request(&format!("Nowy początek. {TWO_LINES}"), 2, 1.0);
        lost.held = held.clone();
        typed(&engine, dir.path(), &lost);

        let mut next = request(&format!("Nowy początek. {TWO_LINES} ż"), 3, 1.0);
        next.held = held;
        let third = typed(&engine, dir.path(), &next);
        let (patch, pixels) = patch_of(&third.patches, &third.pixels, 0).expect("page 1");

        assert_eq!(patch.base, None);
        assert_eq!((patch.width, patch.height), (595, 842));
        assert!(pixels == drawn(&engine, 0, 1.0), "not the new picture");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn only_pages_near_the_window_keep_a_picture() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = format!("A{}", "\n#pagebreak()\nB".repeat(9));
        let first = typed(&engine, dir.path(), &request(&source, 1, 0.5));
        assert_eq!(first.pages.len(), 10, "{:?}", first.diagnostics);
        assert_eq!(first.patches.len(), 1);
        let held = holding(&first.patches[0]);

        let mut far = request(&source, 2, 0.5);
        (far.first, far.last) = (8, 8);
        let away = typed(&engine, dir.path(), &far);
        assert_eq!(away.patches.len(), 1);
        assert_eq!(away.patches[0].page, 8);

        let mut back = request(&format!("Z{source}"), 3, 0.5);
        back.held = vec![held];
        let third = typed(&engine, dir.path(), &back);
        let (patch, _) = patch_of(&third.patches, &third.pixels, 0).expect("page 1");

        assert_eq!(patch.base, None, "the far page's picture was kept");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_change_of_density_draws_the_shown_pages_again_without_a_compile() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = typed(&engine, dir.path(), &request(TWO_LINES, 1, 1.0));
        assert_eq!(first.patches.len(), 1);
        let shown = engine.shown_document().expect("a shown document");

        let again = engine.page_pixels(1, &[0], 2.0).expect("shown");

        let (patch, pixels) = patch_of(&again.patches, &again.pixels, 0).expect("page 1");
        assert_eq!(patch.base, None);
        assert_eq!(patch.density, 2.0);
        assert_eq!((patch.page_width, patch.page_height), (1191, 1684));
        assert!(pixels == drawn(&engine, 0, 2.0), "not the picture at 2");
        let after = engine.shown_document().expect("a shown document");
        assert!(Arc::ptr_eq(&shown, &after), "a compile ran");
        stale(engine.page_pixels(7, &[0], 2.0));
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn no_density_or_page_number_from_the_page_forces_a_huge_picture() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let first = typed(&engine, dir.path(), &request("A", 1, 1.0));
        assert_eq!(first.pages.len(), 1);

        // Densities are held between 0.1 and 8 pixels per point.
        for (asked, used) in [(1e9, 8.0), (-3.0, 0.1), (f64::NAN, 1.0)] {
            let patches = engine
                .page_pixels(1, &[0, 0, u32::MAX], asked)
                .expect("shown")
                .patches;
            assert_eq!(patches.len(), 1, "{asked}");
            assert_eq!(patches[0].density, used, "{asked}");
        }

        let mut far = request("A", 2, 1.0);
        (far.first, far.last) = (u32::MAX, u32::MAX);
        assert!(typed(&engine, dir.path(), &far).patches.is_empty());
        (far.first, far.last) = (0, u32::MAX);
        assert_eq!(typed(&engine, dir.path(), &far).patches.len(), 1);

        let huge = "#set page(width: 20000pt, height: 20000pt)\nA";
        let big = typed(&engine, dir.path(), &request(huge, 3, 8.0));
        let (patch, pixels) = patch_of(&big.patches, &big.pixels, 0).expect("page 1");
        let count = u64::from(patch.page_width) * u64::from(patch.page_height);
        assert!(count <= MAX_PAGE_PIXELS, "{count}");
        assert!(count > MAX_PAGE_PIXELS / 2, "{count}");
        assert_eq!(pixels.len() as u64, count * 4);
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_with_no_fill_is_drawn_on_white() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#set page(width: 40pt, height: 20pt, fill: none, margin: 0pt)\n";
        let result = typed(&engine, dir.path(), &request(source, 1, 1.0));
        assert_eq!(result.patches.len(), 1, "{:?}", result.diagnostics);
        assert!(result.pixels.iter().all(|&channel| channel == 255));
        assert_eq!(result.pixels.len(), 40 * 20 * 4);
    }

    /// Typeset, and whether drawing panicked on the way.
    fn survives(engine: &Engine, root: &Path, request: &TypesetRequest) -> Option<TypesetResult> {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            typed(engine, root, request)
        }))
        .ok()
    }

    fn pages_of(patches: &[PagePatch]) -> Vec<u32> {
        patches.iter().map(|patch| patch.page).collect()
    }

    /// Typeset one note at one density and expect its first page refused.
    fn refused(source: &str, density: f64, reason: UndrawnReason) {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = survives(&engine, dir.path(), &request(source, 1, density))
            .unwrap_or_else(|| panic!("drawing panicked: {source}"));
        assert_eq!(result.pages.len(), 1, "{:?}", result.diagnostics);
        let undrawn = [Undrawn { page: 0, reason }];
        assert_eq!(result.undrawn, undrawn, "{source}");
        assert!(result.patches.is_empty(), "{source}");
        let again = engine.page_pixels(1, &[0], density).expect("shown");
        assert_eq!(again.undrawn, undrawn, "{source}");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_tile_under_one_pixel_leaves_its_page_undrawn() {
        refused(
            "#rect(fill: tiling(size: (0.2pt, 0.2pt))[])",
            1.0,
            UndrawnReason::Renderer,
        );
    }

    const TILED: &str = "#set text(fill: tiling(size: (10pt, 10pt), circle(radius: 5pt)))\n";

    // covers: spec 0027, a page the renderer fails on is still shown
    #[test]
    fn text_filled_with_a_tiling_is_drawn_and_an_edit_sends_a_rectangle() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let density = 96.0 / 72.0;
        let source = format!("{TILED}#lorem(60)");
        let first = typed(&engine, dir.path(), &request(&source, 1, density));
        assert!(first.undrawn.is_empty(), "{:?}", first.undrawn);
        assert_eq!(pages_of(&first.patches), [0]);
        let patch = &first.patches[0];
        assert_eq!(patch.density, 1.333, "the asked density");
        // A4 at 1.333 pixels per point is 794 by 1122, give or take the
        // change of density of 3% at most.
        assert!(patch.page_width.abs_diff(794) <= 24, "{}", patch.page_width);
        assert!(
            patch.page_height.abs_diff(1122) <= 34,
            "{}",
            patch.page_height
        );

        let mut edit = request(&format!("{source} x"), 2, density);
        edit.held = vec![holding(patch)];
        let second = typed(&engine, dir.path(), &edit);
        let changed = &second.patches[0];
        assert_eq!(changed.base.as_ref(), Some(&patch.hash));
        assert!(
            changed.height < changed.page_height / 2,
            "{}",
            changed.height
        );
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_flattening_transform_leaves_its_page_undrawn() {
        refused(
            "#skew(ax: 45deg, ay: 45deg)[#box[#box[x]]]",
            1.0,
            UndrawnReason::Renderer,
        );
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_too_large_to_measure_is_left_undrawn() {
        refused("#set page(width: 1e39pt)\nA", 1.0, UndrawnReason::TooLarge);
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_huge_image_leaves_its_page_undrawn() {
        refused(
            "#box(width: 5cm, height: 5cm, clip: true, image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>\"), format: \"svg\", width: 12000pt))",
            1.0,
            UndrawnReason::TooLarge,
        );
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_huge_gradient_or_tile_leaves_its_page_undrawn() {
        refused(
            "#rect(width: 40000pt, height: 3600pt, fill: gradient.linear(red, blue))",
            1.0,
            UndrawnReason::TooLarge,
        );
        refused(
            "#rect(fill: tiling(size: (40000pt, 3600pt), circle(radius: 5pt)))",
            1.0,
            UndrawnReason::TooLarge,
        );
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn deeply_nested_clips_on_a_large_page_leave_it_undrawn() {
        refused(
            "#set page(width: 4000pt, height: 4000pt)\n#let n(d) = if d == 0 [x] else { box(clip: true, n(d - 1)) }\n#n(40)",
            1.0,
            UndrawnReason::TooLarge,
        );
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn many_cached_buffers_on_one_page_count_together() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        // Two gradients of 100 by 100 pixels, 40 000 bytes each.
        let source = "#set page(width: 100pt, height: 300pt, margin: 0pt)\n#rect(width: 100pt, height: 100pt, fill: gradient.linear(red, blue))\n#rect(width: 100pt, height: 100pt, fill: gradient.linear(red, green))";
        typed(&engine, dir.path(), &request(source, 1, 0.1));
        let document = engine.shown_document().expect("a shown document");
        let page = &document.pages()[0];
        let limits = |all| Limits { one: 1 << 20, all };
        assert!(fits(page, 1.0, limits(100_000)));
        assert!(!fits(page, 1.0, limits(60_000)));
        assert!(!fits(
            page,
            1.0,
            Limits {
                one: 30_000,
                all: 100_000
            }
        ));
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_with_an_image_a_gradient_and_a_tile_is_drawn() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#box(clip: true, image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>\"), format: \"svg\", width: 100%))\n#rect(width: 100%, fill: gradient.linear(red, blue))\n#rect(fill: tiling(size: (9pt, 9pt), circle(radius: 2pt)))\n#text(fill: gradient.linear(red, blue))[słowo]";
        let result = typed(&engine, dir.path(), &request(source, 1, 8.0));
        assert_eq!(pages_of(&result.patches), [0], "{:?}", result.diagnostics);
        assert!(result.undrawn.is_empty());
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_that_cannot_be_drawn_keeps_its_picture_and_the_others_are_drawn() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let note = |middle: &str| format!("A\n#pagebreak()\nB {middle}\n#pagebreak()\nC");
        let all_in_view = |note: &str, revision| TypesetRequest {
            last: u32::MAX,
            ..request(note, revision, 1.0)
        };
        let first = typed(&engine, dir.path(), &all_in_view(&note(""), 1));
        assert_eq!(
            pages_of(&first.patches),
            [0, 1, 2],
            "{:?}",
            first.diagnostics
        );
        let held: Vec<HeldPicture> = first.patches.iter().map(holding).collect();

        let bad = "#skew(ax: 45deg, ay: 45deg)[#box[#box[x]]]";
        let mut broken = all_in_view(&note(bad), 2);
        broken.held = held.clone();
        let second = survives(&engine, dir.path(), &broken).expect("drawing panicked");
        let skewed = [Undrawn {
            page: 1,
            reason: UndrawnReason::Renderer,
        }];
        assert_eq!(second.undrawn, skewed);
        assert!(second.patches.is_empty(), "{:?}", pages_of(&second.patches));

        let all = engine.page_pixels(2, &[0, 1, 2], 1.0).expect("shown");
        assert_eq!(pages_of(&all.patches), [0, 2]);
        assert_eq!(all.undrawn, skewed);

        let mut mended = all_in_view(&note("ż"), 3);
        mended.held = held;
        let third = typed(&engine, dir.path(), &mended);
        let (patch, _) = patch_of(&third.patches, &third.pixels, 1).expect("page 2");
        assert_eq!(patch.base.as_ref(), Some(&first.patches[1].hash));
        assert!(third.undrawn.is_empty());
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_release_build_can_recover_from_a_panic() {
        let manifest = include_str!("../Cargo.toml");
        assert!(
            !manifest.contains("panic = \"abort\""),
            "drawing cannot be caught when a panic aborts"
        );
    }

    /// A note of `pages` pages with a letter on each.
    fn many_pages(setup: &str, pages: usize) -> String {
        format!("{setup}A{}", "\n#pagebreak()\nA".repeat(pages - 1))
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_picture_is_kept_only_near_an_asked_page_not_between_two() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(&many_pages("", 12), 1, 0.2));
        let document = engine.shown_document().expect("a shown document");
        let mut pictures = Pictures::default();
        pictures.draw(&document, &[5], 0.2, &[]);
        pictures.keep_near(&[5]);
        pictures.draw(&document, &[0, 11], 0.2, &[]);
        pictures.keep_near(&[0, 11]);
        assert_eq!(pictures.kept_pages(), [0, 11]);
        pictures.draw(&document, &[2], 0.2, &[]);
        pictures.keep_near(&[0, 4]);
        assert_eq!(pictures.kept_pages(), [0, 2]);
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn kept_pictures_stay_within_their_byte_budget() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let setup = "#set page(width: 100pt, height: 100pt, margin: 0pt)\n";
        typed(&engine, dir.path(), &request(&many_pages(setup, 3), 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        // Each picture is 40 000 bytes.
        let mut pictures = Pictures::with_budget(90_000);
        pictures.draw(&document, &[0, 1, 2], 1.0, &[]);
        pictures.keep_near(&[1, 2]);
        assert_eq!(pictures.kept_pages(), [1, 2]);
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn one_answer_carries_at_most_32_pages_and_its_pixel_budget() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let mut view = request(&many_pages("", 40), 1, 0.1);
        view.last = u32::MAX;
        assert_eq!(typed(&engine, dir.path(), &view).patches.len(), 32);
        let all: Vec<u32> = (0..40).collect();
        assert_eq!(
            engine
                .page_pixels(1, &all, 0.2)
                .expect("shown")
                .patches
                .len(),
            32
        );

        // 4096 by 4096 pixels: four of them fill the 2^26 pixels of one answer.
        let setup = "#set page(width: 4096pt, height: 4096pt)\n";
        let mut large = request(&many_pages(setup, 5), 2, 1.0);
        large.last = u32::MAX;
        let result = typed(&engine, dir.path(), &large);
        assert_eq!(pages_of(&result.patches), [0, 1, 2, 3]);
        assert!(result.undrawn.is_empty());
    }

    /// Whether the first page of `source` is drawn at one pixel per point
    /// within these limits.
    fn within(source: &str, limits: Limits) -> bool {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = typed(&engine, dir.path(), &request(source, 1, 0.1));
        let document = engine.shown_document();
        let document = document.unwrap_or_else(|| panic!("{:?}", result.diagnostics));
        fits(&document.pages()[0], 1.0, limits)
    }

    /// A square of 100 pt filled with `levels` tiles of 100 pt, each inside
    /// the one before.
    fn nested_tiles(levels: u32) -> String {
        format!(
            "#set page(width: 100pt, height: 100pt, margin: 0pt)\n#let p = red\n#for _ in range({levels}) {{ p = tiling(size: (100pt, 100pt), rect(fill: p)) }}\n#rect(width: 100pt, height: 100pt, fill: p)"
        )
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn tiles_inside_tiles_count_together() {
        // Each tile is 40 000 bytes, and all of them are held at once.
        let limits = Limits {
            one: 100_000,
            all: 1 << 20,
        };
        assert!(within(&nested_tiles(2), limits));
        assert!(!within(&nested_tiles(3), limits));
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_clip_mask_held_around_a_tile_counts_with_it() {
        let limits = Limits {
            one: 45_000,
            all: 1 << 20,
        };
        let tiled =
            "#rect(width: 100pt, height: 100pt, fill: tiling(size: (100pt, 100pt), rect()))";
        let page = "#set page(width: 100pt, height: 100pt, margin: 0pt)\n";
        assert!(within(&format!("{page}{tiled}"), limits));
        // The mask of the clip is another 10 000 bytes.
        assert!(!within(
            &format!("{page}#box(clip: true, {})", &tiled[1..]),
            limits
        ));
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn tiles_nest_four_deep_and_no_deeper() {
        let limits = Limits {
            one: 1 << 20,
            all: 1 << 20,
        };
        assert!(within(&nested_tiles(4), limits));
        assert!(!within(&nested_tiles(5), limits));
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn gradients_that_are_cached_apart_are_counted_apart() {
        let limits = Limits {
            one: 1 << 20,
            all: 100_000,
        };
        let note = |sign: &str| {
            let mut note = String::from("#set page(width: 100pt, height: 400pt, margin: 0pt)\n");
            for width in ["99.2", "99.4", "99.6"] {
                note.push_str(&format!(
                    "#rect(width: {sign}{width}pt, height: 100pt, fill: gradient.linear(red, blue))\n"
                ));
            }
            note
        };
        // Each buffer is 100 by 100 pixels. Widths that round up to the same
        // one share it, unless they are negative: then the exact width is in
        // the cache key too.
        assert!(within(&note(""), limits));
        assert!(!within(&note("-"), limits));
    }

    #[comemo::memoize]
    fn remembered(value: u64) -> Arc<u64> {
        Arc::new(value)
    }

    /// Three pages of 100 pt with a gradient of their own, 40 000 bytes each
    /// at one pixel per point.
    const THREE_GRADIENTS: &str = "#set page(width: 100pt, height: 100pt, margin: 0pt)\n#for colour in (blue, green, black) { rect(width: 100pt, height: 100pt, fill: gradient.linear(red, colour)) }";

    // covers: spec 0027 criterion 52
    #[test]
    fn the_draw_caches_are_freed_past_their_budget_and_every_page_is_drawn() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(THREE_GRADIENTS, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        assert_eq!(document.pages().len(), 3);

        let cached = Arc::downgrade(&remembered(7001));
        assert!(cached.upgrade().is_some(), "nothing was cached");
        let mut pictures = Pictures::with_cache_budget(90_000);
        // Every density makes buffers of its own, so each passes the budget.
        for density in [1.0, 1.1, 1.2, 1.3, 1.4] {
            let drawn = pictures.draw(&document, &[0, 1, 2], density, &[]);
            assert_eq!(pages_of(&drawn.patches), [0, 1, 2]);
            assert!(drawn.undrawn.is_empty());
        }

        assert!(pictures.freed() >= 4, "{}", pictures.freed());
        assert!(cached.upgrade().is_none(), "the caches still hold");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_page_of_many_budgets_frees_as_much_as_that_many_pages() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(THREE_GRADIENTS, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        let cached = Arc::downgrade(&remembered(7002));
        // One page of 40 000 bytes is more than four budgets of 9 000.
        let mut pictures = Pictures::with_cache_budget(9_000);
        pictures.draw(&document, &[0], 1.0, &[]);
        assert!(cached.upgrade().is_none(), "the caches still hold");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn freeing_the_draw_caches_spares_what_was_just_used() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(THREE_GRADIENTS, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        // Other tests age the same caches while this one runs, so it has a
        // few tries. Dropping everything would fail all of them.
        let spared = (0..20).any(|attempt| {
            let used = Arc::downgrade(&remembered(8000 + attempt));
            let mut pictures = Pictures::with_cache_budget(90_000);
            pictures.draw(&document, &[0, 1, 2], 1.0, &[]);
            assert_eq!(pictures.freed(), 1);
            used.upgrade().is_some()
        });
        assert!(spared, "what was just used was dropped");
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn a_buffer_drawn_again_is_counted_once() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(THREE_GRADIENTS, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        // The three gradients and nothing else fit.
        let mut pictures = Pictures::with_cache_budget(130_000);
        for _ in 0..4 {
            pictures.draw(&document, &[0, 1, 2], 1.0, &[]);
        }
        assert_eq!(pictures.freed(), 0);
        // Another density makes other buffers.
        pictures.draw(&document, &[0, 1, 2], 1.5, &[]);
        assert!(pictures.freed() > 0);
    }

    // covers: spec 0027 criterion 52
    #[test]
    fn glyphs_of_pages_drawn_whole_count_towards_the_budget() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request(&"słowo ".repeat(200), 1, 2.0));
        let document = engine.shown_document().expect("a shown document");
        // A thousand glyphs, each some hundreds of bytes as a bitmap.
        let mut pictures = Pictures::with_cache_budget(100_000);
        pictures.draw(&document, &[0], 2.0, &[]);
        assert_eq!(pictures.freed(), 1);
    }

    // covers: spec 0027 criterion 52, a failed try is counted before the next
    #[test]
    fn each_failed_try_is_counted_before_the_next_one() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#rect(width: 100%, fill: gradient.linear(red, blue))";
        typed(&engine, dir.path(), &request(source, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        let mut pictures = Pictures::with_cache_budget(9_000);
        pictures.refused = |_| true;
        pictures.draw(&document, &[0], 1.0, &[]);
        let freed: Vec<usize> = pictures.tried.iter().map(|tried| tried.1).collect();
        assert_eq!(freed, [0, 1, 2, 3]);
    }

    // covers: spec 0027 criterion 52, what failed tries drew counts too
    #[test]
    fn the_pixels_of_failed_tries_count_against_the_answer() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "a\n#pagebreak()\nb";
        typed(&engine, dir.path(), &request(source, 1, 1.0));
        let document = engine.shown_document().expect("a shown document");
        // An A4 page is half a million pixels at 1 pixel per point.
        let mut pictures = Pictures::with_answer_budget(1_500_000);
        pictures.refused = |_| true;
        let drawn = pictures.draw(&document, &[0, 1], 1.0, &[]);
        assert_eq!(drawn.undrawn.len(), 1);
        assert_eq!(pictures.tried.len(), 4);
    }

    // covers: spec 0027 criterion 52, the same density is not tried twice
    #[test]
    fn a_density_at_the_pixel_bound_is_tried_once() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "#set page(width: 3000pt, height: 3000pt)\nA";
        typed(&engine, dir.path(), &request(source, 1, 0.1));
        let document = engine.shown_document().expect("a shown document");
        let mut pictures = Pictures::default();
        pictures.refused = |_| true;
        pictures.draw(&document, &[0], 8.0, &[]);
        // The bound, and 1.5% under it.
        assert_eq!(pictures.tried.len(), 2, "{:?}", pictures.tried);
    }

    // covers: spec 0027 criterion 52, typing on a page that needed a retry
    #[test]
    fn a_page_is_drawn_again_from_the_try_that_drew_it() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let document = |source: &str, revision| {
            typed(&engine, dir.path(), &request(source, revision, 1.0));
            engine.shown_document().expect("a shown document")
        };
        let (first, second) = (document("a", 1), document("ab", 2));
        let mut pictures = Pictures::default();
        pictures.refused = |density| density == 1.0;
        let densities = |pictures: &mut Pictures| -> Vec<f64> {
            pictures.tried.drain(..).map(|tried| tried.0).collect()
        };
        let drawn = pictures.draw(&first, &[0], 1.0, &[]);
        assert_eq!(densities(&mut pictures), [1.0, 1.015]);
        let held = [holding(&drawn.patches[0])];
        let again = pictures.draw(&second, &[0], 1.0, &held);
        assert_eq!(densities(&mut pictures), [1.015]);
        assert!(again.patches[0].base.is_some());
        pictures.draw(&first, &[0], 1.0, &[]);
        assert_eq!(densities(&mut pictures), [1.0, 1.015]);
        // The same picture asked whole, as for a page that lost it.
        pictures.draw(&first, &[0], 1.0, &[]);
        assert_eq!(densities(&mut pictures), [1.015]);
    }

    // covers: spec 0027 criterion 34, a folder closed during a lookup
    #[test]
    fn a_lookup_answers_nothing_of_a_folder_closed_while_it_ran() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request("a", 1, 1.0));
        assert!(engine.on_shown(1, |_| ()).is_ok());
        let late = engine.on_shown(1, |_| engine.close_folder(dir.path()));
        assert!(matches!(late, Err(AppError::StaleRevision)), "{late:?}");
    }

    // covers: spec 0027 criterion 51
    #[test]
    fn a_figure_with_no_kind_is_numbered_by_what_its_body_holds() {
        fn text(frame: &Frame, out: &mut String) {
            for (_, item) in frame.items() {
                match item {
                    FrameItem::Group(group) => text(&group.frame, out),
                    FrameItem::Text(run) => out.push_str(&run.text),
                    _ => {}
                }
            }
        }
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = concat!(
            "#figure(table(columns: 1, [a]), caption: [jeden])\n\n",
            "#figure(raw(\"x\"), caption: [dwa])\n\n",
            "#figure(rect(width: 10pt), caption: [trzy])\n\n",
            "#figure(image(bytes(\"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>\"), ",
            "format: \"svg\"), caption: [cztery])\n\n",
            "#figure(block(stack(table(columns: 1, [b]))), caption: [pięć])\n",
        );
        // The second compile answers from what the first one remembered.
        for (revision, source) in [(1, source.to_string()), (2, format!("{source}\nkoniec\n"))] {
            let result = typed(&engine, dir.path(), &request(&source, revision, 1.0));
            let document = engine.shown_document().expect("a shown document");
            let mut all = String::new();
            for page in document.pages() {
                text(&page.frame, &mut all);
            }
            let all = all.replace('\u{a0}', " ");
            for caption in [
                "Table 1: jeden",
                "Listing 1: dwa",
                "Figure 1: trzy",
                "Figure 2: cztery",
                "Table 2: pięć",
            ] {
                assert!(
                    all.contains(caption),
                    "no {caption:?} in {all:?}: {:?}",
                    result.diagnostics
                );
            }
        }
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
            let page = opened
                .caret
                .and_then(|caret| caret.place)
                .expect("a caret place")
                .page;
            (request.first, request.last) = (page, page);
            request.density = 2.0;
            let first = typeset(&request);
            println!(
                "{name}: page {} of {}, open {:.0} ms, that page {} KB of pixels",
                page + 1,
                opened.pages.len(),
                opened.timings.total_ms,
                first.pixels.len() / 1024,
            );

            let (mut compile, mut draw, mut total) = (Vec::new(), Vec::new(), Vec::new());
            let (mut pictures, mut bytes) = (0, 0);
            let mut caret = Vec::new();
            let mut hashes: Vec<String> = first.pages.iter().map(|p| p.hash.clone()).collect();
            let mut held: Vec<HeldPicture> = first.patches.iter().map(holding).collect();
            let mut changed = 0;
            for letter in LETTERS.chars().cycle().take(240) {
                source.insert(at, letter);
                at += letter.len_utf8();
                request.source = source.clone();
                request.revision += 1;
                request.caret = Some(at as u32);
                request.held = held.clone();
                let result = typeset(&request);
                compile.push(result.timings.compile_ms);
                draw.push(result.timings.draw_ms);
                total.push(result.timings.total_ms);
                caret.push(result.timings.caret_ms);
                pictures += result.patches.len();
                bytes += result.pixels.len();
                if let Some(patch) = result.patches.first() {
                    held = vec![holding(patch)];
                }
                let next: Vec<String> = result.pages.iter().map(|p| p.hash.clone()).collect();
                changed += next.iter().filter(|hash| !hashes.contains(hash)).count();
                hashes = next;
            }
            println!("  compile: {}", spread(&compile));
            println!("  hash, draw and compare: {}", spread(&draw));
            println!("  whole call: {}", spread(&total));
            println!("  caret, part of the whole call: {}", spread(&caret));
            println!(
                "  240 keystrokes: {pictures} pictures sent, {:.1} pages changed per keystroke, {} KB of pixels per keystroke",
                changed as f64 / 240.0,
                bytes / 240 / 1024
            );
        }
    }

    // covers: spec 0027 criterion 8, the caret has a time of its own
    #[test]
    fn a_typeset_times_the_caret_it_was_asked_for() {
        let dir = tempfile::tempdir().unwrap();
        let engine = packageless_engine();
        let typeset = |caret, revision| {
            let request = TypesetRequest {
                source: "Ala ma kota\n".to_string(),
                revision,
                caret,
                ..TypesetRequest::default()
            };
            engine
                .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
                .unwrap()
                .timings
        };
        assert!(typeset(Some(2), 1).caret_ms > 0.0);
        assert_eq!(typeset(None, 2).caret_ms, 0.0);
    }

    // covers: spec 0027, offsets count the byte order mark the page keeps
    #[test]
    fn offsets_of_a_note_with_a_byte_order_mark_count_it() {
        let dir = tempfile::tempdir().unwrap();
        let engine = packageless_engine();
        // The mark is 0..3, Zażółć 3..13, the space 13, #{1} from 14.
        let typeset = |source: &str, revision| {
            let request = TypesetRequest {
                source: source.to_string(),
                revision,
                caret: Some(15),
                settled: true,
                ..TypesetRequest::default()
            };
            engine
                .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
                .unwrap()
        };
        let range = |caret: Option<PageCaret>| {
            let code = caret.and_then(|caret| caret.code).expect("code");
            (code.start, code.end)
        };
        let opened = typeset("\u{feff}Zażółć #{1}\n", 1);
        assert_eq!(range(opened.caret), (14, 18));
        let start = engine.page_caret(1, 3, None).unwrap().place.unwrap();
        let second = engine.page_caret(1, 5, None).unwrap().place.unwrap();
        assert!(second.x > start.x);
        let hit = engine
            .page_hit(1, 0, start.x + 0.5, start.y + 6.0)
            .unwrap()
            .unwrap();
        assert_eq!(hit.offset, Some(3));
        let moved = engine
            .page_move(1, 5, MoveStep::LineStart, None, None)
            .unwrap();
        assert_eq!(moved.offset, 3);
        let ranges = [SourceRange { start: 3, end: 4 }];
        let lit = engine.page_rects(1, &ranges, 0, 0).unwrap();
        assert!((lit[0][0].x - start.x).abs() < 0.05);

        let failed = typeset("\u{feff}Zażółć #nic\n", 2);
        assert_eq!(range(failed.caret), (14, 18));
        let diagnostic = &failed.diagnostics[0];
        assert_eq!((diagnostic.start, diagnostic.end), (15, 18));
    }

    // covers: spec 0027, a bound on what one selection lookup asks for
    #[test]
    fn too_many_ranges_or_rectangles_are_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let source = "a \\\n".repeat(17);
        typed(&engine, dir.path(), &request(&source, 1, 1.0));
        let ask = |ranges: usize, end: u32| {
            let ranges = vec![SourceRange { start: 0, end }; ranges];
            engine.page_rects(1, &ranges, 0, 0)
        };
        assert_eq!(ask(4096, 1).map(|rects| rects.len()).ok(), Some(4096));
        assert!(matches!(ask(4097, 1), Err(AppError::TooManyRects)));
        // Seventeen lines for each of the ranges.
        let all = source.len() as u32;
        assert_eq!(ask(3_000, all).map(|rects| rects.len()).ok(), Some(3_000));
        assert!(matches!(ask(4096, all), Err(AppError::TooManyRects)));
    }

    fn stale<T: std::fmt::Debug>(answer: AppResult<T>) {
        match answer {
            Err(AppError::StaleRevision) => {}
            other => panic!("not stale: {other:?}"),
        }
    }

    fn all_stale(engine: &Engine, revision: u32) {
        stale(engine.page_pixels(revision, &[0], 1.0));
        stale(engine.page_hit(revision, 0, 80.0, 75.0));
        stale(engine.page_caret(revision, 0, None));
        stale(engine.page_move(revision, 0, MoveStep::Down, None, None));
        stale(engine.page_rects(revision, &[SourceRange { start: 0, end: 1 }], 0, 0));
    }

    // covers: spec 0027 criterion 44
    #[test]
    fn a_lookup_for_a_revision_that_is_not_shown_is_stale() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        all_stale(&engine, 1);
        typed(&engine, dir.path(), &request("Ala\n", 1, 1.0));
        all_stale(&engine, 2);
        typed(&engine, dir.path(), &request("Ola\n", 2, 1.0));
        all_stale(&engine, 1);
        assert!(
            AppError::StaleRevision
                .to_string()
                .starts_with("stale-revision:")
        );
    }

    // covers: spec 0027 criterion 34
    #[test]
    fn a_failed_compile_keeps_the_shown_page_for_every_lookup() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request("Ala ma\n", 1, 1.0));
        let mut broken = request("#brak()\n", 2, 1.0);
        broken.caret = Some(3);
        let failed = typed(&engine, dir.path(), &broken);
        assert!(failed.pages.is_empty());
        // The code of the source just sent, though it did not compile.
        let caret = failed.caret.expect("a caret was asked for");
        assert!(caret.place.is_none());
        assert_eq!(caret.code.map(|c| (c.start, c.end)), Some((0, 7)));

        let pictures = engine.page_pixels(1, &[0], 1.0).expect("shown");
        assert_eq!(pages_of(&pictures.patches), [0]);
        // A4 with the default margin: the first line is at about 75 pt.
        let hit = engine.page_hit(1, 0, 500.0, 75.0).expect("shown");
        assert_eq!(hit.and_then(|hit| hit.offset), Some(6));
        let caret = engine.page_caret(1, 3, None).expect("shown");
        assert_eq!(caret.place.map(|place| place.page), Some(0));
        let moved = engine
            .page_move(1, 3, MoveStep::LineEnd, None, None)
            .expect("shown");
        assert_eq!(moved.offset, 6);
        let rects = engine
            .page_rects(1, &[SourceRange { start: 0, end: 3 }], 0, 0)
            .expect("shown");
        assert_eq!(rects.first().map(Vec::len), Some(1));
    }

    // covers: spec 0027 criterion 16, a guard: pages come when asked for
    #[test]
    fn a_page_out_of_view_is_announced_and_sent_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = typed(
            &engine,
            dir.path(),
            &request("A\n#pagebreak()\nB\n", 1, 1.0),
        );
        assert_eq!(result.pages.len(), 2);
        assert_eq!(pages_of(&result.patches), [0]);
        let pictures = engine.page_pixels(1, &[1], 1.0).expect("shown");
        assert_eq!(pages_of(&pictures.patches), [1]);
    }

    // covers: spec 0027, a closed folder takes its page with it
    #[test]
    fn closing_the_folder_of_the_shown_page_drops_it() {
        let dir = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        typed(&engine, dir.path(), &request("Ala\n", 1, 1.0));
        engine.close_folder(other.path());
        assert!(engine.page_caret(1, 0, None).is_ok(), "another folder");
        engine.close_folder(dir.path());
        all_stale(&engine, 1);
    }

    // covers: spec 0027, one folder written two ways
    #[test]
    fn a_folder_is_closed_whatever_the_case_and_separators_of_its_path() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let other = PathBuf::from(
            dir.path()
                .to_string_lossy()
                .to_uppercase()
                .replace('\\', "/"),
        );
        typed(&engine, dir.path(), &request("Ala\n", 1, 1.0));
        let late = engine.ticket();
        engine.close_folder(&other);
        all_stale(&engine, 1);
        let mut again = request("Ala\n", 2, 1.0);
        again.ticket = Some(late);
        let _ = engine.typeset(dir.path(), "note.typ", &again, &PdfDefaults::default());
        all_stale(&engine, 2);
    }

    // covers: spec 0027, a compile that was running at the close
    #[test]
    fn a_compile_from_before_the_close_does_not_bring_the_page_back() {
        let dir = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let mut late = request("Ala\n", 1, 1.0);
        late.ticket = Some(engine.ticket());
        engine.close_folder(dir.path());
        stale(engine.typeset(dir.path(), "note.typ", &late, &PdfDefaults::default()));
        all_stale(&engine, 1);
        // The folder of a loose note was not closed.
        late.revision = 2;
        typed(&engine, other.path(), &late);
        assert!(engine.page_caret(2, 0, None).is_ok());
        // Opened again, a new compile is shown.
        let mut again = request("Ala\n", 3, 1.0);
        again.ticket = Some(engine.ticket());
        typed(&engine, dir.path(), &again);
        assert!(engine.page_caret(3, 0, None).is_ok());
    }
}
