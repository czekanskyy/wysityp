//! Typst completion catalog built once from the bundled `typst-library`
//! (spec 0014, AC-6).
//!
//! Global functions, types, modules, `calc.*` bindings, prelude constants,
//! math functions, math text operators, math spacings, and Typst keywords are
//! read directly from the bundled Typst 0.15 engine and cached in a `OnceLock`
//! so listing never waits on the compile engine lock.

use std::collections::HashSet;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use specta::Type;
use typst::LibraryExt;
use typst_library::Library;
use typst_library::foundations::{Func, ParamInfo, Scope, Value};

/// One completion item read from bundled Typst `0.15` or the keyword table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TypstCompletion {
    pub name: String,
    /// `"global"`, `"math"`, or `"keyword"`.
    pub scope: String,
    /// `"func"`, `"type"`, `"module"`, `"operator"`, `"spacing"`, `"keyword"`, or `"constant"`.
    pub kind: String,
    /// Compact parameter signature for functions and type constructors, e.g. `"(body, caption:)"`.
    pub signature: String,
    /// Plain single-paragraph summary with Typst internal doc markup stripped.
    pub docs: String,
}

/// The 5 Typst math spacing bindings in `library.math.scope()`.
const MATH_SPACINGS: &[&str] = &["thin", "med", "thick", "quad", "wide"];

/// The 22 Typst language keywords.
const KEYWORDS: &[&str] = &[
    "let", "set", "show", "import", "include", "if", "else", "for", "while", "in", "not", "and",
    "or", "return", "as", "context", "break", "continue", "none", "auto", "true", "false",
];

static COMPLETIONS: OnceLock<Vec<TypstCompletion>> = OnceLock::new();

/// Every non-deprecated Typst global, math, and keyword completion entry.
pub fn list() -> &'static [TypstCompletion] {
    COMPLETIONS.get_or_init(build_list)
}

fn build_list() -> Vec<TypstCompletion> {
    let library = Library::builder().build();
    let mut out = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();

    collect_global_scope(library.global.scope(), &mut out, &mut seen);
    collect_math_scope(library.math.scope(), &mut out, &mut seen);
    collect_keywords(&mut out, &mut seen);

    out.sort_by(|a, b| a.scope.cmp(&b.scope).then_with(|| a.name.cmp(&b.name)));
    out
}

fn push_unique(
    out: &mut Vec<TypstCompletion>,
    seen: &mut HashSet<(String, String)>,
    item: TypstCompletion,
) {
    let key = (item.scope.clone(), item.name.clone());
    if seen.insert(key) {
        out.push(item);
    }
}

fn collect_global_scope(
    scope: &Scope,
    out: &mut Vec<TypstCompletion>,
    seen: &mut HashSet<(String, String)>,
) {
    for (name, binding) in scope.iter() {
        if binding.deprecation().is_some() {
            continue;
        }
        let name_str = name.as_str();
        match binding.read() {
            Value::Func(func) => {
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "global".to_string(),
                        kind: "func".to_string(),
                        signature: format_signature(func),
                        docs: clean_docs(func.docs().unwrap_or("")),
                    },
                );
            }
            Value::Type(ty) => {
                let signature = ty
                    .constructor()
                    .ok()
                    .map(|ctor| format_signature(&ctor))
                    .unwrap_or_default();
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "global".to_string(),
                        kind: "type".to_string(),
                        signature,
                        docs: clean_docs(ty.docs()),
                    },
                );
            }
            Value::Module(module) => {
                if name_str == "emoji" {
                    continue;
                }
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "global".to_string(),
                        kind: "module".to_string(),
                        signature: String::new(),
                        docs: String::new(),
                    },
                );
                if name_str == "calc" {
                    collect_calc_scope(module.scope(), out, seen);
                }
            }
            Value::Symbol(_) => {
                // Symbols are served by `list_symbols`.
            }
            _ => {
                // Prelude constants (colors, directions, alignments, etc.).
                // Skip literal keywords already emitted under `"keyword"` scope.
                if matches!(name_str, "none" | "auto" | "true" | "false") {
                    continue;
                }
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "global".to_string(),
                        kind: "constant".to_string(),
                        signature: String::new(),
                        docs: String::new(),
                    },
                );
            }
        }
    }
}

