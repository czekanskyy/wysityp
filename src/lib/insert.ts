import markupEscapes from "./markupEscapes.json";
import { contextAt, type Span } from "./spans";

export type DollarEdit = {
  from: number;
  to: number;
  insert: string;
  selection: number;
};

function isEscaped(source: string, pos: number): boolean {
  let slashes = 0;
  for (let i = pos - 1; i >= 0 && source[i] === "\\"; i -= 1) slashes += 1;
  return slashes % 2 === 1;
}

/**
 * Typing `$` inserts a pair and leaves the caret inside.
 * Typing `$` when the next character is the closer steps over it.
 * A selection is wrapped. Inside an open formula, `$` stays a single character.
 */
export function dollarEdit(
  source: string,
  from: number,
  to: number,
  spans: Span[],
): DollarEdit | null {
  if (from !== to) {
    const inside = spans.some(
      (span) =>
        span.kind === "math" && span.closed && from > span.from && to < span.to,
    );
    if (inside) return null;
    const selected = source.slice(from, to);
    return { from, to, insert: `$${selected}$`, selection: to + 2 };
  }
  const next = source[from];
  const prev = from > 0 ? source[from - 1] : "";
  const inside = spans.some(
    (span) =>
      span.kind === "math" && span.closed && from > span.from && from < span.to,
  );
  if (next === "$" && (prev === "$" || inside)) {
    return { from, to, insert: "", selection: from + 1 };
  }
  if (isEscaped(source, from)) return null;
  if (inside) return null;
  return { from, to, insert: "$$", selection: from + 1 };
}

/**
 * Pressing Space inside an empty equation `$|$` pads both sides to `$ | $`
 * so the student immediately types a Typst display equation.
 */
export function mathSpaceEdit(
  source: string,
  from: number,
  to: number,
  spans: Span[],
): DollarEdit | null {
  if (from !== to || from <= 0 || from >= source.length) return null;
  const openPos = from - 1;
  const closePos = from;
  if (
    source[openPos] !== "$" ||
    source[closePos] !== "$" ||
    isEscaped(source, openPos)
  ) {
    return null;
  }
  const isEmptyMath = spans.some(
    (span) =>
      span.kind === "math" &&
      span.closed &&
      span.from === openPos &&
      span.to === closePos + 1,
  );
  if (!isEmptyMath) return null;
  return { from, to, insert: "  ", selection: from + 1 };
}

/**
 * Pressing Backspace in the middle of `$ | $` removes both symmetric spaces,
 * returning cleanly to `$|$`.
 */
export function mathSpaceBackspaceEdit(
  source: string,
  from: number,
  to: number,
  spans: Span[],
): DollarEdit | null {
  if (from !== to || from < 2 || from + 1 >= source.length) return null;
  const openPos = from - 2;
  const closePos = from + 1;
  if (
    source[openPos] !== "$" ||
    source[from - 1] !== " " ||
    source[from] !== " " ||
    source[closePos] !== "$" ||
    isEscaped(source, openPos)
  ) {
    return null;
  }
  const isPaddedEmptyMath = spans.some(
    (span) =>
      span.kind === "math" &&
      span.closed &&
      span.from === openPos &&
      span.to === closePos + 1,
  );
  if (!isPaddedEmptyMath) return null;
  return { from: from - 1, to: from + 1, insert: "", selection: from - 1 };
}

/**
 * Pressing Enter inside an empty or space-padded equation (`$|$` or `$ | $`)
 * expands it into a 3-line display equation block like VSCode:
 * `$` on the first line, `<indent>\t|` on the second, `<indent>$` on the third.
 */
export function mathEnterEdit(
  source: string,
  from: number,
  to: number,
  spans: Span[],
): DollarEdit | null {
  if (from !== to || from <= 0 || from >= source.length) return null;
  let openPos = from - 1;
  while (openPos >= 0 && source[openPos] === " ") openPos -= 1;
  if (openPos < 0 || source[openPos] !== "$" || isEscaped(source, openPos)) {
    return null;
  }
  let closePos = from;
  while (closePos < source.length && source[closePos] === " ") closePos += 1;
  if (closePos >= source.length || source[closePos] !== "$") return null;

  const isEmptyMath = spans.some(
    (span) =>
      span.kind === "math" &&
      span.closed &&
      span.from === openPos &&
      span.to === closePos + 1,
  );
  if (!isEmptyMath) return null;

  let lineStart = openPos;
  while (lineStart > 0 && source[lineStart - 1] !== "\n") lineStart -= 1;
  let indentEnd = lineStart;
  while (
    indentEnd < openPos &&
    (source[indentEnd] === " " || source[indentEnd] === "\t")
  ) {
    indentEnd += 1;
  }
  const indent = source.slice(lineStart, indentEnd);
  const insert = `\n${indent}\t\n${indent}`;
  const selection = openPos + 1 + 1 + indent.length + 1;
  return { from: openPos + 1, to: closePos, insert, selection };
}

/** What a symbol insertion needs: the Typst name and the glyph. */
export type SymbolText = { name: string; glyph: string };

