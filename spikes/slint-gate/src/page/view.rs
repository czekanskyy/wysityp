//! The page on the UI thread: the document, the sheets, the caret and the
//! proxy, and the clock of each picture.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::mpsc::{Sender, channel};
use std::time::Instant;

use slint::winit_030::{EventResult, WinitWindowAccessor, winit};
use slint::{ComponentHandle, Image, Model, ModelRc, VecModel};
use slint_gate::caret::Caret;

use super::proxy::{at_column, click_target, difference, lacks_picture, line_at};
use super::worker::{Answer, Clicked, Job, Msg, Timings, View};
use crate::source;
use crate::{Gate, Page, SheetData, StripData, win32};

/// Logical pixels for one point, the page at 100%.
const SCALE: f64 = 96.0 / 72.0;
const GAP: f64 = 16.0;

/// Where the time of one letter went, in milliseconds.
#[derive(Debug, Clone, Copy)]
pub struct Sample {
    /// When the key was pressed. It tells one letter from another.
    pub key: Instant,
    pub total: f64,
    pub wait: f64,
    pub compile: f64,
    pub draw: f64,
    pub other: f64,
    pub strips: f64,
    pub back: f64,
    pub paint: f64,
    pub screen: f64,
    pub kilobytes: f64,
    /// A page in view had no picture when this one was drawn.
    pub missed: bool,
}

/// Said in the line under the page when a click is dropped.
const OLD_PAGE: &str = "The page is older than the text: click again once it is up to date";

/// What became of one batch once it was on screen.
pub struct Report<S = Sample> {
    pub tokens: Vec<u64>,
    pub samples: Vec<S>,
    pub presented: Instant,
    pub on_screen: Instant,
    /// Why these samples must not be counted.
    pub failure: Option<String>,
}

struct Pending {
    failure: Option<String>,
    keys: Vec<Instant>,
    tokens: Vec<u64>,
    timings: Option<Timings>,
    taken: Instant,
    kilobytes: f64,
    missed: bool,
}

/// One sheet in physical pixels, and the model of its strips.
struct Sheet {
    points: (f64, f64),
    left: f64,
    top: f64,
    wide: f64,
    tall: f64,
    strips: Rc<VecModel<StripData>>,
}

pub struct App {
    ui: slint::Weak<Gate>,
    pub engine: Sender<Msg>,
    screen: Sender<(Vec<Pending>, Instant)>,
    pub text: String,
    pub caret: usize,
    /// The number of the last edit of `text`, when the source editor owns it.
    pub edit: u64,
    /// The pixels per point of the pictures, when not those of the screen.
    pub density: Option<f64>,
    /// The key times of the edit that comes next.
    pub keys: Vec<Instant>,
    sheets: Vec<Sheet>,
    model: Rc<VecModel<SheetData>>,
    pub place: Option<Caret>,
    awaiting: Vec<Pending>,
    /// Waiting for pages that their layout brought into view.
    held_back: Vec<Pending>,
    /// The revision of the pictures on screen.
    revision: u32,
    /// The cross check reads the screen, and must see only the page change.
    pub hide_caret: bool,
    /// What the window reported while a benchmark ran.
    pub unfocused: u32,
}

thread_local! {
    static APP: RefCell<Option<App>> = const { RefCell::new(None) };
}

/// Run on the UI thread with the page. A callback that the page itself caused,
/// by setting the proxy, finds it busy and does nothing.
pub fn with_app<T>(run: impl FnOnce(&mut App) -> T) -> Option<T> {
    APP.with(|app| {
        let mut app = app.try_borrow_mut().ok()?;
        app.as_mut().map(run)
    })
}

fn millis(from: Instant, to: Instant) -> f64 {
    to.saturating_duration_since(from).as_secs_f64() * 1000.0
}

/// One change that waits for the frame that shows it.
pub trait Frame: Send + 'static {
    type Sample: Send + 'static;
    fn on_screen(self, presented: Instant, on_screen: Instant, report: &mut Report<Self::Sample>);
}

impl Frame for Pending {
    type Sample = Sample;