fn collect_calc_scope(
    scope: &Scope,
    out: &mut Vec<TypstCompletion>,
    seen: &mut HashSet<(String, String)>,
) {
    for (name, binding) in scope.iter() {
        if binding.deprecation().is_some() {
            continue;
        }
        let full = format!("calc.{}", name.as_str());
        match binding.read() {
            Value::Func(func) => {
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: full,
                        scope: "global".to_string(),
                        kind: "func".to_string(),
                        signature: format_signature(func),
                        docs: clean_docs(func.docs().unwrap_or("")),
                    },
                );
            }
            Value::Float(_) | Value::Int(_) => {
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: full,
                        scope: "global".to_string(),
                        kind: "constant".to_string(),
                        signature: String::new(),
                        docs: String::new(),
                    },
                );
            }
            _ => {}
        }
    }
}

fn collect_math_scope(
    scope: &Scope,
    out: &mut Vec<TypstCompletion>,
    seen: &mut HashSet<(String, String)>,
) {
    for (name, binding) in scope.iter() {
        if binding.deprecation().is_some() {
            continue;
        }
        let name_str = name.as_str();
        match binding.read() {
            Value::Func(func) => {
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "math".to_string(),
                        kind: "func".to_string(),
                        signature: format_signature(func),
                        docs: clean_docs(func.docs().unwrap_or("")),
                    },
                );
            }
            Value::Content(_) => {
                let kind = if MATH_SPACINGS.contains(&name_str) {
                    "spacing"
                } else {
                    "operator"
                };
                push_unique(
                    out,
                    seen,
                    TypstCompletion {
                        name: name_str.to_string(),
                        scope: "math".to_string(),
                        kind: kind.to_string(),
                        signature: String::new(),
                        docs: String::new(),
                    },
                );
            }
            Value::Symbol(_) => {
                // Symbols come from `list_symbols` with full glyphs and catalog words.
            }
            _ => {}
        }
    }
}

fn collect_keywords(out: &mut Vec<TypstCompletion>, seen: &mut HashSet<(String, String)>) {
    for &keyword in KEYWORDS {
        push_unique(
            out,
            seen,
            TypstCompletion {
                name: keyword.to_string(),
                scope: "keyword".to_string(),
                kind: "keyword".to_string(),
                signature: String::new(),
                docs: String::new(),
            },
        );
    }
}

fn format_signature(func: &Func) -> String {
    const MAX_SHOWN: usize = 4;
    let mut parts = Vec::new();
    let mut overflow = false;
    for (index, param) in func.params().enumerate() {
        if index >= MAX_SHOWN {
            overflow = true;
            break;
        }
        parts.push(format_param(&param));
    }
    if overflow {
        parts.push("…".to_string());
    }
    format!("({})", parts.join(", "))
}

fn format_param(param: &ParamInfo) -> String {
    let name = param.name().unwrap_or("value");
    if param.variadic() {
        format!("..{name}")
    } else if param.named() && !param.positional() {
        format!("{name}:")
    } else {
        name.to_string()
    }
}

/// Turns raw Typst `func.docs()` markdown into a concise single plain-text
/// summary paragraph, stripping headings, fenced examples, `@ref[text]`
/// cross-references, and `#short-or-long[a][b]` doc macros.
fn clean_docs(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    // Stop before example headings or fenced code blocks and keep only the
    // first paragraph.
    let mut lines = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") || trimmed.starts_with('=') || trimmed.starts_with('#') {
            if !lines.is_empty() {
                break;
            }
            if trimmed.starts_with("```") || trimmed.starts_with('=') {
                break;
            }
        }
        if trimmed.is_empty() {
            if !lines.is_empty() {
                break;
            }
            continue;
        }
        lines.push(trimmed);
    }
    let joined = lines.join(" ");
    let stripped = strip_doc_markup(&joined);
    let collapsed = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_chars(&collapsed, 220)
}

fn strip_doc_markup(input: &str) -> String {
    // 1. Replace `#short-or-long[a][b]` (and similar `#ident[...]` doc macros)
    //    with their first bracketed content.
    let step1 = strip_hash_macros(input);
    // 2. Replace `@ref[label]` with `label`, or bare `@ref` with its tail segment.
    let step2 = strip_at_refs(&step1);
    // 3. Remove markdown inline formatting markers (`[text](url)` -> `text`, `**`, `*`, `_`, `` ` ``).
    let step3 = strip_markdown_links(&step2);
    step3.replace("**", "").replace('`', "")
}

