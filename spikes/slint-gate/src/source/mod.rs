//! The source editor prototype of spec 0028, task 3: the editor on the UI
//! thread. The document is the truth, cosmic-text draws the rows in view, and
//! the proxy takes the keys. The page beside it compiles the same text.

pub mod bench;
pub mod colour;
pub mod doc;
pub mod layout;
pub mod rows;

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::mpsc::Sender;
use std::time::Instant;

use cosmic_text::Motion;
use slint::{ComponentHandle, Image, Model, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};

use self::doc::{Doc, Key, Mark, crosses, proxy_change, proxy_selection, takes};
use self::layout::{Fonts, Layout};
use self::rows::{Held, Op, update};
use crate::page::proxy::line_at;
use crate::page::view::{Frame, Report, presented, screen_thread, with_app};
use crate::{Code, Gate, RowData, SelectionBox};

/// Where the time of one letter went, in milliseconds.
#[derive(Debug, Clone, Copy)]
pub struct Sample {
    /// When the key was pressed. It tells one letter from another.
    pub key: Instant,
    pub total: f64,
    /// Everything before the wait for the screen.
    pub ours: f64,
    pub waited: f64,
    pub to_document: f64,
    pub edit: f64,
    pub colours: f64,
    pub shape: f64,
    pub draw: f64,
    pub hand: f64,
    pub paint: f64,
    pub screen: f64,
    pub kilobytes: f64,
    pub pictures: f64,
}

/// What one refresh of the view cost.
#[derive(Debug, Clone, Copy)]
struct Spent {
    colours: f64,
    shape: f64,
    draw: f64,
    /// When the pictures were drawn.
    drawn: Instant,
    kilobytes: f64,
    pictures: usize,
}

/// A letter on its way to the screen.
struct Clock {
    key: Instant,
    /// When the UI thread took it up.
    taken: Instant,
    /// When its `edited` callback started.
    started: Instant,
    edited: Instant,
    spent: Spent,
    handed: Instant,
}

struct Pending {
    clock: Option<Clock>,
    token: Option<u64>,
}

fn millis(from: Instant, to: Instant) -> f64 {
    to.saturating_duration_since(from).as_secs_f64() * 1000.0
}

impl Frame for Pending {
    type Sample = Sample;

    fn on_screen(self, presented: Instant, on_screen: Instant, report: &mut Report<Sample>) {
        report.tokens.extend(self.token);
        let Some(clock) = self.clock else {
            return;
        };
        report.samples.push(Sample {
            key: clock.key,
            total: millis(clock.key, on_screen),
            ours: millis(clock.key, presented),
            waited: millis(clock.key, clock.taken),
            to_document: millis(clock.taken, clock.started),
            edit: millis(clock.started, clock.edited),
            colours: clock.spent.colours,
            shape: clock.spent.shape,
            draw: clock.spent.draw,
            hand: millis(clock.spent.drawn, clock.handed),
            paint: millis(clock.handed, presented),
            screen: millis(presented, on_screen),
            kilobytes: clock.spent.kilobytes,
            pictures: clock.spent.pictures as f64,
        });
    }
}

pub struct Editor {
    ui: slint::Weak<Gate>,
    fonts: Fonts,
    pub doc: Doc,
    pub layout: Layout,
    held: Vec<Held<Image>>,
    model: Rc<VecModel<RowData>>,
    /// The pixels per point, when not those of the screen.
    density: Option<f64>,
    /// The letters that come next: when each was pressed, and when the UI thread
    /// took it up.
    pub keys: Vec<(Instant, Instant)>,
    awaiting: Vec<Pending>,
    screen: Sender<(Vec<Pending>, Instant)>,
    /// What the proxy holds: its text, its anchor and its cursor.
    shown: (String, usize, usize),
    /// The column that Up and Down try to keep.
    goal: Option<usize>,
    /// The number of the first edit of this note: older answers are not of it.
    loaded: u64,
    /// The newest edit whose compile has answered.
    pub marked: u64,
    pub hide_caret: bool,
}

thread_local! {
    static EDITOR: RefCell<Option<Editor>> = const { RefCell::new(None) };
}

/// Run on the UI thread with the source editor. A callback that the editor
/// itself caused, by setting the proxy, finds it busy and does nothing.
pub fn with_editor<T>(run: impl FnOnce(&mut Editor) -> T) -> Option<T> {
    EDITOR.with(|editor| {
        let mut editor = editor.try_borrow_mut().ok()?;
        editor.as_mut().map(run)
    })
}

