//! The Typst symbol list for the symbol picker (spec 0013).
//!
//! The list is read once from the `sym` module of the Typst library the app
//! bundles, so every name it offers exists in that engine. Deprecated
//! symbols and variants are left out, and so are glyphs nobody can see
//! (spaces, control and format characters). Emoji are a different module and
//! are not part of the list.

use std::collections::HashSet;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use specta::Type;
use typst::LibraryExt;
use typst_library::Library;
use typst_library::foundations::Value;

/// One symbol variant: its full dotted Typst name and its glyph.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SymbolInfo {
    pub name: String,
    pub glyph: String,
}

static SYMBOLS: OnceLock<Vec<SymbolInfo>> = OnceLock::new();

/// Every visible, non deprecated symbol variant, in Typst's own order.
///
/// The list is built on the first call and kept for the app run. It uses its
/// own `Library`, so listing never waits for the engine lock compiles hold.
pub fn list() -> &'static [SymbolInfo] {
    SYMBOLS.get_or_init(build_list)
}

/// True when `name` is a full dotted name in [`list`]. The recent symbols
/// writer and reader use it, so the settings file only ever gains names the
/// bundled engine knows (spec 0013, AC-13).
pub fn is_known(name: &str) -> bool {
    list().iter().any(|symbol| symbol.name == name)
}

fn build_list() -> Vec<SymbolInfo> {
    let library = Library::builder().build();
    let Some(binding) = library.global.scope().get("sym") else {
        return Vec::new();
    };
    let Value::Module(module) = binding.read() else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (name, binding) in module.scope().iter() {
        if binding.deprecation().is_some() {
            continue;
        }
        let Value::Symbol(symbol) = binding.read() else {
            continue;
        };
        for (modifiers, glyph, deprecation) in symbol.variants() {
            if deprecation.is_some() || !is_visible(glyph) {
                continue;
            }
            let full = if modifiers.is_empty() {
                name.to_string()
            } else {
                format!("{name}.{}", modifiers.as_str())
            };
            if seen.insert(full.clone()) {
                out.push(SymbolInfo {
                    name: full,
                    glyph: glyph.to_string(),
                });
            }
        }
    }
    out
}

/// True when at least one character of the glyph draws something.
/// A variation selector after a visible base keeps the glyph.
fn is_visible(glyph: &str) -> bool {
    glyph.chars().any(|ch| !is_invisible(ch))
}

fn is_invisible(ch: char) -> bool {
    ch.is_whitespace() || ch.is_control() || is_format(ch) || is_variation_selector(ch)
}

/// Unicode format characters (general category Cf).
fn is_format(ch: char) -> bool {
    matches!(
        ch,
        '\u{00AD}'
            | '\u{0600}'..='\u{0605}'
            | '\u{061C}'
            | '\u{06DD}'
            | '\u{070F}'
            | '\u{0890}'..='\u{0891}'
            | '\u{08E2}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{206F}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
            | '\u{110BD}'
            | '\u{110CD}'
            | '\u{13430}'..='\u{1343F}'
            | '\u{1BCA0}'..='\u{1BCA3}'
            | '\u{1D173}'..='\u{1D17A}'
            | '\u{E0001}'
            | '\u{E0020}'..='\u{E007F}'
    )
}