fn strip_hash_macros(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' {
            let start = i + 1;
            let mut j = start;
            while j < bytes.len()
                && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'-' || bytes[j] == b'_')
            {
                j += 1;
            }
            if j > start && j < bytes.len() && bytes[j] == b'[' {
                // Extract the first [...] block and skip any immediately
                // following [...] blocks (e.g. `#short-or-long[short][long]`).
                if let Some((first_content, mut after)) = read_bracket_group(input, j) {
                    while after < bytes.len() && bytes[after] == b'[' {
                        if let Some((_, next_after)) = read_bracket_group(input, after) {
                            after = next_after;
                        } else {
                            break;
                        }
                    }
                    out.push_str(first_content);
                    i = after;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn strip_at_refs(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'@' {
            let start = i + 1;
            let mut j = start;
            while j < bytes.len()
                && (bytes[j].is_ascii_alphanumeric()
                    || matches!(bytes[j], b'-' | b'_' | b':' | b'/' | b'.'))
            {
                j += 1;
            }
            if j > start {
                // Trim trailing sentence punctuation (e.g. `@ref.` -> stop before `.`).
                while j > start && bytes[j - 1] == b'.' {
                    j -= 1;
                }
                if j < bytes.len()
                    && bytes[j] == b'['
                    && let Some((label, after)) = read_bracket_group(input, j)
                {
                    out.push_str(label);
                    i = after;
                    continue;
                }
                let target = &input[start..j];
                let fallback = target
                    .rsplit(['/', ':', '.'])
                    .find(|part| !part.is_empty())
                    .unwrap_or(target);
                out.push_str(fallback);
                i = j;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn strip_markdown_links(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'['
            && let Some((label, after_bracket)) = read_bracket_group(input, i)
            && after_bracket < bytes.len()
            && bytes[after_bracket] == b'('
            && let Some(close_paren) = input[after_bracket + 1..].find(')')
        {
            out.push_str(label);
            i = after_bracket + 1 + close_paren + 1;
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn read_bracket_group(input: &str, open: usize) -> Option<(&str, usize)> {
    let bytes = input.as_bytes();
    if bytes.get(open) != Some(&b'[') {
        return None;
    }
    let mut depth = 0usize;
    let mut i = open;
    while i < bytes.len() {
        match bytes[i] {
            b'[' => depth += 1,
            b']' => {
                depth -= 1;
                if depth == 0 {
                    return Some((&input[open + 1..i], i + 1));
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn truncate_chars(text: &str, max: usize) -> String {
    let count = text.chars().count();
    if count <= max {
        return text.to_string();
    }
    let mut cut: String = text.chars().take(max.saturating_sub(1)).collect();
    if let Some(space) = cut.rfind(' ')
        && space > max / 2
    {
        cut.truncate(space);
    }
    cut.push('…');
    cut
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::typst_engine::Engine;

    fn find(scope: &str, name: &str) -> Option<&'static TypstCompletion> {
        list()
            .iter()
            .find(|item| item.scope == scope && item.name == name)
    }

    // Minimal valid 1x1 transparent PNG so `#image("plik.png")` / `#image("file.png")`
    // compile cleanly through real Typst 0.15 in the snippet test.
    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    /// Instantiate a CodeMirror snippet template by replacing `${n:default}`
    /// with `default` and `${n}` with empty text, and unescaping `\{` / `\}`.
    fn instantiate_snippet(template: &str) -> String {
        let mut out = String::with_capacity(template.len());
        let bytes = template.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'$'
                && bytes.get(i + 1) == Some(&b'{')
                && let Some(rel_close) = template[i + 2..].find('}')
            {
                let inner = &template[i + 2..i + 2 + rel_close];
                if let Some((_, default)) = inner.split_once(':') {
                    out.push_str(default);
                }
                i = i + 2 + rel_close + 1;
                continue;
            }
            if bytes[i] == b'\\' && matches!(bytes.get(i + 1), Some(b'{' | b'}')) {
                out.push(bytes[i + 1] as char);
                i += 2;
                continue;
            }
            let ch = template[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
        out
    }

    #[test]
    fn contains_key_global_calc_math_and_keyword_entries() {
        for name in ["figure", "table", "image", "outline", "align", "calc.sin"] {
            let item = find("global", name).unwrap_or_else(|| panic!("missing global {name}"));
            assert_eq!(item.kind, "func", "{name} should be func");
            assert!(
                item.signature.starts_with('(') && item.signature.ends_with(')'),
                "{name} signature: {:?}",
                item.signature
            );
        }

        for name in ["calc.pi", "calc.e", "calc.tau", "calc.inf"] {
            let item = find("global", name).unwrap_or_else(|| panic!("missing {name}"));
            assert_eq!(item.kind, "constant", "{name} should be constant");
        }

        for name in ["calc", "sym", "math", "sys", "pdf"] {
            let item = find("global", name).unwrap_or_else(|| panic!("missing module {name}"));
            assert_eq!(item.kind, "module", "{name} should be module");
        }
        assert!(find("global", "emoji").is_none(), "emoji must be excluded");

        let int_type = find("global", "int").expect("missing type int");
        assert_eq!(int_type.kind, "type");
        assert!(!int_type.signature.is_empty(), "int has a constructor");

        let content_type = find("global", "content").expect("missing type content");
        assert_eq!(content_type.kind, "type");
        assert!(
            content_type.signature.is_empty(),
            "content has no constructor"
        );

        for name in ["frac", "sqrt", "mat", "vec", "cases"] {
            let item = find("math", name).unwrap_or_else(|| panic!("missing math func {name}"));
            assert_eq!(item.kind, "func");
        }

        for name in ["sin", "lim", "dif", "cos", "log", "ln", "det"] {
            let item = find("math", name).unwrap_or_else(|| panic!("missing math operator {name}"));
            assert_eq!(item.kind, "operator");
        }

        for name in ["thin", "med", "thick", "quad", "wide"] {
            let item = find("math", name).unwrap_or_else(|| panic!("missing math spacing {name}"));
            assert_eq!(item.kind, "spacing");
        }

        for kw in KEYWORDS {
            let item = find("keyword", kw).unwrap_or_else(|| panic!("missing keyword {kw}"));
            assert_eq!(item.kind, "keyword");
        }
        assert_eq!(KEYWORDS.len(), 22);
    }

    // covers: spec 0014 AC-6
    #[test]
    fn includes_prelude_constants_skips_deprecations_and_formats_compact_signatures() {
        // OnceLock returns the exact same static slice across calls.
        assert!(std::ptr::eq(list().as_ptr(), list().as_ptr()));

        // Prelude constants exist in global scope; literal keywords are NOT duplicated there.
        for name in ["red", "left", "center", "ltr"] {
            let item = find("global", name).unwrap_or_else(|| panic!("missing constant {name}"));
            assert_eq!(item.kind, "constant", "{name} should be constant");
            assert!(item.signature.is_empty());
        }
        for literal in ["none", "auto", "true", "false"] {
            assert!(
                find("global", literal).is_none(),
                "literal keyword {literal} must not duplicate in global scope"
            );
            assert!(find("keyword", literal).is_some());
        }

        // Compact signatures: named params end with `:`, variadic start with `..`, >4 params end with `…`.
        let figure = find("global", "figure").expect("missing figure");
        assert!(
            figure.signature.contains("…"),
            "figure: {}",
            figure.signature
        );
        let table = find("global", "table").expect("missing table");
        assert!(
            table.signature.contains("columns:") || table.signature.contains(".."),
            "table: {}",
            table.signature
        );

        // No deprecated binding from bundled Typst 0.15 appears in `list()`.
        let library = Library::builder().build();
        for (name, binding) in library.global.scope().iter() {
            if binding.deprecation().is_some() {
                assert!(
                    find("global", name.as_str()).is_none(),
                    "deprecated global {} leaked",
                    name.as_str()
                );
            }
        }
        for (name, binding) in library.math.scope().iter() {
            if binding.deprecation().is_some() {
                assert!(
                    find("math", name.as_str()).is_none(),
                    "deprecated math {} leaked",
                    name.as_str()
                );
            }
        }
    }

    #[test]
    fn has_no_duplicates_and_no_raw_doc_macros() {
        let items = list();
        assert!(
            items.len() > 150,
            "expected rich catalog, got {}",
            items.len()
        );
        let mut seen = HashSet::new();
        for item in items {
            assert!(
                seen.insert((&item.scope, &item.name)),
                "duplicate ({}, {})",
                item.scope,
                item.name
            );
            assert!(
                !item.docs.contains("@reference:"),
                "unstripped @reference in {}: {}",
                item.name,
                item.docs
            );
            assert!(
                !item.docs.contains("#short-or-long"),
                "unstripped #short-or-long in {}: {}",
                item.name,
                item.docs
            );
        }
    }

    #[test]
    fn strips_internal_typst_doc_markup() {
        let raw = "Creates a #short-or-long[figure][graphical figure] with @reference:model/caption[a caption].\n\n= Example\n```example\n#figure[]\n```";
        assert_eq!(clean_docs(raw), "Creates a figure with a caption.");
        assert_eq!(clean_docs("   \n\t "), "");
        assert_eq!(
            clean_docs(
                "See @reference:model/heading. Also **bold** `code` and [docs](https://typst.app)."
            ),
            "See heading. Also bold code and docs."
        );
        let long = format!("{} tail", "word ".repeat(60));
        let cleaned = clean_docs(&long);
        assert!(cleaned.chars().count() <= 220);
        assert!(cleaned.ends_with('…'));
    }

    #[derive(Deserialize)]
    struct SnippetFile {
        snippets: Vec<SnippetDef>,
        #[serde(rename = "latexAliases")]
        latex_aliases: Vec<LatexAliasDef>,
    }

    #[derive(Deserialize)]
    struct SnippetDef {
        id: String,
        scope: String,
        template: LocalizedTemplate,
    }

    #[derive(Deserialize)]
    struct LocalizedTemplate {
        pl: String,
        en: String,
    }

    #[derive(Deserialize)]
    struct LatexAliasDef {
        latex: String,
        target: String,
        kind: String,
        template: Option<LocalizedTemplate>,
    }

    #[test]
    fn all_20_curated_snippets_compile_cleanly_in_pl_and_en() {
        let data: SnippetFile =
            serde_json::from_str(include_str!("../../src/lib/suggestSnippets.json"))
                .expect("suggestSnippets.json should be valid JSON");
        assert_eq!(
            data.snippets.len(),
            20,
            "expected exactly 20 curated snippets"
        );

        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("plik.png"), TINY_PNG).unwrap();
        std::fs::write(dir.path().join("file.png"), TINY_PNG).unwrap();
        let engine = Engine::new();

        for snippet in &data.snippets {
            for (locale, tpl) in [("pl", &snippet.template.pl), ("en", &snippet.template.en)] {
                let filled = instantiate_snippet(tpl);
                let source = if snippet.scope == "math" {
                    format!("$ {filled} $\n")
                } else {
                    format!("#{filled}\n")
                };
                let result = engine
                    .render(dir.path(), "note.typ", &source, 1)
                    .expect("engine should run");
                let problems: Vec<String> = result
                    .diagnostics
                    .iter()
                    .map(|d| format!("{}: {}", d.severity, d.message))
                    .collect();
                assert!(
                    problems.is_empty(),
                    "snippet {} ({locale}) failed to compile:\nsource:\n{source}\nproblems: {problems:?}",
                    snippet.id
                );
            }
        }
    }

    #[test]
    fn supplemental_latex_aliases_resolve_to_valid_typst_math() {
        let data: SnippetFile =
            serde_json::from_str(include_str!("../../src/lib/suggestSnippets.json"))
                .expect("suggestSnippets.json should be valid JSON");
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::new();

        for alias in &data.latex_aliases {
            let source = match alias.kind.as_str() {
                "operator" | "spacing" => {
                    assert!(
                        find("math", &alias.target).is_some(),
                        "latex \\{} target {} not in math scope",
                        alias.latex,
                        alias.target
                    );
                    format!("$ {} x $\n", alias.target)
                }
                "func" => {
                    format!("$ {}(x) $\n", alias.target)
                }
                "template" => {
                    let tpl = alias
                        .template
                        .as_ref()
                        .expect("template alias needs template");
                    for (locale, raw) in [("pl", &tpl.pl), ("en", &tpl.en)] {
                        let source = format!("$ {} $\n", instantiate_snippet(raw));
                        let result = engine
                            .render(dir.path(), "note.typ", &source, 1)
                            .expect("engine should run");
                        let problems: Vec<String> = result
                            .diagnostics
                            .iter()
                            .map(|d| format!("{}: {}", d.severity, d.message))
                            .collect();
                        assert!(
                            problems.is_empty(),
                            "latex template alias \\{} ({locale}) failed:\n{source}\n{problems:?}",
                            alias.latex
                        );
                    }
                    continue;
                }
                other => panic!("unexpected latex alias kind {other}"),
            };
            let result = engine
                .render(dir.path(), "note.typ", &source, 1)
                .expect("engine should run");
            let problems: Vec<String> = result
                .diagnostics
                .iter()
                .map(|d| format!("{}: {}", d.severity, d.message))
                .collect();
            assert!(
                problems.is_empty(),
                "latex alias \\{} -> {} failed:\n{source}\n{problems:?}",
                alias.latex,
                alias.target
            );
        }
    }
}