    fn on_screen(self, presented: Instant, on_screen: Instant, report: &mut Report) {
        report.tokens.extend(self.tokens);
        report.failure = report.failure.take().or(self.failure);
        let Some(timings) = self.timings else {
            return;
        };
        report.samples.extend(self.keys.iter().map(|&key| Sample {
            key,
            total: millis(key, on_screen),
            wait: millis(key, timings.started),
            compile: timings.compile,
            draw: timings.draw,
            other: timings.other,
            strips: timings.strips,
            back: millis(timings.done, self.taken),
            paint: millis(self.taken, presented),
            screen: millis(presented, on_screen),
            kilobytes: self.kilobytes,
            missed: self.missed,
        }));
    }
}

/// Hand a batch to the screen thread once its frame is drawn and presented:
/// called before the draw, what it posts runs after both.
pub fn presented<F: Frame>(batch: Vec<F>, screen: &Sender<(Vec<F>, Instant)>) {
    if batch.is_empty() {
        return;
    }
    let screen = screen.clone();
    let posted = slint::invoke_from_event_loop(move || {
        let presented = Instant::now();
        // The thread is gone only when the program is ending.
        let _ = screen.send((batch, presented));
    });
    if let Err(error) = posted {
        eprintln!("the event loop is gone: {error}");
    }
}

/// The thread that waits for the screen: a batch is on screen when a
/// `DwmFlush` that began after its frame was presented has returned.
pub fn screen_thread<F: Frame>(
    reports: Option<Sender<Report<F::Sample>>>,
) -> Sender<(Vec<F>, Instant)> {
    let (sender, frames) = channel::<(Vec<F>, Instant)>();
    std::thread::spawn(move || {
        while let Ok((batch, presented)) = frames.recv() {
            let failure = win32::dwm_flush()
                .err()
                .inspect(|error| eprintln!("{error}"));
            let on_screen = Instant::now();
            let mut report = Report {
                tokens: Vec::new(),
                samples: Vec::new(),
                presented,
                on_screen,
                failure,
            };
            for pending in batch {
                pending.on_screen(presented, on_screen, &mut report);
            }
            if let Some(reports) = &reports {
                // The receiver is gone only when the program is ending.
                let _ = reports.send(report);
            }
        }
    });
    sender
}

/// Connect the window to the page. `reports` hears of each picture on screen.
pub fn connect(ui: &Gate, root: std::path::PathBuf, reports: Option<Sender<Report>>) {
    let weak = ui.as_weak();
    let engine = super::worker::start(root, |mut answer| {
        let posted = slint::invoke_from_event_loop(move || {
            let marks = answer.marks.take();
            with_app(|app| app.take(answer));
            // After the page is done, so that neither finds the other busy.
            if let Some((edit, marks)) = marks {
                source::answered(edit, marks);
            }
        });
        if let Err(error) = posted {
            eprintln!("the event loop is gone: {error}");
        }
    });
    let model = Rc::new(VecModel::default());
    ui.global::<Page>().set_sheets(ModelRc::from(model.clone()));
    APP.with(|app| {
        *app.borrow_mut() = Some(App {
            ui: weak,
            engine,
            screen: screen_thread(reports),
            text: String::new(),
            caret: 0,
            edit: 0,
            density: None,
            keys: Vec::new(),
            sheets: Vec::new(),
            model,
            place: None,
            awaiting: Vec::new(),
            held_back: Vec::new(),
            revision: 0,
            hide_caret: false,
            unfocused: 0,
        });
    });

    let page = ui.global::<Page>();
    page.on_clicked(|page, x, y| {
        with_app(|app| app.click(page as u32, f64::from(x), f64::from(y)));
    });
    page.on_edited(|text, cursor| {
        with_app(|app| app.edited(&text, cursor as usize));
    });
    page.on_cursor_moved(|text, cursor| {
        with_app(|app| app.cursor_moved(&text, cursor as usize));
    });
    page.on_special(|name, cursor| {
        with_app(|app| app.special(&name, cursor as usize)).unwrap_or(false)
    });
    page.on_view_changed(|| {
        with_app(App::view_changed);
    });

    ui.window().on_winit_window_event(|_, event| {
        use winit::event::{Ime, WindowEvent};
        // The source editor, when there is one, has the keys.
        let composing = |text: &str| {
            if !source::composing(text) {
                with_app(|app| app.composing(text));
            }
        };
        match event {
            // This runs before the draw. What it posts runs after the draw and
            // the present have returned.
            WindowEvent::RedrawRequested => {
                with_app(App::drawing);
                source::drawing();
            }
            WindowEvent::Ime(Ime::Preedit(text, _)) => composing(text),
            WindowEvent::Ime(Ime::Commit(_) | Ime::Disabled) => composing(""),
            WindowEvent::Focused(false) => {
                with_app(|app| app.unfocused += 1);
            }
            _ => {}
        }
        EventResult::Propagate
    });
}

