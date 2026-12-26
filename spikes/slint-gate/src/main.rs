//! The page prototype of spec 0028, task 2. A throwaway: the note is held in
//! memory, its folder is an empty temporary one, and nothing is ever saved.
//!
//! `slint-gate [--density 2]` is for a person to try. `--bench [--density
//! 1.333|2] [--out <file.md>]` types by itself and measures. `--keys` sends
//! real keys. `--probe <process id> [--out <file>]` times real keys to the
//! window of another process from outside. `--source` puts the source editor
//! of task 3 beside the page, and `--bench` and `--keys` then use that.

mod bench;
mod keys;
mod page;
mod probe;
mod source;
mod stats;
mod win32;

use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

slint::include_modules!();

/// The heavy note, with the line breaks CodeMirror gave it in Task 2a.
fn fixture() -> String {
    include_str!("../../../src-tauri/fixtures/heavy-30-pages.typ").replace("\r\n", "\n")
}

#[derive(Default)]
struct Args {
    bench: bool,
    keys: bool,
    source: bool,
    probe: Option<u32>,
    density: Option<f64>,
    out: Option<PathBuf>,
}

fn arguments() -> Result<Args, String> {
    let mut args = Args::default();
    let mut words = std::env::args().skip(1);
    while let Some(word) = words.next() {
        match word.as_str() {
            "--bench" => args.bench = true,
            "--keys" => args.keys = true,
            "--source" => args.source = true,
            "--probe" => {
                let value = words.next().and_then(|v| v.parse().ok());
                args.probe = Some(value.ok_or("--probe needs a process id")?);
            }
            "--density" => {
                let value = words.next().and_then(|v| v.parse().ok());
                args.density = Some(value.ok_or("--density needs a number")?);
            }
            "--out" => args.out = Some(words.next().ok_or("--out needs a file")?.into()),
            other => return Err(format!("unknown argument {other}")),
        }
    }
    Ok(args)
}

/// A new empty folder, which is the root of the note. Nothing is saved to it.
fn new_root() -> Result<PathBuf, String> {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let root = std::env::temp_dir().join(format!(
        "wysityp-slint-gate-{}-{unique}",
        std::process::id()
    ));
    // Fails on a folder that is there, so only an own one is ever removed.
    std::fs::create_dir(&root).map_err(|error| error.to_string())?;
    Ok(root)
}

/// Remove the folder, which has to be empty.
fn remove_root(root: &Path) {
    if let Err(error) = std::fs::remove_dir(root) {
        eprintln!("{} stays: {error}", root.display());
    }
}

/// End the process after `limit`, so that a run can never hang. `tidy` runs
/// first, as nothing else will.
fn watchdog(limit: Duration, tidy: impl FnOnce() + Send + 'static) {
    std::thread::spawn(move || {
        std::thread::sleep(limit);
        tidy();
        eprintln!("stopped: the run passed its time limit");
        std::process::exit(2);
    });
}

fn window(args: Args, root: PathBuf) -> Result<(), String> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .select()
        .map_err(|error| error.to_string())?;
    let ui = Gate::new().map_err(|error| error.to_string())?;
    ui.window().set_size(slint::LogicalSize::new(1280.0, 820.0));

    let measuring = args.bench || args.keys;
    let (reports, received) = channel();
    let (source_reports, source_received) = channel();
    let page_measured = measuring && !args.source;
    page::view::connect(&ui, root, page_measured.then_some(reports));
    if args.source {
        ui.set_split(true);
        source::connect(&ui, measuring.then_some(source_reports));
    }

    let (finished, result) = channel();
    // The window exists only once the event loop runs.
    slint::Timer::single_shot(Duration::from_millis(300), move || {
        if args.source {
            source::with_editor(|editor| editor.load(&fixture(), 0, args.density));
        } else {
            page::view::with_app(|app| {
                app.density = args.density;
                app.text = fixture();
                app.show_line();
                app.ui().invoke_focus_proxy();
                app.typeset(None);
            });
        }
        if !measuring {
            return;
        }
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(1));
            let outcome = match (args.source, args.keys) {
                (false, true) => keys::run(received),
                (false, false) => bench::run(received, args.density, args.out),
                (true, true) => source::bench::keys(source_received),
                (true, false) => source::bench::run(source_received, args.density, args.out),
            };
            // The receiver waits for the event loop to end.
            let _ = finished.send(outcome);
            if let Err(error) = slint::quit_event_loop() {
                eprintln!("the event loop is gone: {error}");
            }
        });
    });
    ui.run().map_err(|error| error.to_string())?;
    if !measuring {
        return Ok(());
    }
    result
        .try_recv()
        .unwrap_or_else(|_| Err("the window was closed before the run ended".to_string()))
}

fn start() -> Result<(), String> {
    let args = arguments()?;
    if let Some(process) = args.probe {
        let window = probe::target(process)?;
        watchdog(Duration::from_secs(3 * 60), move || {
            win32::not_topmost(window)
        });
        return probe::run(window, process, args.out);
    }
    let root = new_root()?;
    let limit = if args.bench {
        Some(Duration::from_secs(9 * 60))
    } else {
        args.keys.then_some(Duration::from_secs(90))
    };
    if let Some(limit) = limit {
        let root = root.clone();
        watchdog(limit, move || remove_root(&root));
    }
    let outcome = window(args, root.clone());
    remove_root(&root);
    outcome
}

fn main() {
    if let Err(error) = start() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
