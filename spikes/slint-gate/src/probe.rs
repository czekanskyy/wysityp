//! `--probe <process id>`: the same yardstick for this prototype and the one
//! of the Tauri app, from outside. It sends plain letters to the one window of
//! that process with `SendInput`, and times each from the send to the first
//! changed pixel of the window's client area, read from the screen. A title
//! would not do: the real app has the title of its prototype. Only a release
//! build out of a `target` folder is taken, so close the real app if it is one.
//!
//! The caret has to be in the note already, at the same place in both.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::stats::spread;
use crate::{keys, win32};

const LETTERS: usize = 100;
/// A space after this many letters, not timed, so that the lines wrap.
const WORD: usize = 5;

/// A pause of `base` and up to `spread_ms` more, from a fixed seed, so that
/// the letters are not locked to the refresh of the screen.
fn pause(seed: &mut u64, base: u64, spread_ms: u64) {
    *seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
    let micros = base * 1000 + (*seed >> 33) % (spread_ms * 1000);
    std::thread::sleep(Duration::from_micros(micros));
}

struct Area {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
}

impl Area {
    fn read(&self) -> Result<Vec<u8>, String> {
        win32::screen_pixels(self.left, self.top, self.width, self.height)
    }

    /// The pixels once they have stayed the same for a moment.
    fn still(&self) -> Result<Vec<u8>, String> {
        let mut before = self.read()?;
        for _ in 0..50 {
            std::thread::sleep(Duration::from_millis(100));
            let now = self.read()?;
            if now == before {
                return Ok(now);
            }
            before = now;
        }
        Err("the window never stayed still".to_string())
    }
}

/// The one window of a process. None or more than one is refused.
fn only(found: &[isize], process: u32) -> Result<isize, String> {
    match found {
        &[window] => Ok(window),
        _ => Err(format!(
            "process {process} has {} visible windows, not one",
            found.len()
        )),
    }
}

/// Whether a program is a release build of one of the two prototypes. It keeps
/// the letters out of the installed app and out of any other program.
fn is_build(program: &Path) -> bool {
    let named = |path: Option<&Path>, name: &str| {
        path.and_then(Path::file_name)
            .is_some_and(|found| found.eq_ignore_ascii_case(name))
    };
    let folder = program.parent();
    (named(Some(program), "slint-gate.exe") || named(Some(program), "wysityp.exe"))
        && named(folder, "release")
        && named(folder.and_then(Path::parent), "target")
}

pub fn target(process: u32) -> Result<isize, String> {
    let program = win32::program_of(process)?;
    if !is_build(&program) {
        return Err(format!(
            "process {process} is not a release build of a prototype: {}",
            program.display()
        ));
    }
    only(&win32::windows_of(process)?, process)
}

/// Send one character, while the window still belongs to the process. `press`
/// checks that it is in front.
fn send(window: isize, process: u32, character: char) -> Result<(), String> {
    if win32::process_of(window) != process {
        return Err("stopped: the window is not of that process any more".to_string());
    }
    keys::press(window, character)
}

/// Takes the window off the top again when the probe ends. On the time limit
/// `main` does it. Ctrl+C leaves the window on top.
struct OnTop(isize);

impl Drop for OnTop {
    fn drop(&mut self) {
        win32::not_topmost(self.0);
    }
}

pub fn run(window: isize, process: u32, out: Option<PathBuf>) -> Result<(), String> {
    win32::dpi_aware();
    let _on_top = OnTop(window);
    win32::bring_to_front(window);
    std::thread::sleep(Duration::from_millis(500));
    if !win32::is_front(window) {
        return Err("BLOCKED: the window could not come to the front".to_string());
    }
    if win32::caps_lock() {
        return Err("stopped: Caps Lock is on".to_string());
    }
    let (left, top, width, height) = win32::client_area(window)?;
    let area = Area {
        left,
        top,
        width,
        height,
    };

    let mut seed = 1;
    let mut times = Vec::new();
    let mut reads = Vec::new();
    let letters = ('a'..='z').cycle().take(LETTERS);
    for (index, letter) in letters.enumerate() {
        if index > 0 && index % WORD == 0 {
            send(window, process, ' ')?;
            pause(&mut seed, 200, 1);
        }
        let before = area.still()?;
        // After the last read, which may have returned with the screen.
        pause(&mut seed, 20, 40);
        let sent = Instant::now();
        send(window, process, letter)?;
        loop {
            let started = Instant::now();
            let now = area.read()?;
            reads.push(started.elapsed().as_secs_f64() * 1000.0);
            if now != before {
                break;
            }
            if sent.elapsed() > Duration::from_secs(5) {
                return Err(format!("nothing changed after letter {}", index + 1));
            }
        }
        times.push(sent.elapsed().as_secs_f64() * 1000.0);
    }

    let time = spread(&times);
    let read = spread(&reads);
    let report = format!(
        "probe of process {process}: {} letters, client area {width} x {height}, send to changed pixel \
         median {:.1} / p95 {:.1} / max {:.1} ms; one read of the area median {:.1} ms\n",
        times.len(),
        time.median,
        time.p95,
        time.max,
        read.median,
    );
    print!("{report}");
    if let Some(path) = out {
        std::fs::write(path, report).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_process_with_exactly_one_window_is_typed_into() {
        assert_eq!(only(&[7], 42), Ok(7));
        assert!(only(&[], 42).is_err());
        assert!(only(&[7, 8], 42).is_err());
    }

    #[test]
    fn only_a_release_build_of_a_prototype_is_typed_into() {
        let build = |path: &str| is_build(Path::new(path));
        assert!(build(
            r"C:\dev\app\spikes\slint-gate\target\release\slint-gate.exe"
        ));
        assert!(build(r"C:\dev\app\src-tauri\target\release\WYSITyp.exe"));
        // The installed app, and the one of `tauri dev`.
        assert!(!build(r"C:\Users\a\AppData\Local\WYSITyp\wysityp.exe"));
        assert!(!build(r"C:\dev\app\src-tauri\target\debug\wysityp.exe"));
        assert!(!build(r"C:\dev\other\target\release\editor.exe"));
        assert!(!build(r"C:\release\wysityp.exe"));
        assert!(!build("wysityp.exe"));
    }
}
