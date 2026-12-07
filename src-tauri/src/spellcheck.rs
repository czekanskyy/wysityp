//! Offline Polish (`pl_PL`) and English (`en_US`) Hunspell spell checker backed
//! by `spellbook` and lossless `typst_syntax` CST prose extraction (spec 0015,
//! AC-1 to AC-5).
//!
//! Built-in dictionaries are embedded as gzip-compressed static bytes via
//! `include_bytes!`, decompressed once into an immutable `OnceLock`, and paired
//! with a cloned snapshot of `UserDictionary` per call so built-in stems are
//! never mutated and no lock is held during checking.

use std::collections::HashSet;
use std::io::Read;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use specta::Type;
use spellbook::Dictionary;
use typst_syntax::{SyntaxKind, SyntaxNode};

use crate::dictionary::UserDictionary;
use crate::error::{AppError, AppResult};

const PL_AFF_GZ: &[u8] = include_bytes!("../dictionaries/pl_PL.aff.gz");
const PL_DIC_GZ: &[u8] = include_bytes!("../dictionaries/pl_PL.dic.gz");
const EN_AFF_GZ: &[u8] = include_bytes!("../dictionaries/en_US.aff.gz");
const EN_DIC_GZ: &[u8] = include_bytes!("../dictionaries/en_US.dic.gz");

pub const MAX_ISSUES: usize = 500;
pub const MAX_SUGGESTIONS: usize = 6;
const MAX_USER_DICT_FOR_SUGGEST: usize = 500;
const USER_DICT_SUGGEST_MAX_DISTANCE: u32 = 4;

const KNOWN_FILE_EXTENSIONS: &[&str] = &[
    "typ", "pdf", "png", "jpg", "jpeg", "gif", "webp", "svg", "md", "tex", "bib", "json", "toml",
    "yaml", "yml", "csv", "txt", "rs", "ts", "js", "py", "c", "cpp", "h", "java", "html", "css",
    "zip", "gz",
];

/// One misspelled prose word in a Typst note with exact UTF-8 byte offsets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SpellIssue {
    pub start_byte: u32,
    pub end_byte: u32,
    pub word: String,
}

struct SpellEngines {
    pl: Dictionary,
    en: Dictionary,
}

static ENGINES: OnceLock<Result<SpellEngines, String>> = OnceLock::new();

fn gunzip_utf8(bytes: &[u8], label: &str) -> Result<String, String> {
    let mut decoder = GzDecoder::new(bytes);
    let mut out = String::new();
    decoder
        .read_to_string(&mut out)
        .map_err(|err| format!("failed to decompress {label}: {err}"))?;
    Ok(out)
}

fn load_engines() -> Result<SpellEngines, String> {
    let pl_aff = gunzip_utf8(PL_AFF_GZ, "pl_PL.aff.gz")?;
    let pl_dic = gunzip_utf8(PL_DIC_GZ, "pl_PL.dic.gz")?;
    let en_aff = gunzip_utf8(EN_AFF_GZ, "en_US.aff.gz")?;
    let en_dic = gunzip_utf8(EN_DIC_GZ, "en_US.dic.gz")?;

    let pl = Dictionary::new(&pl_aff, &pl_dic)
        .map_err(|err| format!("failed to load pl_PL dictionary: {err}"))?;
    let en = Dictionary::new(&en_aff, &en_dic)
        .map_err(|err| format!("failed to load en_US dictionary: {err}"))?;

    Ok(SpellEngines { pl, en })
}

fn engines() -> AppResult<&'static SpellEngines> {
    match ENGINES.get_or_init(load_engines) {
        Ok(engines) => Ok(engines),
        Err(msg) => Err(AppError::Message(msg.clone())),
    }
}

/// Initialize the bundled Polish and English Hunspell dictionaries once.
/// Intended to run on a background thread at startup when `spellcheck` is on.
pub fn warmup() -> Result<(), String> {
    match ENGINES.get_or_init(load_engines) {
        Ok(_) => Ok(()),
        Err(msg) => Err(msg.clone()),
    }
}

/// Check prose words in `source` using bilingual merged acceptance
/// (`user_dict || pl_PL || en_US`), skipping math, Typst code, raw blocks,
/// labels, references, URLs, emails, paths, numbers, and acronyms.
pub fn check_source(source: &str, user_dict: &UserDictionary) -> AppResult<Vec<SpellIssue>> {
    if source.is_empty() {
        return Ok(Vec::new());
    }
    let eng = engines()?;
    let root = typst_syntax::parse(source);
    let mut issues = Vec::new();
    walk_node(&root, 0, source, eng, user_dict, &mut issues);
    Ok(issues)
}

