//! `--probe "<window title>"`: the same yardstick for this prototype and the
//! one of the Tauri app, from outside. It sends plain letters to the window of
//! that title with `SendInput`, and times each from the send to the first
//! changed pixel of the window's client area, read from the screen.
//!
//! The caret has to be in the note already, at the same place in both.

use std::path::PathBuf;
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

pub fn run(title: &str, out: Option<PathBuf>) -> Result<(), String> {
    win32::dpi_aware();
    let window =
        win32::window_titled(title).ok_or_else(|| format!("no window is titled {title:?}"))?;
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
            keys::press(window, ' ')?;
            pause(&mut seed, 200, 1);
        }
        let before = area.still()?;
        // After the last read, which may have returned with the screen.
        pause(&mut seed, 20, 40);
        let sent = Instant::now();
        keys::press(window, letter)?;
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
        "probe of {title:?}: {} letters, client area {width} x {height}, send to changed pixel \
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