impl App {
    pub fn ui(&self) -> Gate {
        self.ui.unwrap()
    }

    fn factor(&self) -> f64 {
        f64::from(self.ui().window().scale_factor())
    }

    /// The pixels per point at which a picture pixel is a screen pixel, as the
    /// engine rounds it.
    pub fn screen_density(&self) -> f64 {
        (SCALE * self.factor() * 1000.0).round() / 1000.0
    }

    /// The pages in the window.
    fn view(&self) -> View {
        let ui = self.ui();
        let factor = self.factor();
        let start = -f64::from(ui.get_content_y()) * factor;
        let end = start + f64::from(ui.get_view_height()) * factor;
        let seen = |sheet: &Sheet| sheet.top + sheet.tall > start && sheet.top < end;
        let first = self.sheets.iter().position(seen);
        let last = self.sheets.iter().rposition(seen);
        View {
            first: first.unwrap_or(0) as u32,
            last: last.unwrap_or(1) as u32,
            density: self.density.unwrap_or_else(|| self.screen_density()),
        }
    }

    pub fn typeset(&mut self, token: Option<u64>) {
        let job = Job {
            source: self.text.clone(),
            caret: self.caret as u32,
            view: self.view(),
            keys: std::mem::take(&mut self.keys),
            tokens: token.into_iter().collect(),
            edit: self.edit,
        };
        self.send(Msg::Typeset(job));
    }

    pub fn look(&mut self, token: Option<u64>) {
        let view = self.view();
        self.send(Msg::Look {
            view,
            token,
            fill: false,
        });
    }

    /// Ask where the caret is on the shown page.
    pub fn caret_moved(&self) {
        self.send(Msg::Caret {
            offset: self.caret as u32,
        });
    }

    fn send(&self, message: Msg) {
        self.engine
            .send(message)
            .expect("the engine thread is alive");
    }

    /// Put the line of the caret into the proxy.
    pub fn show_line(&self) {
        let (start, end) = line_at(&self.text, self.caret);
        let ui = self.ui();
        ui.invoke_set_proxy(self.text[start..end].into(), (self.caret - start) as i32);
    }

    fn edited(&mut self, proxy: &str, cursor: usize) {
        let (start, end) = line_at(&self.text, self.caret);
        let Some(edit) = difference(&self.text[start..end], proxy) else {
            return;
        };
        self.text
            .replace_range(start + edit.start..start + edit.end, &edit.insert);
        self.caret = start + cursor;
        if self.keys.is_empty() {
            self.keys.push(Instant::now());
        }
        self.typeset(None);
    }

    fn cursor_moved(&mut self, proxy: &str, cursor: usize) {
        let (start, end) = line_at(&self.text, self.caret);
        // A change of the text comes to `edited`, which follows.
        if proxy != &self.text[start..end] || self.caret == start + cursor {
            return;
        }
        self.caret = start + cursor;
        self.send(Msg::Caret {
            offset: self.caret as u32,
        });
    }

    fn special(&mut self, name: &str, cursor: usize) -> bool {
        let (start, end) = line_at(&self.text, self.caret);
        self.caret = start + cursor.min(end - start);
        match name {
            "enter" => {
                self.text.insert(self.caret, '\n');
                self.caret += 1;
            }
            "up" | "down" => {
                let column = self.text[start..self.caret].chars().count();
                let other = if name == "up" {
                    (start > 0).then(|| line_at(&self.text, start - 1))
                } else {
                    (end < self.text.len()).then(|| line_at(&self.text, end + 1))
                };
                if let Some(other) = other {
                    self.caret = at_column(&self.text, other, column);
                    self.show_line();
                    self.send(Msg::Caret {
                        offset: self.caret as u32,
                    });
                }
                return true;
            }
            "backspace" if self.caret == start && start > 0 => {
                self.text.remove(start - 1);
                self.caret = start - 1;
            }
            "delete" if self.caret == end && end < self.text.len() => {
                self.text.remove(end);
            }
            _ => return false,
        }
        self.show_line();
        self.keys.push(Instant::now());
        self.typeset(None);
        true
    }

