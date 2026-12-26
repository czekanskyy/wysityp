//! Today's engine, from `src-tauri/src/`, unchanged and included by path, and
//! the caret lookup of the prototype, which needs `pub(crate)` items of it.

// The app uses more of these modules than the prototype does.
#[allow(dead_code)]
#[path = "../../../src-tauri/src/error.rs"]
mod error;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/packages.rs"]
pub mod packages;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/page_guard.rs"]
mod page_guard;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/page_map.rs"]
pub mod page_map;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/page_pixels.rs"]
pub mod page_pixels;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/typst_engine.rs"]
pub mod typst_engine;

/// The one item of the app's `settings.rs` the engine needs. That file cannot
/// be included: it looks for its own submodules beside the including file.
pub mod settings {
    #[derive(Debug, Clone, PartialEq)]
    pub struct PdfDefaults {
        pub paper: String,
        pub margin_cm: f64,
        pub numbers: bool,
        pub open: bool,
    }

    /// The app's defaults.
    impl Default for PdfDefaults {
        fn default() -> Self {
            Self {
                paper: "A4".to_string(),
                margin_cm: 2.5,
                numbers: true,
                open: false,
            }
        }
    }
}

pub mod caret;