export type SymbolInsertion = {
  from: number;
  to: number;
  insert: string;
  caret: number;
};

/** The whole character that ends just before `at` (a surrogate pair counts as one). */
function charBefore(source: string, at: number): string {
  if (at <= 0) return "";
  const low = source.charCodeAt(at - 1);
  if (low >= 0xdc00 && low <= 0xdfff && at >= 2) {
    const high = source.charCodeAt(at - 2);
    if (high >= 0xd800 && high <= 0xdbff) return source.slice(at - 2, at);
  }
  return source[at - 1];
}

/** The whole character that starts at `at`, or "" at the end. */
function charAt(source: string, at: number): string {
  if (at >= source.length) return "";
  const point = source.codePointAt(at);
  return point === undefined ? "" : String.fromCodePoint(point);
}

const ALWAYS_ESCAPED = new Set(markupEscapes.always);

/** True when the text from the start of the line (or of a `[` block) to `at` is blank. */
function atLineStart(source: string, at: number): boolean {
  for (let i = at - 1; i >= 0; i -= 1) {
    const ch = source[i];
    if (ch === "\n" || ch === "[") return true;
    if (ch !== " " && ch !== "\t") return false;
  }
  return true;
}

/** Typst's `space_or_end`: whitespace, the end, or a comment starts at `at`. */
function spaceOrEnd(source: string, at: number): boolean {
  const ch = source[at];
  if (ch === undefined || /^\s$/u.test(ch)) return true;
  return source.startsWith("//", at) || source.startsWith("/*", at);
}

/** True when only digits (after indentation) stand between the line start and `at`. */
function afterLineNumber(source: string, at: number): boolean {
  let i = at - 1;
  while (i >= 0 && /[0-9]/u.test(source[i])) i -= 1;
  return i < at - 1 && atLineStart(source, i + 1);
}

/**
 * True when `first`, the first character of a glyph going in between
 * `from` and `to` in markup, would mean more than text to Typst. The cases
 * mirror the Typst 0.15 markup lexer and `markupEscapeCases.json`, which a
 * Rust test checks against the real parser.
 */
function markupNeedsEscape(
  source: string,
  from: number,
  to: number,
  first: string,
): boolean {
  if (ALWAYS_ESCAPED.has(first)) return true;
  const prev = source[from - 1];
  const next = source[to];
  const marker = atLineStart(source, from) && spaceOrEnd(source, to);
  switch (first) {
    case "=":
      return (
        atLineStart(source, from) && (next === "=" || spaceOrEnd(source, to))
      );
    case "+":
      return marker;
    case "-":
      return (
        marker ||
        prev === "-" ||
        next === "-" ||
        next === "?" ||
        (next !== undefined && /[0-9]/u.test(next))
      );
    case "/":
      return (
        marker || prev === "/" || prev === "*" || next === "/" || next === "*"
      );
    case ".":
      return (
        (prev === "." && (source[from - 2] === "." || next === ".")) ||
        (next === "." && source[to + 1] === ".") ||
        (afterLineNumber(source, from) && spaceOrEnd(source, to))
      );
    case "?":
      return prev === "-";
    default:
      return false;
  }
}

/** True when an odd run of backslashes ends at `at`, so it escapes what follows. */
function escapedAt(source: string, at: number): boolean {
  let count = 0;
  while (at - count > 0 && source[at - count - 1] === "\\") count += 1;
  return count % 2 === 1;
}

/** The glyph as plain markup text: a backslash goes before it when Typst would read it as markup. */
function markupGlyph(
  source: string,
  from: number,
  to: number,
  glyph: string,
): string {
  const first = String.fromCodePoint(glyph.codePointAt(0) ?? 0);
  if (escapedAt(source, from)) return glyph;
  return markupNeedsEscape(source, from, to, first) ? `\\${glyph}` : glyph;
}

function spaceBeforeName(prev: string): boolean {
  return /^[\p{L}\p{N}.)\]}]$/u.test(prev);
}

function spaceAfterName(next: string): boolean {
  if (next === "") return false;
  if (/^\s$/u.test(next)) return false;
  return !"$_^',;)]}".includes(next);
}

/** A name with a space on each side where it would otherwise join a neighbour. */
function named(name: string, prev: string, next: string): string {
  const before = spaceBeforeName(prev) ? " " : "";
  const after = spaceAfterName(next) ? " " : "";
  return `${before}${name}${after}`;
}