fn is_variation_selector(ch: char) -> bool {
    matches!(ch, '\u{FE00}'..='\u{FE0F}' | '\u{E0100}'..='\u{E01EF}')
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::typst_engine::Engine;

    fn glyph_of(name: &str) -> Option<&'static str> {
        list()
            .iter()
            .find(|symbol| symbol.name == name)
            .map(|symbol| symbol.glyph.as_str())
    }

    #[derive(Deserialize)]
    struct Catalog {
        categories: Vec<String>,
        symbols: Vec<CatalogSymbol>,
    }

    #[derive(Deserialize)]
    struct CatalogSymbol {
        name: String,
        category: String,
    }

    fn catalog() -> Catalog {
        serde_json::from_str(include_str!("../../src/lib/symbolCatalog.json"))
            .expect("the symbol catalog should be valid JSON")
    }

    /// Compile a note and return every error and warning it produced.
    fn compile_problems(source: &str) -> Vec<String> {
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();
        let result = engine
            .render(dir.path(), "note.typ", source, 1)
            .expect("the engine should run");
        result
            .diagnostics
            .iter()
            .map(|diag| format!("{}: {}", diag.severity, diag.message))
            .collect()
    }

    #[test]
    fn the_list_holds_common_symbols_with_their_glyphs() {
        assert_eq!(glyph_of("alpha"), Some("α"));
        assert_eq!(glyph_of("arrow.r"), Some("→"));
        assert_eq!(glyph_of("lt.eq"), Some("≤"));
        assert_eq!(glyph_of("arrow.r.long"), Some("⟶"));
        assert_eq!(glyph_of("RR"), Some("ℝ"));
    }

    #[test]
    fn known_names_are_full_listed_names_only() {
        assert!(is_known("alpha"));
        assert!(is_known("lt.eq"));
        assert!(is_known("arrow.r.long"));
        for name in ["", "not.a.symbol", "lt.", "join", "space", "Alpha "] {
            assert!(!is_known(name), "{name:?} should not be known");
        }
    }

    #[test]
    fn the_list_is_long_and_has_no_duplicate_name() {
        let symbols = list();
        assert!(symbols.len() > 1000, "only {} symbols", symbols.len());
        let mut names = HashSet::new();
        for symbol in symbols {
            assert!(
                names.insert(&symbol.name),
                "{} is listed twice",
                symbol.name
            );
        }
    }

    #[test]
    fn the_list_leaves_out_deprecated_names() {
        // Deprecated in Typst 0.15 (codex 0.3): a whole binding and variants.
        for name in ["join", "lt.tri", "gt.tri.eq", "tack.r.double"] {
            assert!(glyph_of(name).is_none(), "{name} is deprecated");
        }
    }

    #[test]
    fn the_list_leaves_out_invisible_glyphs() {
        for name in [
            "space",
            "space.nobreak",
            "space.quad",
            "zwj",
            "zwnj",
            "zws",
            "wj",
        ] {
            assert!(glyph_of(name).is_none(), "{name} draws nothing");
        }
        for symbol in list() {
            assert!(is_visible(&symbol.glyph), "{} is invisible", symbol.name);
            assert!(!symbol.glyph.is_empty(), "{} has no glyph", symbol.name);
        }
    }

    #[test]
    fn the_list_has_no_emoji_module() {
        assert!(
            list()
                .iter()
                .all(|symbol| !symbol.name.starts_with("emoji"))
        );
        assert!(glyph_of("face.halo").is_none());
    }

    #[test]
    fn a_visible_glyph_may_carry_a_variation_selector() {
        assert!(is_visible("\u{2229}\u{FE00}"));
        assert!(!is_visible("\u{FE00}"));
        assert!(!is_visible("\u{200D}"));
        assert!(!is_visible(" \u{A0}"));
    }

    #[test]
    fn every_catalog_name_is_in_the_list() {
        let known: HashSet<&str> = list().iter().map(|symbol| symbol.name.as_str()).collect();
        let catalog = catalog();
        let missing: Vec<&str> = catalog
            .symbols
            .iter()
            .map(|symbol| symbol.name.as_str())
            .filter(|name| !known.contains(name))
            .collect();
        assert!(missing.is_empty(), "not in Typst: {missing:?}");
        for symbol in &catalog.symbols {
            assert!(
                catalog.categories.contains(&symbol.category),
                "{} has an unknown category {}",
                symbol.name,
                symbol.category
            );
        }
    }

    #[test]
    fn every_catalog_name_compiles_inside_math() {
        let names: Vec<String> = catalog()
            .symbols
            .into_iter()
            .map(|symbol| symbol.name)
            .collect();
        let source = format!("$ {} $\n", names.join(" "));
        let problems = compile_problems(&source);
        assert!(problems.is_empty(), "{problems:?}");
    }

    #[test]
    fn the_compile_check_catches_a_wrong_or_deprecated_name() {
        // Two of the prototype names Typst 0.15 does not have.
        assert!(
            !compile_problems(
                "$ plus.circle $
"
            )
            .is_empty()
        );
        assert!(
            !compile_problems(
                "$ angle.l $
"
            )
            .is_empty()
        );
        // A deprecated name compiles with a warning.
        assert!(
            !compile_problems(
                "$ join $
"
            )
            .is_empty()
        );
    }

    #[derive(Deserialize)]
    struct MarkupEscapes {
        always: Vec<String>,
        contextual: Vec<String>,
    }

    #[derive(Deserialize)]
    struct EscapeCases {
        cases: Vec<EscapeCase>,
    }

    #[derive(Deserialize)]
    struct EscapeCase {
        before: String,
        glyph: String,
        after: String,
        escape: bool,
    }

    /// The characters plain markup shows for `source`, or `None` when any part
    /// of it means more than text to Typst: a heading, list, or term marker, a
    /// shorthand, a smart quote, math, code, a comment, or an error.
    fn markup_text(source: &str) -> Option<String> {
        use typst_syntax::{SyntaxKind, SyntaxNode};

        fn walk(node: &SyntaxNode, out: &mut String) -> bool {
            match node.kind() {
                SyntaxKind::Markup => node.children().all(|child| walk(child, out)),
                SyntaxKind::Text | SyntaxKind::Space => {
                    out.push_str(node.leaf_text());
                    true
                }
                SyntaxKind::Escape => {
                    out.push_str(&node.leaf_text()[1..]);
                    true
                }
                _ => false,
            }
        }

        let root = typst_syntax::parse(source);
        let mut out = String::new();
        (!root.diagnosis().either() && walk(&root, &mut out)).then_some(out)
    }

    /// Plain text either side of an insertion: inside a line, between spaces,
    /// at a line start, at a line end, and alone.
    const PLAIN_CONTEXTS: [(&str, &str); 9] = [
        ("a", "b"),
        ("a ", " b"),
        ("", " b"),
        ("", "b"),
        ("a ", ""),
        ("", ""),
        ("a\n", " b"),
        ("  ", " b"),
        ("a\n", ""),
    ];

    #[test]
    fn a_backslash_keeps_every_listed_glyph_plain_in_markup() {
        for symbol in list() {
            for (before, after) in PLAIN_CONTEXTS {
                let source = format!("{before}\\{}{after}", symbol.glyph);
                let expected = format!("{before}{}{after}", symbol.glyph);
                assert_eq!(
                    markup_text(&source).as_deref(),
                    Some(expected.as_str()),
                    "{} escaped in {source:?}",
                    symbol.name
                );
            }
        }
    }

    #[test]
    fn a_listed_glyph_outside_the_escape_lists_is_plain_markup_as_is() {
        let escapes: MarkupEscapes =
            serde_json::from_str(include_str!("../../src/lib/markupEscapes.json"))
                .expect("the escape lists should be valid JSON");
        let special: HashSet<char> = escapes
            .always
            .iter()
            .chain(&escapes.contextual)
            .filter_map(|text| text.chars().next())
            .collect();
        for symbol in list() {
            let first = symbol.glyph.chars().next().unwrap_or(' ');
            if special.contains(&first) {
                continue;
            }
            for (before, after) in PLAIN_CONTEXTS {
                let source = format!("{before}{}{after}", symbol.glyph);
                assert_eq!(
                    markup_text(&source).as_deref(),
                    Some(source.as_str()),
                    "{} as is in {source:?}",
                    symbol.name
                );
            }
        }
    }

    #[test]
    fn the_shared_escape_cases_match_what_typst_reads() {
        let cases: EscapeCases =
            serde_json::from_str(include_str!("../../src/lib/markupEscapeCases.json"))
                .expect("the escape cases should be valid JSON");
        for case in cases.cases {
            let expected = format!("{}{}{}", case.before, case.glyph, case.after);
            let raw = markup_text(&expected);
            let escaped = markup_text(&format!("{}\\{}{}", case.before, case.glyph, case.after));
            assert_eq!(
                escaped.as_deref(),
                Some(expected.as_str()),
                "escaped {expected:?}"
            );
            assert_eq!(
                raw.as_deref() != Some(expected.as_str()),
                case.escape,
                "does {expected:?} need an escape"
            );
        }
    }

    #[test]
    fn every_listed_name_compiles_inside_math() {
        let names: Vec<&str> = list().iter().map(|symbol| symbol.name.as_str()).collect();
        let source = format!("$ {} $\n", names.join(" "));
        let problems = compile_problems(&source);
        assert!(problems.is_empty(), "{problems:?}");
    }

    #[test]
    fn every_listed_name_compiles_as_a_sym_path_in_code() {
        let paths: Vec<String> = list()
            .iter()
            .map(|symbol| format!("sym.{}", symbol.name))
            .collect();
        let source = format!("#let all = ({},)\n", paths.join(", "));
        let problems = compile_problems(&source);
        assert!(problems.is_empty(), "{problems:?}");
    }

    #[test]
    fn a_sym_path_after_a_hash_ends_at_a_semicolon() {
        // What the picker writes in code (spec 0013, AC-9).
        for source in [
            "a #sym.alpha;x\n",
            "a #sym.alpha;(x)\n",
            "a #sym.alpha;.\n",
            "a #sym.alpha;[x]\n",
            "$#sym.alpha;x$\n",
            "$x + #box(sym.alpha)$\n",
            "#let x = sym.alpha\n",
            "#{sym.alpha }\n",
        ] {
            let problems = compile_problems(source);
            assert!(problems.is_empty(), "{source:?}: {problems:?}");
        }
        // Without the semicolon the name runs on into the word.
        assert!(!compile_problems("a #sym.alphax\n").is_empty());
    }

    #[test]
    fn a_backtick_in_math_is_not_raw_text() {
        // A name written between backticks in math stays a name.
        let problems = compile_problems("$`x alpha `$\n");
        assert!(problems.is_empty(), "{problems:?}");
        assert!(!compile_problems("$`x alphaa `$\n").is_empty());
    }
}
