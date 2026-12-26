//! `--bench`: types by itself and measures, by the method of Task 2a of spec
//! 0027. It runs on its own thread and asks the UI thread to do each step.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use slint::ComponentHandle;
use slint::platform::WindowEvent;

use crate::page::view::{App, Report, Sample, with_app};
use crate::page::worker::Msg;
use crate::stats::spread;
use crate::{Page, fixture, win32};

const PLACES: [(&str, &str); 3] = [
    ("first", "Notatki z całego semestru"),
    ("middle", "W części 11.1 "),
    ("last", "Koniec notatek. "),
];
const WARM_UP: &str = "rozgrzewka ";
const PHRASE: &str = "zażółć gęślą jaźń ";
const LETTERS: usize = 240;
const BURST: usize = 60;
const CROSS: usize = 45;
const PATIENCE: Duration = Duration::from_secs(30);

/// Run on the UI thread and wait for the answer.
pub fn on_ui<T: Send + 'static>(run: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    let (sender, answer) = channel();
    slint::invoke_from_event_loop(move || {
        // The receiver gives up only when the run fails.
        let _ = sender.send(run());
    })
    .map_err(|error| error.to_string())?;
    answer
        .recv_timeout(PATIENCE)
        .map_err(|_| "the UI thread did not answer".to_string())
}

pub fn on_app<T: Send + 'static>(
    run: impl FnOnce(&mut App) -> T + Send + 'static,
) -> Result<T, String> {
    on_ui(move || with_app(run))?.ok_or_else(|| "the page is busy".to_string())
}

/// One key as Slint gets it, to the focused proxy. Answers with its time.
fn type_letter(letter: char) -> Result<Instant, String> {
    on_ui(move || {
        let (ui, before) = with_app(|app| (app.ui(), app.text.len())).ok_or("the page is busy")?;
        let key = Instant::now();
        with_app(|app| app.keys.push(key));
        let text = slint::SharedString::from(letter);
        ui.window()
            .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        ui.window()
            .dispatch_event(WindowEvent::KeyReleased { text });
        if with_app(|app| app.text.len()) != Some(before + letter.len_utf8()) {
            return Err(format!("{letter:?} did not reach the document"));
        }
        Ok(key)
    })?
}

pub struct Run {
    reports: Receiver<Report>,
    pub window: isize,
    token: u64,
    /// Checks that found the window not in front.
    hidden: u32,
    /// Samples of keys this run did not type.
    strange: usize,
}

impl Run {
    pub fn new(reports: Receiver<Report>) -> Result<Self, String> {
        let window = on_app(|app| win32::window_of(app.ui().window()))?
            .ok_or("there is no window handle")?;
        on_ui(move || win32::bring_to_front(window))?;
        std::thread::sleep(Duration::from_millis(500));
        if !win32::is_front(window) {
            return Err("BLOCKED: the window could not come to the front".to_string());
        }
        on_ui(|| with_app(|app| app.ui().invoke_focus_proxy()))?;
        Ok(Self {
            reports,
            window,
            token: 0,
            hidden: 0,
            strange: 0,
        })
    }

    fn report(&mut self) -> Result<Report, String> {
        let report = self.reports.recv_timeout(PATIENCE).map_err(|_| {
            let state = on_app(|app| app.waiting()).unwrap_or_else(|error| error);
            format!("no picture came to the screen: {state}")
        })?;
        match &report.failure {
            Some(failure) => Err(format!("a sample cannot be counted: {failure}")),
            None => Ok(report),
        }
    }

    /// Ask for something and wait until it is on screen.
    fn settle(
        &mut self,
        ask: impl FnOnce(&mut App, u64) + Send + 'static,
    ) -> Result<Report, String> {
        self.token += 1;
        let token = self.token;
        on_app(move |app| ask(app, token))?;
        loop {
            let report = self.report()?;
            // The letters of this run were waited for before.
            self.strange += report.samples.len();
            if report.tokens.contains(&token) {
                return Ok(report);
            }
        }
    }