/// Run with the editor where it cannot be busy, and say so if it is.
fn must<T>(what: &str, run: impl FnOnce(&mut Editor) -> T) -> Option<T> {
    let done = with_editor(run);
    if done.is_none() {
        eprintln!("the source editor is busy: {what} was lost");
    }
    done
}

/// The answer of a compile. Without `--source` there is no editor to take it.
pub fn answered(edit: u64, marks: Vec<Mark>) {
    EDITOR.with(|editor| match editor.try_borrow_mut() {
        Ok(mut editor) => {
            if let Some(editor) = editor.as_mut() {
                editor.answered(edit, marks);
            }
        }
        Err(_) => eprintln!("the source editor is busy: the marks were lost"),
    });
}

/// Show what an input method composes. False when there is no source editor.
pub fn composing(text: &str) -> bool {
    with_editor(|editor| editor.ui().global::<Code>().set_composing(text.into())).is_some()
}

/// Called before each draw.
pub fn drawing() {
    with_editor(|editor| presented(std::mem::take(&mut editor.awaiting), &editor.screen));
}

/// Connect the window to the source editor. `reports` hears of each picture on
/// screen.
pub fn connect(ui: &Gate, reports: Option<Sender<Report<Sample>>>) {
    let mut fonts = Fonts::new("JetBrains Mono");
    let layout = Layout::new(&mut fonts, "", 1.0, (1, 1));
    let model = Rc::new(VecModel::default());
    ui.global::<Code>().set_rows(ModelRc::from(model.clone()));
    EDITOR.with(|editor| {
        *editor.borrow_mut() = Some(Editor {
            ui: ui.as_weak(),
            fonts,
            doc: Doc::new(""),
            layout,
            held: Vec::new(),
            model,
            density: None,
            keys: Vec::new(),
            awaiting: Vec::new(),
            screen: screen_thread(reports),
            shown: (String::new(), 0, 0),
            goal: None,
            loaded: 0,
            marked: 0,
            hide_caret: false,
        });
    });

    let code = ui.global::<Code>();
    code.on_pressed(|x, y, shift| {
        must("a click", |editor| editor.point(x, y, shift));
    });
    code.on_dragged(|x, y| {
        must("a drag", |editor| editor.point(x, y, true));
    });
    code.on_scrolled(|delta| {
        must("a scroll", |editor| editor.scrolled(delta));
    });
    code.on_edited(|text, cursor| {
        must("an edit", |editor| editor.edited(&text, cursor as usize));
    });
    code.on_cursor_moved(|text, cursor, anchor| {
        with_editor(|editor| editor.cursor_moved(&text, cursor as usize, anchor as usize));
    });
    code.on_key(|name, shift, control| {
        must("a key", |editor| editor.key(&name, shift, control)).unwrap_or(false)
    });
    code.on_view_changed(|| {
        // The window may resize while the editor sets up its own view.
        with_editor(Editor::view_changed);
    });
}

impl Editor {
    pub fn ui(&self) -> Gate {
        self.ui.unwrap()
    }

    /// Layout pixels for one logical pixel.
    pub fn factor(&self) -> f32 {
        match self.density {
            Some(density) => (density / (96.0 / 72.0)) as f32,
            None => self.ui().window().scale_factor(),
        }
    }

