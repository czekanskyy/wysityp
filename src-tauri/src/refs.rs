//! Typst `@` reference indexer backed by `typst_syntax::parse` (spec 0014, AC-8, AC-9).
//!
//! `index_note` parses the live active buffer in memory without touching disk,
//! returning existing `<label>` targets, unlabelled headings, markup-context
//! unlabelled `#figure(...)` / `#figure[...]` calls with exact UTF-8 byte spans
//! and insertion offsets, and workspace-relative `#include`/`#import` targets.
//!
//! `index_workspace` walks `.typ` files inside the open workspace root behind
//! `files::resolve_inside_root` with symlink, hidden, `*.assets`, 2 MB, and
//! 500-file guards, returning strictly read-only existing `<label>` targets.

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use specta::Type;
use typst_syntax::ast::{self, AstNode};
use typst_syntax::{SyntaxKind, SyntaxNode};

use crate::files;

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_WORKSPACE_FILES: usize = 500;

/// One `@` reference target extracted from a Typst note.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct RefTarget {
    /// `"label"`, `"heading"`, or `"figure"`.
    pub kind: String,
    pub label: Option<String>,
    pub title: String,
    pub file: String,
    /// 1-based line number in the note.
    pub line: u32,
    /// Inclusive UTF-8 byte start offset (populated in `index_note_refs`, `None` in workspace index).
    pub start_byte: Option<u32>,
    /// Inclusive UTF-8 byte end offset (populated in `index_note_refs`, `None` in workspace index).
    pub end_byte: Option<u32>,
    /// UTF-8 byte offset where ` <slug>` inserts for unlabelled local headings/figures only.
    pub insert_byte: Option<u32>,
}

/// Active buffer references and `#include`/`#import` workspace links.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct NoteRefs {
    pub targets: Vec<RefTarget>,
    pub linked_files: Vec<String>,
}

/// Existing `<label>` targets for one `.typ` file in the open workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct FileRefs {
    pub path: String,
    pub targets: Vec<RefTarget>,
}

/// Read-only index of existing `<label>` targets across the open workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct WorkspaceRefs {
    pub files: Vec<FileRefs>,
}

/// Index the active live buffer in memory (never reads or writes disk).
///
/// When `workspace_root` is `Some(root)` and `note_rel` is the note's
/// workspace-relative path (e.g. `"lectures/w1.typ"`), `#include` and `#import`
/// string literals are resolved inside `root` via `files::resolve_inside_root`
/// (silently skipping escaping paths and `@` package imports).
pub fn index_note(
    file_label: &str,
    source: &str,
    workspace_root: Option<&Path>,
    note_rel: Option<&str>,
) -> NoteRefs {
    let root = typst_syntax::parse(source);
    let line_starts = compute_line_starts(source);
    let mut targets = Vec::new();
    let mut raw_links = Vec::new();

    walk_node(
        &root,
        0,
        source,
        file_label,
        &line_starts,
        true,
        &mut targets,
        &mut raw_links,
    );

    let linked_files = match (workspace_root, note_rel) {
        (Some(ws_root), Some(rel)) => resolve_linked_files(ws_root, rel, &raw_links),
        _ => Vec::new(),
    };

    NoteRefs {
        targets,
        linked_files,
    }
}

/// Walk `.typ` files inside `workspace_root` and collect strictly existing `<label>`
/// targets (never unlabelled headings/figures).
pub fn index_workspace(workspace_root: &Path) -> WorkspaceRefs {
    let Ok(canonical_ws) = files::canonical_root(workspace_root) else {
        return WorkspaceRefs { files: Vec::new() };
    };
    let mut files_out = Vec::new();
    let mut visited_files = 0usize;
    walk_workspace_dir(
        &canonical_ws,
        &canonical_ws,
        &mut visited_files,
        &mut files_out,
    );
    files_out.sort_by(|a, b| a.path.cmp(&b.path));
    WorkspaceRefs { files: files_out }
}

