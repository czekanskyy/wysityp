import type { SpellIssue } from "../bindings";

/** One misspelled word range in CodeMirror UTF-16 document offsets. */
export type SpellRange = {
  from: number;
  to: number;
  word: string;
};

/** Normalize smart apostrophes (`’`) to ASCII `'` and lowercase for comparisons. */
export function normalizeSpellWord(word: string): string {
  return word.replace(/\u2019/g, "'").toLowerCase();
}

/**
 * Convert UTF-8 byte spans from Rust (`SpellIssue[]`) to UTF-16 CodeMirror
 * ranges in a single linear pass over `source` (O(N) in document length).
 *
 * Out-of-bounds, inverted, or mid-codepoint spans are skipped safely.
 */
export function mapByteRangesToUtf16(
  source: string,
  issues: readonly SpellIssue[],
): SpellRange[] {
  if (issues.length === 0 || source.length === 0) return [];

  const targetSet = new Set<number>();
  for (const issue of issues) {
    if (issue.start_byte >= 0 && issue.end_byte > issue.start_byte) {
      targetSet.add(issue.start_byte);
      targetSet.add(issue.end_byte);
    }
  }
  if (targetSet.size === 0) return [];

  const targets = [...targetSet].sort((a, b) => a - b);
  const byteToUtf16 = new Map<number, number>();

  let byteOffset = 0;
  let utf16Index = 0;
  let ti = 0;

  while (utf16Index < source.length && ti < targets.length) {
    while (ti < targets.length && targets[ti]! < byteOffset) {
      ti += 1;
    }
    if (ti < targets.length && targets[ti] === byteOffset) {
      byteToUtf16.set(byteOffset, utf16Index);
      ti += 1;
    }
    if (ti >= targets.length) break;

    const code = source.charCodeAt(utf16Index);
    if (code >= 0xd800 && code <= 0xdbff && utf16Index + 1 < source.length) {
      const low = source.charCodeAt(utf16Index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        byteOffset += 4;
        utf16Index += 2;
        continue;
      }
    }
    if (code < 0x80) byteOffset += 1;
    else if (code < 0x800) byteOffset += 2;
    else byteOffset += 3;
    utf16Index += 1;
  }

  while (ti < targets.length && targets[ti]! < byteOffset) {
    ti += 1;
  }
  if (ti < targets.length && targets[ti] === byteOffset) {
    byteToUtf16.set(byteOffset, utf16Index);
  }

  const out: SpellRange[] = [];
  for (const issue of issues) {
    if (issue.start_byte < 0 || issue.end_byte <= issue.start_byte) continue;
    const from = byteToUtf16.get(issue.start_byte);
    const to = byteToUtf16.get(issue.end_byte);
    if (from === undefined || to === undefined) continue;
    if (from < to && to <= source.length) {
      out.push({ from, to, word: issue.word });
    }
  }
  out.sort((a, b) => a.from - b.from || a.to - b.to);
  return out;
}

/** Drop issues whose word is in the session ignore list (case-insensitively). */
export function filterSpellIssues(
  issues: readonly SpellRange[],
  ignoredWords: ReadonlySet<string>,
): SpellRange[] {
  if (ignoredWords.size === 0 || issues.length === 0) return [...issues];
  return issues.filter(
    (issue) => !ignoredWords.has(normalizeSpellWord(issue.word)),
  );
}

const TITLECASE_RE = /^\p{Lu}\p{Ll}+$/u;

/**
 * Preserve titlecase when replacing a capitalized word with an all-lowercase
 * suggestion (spec 0015 AC-5). Requires no origin metadata.
 */
export function preserveReplacementCase(
  original: string,
  suggestion: string,
): string {
  if (!suggestion || !TITLECASE_RE.test(original)) return suggestion;
  if (
    suggestion !== suggestion.toLowerCase() ||
    suggestion === suggestion.toUpperCase()
  ) {
    return suggestion;
  }
  const firstCode = suggestion.codePointAt(0);
  if (firstCode === undefined) return suggestion;
  const first = String.fromCodePoint(firstCode);
  return first.toUpperCase() + suggestion.slice(first.length);
}

/** True when a Rust command error is `AppError::BadDictionaryWord`. */
export function isBadDictionaryWordError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error ?? "");
  return message.startsWith("bad-dictionary-word:");
}

const MAX_DICTIONARY_WORD_CHARS = 64;
const VALID_DICT_WORD_RE = /^\p{L}+(?:['\u2019]\p{L}+)*$/u;

/**
 * Client-side hint matching Rust's `checked_dictionary_word` (Rust remains
 * authoritative on disk).
 */
export function validateDictionaryInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (Array.from(trimmed).length > MAX_DICTIONARY_WORD_CHARS) return false;
  return VALID_DICT_WORD_RE.test(trimmed);
}

/** True when `activeSuppressPos` sits inside or on the boundary of `issue`. */
export function isIssueSuppressed(
  issue: Pick<SpellRange, "from" | "to">,
  activeSuppressPos: number | null,
): boolean {
  return (
    activeSuppressPos !== null &&
    issue.from <= activeSuppressPos &&
    activeSuppressPos <= issue.to
  );
}

/** Find the first misspelled range touching `pos` (`from <= pos <= to`). */
export function findSpellIssueAtPos(
  issues: readonly SpellRange[],
  pos: number,
): SpellRange | null {
  for (const issue of issues) {
    if (issue.from <= pos && pos <= issue.to) return issue;
    if (issue.from > pos) break;
  }
  return null;
}

/** Compute screen anchor coordinates for opening the corrections menu on a range. */
export function spellMenuCoordinates(
  view: {
    coordsAtPos: (pos: number) => { left: number; bottom: number } | null;
    dom: { getBoundingClientRect: () => { left: number; top: number } };
  },
  from: number,
  head: number,
): { x: number; y: number } {
  const rect = view.coordsAtPos(from) ?? view.coordsAtPos(head);
  if (rect) {
    return { x: rect.left, y: rect.bottom + 4 };
  }
  const box = view.dom.getBoundingClientRect();
  return { x: box.left + 16, y: box.top + 32 };
}