    fn click(&mut self, page: u32, x: f64, y: f64) {
        let Some(sheet) = self.sheets.get(page as usize) else {
            return;
        };
        let per_point = sheet.wide / self.factor() / sheet.points.0;
        self.send(Msg::Hit {
            revision: self.revision,
            page,
            x: x / per_point,
            y: y / per_point,
        });
    }

    fn composing(&mut self, text: &str) {
        self.ui().global::<Page>().set_composing(text.into());
    }

    fn view_changed(&mut self) {
        let points: Vec<(f64, f64)> = self.sheets.iter().map(|sheet| sheet.points).collect();
        self.lay_out(&points);
        self.place_caret();
        self.look(None);
    }

    /// Sheets of these sizes in points, one under another, on whole pixels.
    fn lay_out(&mut self, points: &[(f64, f64)]) {
        let ui = self.ui();
        let factor = self.factor();
        let density = self.screen_density() as f32;
        let gap = (GAP * factor).round();
        let room = f64::from(ui.get_view_width()) * factor;
        let mut top = gap;
        for (index, &(width, height)) in points.iter().enumerate() {
            // Rounded as `typst-render` rounds a picture.
            let wide = f64::from((density * width as f32).round());
            let tall = f64::from((density * height as f32).round());
            let left = ((room - wide) / 2.0).floor().max(gap);
            if index == self.sheets.len() {
                self.sheets.push(Sheet {
                    points: (width, height),
                    left,
                    top,
                    wide,
                    tall,
                    strips: Rc::default(),
                });
            }
            let sheet = &mut self.sheets[index];
            (sheet.points, sheet.left, sheet.top) = ((width, height), left, top);
            (sheet.wide, sheet.tall) = (wide, tall);
            let data = SheetData {
                left: (left / factor) as f32,
                top: (top / factor) as f32,
                wide: (wide / factor) as f32,
                tall: (tall / factor) as f32,
                strips: ModelRc::from(sheet.strips.clone()),
            };
            match self.model.row_data(index) {
                Some(old) if old == data => {}
                Some(_) => self.model.set_row_data(index, data),
                None => self.model.push(data),
            }
            top += tall + gap;
        }
        while self.sheets.len() > points.len() {
            self.sheets.pop();
            self.model.remove(self.sheets.len());
        }
        ui.global::<Page>()
            .set_content_height((top / factor) as f32);
    }

    /// Put the caret and the proxy where the place says.
    fn place_caret(&mut self) {
        let ui = self.ui();
        let factor = self.factor();
        let page = ui.global::<Page>();
        let Some((place, sheet)) = self
            .place
            .and_then(|place| Some((place, self.sheets.get(place.page as usize)?)))
        else {
            page.set_caret_visible(false);
            return;
        };
        let per_point = sheet.wide / sheet.points.0;
        let whole = |physical: f64| (physical.round() / factor) as f32;
        page.set_caret_x(whole(sheet.left + place.x * per_point));
        page.set_caret_y(whole(sheet.top + (place.y - 0.85 * place.size) * per_point));
        page.set_caret_height(whole(1.1 * place.size * per_point));
        page.set_caret_visible(!self.hide_caret);
    }

    pub fn scroll_to_caret(&mut self) {
        let ui = self.ui();
        if self.place.is_none() {
            return;
        }
        let at = f64::from(ui.global::<Page>().get_caret_y());
        let height = f64::from(ui.get_view_height());
        let start = -f64::from(ui.get_content_y());
        if at < start + 40.0 || at > start + height - 40.0 {
            let end = f64::from(ui.global::<Page>().get_content_height()) - height;
            let to = (at - height / 2.0).clamp(0.0, end.max(0.0));
            ui.set_content_y(-to.round() as f32);
            self.look(None);
        }
    }

