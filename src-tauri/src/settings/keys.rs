//! The simple settings keys of spec 0010: their defaults, their read
//! checks, and the typed change the page may send.
//!
//! Read rule for every key: the value must have the JSON type the spec
//! names and pass the check, or it reads as the default. Reading never
//! writes. Out of range numbers are not clamped. A writer refuses
//! anything the reader would not accept.

use serde::Deserialize;
use serde_json::{Map, Number, Value};
use specta::Type;

use crate::error::{AppError, AppResult};

pub const ACCENTS: [&str; 5] = ["blue", "teal", "violet", "amber", "green"];
pub const UI_SIZES: [&str; 3] = ["s", "m", "l"];
pub const ALIGNS: [&str; 2] = ["left", "justify"];
pub const VIEWS: [&str; 3] = ["source", "split", "page"];
pub const PDF_PAPERS: [&str; 3] = ["A4", "A5", "Letter"];
pub const TOOLBARS: [&str; 2] = ["compact", "full"];
pub const UI_STYLES: [&str; 2] = ["fixed", "float"];
pub const AUTOSAVE_DELAYS: [f64; 4] = [0.5, 1.0, 2.0, 5.0];

pub const DEFAULT_ACCENT: &str = "blue";
pub const DEFAULT_UI_SIZE: &str = "m";
pub const DEFAULT_ALIGN: &str = "left";
pub const DEFAULT_VIEW: &str = "split";
pub const DEFAULT_PDF_PAPER: &str = "A4";
pub const DEFAULT_TOOLBAR: &str = "compact";
pub const DEFAULT_UI_STYLE: &str = "fixed";
pub const DEFAULT_SOURCE_SIZE: f64 = 13.0;
pub const DEFAULT_RENDER_SIZE: f64 = 17.0;
pub const DEFAULT_LINE_HEIGHT: f64 = 1.65;
pub const DEFAULT_AUTOSAVE_DELAY: f64 = 1.0;
pub const DEFAULT_PDF_MARGIN: f64 = 2.5;

/// A number that sits on a grid. `units` is how many grid steps make 1.0,
/// so every stored value is a whole count of steps divided by `units`
/// (that division is exact to the nearest f64, so `1.65` stays `1.65`).
/// `tolerance` is how far off the grid a stored value may be and still be
/// read as the nearest grid point.
pub struct Grid {
    pub min: f64,
    pub max: f64,
    pub units: f64,
    pub tolerance: f64,
}

pub const SOURCE_SIZE: Grid = Grid {
    min: 11.0,
    max: 20.0,
    units: 1.0,
    tolerance: 0.0,
};
pub const RENDER_SIZE: Grid = Grid {
    min: 13.0,
    max: 24.0,
    units: 1.0,
    tolerance: 0.0,
};
pub const LINE_HEIGHT: Grid = Grid {
    min: 1.30,
    max: 2.00,
    units: 20.0,
    tolerance: 0.001,
};
pub const PDF_MARGIN: Grid = Grid {
    min: 1.0,
    max: 4.0,
    units: 2.0,
    tolerance: 0.0,
};

impl Grid {
    /// The grid point a number stands for, or `None` when it is off the
    /// grid by more than the tolerance or outside the range.
    fn snap(&self, value: f64) -> Option<f64> {
        if !value.is_finite() {
            return None;
        }
        let steps = (value * self.units).round();
        let snapped = steps / self.units;
        let low = (self.min * self.units).round() / self.units;
        let high = (self.max * self.units).round() / self.units;
        if (value - snapped).abs() > self.tolerance || snapped < low || snapped > high {
            return None;
        }
        Some(snapped)
    }
}

/// A missing key or a value that is not a JSON bool reads as `fallback`.
pub fn resolved_bool(object: &Map<String, Value>, key: &str, fallback: bool) -> bool {
    match object.get(key) {
        Some(Value::Bool(value)) => *value,
        _ => fallback,
    }
}

/// A missing key, a value that is not a number, an out of range number,
/// or a number off its grid reads as `fallback`.
pub fn resolved_grid(object: &Map<String, Value>, key: &str, grid: &Grid, fallback: f64) -> f64 {
    match object.get(key) {
        Some(Value::Number(number)) => number
            .as_f64()
            .and_then(|value| grid.snap(value))
            .unwrap_or(fallback),
        _ => fallback,
    }
}

/// Like [`resolved_grid`] for a number that must be one of a short list.
pub fn resolved_choice_number(
    object: &Map<String, Value>,
    key: &str,
    allowed: &[f64],
    fallback: f64,
) -> f64 {
    match object.get(key) {
        Some(Value::Number(number)) => number
            .as_f64()
            .filter(|value| allowed.contains(value))
            .unwrap_or(fallback),
        _ => fallback,
    }
}