    /// Wait until the letters typed at these times are on screen. A key of
    /// someone else must not count as one of them: the run would then stay a
    /// letter ahead of the screen.
    fn samples(&mut self, mut keys: Vec<Instant>) -> Result<Vec<Sample>, String> {
        let mut samples = Vec::new();
        while !keys.is_empty() {
            let (own, strange) = own(&mut keys, self.report()?.samples);
            samples.extend(own);
            self.strange += strange;
        }
        Ok(samples)
    }

    fn letter(&mut self, letter: char) -> Result<Sample, String> {
        self.check_front();
        let key = type_letter(letter)?;
        Ok(self.samples(vec![key])?[0])
    }

    fn check_front(&mut self) {
        if !win32::is_front(self.window) {
            self.hidden += 1;
        }
    }

    /// Put the caret after `text` and bring it into the window.
    pub fn go_to(&mut self, text: &'static str) -> Result<(), String> {
        self.settle(move |app, token| {
            let at = app.text.find(text).expect("the fixture has the place");
            app.caret = at + text.len();
            app.show_line();
            app.typeset(Some(token));
        })?;
        self.settle(|app, token| {
            app.scroll_to_caret();
            app.look(Some(token));
        })?;
        Ok(())
    }

    /// The fixture as it is, at this density.
    pub fn load(&mut self, density: Option<f64>) -> Result<(), String> {
        self.settle(move |app, token| {
            app.density = density;
            app.text = fixture();
            app.caret = 0;
            app.ui().set_content_y(0.0);
            app.show_line();
            app.typeset(Some(token));
        })?;
        Ok(())
    }

    /// The median time between forced frames.
    fn frames(&mut self) -> Result<f64, String> {
        let mut presented = Vec::new();
        for _ in 0..61 {
            presented.push(self.settle(App::force_frame)?.presented);
        }
        let gaps: Vec<f64> = presented
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).as_secs_f64() * 1000.0)
            .collect();
        Ok(spread(&gaps).median)
    }

    /// From a key press until the screen itself shows other pixels around the
    /// caret.
    fn cross_check(&mut self) -> Result<Vec<f64>, String> {
        // The caret moves with each letter. Without it, what changes on the
        // screen is the page.
        self.hide_caret(true)?;
        let times = self.watch_the_screen();
        self.hide_caret(false)?;
        times
    }

    fn hide_caret(&mut self, hidden: bool) -> Result<(), String> {
        self.settle(move |app, token| {
            app.hide_caret = hidden;
            app.look(Some(token));
        })?;
        Ok(())
    }

    fn watch_the_screen(&mut self) -> Result<Vec<f64>, String> {
        let letters = PHRASE.chars().filter(|c| *c != ' ').cycle().take(CROSS);
        let mut times = Vec::new();
        for letter in letters {
            self.check_front();
            let window = self.window;
            let (left, top, width, height) = on_app(move |app| {
                let ui = app.ui();
                let factor = f64::from(ui.window().scale_factor());
                let page = ui.global::<Page>();
                let pixels = |logical: f32| (f64::from(logical) * factor) as i32;
                let (left, top) = win32::to_screen(
                    window,
                    pixels(page.get_caret_x() - 60.0),
                    pixels(page.get_caret_y() + ui.get_content_y() - 4.0),
                )?;
                Ok::<_, String>((
                    left,
                    top,
                    pixels(120.0),
                    pixels(page.get_caret_height() + 8.0),
                ))
            })??;
            std::thread::sleep(Duration::from_millis(60));
            let before = win32::screen_pixels(left, top, width, height)?;
            let key = type_letter(letter)?;
            while win32::screen_pixels(left, top, width, height)? == before {
                if key.elapsed() > Duration::from_secs(5) {
                    return Err("the screen around the caret did not change".to_string());
                }
            }
            times.push(key.elapsed().as_secs_f64() * 1000.0);
            self.samples(vec![key])?;
        }
        Ok(times)
    }

    fn verify(&mut self) -> Result<String, String> {
        let engine = on_app(|app| app.engine.clone())?;
        let (reply, answer) = channel();
        engine
            .send(Msg::Verify { reply })
            .map_err(|error| error.to_string())?;
        answer
            .recv_timeout(PATIENCE)
            .map_err(|_| "no comparison came".to_string())
    }
}

