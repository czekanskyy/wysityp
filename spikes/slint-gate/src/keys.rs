//! `--keys`: real key presses, sent with `SendInput` to the prototype's own
//! window, and what arrived in the document.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use crate::bench::{Run, on_app};
use crate::page::view::Report;
use crate::win32;

const PHRASE: &str = "zażółć gęślą jaźń";
/// The Polish programmer's layout.
const LAYOUT: usize = 0x0415_0415;
const SHIFT: u16 = 0x10;
const CONTROL: u16 = 0x11;
const RIGHT_ALT: u16 = 0xA5;

/// The key that follows the dead key `~` for a Polish letter.
fn after_tilde(letter: char) -> Option<char> {
    Some(match letter {
        'ą' => 'a',
        'ć' => 'c',
        'ę' => 'e',
        'ł' => 'l',
        'ń' => 'n',
        'ó' => 'o',
        'ś' => 's',
        'ź' => 'x',
        'ż' => 'z',
        _ => return None,
    })
}

/// Press one character's key with its modifiers, only while the prototype is
/// the window that gets the keys.
fn press(window: isize, character: char) -> Result<(), String> {
    let (key, state) = win32::key_of(character, win32::layout_of(window))
        .ok_or_else(|| format!("the layout has no key for {character:?}"))?;
    let mut held = Vec::new();
    if state & 1 != 0 {
        held.push((SHIFT, false));
    }
    // AltGr is Ctrl and the right Alt.
    if state & 2 != 0 {
        held.push((CONTROL, false));
    }
    if state & 4 != 0 {
        held.push((RIGHT_ALT, true));
    }
    if !win32::is_front(window) {
        return Err("stopped: the prototype's window is not in front".to_string());
    }
    let mut sent = held
        .iter()
        .all(|&(key, extended)| win32::send_key(key, true, extended));
    sent &= win32::send_key(key, true, false);
    sent &= win32::send_key(key, false, false);
    for &(key, extended) in held.iter().rev() {
        sent &= win32::send_key(key, false, extended);
    }
    std::thread::sleep(Duration::from_millis(40));
    sent.then_some(())
        .ok_or_else(|| "a key could not be sent".to_string())
}

pub fn run(reports: Receiver<Report>) -> Result<(), String> {
    let mut run = Run::new(reports)?;
    run.load(None)?;
    run.go_to("Koniec notatek. ")?;
    let window = run.window;
    let layout = win32::layout_of(window);
    if layout != LAYOUT {
        return Err(format!(
            "stopped: the layout is {layout:08x}, not the Polish programmer's {LAYOUT:08x}"
        ));
    }
    if win32::caps_lock() {
        return Err("stopped: Caps Lock is on".to_string());
    }
    let (before, at) = on_app(|app| (app.text.clone(), app.caret))?;

    for letter in PHRASE.chars() {
        press(window, letter)?;
    }
    press(window, ' ')?;
    for letter in PHRASE.chars() {
        match after_tilde(letter) {
            Some(base) => {
                press(window, '~')?;
                press(window, base)?;
            }
            None => press(window, letter)?,
        }
    }
    std::thread::sleep(Duration::from_secs(1));

    let after = on_app(|app| app.text.clone())?;
    let expected = format!("{PHRASE} {PHRASE}");
    let arrived = after
        .get(at..at + after.len().saturating_sub(before.len()))
        .unwrap_or_default();
    println!("layout {layout:08x}");
    println!("expected: {expected}");
    println!("arrived:  {arrived}");
    let whole = format!("{}{expected}{}", &before[..at], &before[at..]);
    if after == whole {
        println!("the document is as expected: AltGr and dead key letters arrived");
        Ok(())
    } else {
        Err("the document differs from the expected text".to_string())
    }
}