    pub fn family(&self) -> &'static str {
        self.fonts.family
    }

    fn view_size(&self) -> (u32, u32) {
        let ui = self.ui();
        let factor = self.factor();
        let pixels = |logical: f32| (logical * factor).round().max(1.0) as u32;
        (
            pixels(ui.get_source_width()),
            pixels(ui.get_source_height()),
        )
    }

    /// Start over with a note, the caret at `caret` in the middle of the view.
    pub fn load(&mut self, text: &str, caret: usize, density: Option<f64>) {
        self.density = density;
        self.loaded = self.doc.number() + 1;
        self.doc = Doc::starting(text, self.loaded);
        (self.doc.caret, self.doc.anchor) = (caret, caret);
        self.goal = None;
        // Whatever the proxy holds is of the note before.
        self.shown.1 = usize::MAX;
        let factor = self.factor();
        let size = self.view_size();
        self.layout = Layout::new(&mut self.fonts, text, factor, size);
        self.forget_pictures();
        self.layout.colour(&self.doc);
        self.layout.reveal(&mut self.fonts, caret, true);
        self.refresh(false);
        self.hand_to_page();
        self.ui().invoke_focus_source_proxy();
    }

    fn forget_pictures(&mut self) {
        self.held.clear();
        self.model.set_vec(Vec::new());
    }

    /// Bring the view to the document: colours, shape, pictures, the model,
    /// the selection, the caret and the proxy.
    fn refresh(&mut self, reveal: bool) -> Spent {
        let start = Instant::now();
        self.layout.colour(&self.doc);
        let coloured = Instant::now();
        if reveal {
            self.layout.reveal(&mut self.fonts, self.doc.caret, false);
        }
        self.layout.shape(&mut self.fonts, &self.doc);
        let shaped = Instant::now();
        let rows = self.layout.rows(&self.doc);
        let (width, height) = self.layout.picture();
        let (mut kilobytes, mut pictures) = (0.0, 0);
        let ops = update(&mut self.held, rows, |row| {
            let mut buffer = SharedPixelBuffer::<Rgba8Pixel>::new(width, height);
            self.layout
                .paint(&mut self.fonts, row, buffer.make_mut_bytes());
            kilobytes += buffer.as_bytes().len() as f64 / 1024.0;
            pictures += 1;
            Image::from_rgba8_premultiplied(buffer)
        });
        let drawn = Instant::now();
        self.show(&ops);
        Spent {
            colours: millis(start, coloured),
            shape: millis(coloured, shaped),
            draw: millis(shaped, drawn),
            drawn,
            kilobytes,
            pictures,
        }
    }

    fn show(&mut self, ops: &[Op]) {
        let ui = self.ui();
        let code = ui.global::<Code>();
        let factor = self.factor();
        let (width, height) = self.layout.picture();
        code.set_row_width(width as f32 / factor);
        code.set_row_height(height as f32 / factor);
        let data = |held: &Held<Image>| RowData {
            picture: held.picture.clone(),
            top: held.top as f32 / factor,
        };
        for op in ops {
            match *op {
                Op::Set(at) => self.model.set_row_data(at, data(&self.held[at])),
                Op::Insert(at) => self.model.insert(at, data(&self.held[at])),
                Op::Remove(at) => {
                    self.model.remove(at);
                }
            }
        }
        let boxes: Vec<SelectionBox> = self
            .layout
            .selection(&self.doc)
            .into_iter()
            .map(|(x, top, wide)| SelectionBox {
                x: x / factor,
                y: top as f32 / factor,
                wide: wide / factor,
            })
            .collect();
        code.set_selection(ModelRc::new(VecModel::from(boxes)));
        self.place_caret();
        self.sync_proxy();
    }

    fn place_caret(&mut self) {
        let ui = self.ui();
        let code = ui.global::<Code>();
        let factor = self.factor();
        let (x, top) = self.layout.caret(&mut self.fonts, self.doc.caret);
        let (line, height) = (self.layout.line_height(), self.layout.size().1 as i32);
        code.set_caret_x(x.round() / factor);
        code.set_caret_y(top as f32 / factor);
        code.set_caret_visible(!self.hide_caret && top > -line && top < height);
    }

    /// Give the proxy the line of the caret, when it holds something else.
    fn sync_proxy(&mut self) {
        let text = self.doc.text();
        let line = line_at(text, self.doc.caret);
        let (anchor, cursor) = proxy_selection(line, self.doc.anchor, self.doc.caret);
        let held = &text[line.0..line.1];
        if (self.shown.0.as_str(), self.shown.1, self.shown.2) == (held, anchor, cursor) {
            return;
        }
        self.shown = (held.to_string(), anchor, cursor);
        self.ui()
            .invoke_set_source_proxy(held.into(), anchor as i32, cursor as i32);
    }

    /// Give the page the text to compile.
    fn hand_to_page(&mut self) {
        let done = with_app(|app| {
            app.density = self.density;
            app.text = self.doc.text().to_string();
            app.caret = self.doc.caret;
            app.edit = self.doc.number();
            app.typeset(None);
        });
        if done.is_none() {
            eprintln!("the page is busy: the text was not given to it");
        }
    }

    /// Replace a range and leave the caret at `caret`. `started` is when the
    /// callback of a typed change began, and makes it a letter that is timed.
    fn edit(&mut self, start: usize, end: usize, with: &str, caret: usize, started: Instant) {
        // A letter of this run has its key noted. One of anybody else does
        // not, and counts as strange.
        let (key, taken) = self.keys.drain(..).next().unwrap_or((started, started));
        let lines = self.doc.replace(start, end, with);
        self.layout.edit(self.doc.text(), lines);
        (self.doc.caret, self.doc.anchor) = (caret, caret);
        self.goal = None;
        let edited = Instant::now();
        let spent = self.refresh(true);
        self.hand_to_page();
        self.await_frame(Pending {
            clock: Some(Clock {
                key,
                taken,
                started,
                edited,
                spent,
                handed: Instant::now(),
            }),
            token: None,
        });
    }

    fn edited(&mut self, proxy: &str, cursor: usize) {
        let started = Instant::now();
        self.shown = (proxy.to_string(), cursor, cursor);
        let (anchor, caret) = (self.doc.anchor, self.doc.caret);
        let text = self.doc.text();
        let Some(edit) = proxy_change(text, anchor, caret, proxy) else {
            return;
        };
        let after = if !edit.insert.is_empty() {
            edit.start + edit.insert.replace("\r\n", "\n").len()
        } else if anchor == caret {
            line_at(text, caret).0 + cursor
        } else {
            edit.start
        };
        self.edit(edit.start, edit.end, &edit.insert, after, started);
    }

    /// The caret or the selection moved, without an edit.
    fn moved(&mut self) {
        self.refresh(true);
        let caret = self.doc.caret;
        with_app(|app| {
            app.caret = caret;
            app.caret_moved();
        });
        self.ui().window().request_redraw();
    }

    fn cursor_moved(&mut self, proxy: &str, cursor: usize, anchor: usize) {
        let text = self.doc.text();
        let line = line_at(text, self.doc.caret);
        // A change of the text comes to `edited`, which follows. With a
        // selection across lines the document moves the caret itself.
        if proxy != &text[line.0..line.1] || crosses(line, self.doc.anchor, self.doc.caret) {
            return;
        }
        self.shown = (proxy.to_string(), anchor, cursor);
        let now = (line.0 + anchor, line.0 + cursor);
        if now == (self.doc.anchor, self.doc.caret) {
            return;
        }
        (self.doc.anchor, self.doc.caret) = now;
        self.goal = None;
        self.moved();
    }

    fn key(&mut self, name: &str, shift: bool, control: bool) -> bool {
        let started = Instant::now();
        let (anchor, caret) = (self.doc.anchor, self.doc.caret);
        let line = line_at(self.doc.text(), caret);
        let Some(key) = Key::named(name).filter(|&key| takes(key, line, anchor, caret)) else {
            return false;
        };
        let (from, to) = self.doc.selection();
        let back = matches!(key, Key::Left | Key::Backspace | Key::Up | Key::PageUp);
        let motion = match (back, control) {
            (true, false) => Motion::Previous,
            (false, false) => Motion::Next,
            (true, true) => Motion::PreviousWord,
            (false, true) => Motion::NextWord,
        };
        let page = (self.layout.size().1 as i32 / self.layout.line_height() - 1).max(1) as isize;
        let mut goal = None;
        let at = match key {
            Key::Enter => {
                self.edit(from, to, "\n", from + 1, started);
                return true;
            }
            Key::Backspace | Key::Delete => {
                let (mut from, mut to) = (from, to);
                if from == to {
                    let next = self.layout.step(&mut self.fonts, caret, motion);
                    (from, to) = (next.min(caret), next.max(caret));
                }
                if from < to {
                    self.edit(from, to, "", from, started);
                }
                return true;
            }
            // A selection folds to its side.
            Key::Left | Key::Right if !shift && from != to => {
                if back {
                    from
                } else {
                    to
                }
            }
            Key::Left | Key::Right => self.layout.step(&mut self.fonts, caret, motion),
            Key::Up | Key::Down | Key::PageUp | Key::PageDown => {
                let rows = if matches!(key, Key::Up | Key::Down) {
                    1
                } else {
                    page
                };
                let rows = if back { -rows } else { rows };
                let (at, column) = self
                    .layout
                    .vertical(&mut self.fonts, caret, rows, self.goal);
                goal = Some(column);
                at
            }
            Key::Home | Key::End => self
                .layout
                .row_edge(&mut self.fonts, caret, key == Key::End),
            // The proxy would copy its part, and cut all of it: better nothing.
            Key::Cut | Key::Copy => return true,
            Key::SelectAll => {
                (self.doc.anchor, self.doc.caret) = line;
                self.goal = None;
                self.moved();
                return true;
            }
        };
        self.goal = goal;
        self.doc.caret = at;
        if !shift {
            self.doc.anchor = at;
        }
        self.moved();
        true
    }

    /// A press or a drag, at a point of the view. `extend` keeps the anchor.
    fn point(&mut self, x: f32, y: f32, extend: bool) {
        let factor = self.factor();
        let at = self.layout.hit(&mut self.fonts, x * factor, y * factor);
        if at == self.doc.caret && (extend || self.doc.anchor == at) {
            return;
        }
        self.doc.caret = at;
        if !extend {
            self.doc.anchor = at;
        }
        self.goal = None;
        self.moved();
    }

    fn scrolled(&mut self, delta: f32) {
        self.layout.scroll_by(-delta * self.factor());
        self.refresh(false);
    }

    fn view_changed(&mut self) {
        let size = self.view_size();
        let factor = self.factor();
        if (size, factor) == (self.layout.size(), self.layout.factor()) {
            return;
        }
        if factor != self.layout.factor() {
            let scroll = self.layout.buffer.scroll();
            self.layout = Layout::new(&mut self.fonts, self.doc.text(), factor, size);
            self.layout.buffer.set_scroll(scroll);
        } else {
            self.layout.resize(size);
        }
        self.forget_pictures();
        self.refresh(false);
    }

    fn answered(&mut self, edit: u64, marks: Vec<Mark>) {
        // Of a note that is not here any more.
        if edit < self.loaded {
            return;
        }
        self.marked = edit;
        let before = self.doc.marks.clone();
        self.doc.answered(edit, marks);
        if before != self.doc.marks {
            self.refresh(false);
        }
    }

    fn await_frame(&mut self, pending: Pending) {
        self.awaiting.push(pending);
        // A letter may change no pixel, and a row that only moved none of its.
        self.ui().window().request_redraw();
    }

    /// Ask for one frame and report it.
    pub fn force_frame(&mut self, token: u64) {
        self.await_frame(Pending {
            clock: None,
            token: Some(token),
        });
    }

    pub fn set_hidden_caret(&mut self, hidden: bool) {
        self.hide_caret = hidden;
        self.place_caret();
    }

    /// Whether a mark of this kind is in view and covers exactly `text`.
    pub fn shows_mark(&self, text: &str, error: bool) -> Result<(), String> {
        let view = self.layout.visible();
        let found: Vec<&str> = self
            .doc
            .marks
            .iter()
            .filter(|mark| mark.error == error && view.contains(&mark.start))
            .map(|mark| &self.doc.text()[mark.start..mark.end])
            .collect();
        if found.contains(&text) {
            Ok(())
        } else {
            Err(format!(
                "no {} mark in view covers {text:?}, those in view cover {found:?}",
                if error { "error" } else { "warning" }
            ))
        }
    }

    /// The rows of the paragraph of the caret.
    pub fn paragraph_rows(&mut self) -> usize {
        self.layout.rows_of(&mut self.fonts, self.doc.caret)
    }

    /// Compare the rows on screen with a build from nothing of the same text,
    /// scroll, size and marks. Answers with how many differ, and of how many.
    pub fn compare(&mut self, page_text: &str) -> Result<(usize, usize), String> {
        if page_text != self.doc.text() {
            return Err("the page's text is not that of the source editor".to_string());
        }
        let mut fresh = self.layout.fresh(&mut self.fonts, self.doc.text());
        fresh.colour(&self.doc);
        fresh.shape(&mut self.fonts, &self.doc);
        let rows = fresh.rows(&self.doc);
        let (width, height) = fresh.picture();
        let mut truth = vec![0; width as usize * height as usize * 4];
        let mut differ = rows.len().abs_diff(self.held.len());
        for ((row, top), held) in rows.iter().zip(&self.held) {
            fresh.paint(&mut self.fonts, row, &mut truth);
            let shown = held.picture.to_rgba8_premultiplied();
            if *row != held.row
                || *top != held.top
                || shown.is_none_or(|shown| shown.as_bytes() != truth)
            {
                differ += 1;
            }
        }
        Ok((differ, rows.len().max(self.held.len())))
    }
}