/// A number as it is stored: a whole number is written without a
/// fraction, so `13` stays `13` and not `13.0`.
fn number_value(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 1.0e9 {
        return Value::from(value as i64);
    }
    Number::from_f64(value).map_or(Value::Null, Value::Number)
}

/// One simple key and the typed value the page wants to store. The tag
/// is the key name in the file. Strings are checked here against the
/// same lists the readers use, so the file rule holds whatever the page
/// sends. `locale`, `theme`, `page_color`, the fonts, `keys`, and
/// `drafts_dir` have their own writers.
#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(tag = "key", content = "value", rename_all = "snake_case")]
pub enum SettingChange {
    PageFollow(bool),
    Accent(String),
    UiSize(String),
    SourceSize(#[specta(type = u32)] f64),
    Ligatures(bool),
    RenderSize(#[specta(type = u32)] f64),
    LineHeight(#[specta(type = u32)] f64),
    Align(String),
    View(String),
    LineNumbers(bool),
    Wrap(bool),
    Autopair(bool),
    ListContinue(bool),
    Autocomplete(bool),
    Autosave(bool),
    AutosaveDelay(#[specta(type = u32)] f64),
    RestoreTabs(bool),
    PdfPaper(String),
    PdfMargin(#[specta(type = u32)] f64),
    PdfNumbers(bool),
    PdfOpen(bool),
    PackagesOnline(bool),
    PreviewTabs(bool),
    ConfirmDelete(bool),
    Spellcheck(bool),
    Toolbar(String),
    StatusBar(bool),
    UiStyle(String),
    TopAutohide(bool),
    SbAutohide(bool),
    StatusAutohide(bool),
    VtbAutohide(bool),
}

impl SettingChange {
    /// The file key and the JSON value to store, or `BadSetting` when
    /// a reader would not accept the value. The file is not touched here.
    pub fn checked(&self) -> AppResult<(&'static str, Value)> {
        let bad = |key: &str| AppError::BadSetting {
            key: key.to_string(),
        };
        let word = |key: &'static str, value: &str, allowed: &[&str]| {
            if allowed.contains(&value) {
                Ok((key, Value::String(value.to_string())))
            } else {
                Err(bad(key))
            }
        };
        let grid = |key: &'static str, value: f64, grid: &Grid| match grid.snap(value) {
            Some(snapped) => Ok((key, number_value(snapped))),
            None => Err(bad(key)),
        };
        let flag = |key: &'static str, value: bool| Ok((key, Value::Bool(value)));
        match self {
            Self::PageFollow(v) => flag("page_follow", *v),
            Self::Accent(v) => word("accent", v, &ACCENTS),
            Self::UiSize(v) => word("ui_size", v, &UI_SIZES),
            Self::SourceSize(v) => grid("source_size", *v, &SOURCE_SIZE),
            Self::Ligatures(v) => flag("ligatures", *v),
            Self::RenderSize(v) => grid("render_size", *v, &RENDER_SIZE),
            Self::LineHeight(v) => grid("line_height", *v, &LINE_HEIGHT),
            Self::Align(v) => word("align", v, &ALIGNS),
            Self::View(v) => word("view", v, &VIEWS),
            Self::LineNumbers(v) => flag("line_numbers", *v),
            Self::Wrap(v) => flag("wrap", *v),
            Self::Autopair(v) => flag("autopair", *v),
            Self::ListContinue(v) => flag("list_continue", *v),
            Self::Autocomplete(v) => flag("autocomplete", *v),
            Self::Autosave(v) => flag("autosave", *v),
            Self::AutosaveDelay(v) if AUTOSAVE_DELAYS.contains(v) => {
                Ok(("autosave_delay", number_value(*v)))
            }
            Self::AutosaveDelay(_) => Err(bad("autosave_delay")),
            Self::RestoreTabs(v) => flag("restore_tabs", *v),
            Self::PdfPaper(v) => word("pdf_paper", v, &PDF_PAPERS),
            Self::PdfMargin(v) => grid("pdf_margin", *v, &PDF_MARGIN),
            Self::PdfNumbers(v) => flag("pdf_numbers", *v),
            Self::PdfOpen(v) => flag("pdf_open", *v),
            Self::PackagesOnline(v) => flag("packages_online", *v),
            Self::PreviewTabs(v) => flag("preview_tabs", *v),
            Self::ConfirmDelete(v) => flag("confirm_delete", *v),
            Self::Spellcheck(v) => flag("spellcheck", *v),
            Self::Toolbar(v) => word("toolbar", v, &TOOLBARS),
            Self::StatusBar(v) => flag("status_bar", *v),
            Self::UiStyle(v) => word("ui_style", v, &UI_STYLES),
            Self::TopAutohide(v) => flag("top_autohide", *v),
            Self::SbAutohide(v) => flag("sb_autohide", *v),
            Self::StatusAutohide(v) => flag("status_autohide", *v),
            Self::VtbAutohide(v) => flag("vtb_autohide", *v),
        }
    }
}

/// An action id is 1 to 64 characters from `a-z`, `0-9`, `:`, and `-`.
pub fn is_action_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b':' || byte == b'-'
        })
}