    /// Put an answer of the engine on screen.
    fn take(&mut self, answer: Answer) {
        let taken = Instant::now();
        let ui = self.ui();
        let factor = self.factor();
        if let Some(message) = &answer.message {
            ui.set_message(message.into());
        }
        if let Some(points) = &answer.pages {
            self.revision = answer.revision;
            self.lay_out(points);
        }
        for &page in &answer.dropped {
            if let Some(sheet) = self.sheets.get(page as usize) {
                sheet.strips.set_vec(Vec::new());
            }
        }
        let mut kilobytes = 0.0;
        for update in answer.sheets {
            let Some(sheet) = self.sheets.get(update.page as usize) else {
                continue;
            };
            let down = sheet.tall / f64::from(update.height);
            let edge = |row: u32| (f64::from(row.min(update.height)) * down).round();
            if sheet.strips.row_count() != update.count {
                sheet
                    .strips
                    .set_vec(vec![StripData::default(); update.count]);
            }
            for (index, buffer) in update.strips {
                kilobytes += buffer.as_bytes().len() as f64 / 1024.0;
                let row = index as u32 * update.rows;
                let (from, to) = (edge(row), edge(row + update.rows));
                sheet.strips.set_row_data(
                    index,
                    StripData {
                        picture: Image::from_rgba8_premultiplied(buffer),
                        top: (from / factor) as f32,
                        size: ((to - from) / factor) as f32,
                    },
                );
            }
        }
        let moved = answer.caret.is_some();
        if let Some(place) = answer.caret {
            self.place = place;
        }
        self.place_caret();
        if moved {
            self.scroll_to_caret();
        }
        if answer.stale_click {
            ui.set_message(OLD_PAGE.into());
        }
        if let Some(clicked) = answer.hit {
            self.follow(clicked);
        }
        let failure = answer.message.filter(|message| !message.is_empty());
        if answer.timings.is_some() || !answer.tokens.is_empty() || !answer.keys.is_empty() {
            let pending = Pending {
                failure,
                keys: answer.keys,
                tokens: answer.tokens,
                timings: answer.timings,
                taken,
                kilobytes,
                missed: false,
            };
            // A compile can bring a page into the window that its request did
            // not cover. The sample ends on the frame that shows it.
            if answer.pages.is_some() && self.lacking() {
                let view = self.view();
                self.send(Msg::Look {
                    view,
                    token: None,
                    fill: true,
                });
                self.held_back.push(pending);
            } else {
                self.await_frame(pending);
            }
        }
        if answer.filled {
            for mut pending in std::mem::take(&mut self.held_back) {
                pending.kilobytes += kilobytes;
                self.await_frame(pending);
            }
        }
    }

    fn lacking(&self) -> bool {
        let view = self.view();
        let caret = self.place.map(|place| place.page);
        lacks_picture((view.first, view.last), caret, |page| {
            let sheet = self.sheets.get(page as usize)?;
            Some(sheet.strips.row_count() > 0)
        })
    }

    /// Do what a click found.
    fn follow(&mut self, clicked: Clicked) {
        let ui = self.ui();
        let hit = clicked.hit;
        if let Some(file) = hit.file {
            ui.set_message(format!("Text from {file}").into());
        } else if let Some(link) = hit.link {
            ui.set_message(format!("Link to {link}").into());
        } else if let Some(target) = hit.target {
            if let Some(sheet) = self.sheets.get(target.page as usize) {
                let per_point = sheet.wide / sheet.points.0;
                let to = (sheet.top + target.y * per_point) / self.factor() - 40.0;
                ui.set_content_y(-to.max(0.0).round() as f32);
                self.look(None);
            }
        } else if let Some(offset) = hit.offset {
            let Some(at) = click_target(offset as usize, &clicked.source, &self.text) else {
                ui.set_message(OLD_PAGE.into());
                return;
            };
            self.caret = at;
            self.show_line();
            self.send(Msg::Caret { offset: at as u32 });
        }
    }

    /// What a run that stopped was waiting for.
    pub fn waiting(&self) -> String {
        format!(
            "{} pictures wait for a frame and {} for a page",
            self.awaiting.len(),
            self.held_back.len()
        )
    }

    fn await_frame(&mut self, mut pending: Pending) {
        pending.missed = self.lacking();
        self.awaiting.push(pending);
        // A letter may change no pixel, a space at a line end for one.
        self.ui().window().request_redraw();
    }

    /// Ask for one frame and report it, to see how often frames come.
    pub fn force_frame(&mut self, token: u64) {
        self.await_frame(Pending {
            failure: None,
            keys: Vec::new(),
            tokens: vec![token],
            timings: None,
            taken: Instant::now(),
            kilobytes: 0.0,
            missed: false,
        });
    }

    fn drawing(&mut self) {
        presented(std::mem::take(&mut self.awaiting), &self.screen);
    }
}