fn walk_workspace_dir(root: &Path, dir: &Path, visited_files: &mut usize, out: &mut Vec<FileRefs>) {
    if *visited_files >= MAX_WORKSPACE_FILES {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<(PathBuf, std::fs::FileType)> = Vec::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        paths.push((entry.path(), ft));
    }
    paths.sort_by(|a, b| a.0.cmp(&b.0));

    for (path, ft) in paths {
        if *visited_files >= MAX_WORKSPACE_FILES {
            return;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        if ft.is_dir() {
            if name.to_lowercase().ends_with(".assets") {
                continue;
            }
            walk_workspace_dir(root, &path, visited_files, out);
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        let is_typ = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("typ"));
        if !is_typ {
            continue;
        }
        let Ok(rel_path) = path.strip_prefix(root) else {
            continue;
        };
        let rel = rel_path.to_string_lossy().replace('\\', "/");
        let Ok(resolved) = files::resolve_inside_root(root, &rel) else {
            continue;
        };
        let Ok(meta) = std::fs::symlink_metadata(&resolved) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_FILE_BYTES {
            continue;
        }
        *visited_files += 1;
        let Ok(bytes) = std::fs::read(&resolved) else {
            continue;
        };
        let Ok(source) = String::from_utf8(bytes) else {
            continue;
        };
        let targets = extract_workspace_labels(&rel, &source);
        if !targets.is_empty() {
            out.push(FileRefs { path: rel, targets });
        }
    }
}

fn extract_workspace_labels(rel: &str, source: &str) -> Vec<RefTarget> {
    let root = typst_syntax::parse(source);
    let line_starts = compute_line_starts(source);
    let mut targets = Vec::new();
    let mut links = Vec::new();
    walk_node(
        &root,
        0,
        source,
        rel,
        &line_starts,
        false,
        &mut targets,
        &mut links,
    );
    targets
}

fn compute_line_starts(source: &str) -> Vec<usize> {
    let mut starts = vec![0usize];
    for (idx, byte) in source.bytes().enumerate() {
        if byte == b'\n' {
            starts.push(idx + 1);
        }
    }
    starts
}

fn line_number_at(line_starts: &[usize], byte_offset: usize) -> u32 {
    match line_starts.binary_search(&byte_offset) {
        Ok(idx) => (idx + 1) as u32,
        Err(idx) => idx as u32,
    }
}

#[allow(clippy::too_many_arguments)]
fn walk_node(
    node: &SyntaxNode,
    offset: usize,
    source: &str,
    file: &str,
    line_starts: &[usize],
    include_unlabelled: bool,
    targets: &mut Vec<RefTarget>,
    links: &mut Vec<String>,
) {
    match node.kind() {
        SyntaxKind::Markup => {
            walk_markup(
                node,
                offset,
                source,
                file,
                line_starts,
                include_unlabelled,
                targets,
                links,
            );
            return;
        }
        SyntaxKind::ModuleInclude => {
            if let Some(inc) = node.cast::<ast::ModuleInclude>()
                && let ast::Expr::Str(s) = inc.source()
            {
                links.push(s.get().to_string());
            }
        }
        SyntaxKind::ModuleImport => {
            if let Some(imp) = node.cast::<ast::ModuleImport>()
                && let ast::Expr::Str(s) = imp.source()
            {
                links.push(s.get().to_string());
            }
        }
        SyntaxKind::Label => {
            if let Some(name) = label_name(node) {
                let end = offset + node.len();
                targets.push(RefTarget {
                    kind: "label".to_string(),
                    label: Some(name),
                    title: String::new(),
                    file: file.to_string(),
                    line: line_number_at(line_starts, offset),
                    start_byte: include_unlabelled.then_some(offset as u32),
                    end_byte: include_unlabelled.then_some(end as u32),
                    insert_byte: None,
                });
            }
            return;
        }
        _ => {}
    }

    let mut cursor = offset;
    for child in node.children() {
        walk_node(
            child,
            cursor,
            source,
            file,
            line_starts,
            include_unlabelled,
            targets,
            links,
        );
        cursor += child.len();
    }
}

#[allow(clippy::too_many_arguments)]
fn walk_markup(
    markup: &SyntaxNode,
    offset: usize,
    source: &str,
    file: &str,
    line_starts: &[usize],
    include_unlabelled: bool,
    targets: &mut Vec<RefTarget>,
    links: &mut Vec<String>,
) {
    let children: Vec<&SyntaxNode> = markup.children().collect();
    let mut offsets = Vec::with_capacity(children.len());
    let mut cursor = offset;
    for child in &children {
        offsets.push(cursor);
        cursor += child.len();
    }

    let mut consumed = vec![false; children.len()];
    let mut i = 0;
    while i < children.len() {
        if consumed[i] {
            i += 1;
            continue;
        }
        let child = children[i];
        let child_start = offsets[i];
        let child_end = child_start + child.len();

        // 1. Heading (with optional attached `<label>` on the same line)
        if child.kind() == SyntaxKind::Heading {
            let attached = find_attached_label(&children, i + 1, false);
            let label = attached.and_then(|lbl_idx| {
                consumed[lbl_idx] = true;
                label_name(children[lbl_idx])
            });
            let title = heading_title(child);
            if label.is_some() || include_unlabelled {
                let insert_byte = if label.is_none() && include_unlabelled {
                    Some(heading_insert_byte(child, child_start, source) as u32)
                } else {
                    None
                };
                targets.push(RefTarget {
                    kind: "heading".to_string(),
                    label,
                    title,
                    file: file.to_string(),
                    line: line_number_at(line_starts, child_start),
                    start_byte: include_unlabelled.then_some(child_start as u32),
                    end_byte: include_unlabelled.then_some(child_end as u32),
                    insert_byte,
                });
            }
            // Still walk heading children for any embedded `#include` / `#import` or inner labels.
            walk_children(
                child,
                child_start,
                source,
                file,
                line_starts,
                include_unlabelled,
                targets,
                links,
            );
            i += 1;
            continue;
        }

        // 2. Markup-context `#figure(...)` / `#figure[...]`
        if child.kind() == SyntaxKind::Hash
            && i + 1 < children.len()
            && children[i + 1].kind() == SyntaxKind::FuncCall
            && is_figure_call(children[i + 1])
        {
            let call = children[i + 1];
            let call_start = offsets[i + 1];
            let call_end = call_start + call.len();
            consumed[i + 1] = true;

            let attached = find_attached_label(&children, i + 2, true);
            let label = attached.and_then(|lbl_idx| {
                consumed[lbl_idx] = true;
                label_name(children[lbl_idx])
            });
            let caption = figure_caption(call);
            if label.is_some() || include_unlabelled {
                let insert_byte = if label.is_none() && include_unlabelled {
                    Some(call_end as u32)
                } else {
                    None
                };
                targets.push(RefTarget {
                    kind: "figure".to_string(),
                    label,
                    title: caption,
                    file: file.to_string(),
                    line: line_number_at(line_starts, child_start),
                    start_byte: include_unlabelled.then_some(child_start as u32),
                    end_byte: include_unlabelled.then_some(call_end as u32),
                    insert_byte,
                });
            }
            // Walk inside `#figure(...)` arguments (e.g. inner labels or `#include`).
            walk_children(
                call,
                call_start,
                source,
                file,
                line_starts,
                include_unlabelled,
                targets,
                links,
            );
            i += 2;
            continue;
        }

        walk_node(
            child,
            child_start,
            source,
            file,
            line_starts,
            include_unlabelled,
            targets,
            links,
        );
        i += 1;
    }
}

#[allow(clippy::too_many_arguments)]
fn walk_children(
    node: &SyntaxNode,
    offset: usize,
    source: &str,
    file: &str,
    line_starts: &[usize],
    include_unlabelled: bool,
    targets: &mut Vec<RefTarget>,
    links: &mut Vec<String>,
) {
    let mut cursor = offset;
    for child in node.children() {
        walk_node(
            child,
            cursor,
            source,
            file,
            line_starts,
            include_unlabelled,
            targets,
            links,
        );
        cursor += child.len();
    }
}

/// Finds a `<label>` attached right after a heading (same line) or `#figure(...)`
/// (same line or single newline with no blank line).
fn find_attached_label(
    children: &[&SyntaxNode],
    start: usize,
    allow_single_newline: bool,
) -> Option<usize> {
    let mut j = start;
    while j < children.len() {
        let node = children[j];
        match node.kind() {
            SyntaxKind::Label => return Some(j),
            SyntaxKind::Space => {
                let text = node.leaf_text().as_str();
                let newlines = text.bytes().filter(|&b| b == b'\n').count();
                if newlines == 0 || (allow_single_newline && newlines == 1) {
                    j += 1;
                    continue;
                }
                return None;
            }
            SyntaxKind::LineComment | SyntaxKind::BlockComment => {
                j += 1;
                continue;
            }
            _ => return None,
        }
    }
    None
}

fn label_name(node: &SyntaxNode) -> Option<String> {
    if let Some(lbl) = node.cast::<ast::Label>() {
        let name = lbl.get().trim();
        if !name.is_empty() {
            return Some(name.to_string());
        }
    }
    let raw = node.leaf_text().as_str();
    let trimmed = raw
        .strip_prefix('<')
        .and_then(|s| s.strip_suffix('>'))
        .unwrap_or(raw)
        .trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

fn is_figure_call(call: &SyntaxNode) -> bool {
    let Some(fc) = call.cast::<ast::FuncCall>() else {
        return false;
    };
    matches!(fc.callee(), ast::Expr::Ident(ident) if ident.as_str() == "figure")
}

fn heading_title(heading: &SyntaxNode) -> String {
    let mut out = String::new();
    for child in heading.children() {
        if matches!(
            child.kind(),
            SyntaxKind::HeadingMarker
                | SyntaxKind::LineComment
                | SyntaxKind::BlockComment
                | SyntaxKind::Label
        ) {
            continue;
        }
        collect_plain_text(child, &mut out);
    }
    collapse_whitespace(&out)
}

/// Computes the exact UTF-8 byte offset where ` <slug>` inserts for an unlabelled
/// heading: right after the heading's body content, before any trailing spaces,
/// inline comments, and `\r\n` / `\n`.
fn heading_insert_byte(heading: &SyntaxNode, heading_start: usize, source: &str) -> usize {
    let children: Vec<&SyntaxNode> = heading.children().collect();
    let mut end = heading_start + heading.len();
    for child in children.iter().rev() {
        match child.kind() {
            SyntaxKind::Space
            | SyntaxKind::Parbreak
            | SyntaxKind::Linebreak
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment => {
                end -= child.len();
            }
            _ => break,
        }
    }
    // Also trim any trailing horizontal whitespace or line breaks inside the
    // trailing content slice (e.g. a Text leaf ending with spaces or `\r\n`).
    let bytes = source.as_bytes();
    while end > heading_start && matches!(bytes[end - 1], b' ' | b'\t' | b'\r' | b'\n') {
        end -= 1;
    }
    end
}

fn figure_caption(call: &SyntaxNode) -> String {
    let Some(fc) = call.cast::<ast::FuncCall>() else {
        return String::new();
    };
    for arg in fc.args().items() {
        if let ast::Arg::Named(named) = arg
            && named.name().as_str() == "caption"
        {
            let mut out = String::new();
            collect_plain_text(named.expr().to_untyped(), &mut out);
            return collapse_whitespace(&out);
        }
    }
    String::new()
}

fn collect_plain_text(node: &SyntaxNode, out: &mut String) {
    match node.kind() {
        SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Label => return,
        SyntaxKind::Text | SyntaxKind::Space | SyntaxKind::SmartQuote => {
            out.push_str(node.leaf_text().as_str());
            return;
        }
        SyntaxKind::Escape => {
            let text = node.leaf_text().as_str();
            out.push_str(text.strip_prefix('\\').unwrap_or(text));
            return;
        }
        SyntaxKind::Str => {
            if let Some(s) = node.cast::<ast::Str>() {
                out.push_str(&s.get());
                return;
            }
        }
        SyntaxKind::Math => {
            // Keep compact math text if a heading/caption contains inline math.
            let mut raw = String::new();
            collect_raw_text(node, &mut raw);
            out.push_str(raw.trim_matches('$').trim());
            return;
        }
        _ => {}
    }
    for child in node.children() {
        collect_plain_text(child, out);
    }
}

fn collect_raw_text(node: &SyntaxNode, out: &mut String) {
    let leaf = node.leaf_text();
    if !leaf.is_empty() {
        out.push_str(leaf.as_str());
    }
    for child in node.children() {
        collect_raw_text(child, out);
    }
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Resolves `#include` / `#import` string literals against `workspace_root`
/// and the active note's workspace-relative path.
///
/// - Package imports starting with `@` are skipped.
/// - Leading `/` paths resolve from `workspace_root`.
/// - Relative paths resolve from the active note's parent directory.
/// - Every resolved path is checked via `files::resolve_inside_root`, silently
///   skipping any path that escapes the workspace root.
fn resolve_linked_files(
    workspace_root: &Path,
    note_rel: &str,
    raw_links: &[String],
) -> Vec<String> {
    let Ok(canonical_ws) = files::canonical_root(workspace_root) else {
        return Vec::new();
    };
    let normalized = note_rel.replace('\\', "/");
    let parent_parts: Vec<&str> = match normalized.rsplit_once('/') {
        Some((parent, _)) if !parent.is_empty() => parent.split('/').collect(),
        _ => Vec::new(),
    };

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for raw in raw_links {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('@') {
            continue;
        }
        let normalized_rel = if let Some(abs_in_ws) = trimmed.strip_prefix('/') {
            normalize_relative_segments(&[], abs_in_ws)
        } else {
            normalize_relative_segments(&parent_parts, trimmed)
        };
        let Some(rel_candidate) = normalized_rel else {
            continue;
        };
        let Ok(resolved) = files::resolve_inside_root(&canonical_ws, &rel_candidate) else {
            continue;
        };
        let Ok(stripped) = resolved.strip_prefix(&canonical_ws) else {
            continue;
        };
        let rel = stripped.to_string_lossy().replace('\\', "/");
        if rel.is_empty() {
            continue;
        }
        if seen.insert(rel.to_lowercase()) {
            out.push(rel);
        }
    }
    out
}

/// Normalizes a workspace-relative path by collapsing `.` and `..` segments.
/// Returns `None` if `..` climbs above the workspace root or if empty/invalid.
fn normalize_relative_segments(base: &[&str], target: &str) -> Option<String> {
    let clean = target.replace('\\', "/");
    let mut stack: Vec<String> = base.iter().map(|s| (*s).to_string()).collect();
    for part in Path::new(&clean).components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                stack.pop()?;
            }
            Component::Normal(seg) => {
                let s = seg.to_str()?;
                if !s.is_empty() {
                    stack.push(s.to_string());
                }
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if stack.is_empty() {
        None
    } else {
        Some(stack.join("/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indexes_labels_headings_and_crlf_insert_bytes() {
        let source = "= Wstęp <sec-wstep>\r\n\r\n== Twierdzenie o całce   // uwaga\r\n\r\n$ a^2 + b^2 = c^2 $ <eq-1>\r\n";
        let refs = index_note("note.typ", source, None, None);

        assert_eq!(refs.targets.len(), 3);

        // 1. Labelled heading
        let h1 = &refs.targets[0];
        assert_eq!(h1.kind, "heading");
        assert_eq!(h1.label.as_deref(), Some("sec-wstep"));
        assert_eq!(h1.title, "Wstęp");
        assert_eq!(h1.line, 1);
        assert_eq!(h1.insert_byte, None);

        // 2. Unlabelled Polish heading with trailing spaces, inline comment, and CRLF
        let h2 = &refs.targets[1];
        assert_eq!(h2.kind, "heading");
        assert_eq!(h2.label, None);
        assert_eq!(h2.title, "Twierdzenie o całce");
        assert_eq!(h2.line, 3);
        let ins = h2
            .insert_byte
            .expect("unlabelled heading needs insert_byte") as usize;
        assert_eq!(&source[..ins].ends_with("całce"), &true);
        assert!(source[ins..].starts_with("   // uwaga\r\n"));

        // 3. Standalone equation label
        let eq = &refs.targets[2];
        assert_eq!(eq.kind, "label");
        assert_eq!(eq.label.as_deref(), Some("eq-1"));
        assert_eq!(eq.line, 5);
        assert_eq!(eq.insert_byte, None);
    }

    #[test]
    fn indexes_multiline_markup_figures_and_skips_code_figures() {
        let source = concat!(
            "#let helper(x) = figure(x, caption: [Nie w tekście])\n",
            "#{ figure(rect(), caption: [W bloku kodu]) }\n",
            "#figure(\n  rect(),\n  caption: [Wykres funkcji],\n)\n\n",
            "#figure(\n  rect(),\n  caption: [Już opisany],\n) <fig-done>\n",
        );
        let refs = index_note("note.typ", source, None, None);

        // Only the two markup-context `#figure(...)` calls appear (neither `#let` nor `#{}`).
        assert_eq!(refs.targets.len(), 2, "targets: {:?}", refs.targets);

        let unlabelled = &refs.targets[0];
        assert_eq!(unlabelled.kind, "figure");
        assert_eq!(unlabelled.label, None);
        assert_eq!(unlabelled.title, "Wykres funkcji");
        assert_eq!(unlabelled.line, 3);
        let ins = unlabelled
            .insert_byte
            .expect("unlabelled figure needs insert_byte") as usize;
        assert_eq!(&source[ins - 1..ins], ")");
        assert_eq!(&source[ins..ins + 2], "\n\n");

        let labelled = &refs.targets[1];
        assert_eq!(labelled.kind, "figure");
        assert_eq!(labelled.label.as_deref(), Some("fig-done"));
        assert_eq!(labelled.title, "Już opisany");
        assert_eq!(labelled.insert_byte, None);
    }

    #[test]
    fn resolves_workspace_include_and_import_paths_and_skips_escapes_and_packages() {
        let dir = tempfile::tempdir().unwrap();
        files::write_note(dir.path(), "common.typ", "= Common <common>\n").unwrap();
        files::write_note(dir.path(), "sub/helper.typ", "= Helper <helper>\n").unwrap();
        files::write_note(dir.path(), "sub/main.typ", "= Main\n").unwrap();

        let source = concat!(
            "#import \"@preview/cetz:0.3.0\"\n",
            "#include \"/common.typ\"\n",
            "#import \"../common.typ\": *\n",
            "#include \"helper.typ\"\n",
            "#include \"../../outside.typ\"\n",
        );

        let refs = index_note(
            "sub/main.typ",
            source,
            Some(dir.path()),
            Some("sub/main.typ"),
        );
        assert_eq!(refs.linked_files, vec!["common.typ", "sub/helper.typ"]);
    }

    #[test]
    fn workspace_index_returns_only_existing_labels_and_respects_guards() {
        let dir = tempfile::tempdir().unwrap();
        files::write_note(
            dir.path(),
            "a.typ",
            "= Tytuł <sec-a>\n\n== Bez etykiety\n\n#figure(rect(), caption: [Rys]) <fig-a>\n\n#figure(rect(), caption: [Bez])\n",
        )
        .unwrap();
        files::write_note(dir.path(), "sub/b.typ", "$ x = 1 $ <eq-b>\n").unwrap();
        // Hidden folder and `.assets` folder must be skipped.
        std::fs::create_dir_all(dir.path().join(".hidden")).unwrap();
        std::fs::write(dir.path().join(".hidden/secret.typ"), "= H <hidden>\n").unwrap();
        std::fs::create_dir_all(dir.path().join("a.assets")).unwrap();
        std::fs::write(dir.path().join("a.assets/inner.typ"), "= A <assets>\n").unwrap();
        // Non-UTF-8 file must be skipped.
        std::fs::write(dir.path().join("bad.typ"), [0xff, 0xfe, 0xfd]).unwrap();
        // Over-2MB file must be skipped.
        let huge = format!(
            "= Big <big>\n{}",
            "a".repeat((MAX_FILE_BYTES as usize) + 16)
        );
        std::fs::write(dir.path().join("huge.typ"), huge).unwrap();

        let ws = index_workspace(dir.path());
        let paths: Vec<&str> = ws.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["a.typ", "sub/b.typ"]);

        // Only labelled targets are included; start/end/insert bytes are None.
        let a_targets = &ws.files[0].targets;
        assert_eq!(a_targets.len(), 2);
        assert_eq!(a_targets[0].label.as_deref(), Some("sec-a"));
        assert_eq!(a_targets[0].kind, "heading");
        assert_eq!(a_targets[0].title, "Tytuł");
        assert_eq!(a_targets[0].insert_byte, None);
        assert_eq!(a_targets[0].start_byte, None);
        assert_eq!(a_targets[1].label.as_deref(), Some("fig-a"));
        assert_eq!(a_targets[1].kind, "figure");
        assert_eq!(a_targets[1].title, "Rys");

        assert_eq!(ws.files[1].targets.len(), 1);
        assert_eq!(ws.files[1].targets[0].label.as_deref(), Some("eq-b"));
    }

    #[test]
    fn heading_caret_at_end_is_covered_by_inclusive_span() {
        let source = "= Heading @";
        let refs = index_note("note.typ", source, None, None);
        assert_eq!(refs.targets.len(), 1);
        let h = &refs.targets[0];
        let caret_byte = source.len() as u32;
        assert!(h.start_byte.unwrap() <= caret_byte && caret_byte <= h.end_byte.unwrap());
    }

    #[test]
    fn indexes_content_block_figure_and_tolerates_incomplete_syntax() {
        let source = "= Wstęp\n\n#figure[Schemat blokowy]\n\n$ x + ";
        let refs = index_note("note.typ", source, None, None);
        assert_eq!(refs.targets.len(), 2);
        assert_eq!(refs.targets[0].kind, "heading");
        assert_eq!(refs.targets[1].kind, "figure");
        assert_eq!(refs.targets[1].label, None);
        let ins = refs.targets[1].insert_byte.expect("insert_byte") as usize;
        assert_eq!(&source[ins - 1..ins], "]");
    }

    // covers: spec 0014 AC-8, AC-9
    #[test]
    fn handles_figure_newline_labels_heading_comments_math_and_nested_escape_links() {
        let source = concat!(
            "= Całka $x^2$   /* uwaga */\r\n",
            "<not-attached-to-heading>\r\n\r\n",
            "#figure(rect(), caption: [Następny wiersz])\n<fig-next>\n\n",
            "#figure(rect(), caption: [Po pustym wierszu])\n\n<detached-label>\n",
        );
        let refs = index_note("note.typ", source, None, None);

        // 1. Heading with inline math + block comment: `<not-attached-to-heading>` on next line is NOT attached.
        let h = &refs.targets[0];
        assert_eq!(h.kind, "heading");
        assert_eq!(h.label, None);
        assert_eq!(h.title, "Całka x^2");
        let h_ins = h.insert_byte.expect("heading insert_byte") as usize;
        assert!(source[..h_ins].ends_with("$x^2$"));
        assert!(source[h_ins..].starts_with("   /* uwaga */\r\n"));

        // 2. Standalone label on line after heading.
        assert_eq!(refs.targets[1].kind, "label");
        assert_eq!(
            refs.targets[1].label.as_deref(),
            Some("not-attached-to-heading")
        );

        // 3. Figure with `<fig-next>` on single next line IS attached.
        let fig1 = &refs.targets[2];
        assert_eq!(fig1.kind, "figure");
        assert_eq!(fig1.label.as_deref(), Some("fig-next"));
        assert_eq!(fig1.title, "Następny wiersz");
        assert_eq!(fig1.insert_byte, None);

        // 4. Figure separated by blank line is unlabelled; `<detached-label>` is standalone.
        let fig2 = &refs.targets[3];
        assert_eq!(fig2.kind, "figure");
        assert_eq!(fig2.label, None);
        assert!(fig2.insert_byte.is_some());
        assert_eq!(refs.targets[4].kind, "label");
        assert_eq!(refs.targets[4].label.as_deref(), Some("detached-label"));

        // Nested and leading-slash traversal escapes are silently skipped.
        let dir = tempfile::tempdir().unwrap();
        files::write_note(dir.path(), "a/b.typ", "= B\n").unwrap();
        let escape_src = concat!(
            "#include \"a/../../../secret.typ\"\n",
            "#import \"/../secret.typ\"\n",
            "#include \"\"\n",
        );
        let esc_refs = index_note("a/b.typ", escape_src, Some(dir.path()), Some("a/b.typ"));
        assert!(esc_refs.linked_files.is_empty());
    }

    // covers: spec 0014 AC-8
    #[test]
    fn workspace_index_skips_dotfiles_non_typ_symlinks_and_missing_roots() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        files::write_note(dir.path(), "ok.typ", "= OK <ok-1>\n").unwrap();
        std::fs::write(dir.path().join(".dot.typ"), "= Dot <dot>\n").unwrap();
        std::fs::write(dir.path().join("notes.md"), "= MD <md>\n").unwrap();

        let outside_file = outside.path().join("ext.typ");
        std::fs::write(&outside_file, "= Ext <ext-1>\n").unwrap();
        let outside_dir = outside.path().join("extdir");
        std::fs::create_dir_all(&outside_dir).unwrap();
        std::fs::write(outside_dir.join("in.typ"), "= In <ext-dir>\n").unwrap();

        #[cfg(windows)]
        {
            let _ = std::os::windows::fs::symlink_file(&outside_file, dir.path().join("link.typ"));
            let _ = std::os::windows::fs::symlink_dir(&outside_dir, dir.path().join("linkdir"));
        }
        #[cfg(unix)]
        {
            let _ = std::os::unix::fs::symlink(&outside_file, dir.path().join("link.typ"));
            let _ = std::os::unix::fs::symlink(&outside_dir, dir.path().join("linkdir"));
        }

        let ws = index_workspace(dir.path());
        let paths: Vec<&str> = ws.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["ok.typ"]);

        // Nonexistent workspace root returns empty cleanly.
        let missing = index_workspace(&dir.path().join("does-not-exist"));
        assert!(missing.files.is_empty());
    }

    // covers: spec 0014 AC-8
    #[test]
    fn workspace_index_caps_at_500_typ_files() {
        let dir = tempfile::tempdir().unwrap();
        for idx in 0..505 {
            let name = format!("n{idx:03}.typ");
            std::fs::write(dir.path().join(name), format!("= N{idx} <l-{idx:03}>\n")).unwrap();
        }
        let ws = index_workspace(dir.path());
        assert_eq!(ws.files.len(), MAX_WORKSPACE_FILES);
        assert_eq!(ws.files.first().unwrap().path, "n000.typ");
        assert_eq!(ws.files.last().unwrap().path, "n499.typ");
    }
}