const SHORTCUT_PUNCTUATION: &str = ",./\\=-[];'`";

fn is_shortcut_key(key: &str) -> bool {
    let mut chars = key.chars();
    if let (Some(only), None) = (chars.next(), chars.next()) {
        return only.is_ascii_uppercase()
            || only.is_ascii_digit()
            || SHORTCUT_PUNCTUATION.contains(only);
    }
    if key == "Tab" || key == "Space" || key == "Enter" {
        return true;
    }
    key.strip_prefix('F')
        .and_then(|digits| digits.parse::<u8>().ok())
        .is_some_and(|number| (1..=12).contains(&number) && key == format!("F{number}"))
}

/// True for a canonical combination that the system or the keyboard
/// owns: clipboard and select all, `Alt+F4`, `Alt+Tab`, `Alt+Space`
/// (Windows window menu), and `Ctrl+Alt` (with or without `Shift`) on
/// the letters AltGr types in Polish.
fn is_reserved_shortcut(ctrl: bool, alt: bool, shift: bool, key: &str) -> bool {
    if ctrl && !alt && !shift && matches!(key, "C" | "V" | "X" | "A") {
        return true;
    }
    if alt && !ctrl && !shift && matches!(key, "F4" | "Tab" | "Space") {
        return true;
    }
    ctrl && alt && matches!(key, "A" | "C" | "E" | "L" | "N" | "O" | "S" | "X" | "Z")
}

/// A canonical combination: modifiers in the order `Ctrl`, `Alt`,
/// `Shift`, then one allowed key, joined by `+`, with `Ctrl` or `Alt`
/// present and not reserved.
pub fn is_valid_combination(combo: &str) -> bool {
    let parts: Vec<&str> = combo.split('+').collect();
    let Some((key, modifiers)) = parts.split_last() else {
        return false;
    };
    let order = ["Ctrl", "Alt", "Shift"];
    let mut last = None;
    let (mut ctrl, mut alt, mut shift) = (false, false, false);
    for modifier in modifiers {
        let Some(index) = order.iter().position(|name| name == modifier) else {
            return false;
        };
        if last.is_some_and(|previous| index <= previous) {
            return false;
        }
        last = Some(index);
        match index {
            0 => ctrl = true,
            1 => alt = true,
            _ => shift = true,
        }
    }
    (ctrl || alt) && is_shortcut_key(key) && !is_reserved_shortcut(ctrl, alt, shift, key)
}