/** A character that would carry a `#` expression on: a name, a field, a call, content. */
function continuesExpression(next: string): boolean {
  return /^[\p{L}\p{M}\p{N}_\-.([]$/u.test(next);
}

/**
 * What inserting a symbol writes (spec 0013, AC-8 to AC-10).
 * Inside one closed math span, outside a math string, the Typst name goes in,
 * with a space only where it would otherwise merge with a neighbour or become
 * a call. In code the path `sym.name` goes in the same way, and right after a
 * `#` it ends with `;` when the next character would carry the expression on.
 * In plain markup the glyph goes in, with a backslash before it when Typst
 * would read it as markup. Everywhere else (raw text, strings, comments, an
 * unclosed `$`) the glyph goes in as is. Inline math never receives added
 * whitespace next to a `$`, and display math (whitespace inside both `$`)
 * keeps a boundary space so inline and block display never flip.
 */
export function symbolInsertion(
  source: string,
  from: number,
  to: number,
  spans: Span[],
  symbol: SymbolText,
): SymbolInsertion {
  const at = contextAt(source, from);
  const end = to === from ? at : contextAt(source, to);
  if (at.mode === "code" && end.mode === "code") {
    const next = charAt(source, to);
    const path = `sym.${symbol.name}`;
    const insert = at.afterHash
      ? `${path}${continuesExpression(next) ? ";" : ""}`
      : named(path, charBefore(source, from), next);
    return { from, to, insert, caret: from + insert.length };
  }
  const math = spans.find(
    (span) =>
      span.kind === "math" && span.closed && from > span.from && to < span.to,
  );
  if (math && at.mode === "math" && end.mode === "math") {
    const prev = charBefore(source, from);
    const next = charAt(source, to);
    const isDisplayMath =
      /\s/u.test(source[math.from + 1] ?? "") &&
      /\s/u.test(source[math.to - 2] ?? "");
    const keepOpenSpace = isDisplayMath && from === math.from + 1;
    const keepCloseSpace = isDisplayMath && to === math.to - 1;
    const before = keepOpenSpace || spaceBeforeName(prev) ? " " : "";
    const after = keepCloseSpace || spaceAfterName(next) ? " " : "";
    const insert = `${before}${symbol.name}${after}`;
    const caret =
      from +
      before.length +
      symbol.name.length +
      (keepCloseSpace ? 0 : after.length);
    return { from, to, insert, caret };
  }
  const insert =
    at.mode === "markup"
      ? markupGlyph(source, from, to, symbol.glyph)
      : symbol.glyph;
  return { from, to, insert, caret: from + insert.length };
}

/**
 * Math-mode completion insertion for symbols (spec 0014, AC-2, AC-3).
 * Inside a closed math span this delegates to `symbolInsertion` so inline vs
 * display `$` spacing rules match spec 0013 AC-8 and AC-10. Inside an unclosed
 * `$` math span (such as when `autopair` is off), it still inserts `symbol.name`
 * with safe word spacing instead of falling back to a raw Unicode glyph.
 */
export function mathSymbolInsertion(
  source: string,
  from: number,
  to: number,
  spans: Span[],
  symbol: SymbolText,
): SymbolInsertion {
  const math = spans.find(
    (span) =>
      span.kind === "math" && span.closed && from > span.from && to < span.to,
  );
  if (math) {
    return symbolInsertion(source, from, to, spans, symbol);
  }
  const at = contextAt(source, from);
  if (at.mode === "math") {
    const prev = charBefore(source, from);
    const next = charAt(source, to);
    const insert = named(symbol.name, prev, next);
    return { from, to, insert, caret: from + insert.length };
  }
  return symbolInsertion(source, from, to, spans, symbol);
}

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1;
  const whole = Math.floor(value);
  if (whole < 1) return 1;
  if (whole > max) return max;
  return whole;
}

/** A Typst table skeleton. The call stays source; this only inserts it. */
export function tableSkeleton(rows: number, cols: number): string {
  const rowCount = clampCount(rows, 12);
  const colCount = clampCount(cols, 12);
  const columns = Array.from({ length: colCount }, () => "1fr").join(", ");
  const cells = Array.from({ length: colCount }, () => "[]").join(", ");
  const lines = ["#table(", `  columns: (${columns}),`];
  for (let row = 0; row < rowCount; row += 1) lines.push(`  ${cells},`);
  lines.push(")");
  return lines.join("\n");
}

export function codeBlockSkeleton(
  lang?: string,
  selected = "",
): {
  text: string;
  cursor: number;
} {
  const clean = (lang ?? "").trim().replace(/[^\w+-]/g, "");
  const open = clean ? `\`\`\`${clean}\n` : "```\n";
  const body = selected ? `${selected}\n` : "\n";
  return {
    text: `${open}${body}\`\`\``,
    cursor: open.length + selected.length,
  };
}

export function mathSkeleton(
  block: boolean,
  selected = "",
): { text: string; cursor: number } {
  if (block) {
    if (selected) {
      const text = `$\n  ${selected}\n$`;
      return { text, cursor: text.length };
    }
    return { text: "$\n  \n$", cursor: 4 };
  }
  if (selected) {
    const text = `$${selected}$`;
    return { text, cursor: text.length };
  }
  return { text: "$$", cursor: 1 };
}

export function linkSkeleton(selected = ""): {
  text: string;
  selectFrom: number;
  selectTo: number;
} {
  const text = `#link("https://")[${selected}]`;
  const selectFrom = '#link("'.length;
  return { text, selectFrom, selectTo: selectFrom + "https://".length };
}