/// Return up to 6 deduplicated spelling suggestions for `word`, merging
/// `pl_PL`, `en_US`, and close personal dictionary entries.
pub fn suggest_word(
    word: &str,
    locale: &str,
    user_dict: &UserDictionary,
) -> AppResult<Vec<String>> {
    let trimmed = word.trim();
    if trimmed.is_empty() || trimmed.len() > spellbook::MAX_WORD_LEN {
        return Ok(Vec::new());
    }
    let eng = engines()?;
    let normalized = normalize_apostrophes(trimmed);
    let polish_primary = has_polish_diacritic(&normalized) || locale != "en";

    let mut pl_sugs = Vec::new();
    eng.pl.suggest(&normalized, &mut pl_sugs);
    let mut en_sugs = Vec::new();
    eng.en.suggest(&normalized, &mut en_sugs);

    let (primary_sugs, secondary_sugs) = if polish_primary {
        (pl_sugs, en_sugs)
    } else {
        (en_sugs, pl_sugs)
    };

    let mut scored: Vec<(bool, u32, u8, usize, String)> =
        Vec::with_capacity(primary_sugs.len() + secondary_sugs.len() + 8);

    for (rank, cand) in primary_sugs.into_iter().enumerate() {
        if cand == trimmed || cand == normalized {
            continue;
        }
        let dist = weighted_damerau_levenshtein(&normalized, &cand);
        let non_diacritic_only = !is_polish_diacritic_only_match(&normalized, &cand);
        scored.push((non_diacritic_only, dist, 0, rank, cand));
    }

    if user_dict.words().len() <= MAX_USER_DICT_FOR_SUGGEST {
        for (rank, cand) in user_dict.words().iter().enumerate() {
            if cand == trimmed || cand == &normalized {
                continue;
            }
            let dist = weighted_damerau_levenshtein(&normalized, cand);
            if dist <= USER_DICT_SUGGEST_MAX_DISTANCE {
                let non_diacritic_only = !is_polish_diacritic_only_match(&normalized, cand);
                scored.push((non_diacritic_only, dist, 1, rank, cand.clone()));
            }
        }
    }

    for (rank, cand) in secondary_sugs.into_iter().enumerate() {
        if cand == trimmed || cand == normalized {
            continue;
        }
        let dist = weighted_damerau_levenshtein(&normalized, &cand);
        let non_diacritic_only = !is_polish_diacritic_only_match(&normalized, &cand);
        scored.push((non_diacritic_only, dist, 2, rank, cand));
    }

    scored.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then(a.1.cmp(&b.1))
            .then(a.2.cmp(&b.2))
            .then(a.3.cmp(&b.3))
    });

    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(MAX_SUGGESTIONS);
    for (_, _, _, _, cand) in scored {
        if seen.insert(cand.clone()) {
            out.push(cand);
            if out.len() >= MAX_SUGGESTIONS {
                break;
            }
        }
    }

    Ok(out)
}

fn is_skipped_kind(kind: SyntaxKind) -> bool {
    matches!(
        kind,
        SyntaxKind::Equation
            | SyntaxKind::Math
            | SyntaxKind::Raw
            | SyntaxKind::Label
            | SyntaxKind::RefMarker
            | SyntaxKind::Link
            | SyntaxKind::LineComment
            | SyntaxKind::BlockComment
            | SyntaxKind::Shebang
            | SyntaxKind::Str
            | SyntaxKind::Ident
            | SyntaxKind::Error
    )
}

fn is_apostrophe_smart_quote(node: &SyntaxNode, source: &str, start: usize, len: usize) -> bool {
    node.kind() == SyntaxKind::SmartQuote && matches!(&source[start..start + len], "'" | "\u{2019}")
}

fn walk_node(
    node: &SyntaxNode,
    node_start: usize,
    source: &str,
    eng: &SpellEngines,
    user_dict: &UserDictionary,
    issues: &mut Vec<SpellIssue>,
) {
    if issues.len() >= MAX_ISSUES || is_skipped_kind(node.kind()) {
        return;
    }

    if node.kind() == SyntaxKind::Markup {
        let mut offset = node_start;
        let mut run_start: Option<usize> = None;
        let mut run_end = node_start;

        for child in node.children() {
            if issues.len() >= MAX_ISSUES {
                return;
            }
            let child_len = child.len();
            if child.kind() == SyntaxKind::Text
                || is_apostrophe_smart_quote(child, source, offset, child_len)
            {
                if run_start.is_none() {
                    run_start = Some(offset);
                }
                run_end = offset + child_len;
            } else {
                if let Some(start) = run_start.take() {
                    check_prose_run(source, start, run_end, eng, user_dict, issues);
                    if issues.len() >= MAX_ISSUES {
                        return;
                    }
                }
                walk_node(child, offset, source, eng, user_dict, issues);
            }
            offset += child_len;
        }

        if let Some(start) = run_start.take()
            && issues.len() < MAX_ISSUES
        {
            check_prose_run(source, start, run_end, eng, user_dict, issues);
        }
        return;
    }

    // Exhaustively recurse into all other CST kinds (SetRule, ShowRule,
    // Contextual, Closure, Keyed, FuncCall, Args, Named, Ref supplements,
    // headings, lists, strong, emph, content blocks, etc.).
    let mut offset = node_start;
    for child in node.children() {
        if issues.len() >= MAX_ISSUES {
            return;
        }
        let child_len = child.len();
        walk_node(child, offset, source, eng, user_dict, issues);
        offset += child_len;
    }
}