/// One `keys` entry as the reader accepts it: a good action id and either
/// `""` (the shortcut is removed) or a valid combination.
pub fn is_valid_binding(id: &str, combo: &str) -> bool {
    is_action_id(id) && (combo.is_empty() || is_valid_combination(combo))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_grid_accepts_its_points_and_nothing_else() {
        assert_eq!(SOURCE_SIZE.snap(13.0), Some(13.0));
        assert_eq!(SOURCE_SIZE.snap(11.0), Some(11.0));
        assert_eq!(SOURCE_SIZE.snap(20.0), Some(20.0));
        assert_eq!(SOURCE_SIZE.snap(10.0), None);
        assert_eq!(SOURCE_SIZE.snap(21.0), None);
        assert_eq!(SOURCE_SIZE.snap(13.5), None);
        assert_eq!(SOURCE_SIZE.snap(f64::NAN), None);
        assert_eq!(RENDER_SIZE.snap(24.0), Some(24.0));
        assert_eq!(RENDER_SIZE.snap(12.0), None);
        assert_eq!(LINE_HEIGHT.snap(1.65), Some(1.65));
        assert_eq!(LINE_HEIGHT.snap(1.3), Some(1.3));
        assert_eq!(LINE_HEIGHT.snap(2.0), Some(2.0));
        assert_eq!(LINE_HEIGHT.snap(1.6500001), Some(1.65));
        assert_eq!(LINE_HEIGHT.snap(1.33), None);
        assert_eq!(LINE_HEIGHT.snap(1.25), None);
        assert_eq!(LINE_HEIGHT.snap(2.05), None);
        assert_eq!(PDF_MARGIN.snap(2.5), Some(2.5));
        assert_eq!(PDF_MARGIN.snap(1.0), Some(1.0));
        assert_eq!(PDF_MARGIN.snap(4.0), Some(4.0));
        assert_eq!(PDF_MARGIN.snap(2.3), None);
        assert_eq!(PDF_MARGIN.snap(0.5), None);
        assert_eq!(PDF_MARGIN.snap(4.5), None);
    }

    #[test]
    fn a_whole_number_is_stored_without_a_fraction() {
        assert_eq!(number_value(13.0).to_string(), "13");
        assert_eq!(number_value(0.5).to_string(), "0.5");
        assert_eq!(number_value(1.65).to_string(), "1.65");
    }

    #[test]
    fn shortcut_rules_follow_the_spec() {
        for good in [
            "Ctrl+S",
            "Ctrl+Shift+E",
            "Ctrl+Alt+B",
            "Alt+1",
            "Ctrl+,",
            "Ctrl+=",
            "Ctrl+\\",
            "Ctrl+F12",
            "Ctrl+Tab",
            "Ctrl+Space",
            "Ctrl+Shift+Space",
            "Ctrl+Alt+Space",
            "Alt+Enter",
            "Ctrl+Enter",
            "Ctrl+Shift+Enter",
            "Alt+Shift+Enter",
            "Ctrl+Alt+Enter",
            "Ctrl+Alt+Shift+K",
            "Alt+Shift+`",
        ] {
            assert!(is_valid_combination(good), "{good}");
        }
        for bad in [
            "",
            "S",
            "Space",
            "Enter",
            "Shift+S",
            "Shift+Space",
            "Shift+Enter",
            "ctrl+s",
            "Ctrl+s",
            "Shift+Ctrl+S",
            "Ctrl+Ctrl+S",
            "Ctrl+Alt",
            "Ctrl+",
            "Ctrl+SS",
            "Ctrl+F13",
            "Ctrl+F0",
            "Ctrl+F01",
            "Ctrl++",
            "Meta+S",
            "Ctrl+Ś",
        ] {
            assert!(!is_valid_combination(bad), "{bad}");
        }
    }

    #[test]
    fn reserved_shortcuts_are_refused() {
        for reserved in [
            "Ctrl+C",
            "Ctrl+V",
            "Ctrl+X",
            "Ctrl+A",
            "Alt+F4",
            "Alt+Tab",
            "Alt+Space",
            "Ctrl+Alt+S",
            "Ctrl+Alt+Shift+S",
            "Ctrl+Alt+A",
            "Ctrl+Alt+C",
            "Ctrl+Alt+E",
            "Ctrl+Alt+L",
            "Ctrl+Alt+N",
            "Ctrl+Alt+O",
            "Ctrl+Alt+X",
            "Ctrl+Alt+Z",
        ] {
            assert!(!is_valid_combination(reserved), "{reserved}");
        }
        for fine in [
            "Ctrl+Shift+C",
            "Ctrl+Alt+B",
            "Ctrl+Alt+K",
            "Ctrl+Alt+1",
            "Ctrl+Space",
            "Ctrl+Alt+Space",
            "Alt+Shift+Space",
        ] {
            assert!(is_valid_combination(fine), "{fine}");
        }
    }

    #[test]
    fn action_ids_use_a_small_alphabet() {
        assert!(is_action_id("save"));
        assert!(is_action_id("format:bullet"));
        assert!(is_action_id("toggle-sidebar"));
        assert!(is_action_id(&"a".repeat(64)));
        assert!(!is_action_id(""));
        assert!(!is_action_id(&"a".repeat(65)));
        assert!(!is_action_id("Save"));
        assert!(!is_action_id("save as"));
        assert!(!is_action_id("zażółć"));
    }

    #[test]
    fn a_binding_may_be_empty_to_remove_a_shortcut() {
        assert!(is_valid_binding("save", ""));
        assert!(is_valid_binding("save", "Ctrl+S"));
        assert!(is_valid_binding("trigger-suggest", "Ctrl+Space"));
        assert!(is_valid_binding("trigger-suggest", ""));
        assert!(is_valid_binding("spell-fix", "Alt+Enter"));
        assert!(is_valid_binding("spell-fix", ""));
        assert!(!is_valid_binding("spell-fix", "Enter"));
        assert!(!is_valid_binding("spell-fix", "Shift+Enter"));
        assert!(!is_valid_binding("trigger-suggest", "Alt+Space"));
        assert!(!is_valid_binding("trigger-suggest", "Space"));
        assert!(!is_valid_binding("save", "S"));
        assert!(!is_valid_binding("Save", "Ctrl+S"));
    }
}