/// Take the samples of the keys in `waiting`, and those keys off the list.
/// The number is that of samples of keys this run did not type.
fn own(waiting: &mut Vec<Instant>, samples: Vec<Sample>) -> (Vec<Sample>, usize) {
    let all = samples.len();
    let mut own = samples;
    own.retain(|sample| {
        let at = waiting.iter().position(|key| *key == sample.key);
        at.map(|at| waiting.remove(at)).is_some()
    });
    let strange = all - own.len();
    (own, strange)
}

type Stage = (&'static str, fn(&Sample) -> f64);

const STAGES: [Stage; 10] = [
    ("**Total**", |s| s.total),
    ("Waiting for an earlier compile", |s| s.wait),
    ("Compile", |s| s.compile),
    ("Hash, draw and compare", |s| s.draw),
    ("Other Rust", |s| s.other),
    ("Strips, patching and copying", |s| s.strips),
    ("Back to the UI thread", |s| s.back),
    ("Upload and draw, to presented", |s| s.paint),
    ("Wait for the screen", |s| s.screen),
    ("Changed strips, KB", |s| s.kilobytes),
];

fn number(value: f64) -> String {
    if value >= 10.0 {
        format!("{value:.0}")
    } else {
        format!("{value:.1}")
    }
}

fn cell(values: &[f64]) -> String {
    let spread = spread(values);
    format!(
        "{} / {} / {}",
        number(spread.median),
        number(spread.p95),
        number(spread.max)
    )
}

/// A table of the stages: one column for each place and one for all.
fn table(out: &mut String, columns: &[(String, Vec<Sample>)]) {
    let all: Vec<Sample> = columns.iter().flat_map(|c| c.1.iter().copied()).collect();
    out.push_str("| Stage |");
    for (name, _) in columns {
        let _ = write!(out, " {name} |");
    }
    let _ = writeln!(out, " All {} |", all.len());
    out.push_str(&"|---".repeat(columns.len() + 2));
    out.push_str("|\n");
    for (name, value) in STAGES {
        let _ = write!(out, "| {name} |");
        for samples in columns.iter().map(|c| &c.1).chain([&all]) {
            let values: Vec<f64> = samples.iter().map(value).collect();
            let _ = write!(out, " {} |", cell(&values));
        }
        out.push('\n');
    }
}

fn one_density(run: &mut Run, density: Option<f64>, out: &mut String) -> Result<(), String> {
    run.load(density)?;
    let shown = match density {
        Some(density) => density,
        None => on_app(|app| app.screen_density())?,
    };
    let mut singles = Vec::new();
    let mut bursts = Vec::new();
    let mut checks = BTreeMap::new();
    let phrase: Vec<char> = PHRASE.chars().cycle().take(LETTERS).collect();
    for (name, after) in PLACES {
        run.go_to(after)?;
        for letter in WARM_UP.chars() {
            run.letter(letter)?;
        }
        let page = on_app(|app| app.place.map_or(0, |place| place.page + 1))?;
        let heading = format!("{name} page ({page})");
        eprintln!("density {shown}: {heading}");

        let mut single = Vec::new();
        for &letter in &phrase {
            single.push(run.letter(letter)?);
        }
        singles.push((heading.clone(), single));

        let mut keys = Vec::new();
        let start = Instant::now();
        for (index, &letter) in phrase.iter().take(BURST).enumerate() {
            let due = start + Duration::from_millis(100) * index as u32;
            std::thread::sleep(due.saturating_duration_since(Instant::now()));
            run.check_front();
            keys.push(type_letter(letter)?);
        }
        bursts.push((heading, run.samples(keys)?));

        if name == "last" {
            checks.insert("cross", cell(&run.cross_check()?));
        }
    }
    let missed = singles
        .iter()
        .chain(&bursts)
        .flat_map(|c| &c.1)
        .filter(|sample| sample.missed)
        .count();

    let _ = writeln!(out, "\n## At {shown} pixels per point\n");
    out.push_str("All times are milliseconds, median / 95th percentile / maximum.\n\n");
    out.push_str("### Single letters\n\n");
    table(out, &singles);
    out.push_str("\n### Burst of 10 letters a second\n\n");
    table(out, &bursts);
    let _ = writeln!(
        out,
        "\n- Cross check, {CROSS} letters on the last page, key press to changed pixels read from \
         the screen: {}",
        checks.get("cross").map_or("not run", String::as_str)
    );
    let _ = writeln!(
        out,
        "- Samples with a page in view left without a picture: {missed}"
    );
    let _ = writeln!(
        out,
        "- Strips held for the pages in view against whole pictures: {}",
        run.verify()?
    );
    Ok(())
}

pub fn run(
    reports: Receiver<Report>,
    density: Option<f64>,
    out: Option<PathBuf>,
) -> Result<(), String> {
    let mut run = Run::new(reports)?;
    run.load(density)?;
    let frames = run.frames()?;
    let mut text = String::new();
    let densities = match density {
        Some(density) => vec![Some(density)],
        None => vec![None, Some(2.0)],
    };
    for density in densities {
        one_density(&mut run, density, &mut text)?;
    }
    let (size, factor, unfocused, pages) = on_app(|app| {
        let window = app.ui();
        let window = window.window();
        (
            window.size(),
            window.scale_factor(),
            app.unfocused,
            slint::Model::row_count(&app.ui().global::<Page>().get_sheets()),
        )
    })?;
    let header = format!(
        "## The window\n\n- Inner size {} x {} physical pixels, scale factor {factor}, {pages} pages.\n\
         - Forced redraws came every {} ms (median of 60).\n\
         - Not in front at {} checks, lost the focus {unfocused} times.\n\
         - Keys typed by someone else, in no table: {}.\n",
        size.width,
        size.height,
        number(frames),
        run.hidden,
        run.strange,
    );
    let report = format!("{header}{text}");
    println!("{report}");
    if let Some(path) = out {
        std::fs::write(&path, &report).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(key: Instant) -> Sample {
        Sample {
            key,
            total: 0.0,
            wait: 0.0,
            compile: 0.0,
            draw: 0.0,
            other: 0.0,
            strips: 0.0,
            back: 0.0,
            paint: 0.0,
            screen: 0.0,
            kilobytes: 0.0,
            missed: false,
        }
    }

    fn keys(samples: &[Sample]) -> Vec<Instant> {
        samples.iter().map(|sample| sample.key).collect()
    }

    #[test]
    fn a_key_typed_by_someone_else_does_not_stand_in_for_a_letter() {
        let stranger = Instant::now();
        let letter = stranger + Duration::from_millis(5);
        let mut waiting = vec![letter];

        let (samples, strange) = own(&mut waiting, vec![sample(stranger)]);
        assert_eq!((keys(&samples), strange), (vec![], 1));
        assert_eq!(waiting, [letter]);

        let (samples, strange) = own(&mut waiting, vec![sample(letter)]);
        assert_eq!((keys(&samples), strange), (vec![letter], 0));
        assert!(waiting.is_empty());
    }

    #[test]
    fn letters_that_came_in_one_picture_are_all_taken() {
        let first = Instant::now();
        let [stranger, second, third] = [1, 2, 3].map(|ms| first + Duration::from_millis(ms));
        let mut waiting = vec![first, second, third];

        let (samples, strange) = own(
            &mut waiting,
            vec![sample(first), sample(stranger), sample(second)],
        );
        assert_eq!((keys(&samples), strange), (vec![first, second], 1));
        assert_eq!(waiting, [third]);
    }
}
