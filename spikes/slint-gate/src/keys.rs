//! `--keys`: real key presses, sent with `SendInput` to the prototype's own
//! window, and what arrived in the document.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use crate::bench::{Run, on_app};
use crate::page::view::Report;
use crate::win32::{self, Stroke};

const PHRASE: &str = "zażółć gęślą jaźń";
/// The Polish programmer's layout.
const LAYOUT: usize = 0x0415_0415;
const SHIFT: u16 = 0x10;
const CONTROL: u16 = 0x11;
const RIGHT_ALT: u16 = 0xA5;
/// The keys that would change what a sent key means: either side of Shift,
/// Ctrl and Alt, and the two Windows keys.
const MODIFIERS: [(u16, &str); 5] = [
    (SHIFT, "Shift"),
    (CONTROL, "Ctrl"),
    (0x12, "Alt"),
    (0x5B, "the Windows key"),
    (0x5C, "the Windows key"),
];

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

/// The presses and releases of one character: its modifiers down, its key,
/// and the modifiers up.
pub fn strokes(key: u16, state: u8) -> Vec<Stroke> {
    let stroke = |key, down, extended| Stroke {
        key,
        down,
        extended,
    };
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
    let mut strokes: Vec<Stroke> = held
        .iter()
        .map(|&(key, extended)| stroke(key, true, extended))
        .collect();
    strokes.push(stroke(key, true, false));
    strokes.push(stroke(key, false, false));
    strokes.extend(
        held.iter()
            .rev()
            .map(|&(key, extended)| stroke(key, false, extended)),
    );
    strokes
}

/// The name of a modifier that `down` says is held.
pub fn held_modifier(down: impl Fn(u16) -> bool) -> Option<&'static str> {
    MODIFIERS
        .iter()
        .find(|&&(key, _)| down(key))
        .map(|&(_, name)| name)
}

/// Send one character's key, only while `window` is the one that gets the
/// keys and no modifier is held on the keyboard.
pub fn press(window: isize, character: char) -> Result<(), String> {
    let (key, state) = win32::key_of(character, win32::layout_of(window))
        .ok_or_else(|| format!("the layout has no key for {character:?}"))?;
    let strokes = strokes(key, state);
    if let Some(name) = held_modifier(win32::is_down) {
        return Err(format!("stopped: {name} is held down"));
    }
    if !win32::is_front(window) {
        return Err("stopped: the window is not in front".to_string());
    }
    if win32::send(&strokes) < strokes.len() {
        // Let no modifier stay down.
        let ups: Vec<Stroke> = strokes.into_iter().filter(|stroke| !stroke.down).collect();
        win32::send(&ups);
        return Err("a key could not be sent".to_string());
    }
    Ok(())
}

/// Where the letters go.
pub const PLACE: &str = "Koniec notatek. ";

pub fn run(reports: Receiver<Report>) -> Result<(), String> {
    let mut run = Run::new(reports, |ui| ui.invoke_focus_proxy())?;
    run.load(None)?;
    run.go_to(PLACE)?;
    phrase(run.window, || on_app(|app| (app.text.clone(), app.caret)))
}

/// Type the phrase with real keys and compare the document with what it has to
/// hold. `snapshot` answers with its text and caret.
pub fn phrase(
    window: isize,
    snapshot: impl Fn() -> Result<(String, usize), String>,
) -> Result<(), String> {
    let layout = win32::layout_of(window);
    if layout != LAYOUT {
        return Err(format!(
            "stopped: the layout is {layout:08x}, not the Polish programmer's {LAYOUT:08x}"
        ));
    }
    if win32::caps_lock() {
        return Err("stopped: Caps Lock is on".to_string());
    }
    let (before, at) = snapshot()?;

    let slowly = |character| {
        press(window, character)?;
        std::thread::sleep(Duration::from_millis(40));
        Ok::<_, String>(())
    };
    for letter in PHRASE.chars() {
        slowly(letter)?;
    }
    slowly(' ')?;
    for letter in PHRASE.chars() {
        match after_tilde(letter) {
            Some(base) => {
                slowly('~')?;
                slowly(base)?;
            }
            None => slowly(letter)?,
        }
    }
    std::thread::sleep(Duration::from_secs(1));

    let (after, _) = snapshot()?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_shift_ctrl_alt_or_windows_key_held_down_is_named() {
        for (key, name) in [
            (0x10, "Shift"),
            (0x11, "Ctrl"),
            (0x12, "Alt"),
            (0x5B, "the Windows key"),
            (0x5C, "the Windows key"),
        ] {
            assert_eq!(held_modifier(|down| down == key), Some(name));
        }
        // A held letter changes nothing.
        assert_eq!(held_modifier(|down| down == 0x41), None);
    }

    #[test]
    fn modifiers_go_down_before_the_key_and_up_after_it_in_reverse() {
        // AltGr with Z: Ctrl and right Alt, which is an extended key.
        let sent: Vec<(u16, bool, bool)> = strokes(0x5A, 6)
            .into_iter()
            .map(|stroke| (stroke.key, stroke.down, stroke.extended))
            .collect();
        assert_eq!(
            sent,
            [
                (0x11, true, false),
                (0xA5, true, true),
                (0x5A, true, false),
                (0x5A, false, false),
                (0xA5, false, true),
                (0x11, false, false),
            ]
        );
    }
}
