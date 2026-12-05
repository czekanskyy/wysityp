import type { Span } from "./spans";

export type DollarEdit = {
  from: number;
  to: number;
  insert: string;
  selection: number;
};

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
  if (prev === "\\") return null;
  if (inside) return null;
  return { from, to, insert: "$$", selection: from + 1 };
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

/** True when an odd number of unescaped `"` sit between `start` and `at`. */
function insideMathString(source: string, start: number, at: number): boolean {
  let open = false;
  for (let i = start; i < at; i += 1) {
    const ch = source[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === '"') open = !open;
  }
  return open;
}

function spaceBeforeName(prev: string): boolean {
  return /^[\p{L}\p{N}.)\]}]$/u.test(prev);
}

function spaceAfterName(next: string): boolean {
  if (next === "") return false;
  if (/^\s$/u.test(next)) return false;
  return !"$_^',;)]}".includes(next);
}

/**
 * What inserting a symbol writes (spec 0013, AC-8 to AC-10).
 * Inside one closed math span, outside a math string, the Typst name goes in,
 * with a space only where it would otherwise merge with a neighbour or become
 * a call. Everywhere else the glyph goes in as is. No space is ever added next
 * to a `$`, so inline math never turns into block math or back.
 */
export function symbolInsertion(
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
  const inString =
    math !== undefined &&
    (insideMathString(source, math.from + 1, from) ||
      insideMathString(source, math.from + 1, to));
  if (!math || inString) {
    return {
      from,
      to,
      insert: symbol.glyph,
      caret: from + symbol.glyph.length,
    };
  }
  const before = spaceBeforeName(charBefore(source, from)) ? " " : "";
  const after = spaceAfterName(charAt(source, to)) ? " " : "";
  const insert = `${before}${symbol.name}${after}`;
  return { from, to, insert, caret: from + insert.length };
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
