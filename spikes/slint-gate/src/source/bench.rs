//! `--source --bench`: the source editor typed into by itself, by the method of
//! `crate::bench`, with error marks on. And `--source --keys`.

use std::cell::Cell;
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use slint::ComponentHandle;

use super::{Sample, with_editor};
use crate::bench::{
    BURST, CROSS, LETTERS, Letter, PATIENCE, PHRASE, PLACES, Run, Stage, WARM_UP, cell, number,
    on_app, on_ui, table,
};
use crate::page::view::Report;
use crate::{Code, fixture, keys};

/// A note: a snippet put right after the caret's place, in the same paragraph,
/// and the text that its mark has to cover.
struct Note {
    name: &'static str,
    snippet: &'static str,
    marked: &'static str,
    error: bool,
}

const NOTES: [Note; 2] = [
    Note {
        name: "warnings, page live",
        snippet: " #text(font: \"nie ma\")[ten krój nie istnieje]",
        marked: "\"nie ma\"",
        error: false,
    },
    Note {
        name: "an error",
        snippet: " #nie_ma_takiej_zmiennej ",
        marked: "nie_ma_takiej_zmiennej",
        error: true,
    },
];

const STAGES: [Stage<Sample>; 13] = [
    ("**Total, to the screen**", |s| s.total),
    ("**Our part, to presented**", |s| s.ours),
    ("Wait for the UI thread", |s| s.waited),
    ("Slint, to the document", |s| s.to_document),
    ("Edit and parse", |s| s.edit),
    ("Colours", |s| s.colours),
    ("Wrap and shape", |s| s.shape),
    ("Draw the rows", |s| s.draw),
    ("Hand over", |s| s.hand),
    ("Upload and draw, to presented", |s| s.paint),
    ("Wait for the screen", |s| s.screen),
    ("New row pictures, KB", |s| s.kilobytes),
    ("New row pictures", |s| s.pictures),
];

impl Letter for Sample {
    fn key(&self) -> Instant {
        self.key
    }

    fn note(key: Instant) -> Option<usize> {
        with_editor(|editor| {
            editor.keys.push((key, Instant::now()));
            editor.doc.text().len()
        })
    }

    fn length() -> Option<usize> {
        with_editor(|editor| editor.doc.text().len())
    }

    fn force_frame(token: u64) -> Option<()> {
        with_editor(|editor| editor.force_frame(token))
    }

    fn hide_caret(hidden: bool, token: u64) -> Option<()> {
        with_editor(|editor| {
            editor.set_hidden_caret(hidden);
            editor.force_frame(token);
        })
    }

    fn caret() -> Option<(f32, f32, f32)> {
        with_editor(|editor| {
            let ui = editor.ui();
            let code = ui.global::<Code>();
            (
                code.get_caret_x(),
                code.get_caret_y(),
                code.get_row_height(),
            )
        })
    }

    fn waiting() -> Option<String> {
        with_editor(|editor| format!("{} pictures wait for a frame", editor.awaiting.len()))
    }
}

fn start(reports: Receiver<Report<Sample>>) -> Result<Run<Sample>, String> {
    Run::new(reports, |ui| ui.invoke_focus_source_proxy())
}

/// The fixture with `snippet` after the place, and the caret before it.
fn load(
    run: &mut Run<Sample>,
    density: Option<f64>,
    after: &'static str,
    snippet: &'static str,
) -> Result<(), String> {
    run.settle_ui(move |token| {
        with_editor(|editor| {
            let mut text = fixture();
            let at = text.find(after).expect("the fixture has the place") + after.len();
            text.insert_str(at, snippet);
            editor.load(&text, at, density);
            editor.force_frame(token);
        })
    })?;
    idle(run)
}