fn is_wrapper_punct(ch: char) -> bool {
    matches!(
        ch,
        '(' | ')'
            | '['
            | ']'
            | '{'
            | '}'
            | '"'
            | '\u{201e}' // „
            | '\u{201d}' // ”
            | '\u{00ab}' // «
            | '\u{00bb}' // »
            | '\u{2039}' // ‹
            | '\u{203a}' // ›
            | ','
            | ';'
            | ':'
            | '!'
            | '?'
            | '.'
            | '\u{2026}' // …
            | '\''
            | '\u{2019}' // ’
            | '\u{2022}' // •
            | '\u{2013}' // –
            | '\u{2014}' // —
    )
}

fn trim_wrapper_punct(text: &str) -> (&str, usize) {
    let mut start = 0usize;
    let mut end = text.len();
    for (idx, ch) in text.char_indices() {
        if is_wrapper_punct(ch) {
            start = idx + ch.len_utf8();
        } else {
            break;
        }
    }
    if start >= end {
        return ("", start);
    }
    for (idx, ch) in text[start..].char_indices().rev() {
        if is_wrapper_punct(ch) {
            end = start + idx;
        } else {
            break;
        }
    }
    (&text[start..end], start)
}

fn is_email_chunk(chunk: &str) -> bool {
    for (idx, ch) in chunk.char_indices() {
        if ch != '@' {
            continue;
        }
        let before = &chunk[..idx];
        let after = &chunk[idx + 1..];
        let valid_before = before
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '%' | '+' | '-'));
        let valid_after = after
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric());
        if valid_before && valid_after {
            return true;
        }
    }
    false
}

fn is_relative_path_with_ext(chunk: &str) -> bool {
    let Some((left, right)) = chunk.split_once('/') else {
        return false;
    };
    if left.is_empty() || right.is_empty() || right.contains('/') {
        return false;
    }
    let Some((name, ext)) = right.rsplit_once('.') else {
        return false;
    };
    !name.is_empty()
        && (1..=8).contains(&ext.len())
        && ext.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn is_known_filename(chunk: &str) -> bool {
    let Some((name, ext)) = chunk.rsplit_once('.') else {
        return false;
    };
    if name.is_empty() || ext.is_empty() || ext.len() > 8 {
        return false;
    }
    if !ext.bytes().all(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    let lower = ext.to_ascii_lowercase();
    KNOWN_FILE_EXTENSIONS.contains(&lower.as_str())
}

fn should_skip_chunk(chunk: &str) -> bool {
    if chunk.is_empty() {
        return true;
    }
    if chunk.contains("://") || chunk.contains('\\') {
        return true;
    }
    let lower_prefix = chunk.as_bytes();
    if lower_prefix.len() >= 7 && lower_prefix[..7].eq_ignore_ascii_case(b"mailto:") {
        return true;
    }
    if lower_prefix.len() >= 4 && lower_prefix[..4].eq_ignore_ascii_case(b"www.") {
        return true;
    }
    if is_email_chunk(chunk) {
        return true;
    }
    if chunk.bytes().filter(|&b| b == b'/').count() >= 2 {
        return true;
    }
    if is_relative_path_with_ext(chunk) || is_known_filename(chunk) {
        return true;
    }
    false
}

/// Inspect the surrounding whitespace-delimited chunk in the original `source`
/// around `[seg_start, seg_end]` (stopping at `[` / `]` so `@ref[supplement]`
/// supplements are not conflated with emails) to catch tokens split across CST
/// nodes such as emails, `ftp://`, `mailto:`, and Windows paths.
fn surrounding_source_chunk_skips(source: &str, seg_start: usize, seg_end: usize) -> bool {
    let mut chunk_start = seg_start;
    for (idx, ch) in source[..seg_start].char_indices().rev() {
        if ch.is_whitespace() || matches!(ch, '[' | ']') {
            break;
        }
        chunk_start = idx;
    }

    let mut chunk_end = seg_end;
    for (idx, ch) in source[seg_end..].char_indices() {
        if ch.is_whitespace() || matches!(ch, '[' | ']') {
            break;
        }
        chunk_end = seg_end + idx + ch.len_utf8();
    }

    let before = &source[chunk_start..seg_start];
    let after = &source[seg_end..chunk_end];
    if before.ends_with('@')
        || before.ends_with("://")
        || before.ends_with('\\')
        || after.starts_with('@')
        || after.starts_with("://")
        || after.starts_with('\\')
    {
        return true;
    }

    let full = &source[chunk_start..chunk_end];
    let (trimmed, _) = trim_wrapper_punct(full);
    should_skip_chunk(trimmed)
}

fn check_prose_run(
    source: &str,
    run_start: usize,
    run_end: usize,
    eng: &SpellEngines,
    user_dict: &UserDictionary,
    issues: &mut Vec<SpellIssue>,
) {
    let run = &source[run_start..run_end];
    let mut pos = 0usize;

    while pos < run.len() && issues.len() < MAX_ISSUES {
        // Skip whitespace
        let Some((ws_end, _)) = run[pos..].char_indices().find(|(_, c)| !c.is_whitespace()) else {
            break;
        };
        let seg_rel_start = pos + ws_end;
        let seg_rel_end = run[seg_rel_start..]
            .char_indices()
            .find(|(_, c)| c.is_whitespace())
            .map(|(i, _)| seg_rel_start + i)
            .unwrap_or(run.len());
        pos = seg_rel_end;

        let seg_start = run_start + seg_rel_start;
        let seg_end = run_start + seg_rel_end;

        if surrounding_source_chunk_skips(source, seg_start, seg_end) {
            continue;
        }

        let seg_slice = &source[seg_start..seg_end];
        let (trimmed, trim_offset) = trim_wrapper_punct(seg_slice);
        if should_skip_chunk(trimmed) {
            continue;
        }

        let trimmed_abs_start = seg_start + trim_offset;
        extract_and_check_words(trimmed, trimmed_abs_start, eng, user_dict, issues);
    }
}

fn is_word_char(ch: char) -> bool {
    ch.is_alphabetic() || ch.is_numeric() || matches!(ch, '-' | '\'' | '\u{2019}')
}

fn is_edge_trim_char(ch: char) -> bool {
    matches!(ch, '-' | '\'' | '\u{2019}')
}

fn trim_token_edges(text: &str) -> (&str, usize) {
    let mut start = 0usize;
    let mut end = text.len();
    for (idx, ch) in text.char_indices() {
        if is_edge_trim_char(ch) {
            start = idx + ch.len_utf8();
        } else {
            break;
        }
    }
    if start >= end {
        return ("", start);
    }
    for (idx, ch) in text[start..].char_indices().rev() {
        if is_edge_trim_char(ch) {
            end = start + idx;
        } else {
            break;
        }
    }
    (&text[start..end], start)
}

fn extract_and_check_words(
    chunk: &str,
    chunk_abs_start: usize,
    eng: &SpellEngines,
    user_dict: &UserDictionary,
    issues: &mut Vec<SpellIssue>,
) {
    let mut tok_start: Option<usize> = None;

    for (idx, ch) in chunk.char_indices() {
        if is_word_char(ch) {
            if tok_start.is_none() {
                tok_start = Some(idx);
            }
        } else if let Some(start) = tok_start.take() {
            check_raw_token(
                &chunk[start..idx],
                chunk_abs_start + start,
                eng,
                user_dict,
                issues,
            );
            if issues.len() >= MAX_ISSUES {
                return;
            }
        }
    }

    if let Some(start) = tok_start.take()
        && issues.len() < MAX_ISSUES
    {
        check_raw_token(
            &chunk[start..],
            chunk_abs_start + start,
            eng,
            user_dict,
            issues,
        );
    }
}

fn should_skip_token(token: &str) -> bool {
    if token.len() > spellbook::MAX_WORD_LEN {
        return true;
    }
    let mut char_count = 0usize;
    let mut alpha_count = 0usize;
    let mut all_alpha_upper = true;

    for ch in token.chars() {
        char_count += 1;
        if ch.is_numeric() {
            return true;
        }
        if ch.is_alphabetic() {
            alpha_count += 1;
            if !ch.is_uppercase() {
                all_alpha_upper = false;
            }
        }
    }

    if char_count < 2 || alpha_count == 0 {
        return true;
    }
    if alpha_count >= 2 && all_alpha_upper {
        return true;
    }
    false
}

fn normalize_apostrophes(word: &str) -> String {
    word.replace('\u{2019}', "'")
}

fn is_accepted(word: &str, eng: &SpellEngines, user_dict: &UserDictionary) -> bool {
    user_dict.contains_folded(word) || eng.pl.check(word) || eng.en.check(word)
}

fn token_is_accepted(raw_token: &str, eng: &SpellEngines, user_dict: &UserDictionary) -> bool {
    let normalized = normalize_apostrophes(raw_token);
    if is_accepted(&normalized, eng, user_dict) {
        return true;
    }
    if let Some(stem) = normalized
        .strip_suffix("'s")
        .or_else(|| normalized.strip_suffix("'S"))
        && stem.chars().count() >= 2
        && is_accepted(stem, eng, user_dict)
    {
        return true;
    }
    false
}

fn push_issue(issues: &mut Vec<SpellIssue>, start: usize, end: usize, word: &str) {
    if issues.len() >= MAX_ISSUES {
        return;
    }
    if let (Ok(start_byte), Ok(end_byte)) = (u32::try_from(start), u32::try_from(end)) {
        issues.push(SpellIssue {
            start_byte,
            end_byte,
            word: word.to_string(),
        });
    }
}

fn check_raw_token(
    raw: &str,
    raw_abs_start: usize,
    eng: &SpellEngines,
    user_dict: &UserDictionary,
    issues: &mut Vec<SpellIssue>,
) {
    let (token, trim_off) = trim_token_edges(raw);
    if token.is_empty() || should_skip_token(token) {
        return;
    }
    let abs_start = raw_abs_start + trim_off;

    if token_is_accepted(token, eng, user_dict) {
        return;
    }

    if token.contains('-') {
        let mut part_start = 0usize;
        for (idx, ch) in token.char_indices() {
            if ch == '-' {
                check_hyphen_part(
                    &token[part_start..idx],
                    abs_start + part_start,
                    eng,
                    user_dict,
                    issues,
                );
                part_start = idx + 1;
                if issues.len() >= MAX_ISSUES {
                    return;
                }
            }
        }
        check_hyphen_part(
            &token[part_start..],
            abs_start + part_start,
            eng,
            user_dict,
            issues,
        );
        return;
    }

    push_issue(issues, abs_start, abs_start + token.len(), token);
}

fn check_hyphen_part(
    raw_part: &str,
    part_abs_start: usize,
    eng: &SpellEngines,
    user_dict: &UserDictionary,
    issues: &mut Vec<SpellIssue>,
) {
    let (part, trim_off) = trim_token_edges(raw_part);
    if part.is_empty() || should_skip_token(part) {
        return;
    }
    if token_is_accepted(part, eng, user_dict) {
        return;
    }
    let abs_start = part_abs_start + trim_off;
    push_issue(issues, abs_start, abs_start + part.len(), part);
}

fn has_polish_diacritic(word: &str) -> bool {
    word.chars().any(|c| {
        matches!(
            c,
            'ą' | 'ć'
                | 'ę'
                | 'ł'
                | 'ń'
                | 'ó'
                | 'ś'
                | 'ź'
                | 'ż'
                | 'Ą'
                | 'Ć'
                | 'Ę'
                | 'Ł'
                | 'Ń'
                | 'Ó'
                | 'Ś'
                | 'Ź'
                | 'Ż'
        )
    })
}

fn fold_polish(ch: char) -> char {
    match ch {
        'ą' => 'a',
        'ć' => 'c',
        'ę' => 'e',
        'ł' => 'l',
        'ń' => 'n',
        'ó' => 'o',
        'ś' => 's',
        'ź' | 'ż' => 'z',
        _ => ch,
    }
}

fn is_polish_diacritic_only_match(a: &str, b: &str) -> bool {
    let la = a.to_lowercase();
    let lb = b.to_lowercase();
    let mut ia = la.chars().map(fold_polish);
    let mut ib = lb.chars().map(fold_polish);
    loop {
        match (ia.next(), ib.next()) {
            (Some(ca), Some(cb)) if ca == cb => {}
            (None, None) => return true,
            _ => return false,
        }
    }
}

/// Damerau-Levenshtein distance in half units:
/// - exact lowercase char match = 0
/// - Polish diacritic fold match (e.g. `a`/`ą`, `l`/`ł`) = 1
/// - substitution, insertion, deletion, or adjacent transposition = 2
pub(crate) fn weighted_damerau_levenshtein(a: &str, b: &str) -> u32 {
    let a_chars: Vec<char> = a.to_lowercase().chars().collect();
    let b_chars: Vec<char> = b.to_lowercase().chars().collect();
    let m = a_chars.len();
    let n = b_chars.len();
    if m == 0 {
        return (n as u32) * 2;
    }
    if n == 0 {
        return (m as u32) * 2;
    }

    let stride = n + 1;
    let mut dp = vec![0u32; (m + 1) * stride];

    for i in 0..=m {
        dp[i * stride] = (i as u32) * 2;
    }
    for (j, cell) in dp.iter_mut().enumerate().take(n + 1) {
        *cell = (j as u32) * 2;
    }

    for i in 1..=m {
        for j in 1..=n {
            let ca = a_chars[i - 1];
            let cb = b_chars[j - 1];
            let sub_cost = if ca == cb {
                0
            } else if fold_polish(ca) == fold_polish(cb) {
                1
            } else {
                2
            };

            let del = dp[(i - 1) * stride + j] + 2;
            let ins = dp[i * stride + (j - 1)] + 2;
            let sub = dp[(i - 1) * stride + (j - 1)] + sub_cost;
            let mut best = del.min(ins).min(sub);

            if i > 1 && j > 1 && ca == b_chars[j - 2] && a_chars[i - 2] == cb {
                let trans = dp[(i - 2) * stride + (j - 2)] + 2;
                if trans < best {
                    best = trans;
                }
            }

            dp[i * stride + j] = best;
        }
    }

    dp[m * stride + n]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty_dict() -> UserDictionary {
        UserDictionary::default()
    }

    fn issue_words(source: &str, dict: &UserDictionary) -> Vec<String> {
        let issues = check_source(source, dict).unwrap();
        for issue in &issues {
            let slice = &source[issue.start_byte as usize..issue.end_byte as usize];
            assert_eq!(slice, issue.word, "byte span must slice exact word");
        }
        issues.into_iter().map(|i| i.word).collect()
    }

    #[test]
    fn warmup_loads_both_bundled_dictionaries() {
        warmup().expect("bundled pl_PL and en_US dictionaries must load");
    }

    #[test]
    fn bilingual_polish_and_english_prose_accepts_valid_and_flags_typos() {
        let dict = UserDictionary::from_words(["O'Connor"]);
        let src = "Całkować i całkowaliśmy twierdzeń, żółć oraz theorem. \
                   We don't think it's a student's mistake, O'Connor wrote. \
                   Błędy: matematykaa i theorm.";
        let flagged = issue_words(src, &dict);
        assert_eq!(flagged, vec!["matematykaa", "theorm"]);
    }

    #[test]
    fn smart_apostrophe_contractions_and_possessives_pass() {
        let dict = UserDictionary::from_words(["O'Connor"]);
        let src = "We don\u{2019}t think it\u{2019}s a student\u{2019}s proof by O\u{2019}Connor.";
        assert!(issue_words(src, &dict).is_empty());
    }

    #[test]
    fn cst_extractor_checks_nested_prose_and_skips_math_code_labels_comments() {
        let src = "\
= Nagłówek z błędem naglowekk
- Lista z listaa
+ Numerowana z numerowanaa
/ Termin: Definicja z definicjaa

*Pogrubienie pogrubieniee* oraz _kursywa kursywaa_.
#emph[Wyróżnienie wyroznieniee] i #underline[podkreślenie podkresleniee].
#quote[Cytat cytatt] oraz #footnote[Przypis przypiss].
#table(columns: 2, [Komórka komorkaa], [Druga])
#figure(rect(), caption: [Podpis podpiss]) <fig-typooo>
Zobacz @fig-typooo[rysunkuu].
#show heading: [Pokaz pokazz]
#set page(paper: \"a4\", header: [Nagłówek stronnyy])
#context [Kontekst kontekstt]
#(x => [Domknięcie domknieciee])
#let m = (klucz: [Wartość wartoscc])
#image(\"wykresz.png\")
Wzór w linii $x + alphaz = betaz$ i blokowy:
$ sum_(k=1)^n gammmma_k $
```typ
kod z bledemm i zlymslowemm
```
`inline_typoo`
// komentarzz liniowy z bledemm
/* komentarzz blokowy z bledemm */
";
        let flagged = issue_words(src, &empty_dict());
        assert_eq!(
            flagged,
            vec![
                "naglowekk",
                "listaa",
                "numerowanaa",
                "definicjaa",
                "pogrubieniee",
                "kursywaa",
                "wyroznieniee",
                "podkresleniee",
                "cytatt",
                "przypiss",
                "komorkaa",
                "podpiss",
                "rysunkuu",
                "pokazz",
                "stronnyy",
                "kontekstt",
                "domknieciee",
                "wartoscc",
            ]
        );
    }

    #[test]
    fn tokenizer_skips_urls_emails_paths_numbers_units_acronyms_and_single_letters() {
        let src = "\
W z a x są jednoliterowe.
Liczby 123, 3.14, jednostki 20px, wzory v2, x1, H2O.
Skróty PDF, CPU, AGH, HTTP.
Linki https://example.com/typoo, http://pwr.edu.pl/typoo, ftp://files.example.org/typoo, mailto:kowalski@pwr.edu.pl, www.example.com.
Email kowalski@pwr.edu.pl oraz (jan.nowak@pwr.edu.pl).
Ścieżki C:\\Users\\Dominik\\note.typ, src/lib/editor.ts, docs/wykresz.png, wykresz.png.
#emph[Email kowalski@pwr.edu.pl i C:\\Users\\typoo.typ oraz błędne slowoo].
";
        let flagged = issue_words(src, &empty_dict());
        assert_eq!(flagged, vec!["slowoo"]);
    }

    #[test]
    fn hyphenated_compounds_pass_valid_and_flag_only_misspelled_part() {
        let src = "bielsko-bialski, biało-czerwony, k-means, t-SNE, biało-czerwonyy.";
        let issues = check_source(src, &empty_dict()).unwrap();
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].word, "czerwonyy");
        assert_eq!(
            &src[issues[0].start_byte as usize..issues[0].end_byte as usize],
            "czerwonyy"
        );
    }

    #[test]
    fn issues_are_sorted_non_overlapping_and_capped_at_500() {
        let src = "typoo ".repeat(600);
        let issues = check_source(&src, &empty_dict()).unwrap();
        assert_eq!(issues.len(), MAX_ISSUES);
        for pair in issues.windows(2) {
            assert!(pair[0].end_byte <= pair[1].start_byte);
        }
    }

    #[test]
    fn broken_typst_syntax_does_not_fail_or_panic() {
        let src = "#figure(caption: [Poprawny tekst i blednee\n*nieskonczone bledneee";
        let flagged = issue_words(src, &empty_dict());
        assert!(flagged.contains(&"blednee".to_string()));
        assert!(flagged.contains(&"bledneee".to_string()));

        // An unclosed math equation must not panic and skips tokens inside it.
        let unclosed_math = "Tekst blednee $x + y";
        assert_eq!(issue_words(unclosed_math, &empty_dict()), vec!["blednee"]);
    }

    #[test]
    fn suggestions_rank_polish_diacritics_english_and_user_dictionary_first() {
        let pl_sugs = suggest_word("ksiazka", "pl", &empty_dict()).unwrap();
        assert_eq!(pl_sugs.first().map(String::as_str), Some("książka"));
        assert!(pl_sugs.len() <= MAX_SUGGESTIONS);

        let en_sugs = suggest_word("theorm", "en", &empty_dict()).unwrap();
        assert!(
            en_sugs.iter().take(2).any(|s| s == "theorem"),
            "expected theorem in top 2 of {en_sugs:?}"
        );
        let en_exact = suggest_word("theoremm", "en", &empty_dict()).unwrap();
        assert_eq!(en_exact.first().map(String::as_str), Some("theorem"));
        assert!(en_sugs.len() <= MAX_SUGGESTIONS);

        // User dictionary close match via half-unit diacritic distance <= 4.
        let custom = UserDictionary::from_words(["żółć", "WYSITyp"]);
        let zolc_sugs = suggest_word("zolc", "pl", &custom).unwrap();
        assert!(
            zolc_sugs.iter().any(|s| s == "żółć"),
            "expected żółć in {zolc_sugs:?}"
        );
        let wysi_sugs = suggest_word("WYSITp", "en", &custom).unwrap();
        assert!(
            wysi_sugs.iter().any(|s| s == "WYSITyp"),
            "expected WYSITyp in {wysi_sugs:?}"
        );

        // Deduplicated and capped at 6.
        let unique: HashSet<&String> = pl_sugs.iter().collect();
        assert_eq!(unique.len(), pl_sugs.len());
    }

    #[test]
    fn empty_or_overlong_suggest_word_returns_empty() {
        assert!(suggest_word("", "pl", &empty_dict()).unwrap().is_empty());
        assert!(suggest_word("   ", "en", &empty_dict()).unwrap().is_empty());
        let huge = "a".repeat(spellbook::MAX_WORD_LEN + 1);
        assert!(suggest_word(&huge, "pl", &empty_dict()).unwrap().is_empty());
    }

    #[test]
    fn weighted_distance_counts_polish_diacritics_as_half_units() {
        assert_eq!(weighted_damerau_levenshtein("książka", "książka"), 0);
        assert_eq!(weighted_damerau_levenshtein("ksiazka", "książka"), 2);
        assert_eq!(weighted_damerau_levenshtein("zolc", "żółć"), 4);
        assert_eq!(weighted_damerau_levenshtein("ab", "ba"), 2);
        assert_eq!(weighted_damerau_levenshtein("abc", "ab"), 2);
    }

    #[test]
    fn polish_diacritic_or_unknown_locale_uses_polish_primary() {
        // Polish diacritic forces Polish primary even under English UI locale.
        let sugs = suggest_word("ksiązka", "en", &empty_dict()).unwrap();
        assert_eq!(sugs.first().map(String::as_str), Some("książka"));

        // Unknown locale falls back to Polish primary.
        let fallback = suggest_word("ksiazka", "de", &empty_dict()).unwrap();
        assert_eq!(fallback.first().map(String::as_str), Some("książka"));
    }

    // covers: spec 0015 AC-1
    #[test]
    fn warmup_is_idempotent_across_repeated_calls() {
        warmup().expect("first warmup succeeds");
        warmup().expect("second warmup succeeds");
    }

    // covers: spec 0015 AC-2
    #[test]
    fn empty_and_whitespace_source_return_no_issues() {
        assert!(check_source("", &empty_dict()).unwrap().is_empty());
        assert!(
            check_source("   \n\t\r\n   ", &empty_dict())
                .unwrap()
                .is_empty()
        );
    }

    // covers: spec 0015 AC-2
    #[test]
    fn polish_inflections_diacritics_and_mixed_english_inflections_pass() {
        let src = "\
Żółć, Źdźbło, Ścieżka, Łódź, Ćwiczenie oraz Ącki? \
Zajmujemy się całkowaniem równań różniczkowych i twierdzeniami, które rozwiązywaliśmy. \
We are computing eigenvalues, matrices, and theorems across derivatives.";
        let flagged = issue_words(src, &empty_dict());
        assert_eq!(flagged, vec!["Ącki"]);
    }

    // covers: spec 0015 AC-2
    #[test]
    fn multibyte_utf8_and_emoji_preserve_exact_byte_offsets() {
        let src = "Zażółć 🎓 gęślą → pierwszyy 🧮 żółćć\r\nNastępna linia ostatnii!";
        let issues = check_source(src, &empty_dict()).unwrap();
        let words: Vec<&str> = issues.iter().map(|i| i.word.as_str()).collect();
        assert_eq!(words, vec!["pierwszyy", "żółćć", "ostatnii"]);
        for issue in &issues {
            assert_eq!(
                &src[issue.start_byte as usize..issue.end_byte as usize],
                issue.word
            );
            assert!(src.is_char_boundary(issue.start_byte as usize));
            assert!(src.is_char_boundary(issue.end_byte as usize));
        }
        for pair in issues.windows(2) {
            assert!(pair[0].end_byte <= pair[1].start_byte);
        }
    }

    // covers: spec 0015 AC-4
    #[test]
    fn outer_apostrophes_hyphens_and_quotes_strip_with_exact_byte_spans() {
        let src = "'typoo' \u{2019}drugii\u{2019} -trzecii- \"czwartyy\" \u{201e}piątyy\u{201d} \u{00ab}szóstyy\u{00bb} (siódmyy)";
        let flagged = issue_words(src, &empty_dict());
        assert_eq!(
            flagged,
            vec![
                "typoo", "drugii", "trzecii", "czwartyy", "piątyy", "szóstyy", "siódmyy"
            ]
        );
    }

    // covers: spec 0015 AC-4
    #[test]
    fn possessives_contractions_and_user_dict_possessives_behave_as_specified() {
        let dict = UserDictionary::from_words(["O'Connor"]);
        let src = "\
Student's and student\u{2019}s notes on O'Connor's and O\u{2019}Connor\u{2019}s proof. \
All-caps STUDENT'S is skipped, while typoo's and x's stem rules apply.";
        let flagged = issue_words(src, &dict);
        // `STUDENT'S` is all-caps (>=2 alphabetic chars) -> skipped; `typoo's` -> flagged.
        // `x's` has 1-char stem `x` (fails stem >= 2) and is not in dictionaries -> flagged.
        assert_eq!(flagged, vec!["typoo's", "x's"]);
    }

    // covers: spec 0015 AC-4
    #[test]
    fn camel_case_is_checked_while_acronyms_digits_units_and_overlong_tokens_are_skipped() {
        let huge = "a".repeat(spellbook::MAX_WORD_LEN + 5);
        let src = format!(
            "Skróty PDF CPU AGH HTML JSON AI i cyfry 123 3.14 20px v2 x1 H2O oraz camelCase myVariable WYSITyp {huge}."
        );
        let flagged = issue_words(&src, &empty_dict());
        assert_eq!(flagged, vec!["camelCase", "myVariable", "WYSITyp"]);

        // Adding camelCase words to user_dict accepts them case-insensitively.
        let dict = UserDictionary::from_words(["camelCase", "myVariable", "WYSITyp"]);
        assert!(issue_words(&src, &dict).is_empty());
    }

    // covers: spec 0015 AC-4
    #[test]
    fn hyphenated_split_fallback_handles_multiple_typos_digits_and_double_hyphens() {
        let dict = UserDictionary::from_words(["O'Connor"]);
        // Technical identifiers with digits (`UTF-8`, `ISO-8859`) are skipped whole;
        // alphabetic hyphenated compounds split and flag only misspelled parts.
        let src = "pierwszyy-drugii typoo--trzecii UTF-8 ISO-8859 a-b O'Connor-piątyy";
        let flagged = issue_words(src, &dict);
        assert_eq!(
            flagged,
            vec!["pierwszyy", "drugii", "typoo", "trzecii", "piątyy"]
        );
    }

    // covers: spec 0015 AC-3, AC-4
    #[test]
    fn cst_checks_block_control_flow_and_slash_prose_while_skipping_links_and_paths() {
        let src = "\
#block(fill: luma(240))[Blok blokk]
#if true [Warunek warunekk]
#for x in (1,) [Pętla petlaa]
#let f(x) = [Funkcja funkcjaa]
Zobacz https://typoo.example/abc i mailto:typoo@pwr.edu.pl oraz C:\\Users\\typoo.typ.
Sprawdź typoo/drugii oraz src/lib/typoo.ts, docs/typoo.png i typoo.pdf.
";
        let flagged = issue_words(src, &empty_dict());
        assert_eq!(
            flagged,
            vec!["blokk", "warunekk", "petlaa", "funkcjaa", "typoo", "drugii"]
        );
    }

    // covers: spec 0015 AC-5
    #[test]
    fn suggestions_handle_curly_apostrophe_user_dict_distance_and_large_user_dict_cap() {
        let custom = UserDictionary::from_words(["O'Connor", "completelydifferentword"]);
        let sugs = suggest_word("O\u{2019}Conor", "en", &custom).unwrap();
        assert!(
            sugs.iter().any(|s| s == "O'Connor"),
            "expected O'Connor in {sugs:?}"
        );
        assert!(!sugs.iter().any(|s| s == "completelydifferentword"));
        assert!(!sugs.iter().any(|s| s == "O\u{2019}Conor" || s == "O'Conor"));

        // Over 500 user dictionary entries skips user-dict distance scan safely while built-ins still work.
        let letters: Vec<String> = (0..505)
            .map(|i| {
                let a = (b'a' + ((i / 26) % 26) as u8) as char;
                let b = (b'a' + (i % 26) as u8) as char;
                format!("zzzz{a}{b}word")
            })
            .collect();
        let big_dict = UserDictionary::from_words(letters);
        assert!(big_dict.words().len() > MAX_USER_DICT_FOR_SUGGEST);
        let fallback_sugs = suggest_word("ksiazka", "pl", &big_dict).unwrap();
        assert_eq!(fallback_sugs.first().map(String::as_str), Some("książka"));
    }
}