/// Wait until the engine has answered the newest text, and its marks are on
/// screen.
fn idle(run: &mut Run<Sample>) -> Result<(), String> {
    let since = Instant::now();
    while !on_ui(|| with_editor(|editor| editor.marked == editor.doc.number()))?
        .ok_or("the editor is busy")?
    {
        if since.elapsed() > PATIENCE {
            return Err("the engine did not answer the newest text".to_string());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    run.settle_ui(Sample::force_frame)?;
    Ok(())
}

fn check_mark(note: &'static Note) -> Result<(), String> {
    on_ui(|| with_editor(|editor| editor.shows_mark(note.marked, note.error)))?
        .ok_or("the editor is busy")?
}

fn paragraph_rows() -> Result<usize, String> {
    on_ui(|| with_editor(|editor| editor.paragraph_rows()))?
        .ok_or_else(|| "the editor is busy".to_string())
}

fn compare() -> Result<(usize, usize), String> {
    let text = on_app(|app| app.text.clone())?;
    on_ui(move || with_editor(|editor| editor.compare(&text)))?.ok_or("the editor is busy")?
}

/// 0 to 14 ms from a fixed seed: 100 ms is 7.5 frames of a 75 Hz screen, and
/// would meet only two phases of it.
fn late(seed: &Cell<u64>) -> Duration {
    let next = seed
        .get()
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1);
    seed.set(next);
    Duration::from_micros((next >> 33) % 14_001)
}

fn one_note(
    run: &mut Run<Sample>,
    density: Option<f64>,
    note: &'static Note,
    out: &mut String,
) -> Result<(), String> {
    let phrase: Vec<char> = PHRASE.chars().cycle().take(LETTERS).collect();
    let seed = Cell::new(1);
    let mut singles = Vec::new();
    let mut bursts = Vec::new();
    let mut lines = Vec::new();
    for (name, after) in PLACES {
        load(run, density, after, note.snippet)?;
        for letter in WARM_UP.chars() {
            run.letter(letter)?;
        }
        idle(run)?;
        check_mark(note)?;
        let before = paragraph_rows()?;
        eprintln!("{}: {name}", note.name);

        let mut single = Vec::new();
        for &letter in &phrase {
            single.push(run.letter(letter)?);
        }
        singles.push((format!("{name} place"), single));
        bursts.push((format!("{name} place"), run.burst(&phrase, || late(&seed))?));
        idle(run)?;
        check_mark(note)?;
        let cross = cell(&run.cross_check()?);
        idle(run)?;
        let (differ, rows) = compare()?;
        lines.push(format!(
            "- {name} place: the paragraph had {before} rows after the warm up and {} at the end. \
             Cross check, {CROSS} letters, key press to changed pixels read from the screen: \
             {cross}. {differ} of {rows} rows differ from a fresh build, and the page was given the \
             same text.",
            paragraph_rows()?,
        ));
    }
    let _ = writeln!(out, "\n### Note with {}\n", note.name);
    let _ = writeln!(out, "Single letters.\n");
    table(out, &STAGES, &singles);
    let _ = writeln!(out, "\nBurst of {BURST} letters, 10 a second.\n");
    table(out, &STAGES, &bursts);
    let _ = writeln!(out, "\n{}", lines.join("\n"));
    Ok(())
}

pub fn run(
    reports: Receiver<Report<Sample>>,
    density: Option<f64>,
    out: Option<PathBuf>,
) -> Result<(), String> {
    let mut run = start(reports)?;
    load(&mut run, density, PLACES[0].1, "")?;
    let frames = run.frames()?;
    let densities = match density {
        Some(density) => vec![Some(density)],
        None => vec![None, Some(2.0)],
    };
    let mut text = String::new();
    // What one read of the area around the caret costs.
    let read = read_time(run.window)?;
    for density in densities {
        load(&mut run, density, PLACES[0].1, "")?;
        let shown = match density {
            Some(density) => density,
            None => on_app(|app| app.screen_density())?,
        };
        let factor = on_ui(|| with_editor(|editor| editor.factor()))?.ok_or("busy")?;
        let _ = writeln!(
            text,
            "\n## At {shown} pixels per point, {factor} pixels per logical pixel\n"
        );
        text.push_str("All times are milliseconds, median / 95th percentile / maximum.\n");
        let seed = Cell::new(1);
        let (mut ours, mut total) = (Vec::new(), Vec::new());
        for _ in PLACES {
            for frame in run.empty_burst(|| late(&seed))? {
                ours.push(frame.0);
                total.push(frame.1);
            }
        }
        let _ = writeln!(
            text,
            "\n- {} frames that show nothing new, asked for at the moments of the burst while the \
             engine rests: to presented {}, to the screen {}.",
            total.len(),
            cell(&ours),
            cell(&total),
        );
        for note in &NOTES {
            one_note(&mut run, density, note, &mut text)?;
        }
    }
    let (size, factor, unfocused) = on_app(|app| {
        let ui = app.ui();
        (
            ui.window().size(),
            ui.window().scale_factor(),
            app.unfocused,
        )
    })?;
    let family = on_ui(|| with_editor(|editor| editor.family()))?.ok_or("busy")?;
    let header = format!(
        "## The window\n\n- Inner size {} x {} physical pixels, scale factor {factor}, the source \
         editor on the left half.\n\
         - Font: {family}.\n\
         - Forced redraws came every {} ms (median of 60).\n\
         - One read of 120 logical pixels around the caret from the screen took {} ms (median of \
         45).\n\
         - Not in front at {} checks, lost the focus {unfocused} times.\n\
         - Keys typed by someone else, in no table: {}.\n",
        size.width,
        size.height,
        number(frames),
        number(read),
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

/// The median time of one read of the area the cross check watches.
fn read_time(window: isize) -> Result<f64, String> {
    let (width, height) = on_ui(|| {
        let factor = with_editor(|editor| editor.ui().window().scale_factor())?;
        let (_, _, tall) = Sample::caret()?;
        Some(((120.0 * factor) as i32, ((tall + 8.0) * factor) as i32))
    })?
    .ok_or("the editor is busy")?;
    let (left, top) = crate::win32::to_screen(window, 0, 0)?;
    let mut times = Vec::new();
    for _ in 0..CROSS {
        let started = Instant::now();
        crate::win32::screen_pixels(left, top, width, height)?;
        times.push(started.elapsed().as_secs_f64() * 1000.0);
    }
    Ok(crate::stats::spread(&times).median)
}

/// The phrase check of `--keys`, into the source editor.
pub fn keys(reports: Receiver<Report<Sample>>) -> Result<(), String> {
    let mut run = start(reports)?;
    load(&mut run, None, keys::PLACE, "")?;
    keys::phrase(run.window, || {
        on_ui(|| with_editor(|editor| (editor.doc.text().to_string(), editor.doc.caret)))?
            .ok_or_else(|| "the editor is busy".to_string())
    })
}
