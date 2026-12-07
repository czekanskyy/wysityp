export type TableBorderStyle = "grid" | "horizontal" | "none";
export type TableBorders = TableBorderStyle;

export type TableCell = {
  kind: "content" | "string";
  text: string;
};

export type ParsedTable = {
  from: number;
  to: number;
  indent: string;
  cols: number;
  columnsExpr: string | null;
  columnSpecs: string[] | null;
  border: TableBorderStyle;
  customStroke: string | null;
  alignExpr: string | null;
  header: TableCell[] | null;
  rows: TableCell[][];
};

export type SimpleTable = ParsedTable;

export type TableBuildOptions = {
  rows: number;
  cols: number;
  headerRow: boolean;
  headerCol: boolean;
  border: TableBorderStyle;
  colLabel: (n: number) => string;
  rowLabel: (n: number) => string;
};

export const TABLE_MIN_ROWS = 1;
export const TABLE_MAX_ROWS = 40;
export const TABLE_MIN_COLS = 1;
export const TABLE_MAX_COLS = 12;

const SIMPLE_DIM_RE = /^(?:auto|\d+(?:\.\d+)?(?:fr|%|cm|mm|pt|in|em))$/;
const IDENT_START_RE = /[\p{L}_]/u;
const IDENT_CONTINUE_RE = /[\p{L}\p{N}_-]/u;
const NAMED_ARG_NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const HORIZONTAL_STROKE_RE = /^\(\s*x\s*:\s*none\s*,?\s*\)$/;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  const whole = Math.floor(value);
  if (whole < min) return min;
  if (whole > max) return max;
  return whole;
}

function isSpace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function isHorizSpace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t";
}

function lineStartOf(source: string, index: number): number {
  let i = Math.max(0, Math.min(index, source.length));
  while (i > 0 && source.charCodeAt(i - 1) !== 10) i -= 1;
  return i;
}

function lineEndOf(source: string, index: number): number {
  let i = Math.max(0, Math.min(index, source.length));
  while (i < source.length && source.charCodeAt(i) !== 10) i += 1;
  return i;
}

function isUrlSlashes(source: string, slashIndex: number): boolean {
  let schemeStart = -1;
  if (
    slashIndex >= 5 &&
    source.slice(slashIndex - 5, slashIndex).toLowerCase() === "http:"
  ) {
    schemeStart = slashIndex - 5;
  } else if (
    slashIndex >= 6 &&
    source.slice(slashIndex - 6, slashIndex).toLowerCase() === "https:"
  ) {
    schemeStart = slashIndex - 6;
  }
  if (schemeStart < 0) return false;
  return (
    schemeStart === 0 || !/[\p{L}\p{N}_]/u.test(source[schemeStart - 1] ?? "")
  );
}

function readBacktickSpan(
  source: string,
  index: number,
  limit: number,
): number | null {
  let run = 0;
  while (index + run < limit && source[index + run] === "`") run += 1;
  if (run === 0) return null;
  const needle = "`".repeat(run);
  const close = source.indexOf(needle, index + run);
  if (close === -1 || close + run > limit) return null;
  return close + run;
}

function readTypstString(
  source: string,
  index: number,
  limit: number,
): { end: number; value: string } | null {
  if (source[index] !== '"') return null;
  let i = index + 1;
  let value = "";
  while (i < limit) {
    const ch = source[i];
    if (ch === "\\") {
      if (i + 1 >= limit) return null;
      const next = source[i + 1];
      if (next === '"') {
        value += '"';
        i += 2;
      } else if (next === "\\") {
        value += "\\";
        i += 2;
      } else if (next === "n") {
        value += "\n";
        i += 2;
      } else if (next === "r") {
        value += "\r";
        i += 2;
      } else if (next === "t") {
        value += "\t";
        i += 2;
      } else if (next === "u" && source[i + 2] === "{") {
        const closeBrace = source.indexOf("}", i + 3);
        if (closeBrace === -1 || closeBrace >= limit) return null;
        const hex = source.slice(i + 3, closeBrace);
        if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) return null;
        const cp = Number.parseInt(hex, 16);
        if (cp > 0x10ffff) return null;
        value += String.fromCodePoint(cp);
        i = closeBrace + 1;
      } else {
        value += next ?? "";
        i += 2;
      }
      continue;
    }
    if (ch === '"') return { end: i + 1, value };
    value += ch ?? "";
    i += 1;
  }
  return null;
}

/**
 * Matches a `[...]` content block starting at `open`, rejecting comments
 * outside raw spans and `http://`/`https://` URLs.
 */
function matchContentBlock(
  source: string,
  open: number,
  limit: number,
): number | null {
  if (source[open] !== "[") return null;
  let depth = 1;
  let i = open + 1;
  while (i < limit) {
    const ch = source[i];
    if (ch === "\\") {
      if (i + 1 >= limit) return null;
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = readBacktickSpan(source, i, limit);
      if (end === null) return null;
      i = end;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      if (isUrlSlashes(source, i)) {
        i += 2;
        continue;
      }
      return null;
    }
    if (ch === "/" && source[i + 1] === "*") {
      return null;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return null;
}

/**
 * Matches a `(...)` code argument list starting at `open`, rejecting comments
 * anywhere inside.
 */
function matchCodeParen(
  source: string,
  open: number,
  limit: number,
): number | null {
  if (source[open] !== "(") return null;
  let paren = 1;
  let brace = 0;
  let i = open + 1;
  while (i < limit) {
    const ch = source[i];
    if (ch === "\\") {
      if (i + 1 >= limit) return null;
      i += 2;
      continue;
    }
    if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      return null;
    }
    if (ch === '"') {
      const str = readTypstString(source, i, limit);
      if (!str) return null;
      i = str.end;
      continue;
    }
    if (ch === "`") {
      const end = readBacktickSpan(source, i, limit);
      if (end === null) return null;
      i = end;
      continue;
    }
    if (ch === "[") {
      const close = matchContentBlock(source, i, limit);
      if (close === null) return null;
      i = close + 1;
      continue;
    }
    if (ch === "(") paren += 1;
    else if (ch === ")") {
      paren -= 1;
      if (paren === 0) return brace === 0 ? i : null;
    } else if (ch === "{") brace += 1;
    else if (ch === "}") {
      if (brace === 0) return null;
      brace -= 1;
    }
    i += 1;
  }
  return null;
}

type Slice = { from: number; to: number };

function trimSlice(source: string, from: number, to: number): Slice {
  let lo = from;
  let hi = to;
  while (lo < hi && isSpace(source[lo])) lo += 1;
  while (hi > lo && isSpace(source[hi - 1])) hi -= 1;
  return { from: lo, to: hi };
}

/**
 * Splits top-level comma-separated code arguments inside `(from, to)`.
 * Allows an optional trailing comma, rejects consecutive empty commas and comments.
 */
function splitCodeArgs(
  source: string,
  from: number,
  to: number,
): Slice[] | null {
  const args: Slice[] = [];
  let start = from;
  let i = from;
  let paren = 0;
  let brace = 0;
  while (i < to) {
    const ch = source[i];
    if (ch === "\\") {
      if (i + 1 >= to) return null;
      i += 2;
      continue;
    }
    if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      return null;
    }
    if (ch === '"') {
      const str = readTypstString(source, i, to);
      if (!str) return null;
      i = str.end;
      continue;
    }
    if (ch === "`") {
      const end = readBacktickSpan(source, i, to);
      if (end === null) return null;
      i = end;
      continue;
    }
    if (ch === "[") {
      const close = matchContentBlock(source, i, to);
      if (close === null) return null;
      i = close + 1;
      continue;
    }
    if (ch === "(") paren += 1;
    else if (ch === ")") {
      if (paren === 0) return null;
      paren -= 1;
    } else if (ch === "{") brace += 1;
    else if (ch === "}") {
      if (brace === 0) return null;
      brace -= 1;
    } else if (ch === "," && paren === 0 && brace === 0) {
      const piece = trimSlice(source, start, i);
      if (piece.from >= piece.to) return null;
      args.push(piece);
      start = i + 1;
    }
    i += 1;
  }
  if (paren !== 0 || brace !== 0) return null;
  const tail = trimSlice(source, start, to);
  if (tail.from < tail.to) {
    args.push(tail);
  }
  return args;
}

function parseNamedCodeArg(
  source: string,
  slice: Slice,
): { name: string; value: string } | null {
  const first = source[slice.from];
  if (!first || !IDENT_START_RE.test(first)) return null;
  let i = slice.from + 1;
  while (i < slice.to && IDENT_CONTINUE_RE.test(source[i] ?? "")) i += 1;
  const name = source.slice(slice.from, i);
  if (!NAMED_ARG_NAME_RE.test(name)) return null;
  while (i < slice.to && isSpace(source[i])) i += 1;
  if (source[i] !== ":") return null;
  const val = trimSlice(source, i + 1, slice.to);
  if (val.from >= val.to) return null;
  return { name, value: source.slice(val.from, val.to) };
}

function parseSimpleCell(source: string, slice: Slice): TableCell | null {
  if (slice.from >= slice.to) return null;
  const ch = source[slice.from];
  if (ch === "[") {
    const close = matchContentBlock(source, slice.from, slice.to);
    if (close === null || close + 1 !== slice.to) return null;
    return {
      kind: "content",
      text: source.slice(slice.from + 1, close),
    };
  }
  if (ch === '"') {
    const str = readTypstString(source, slice.from, slice.to);
    if (!str || str.end !== slice.to) return null;
    return {
      kind: "string",
      text: str.value,
    };
  }
  return null;
}

function parseColumnsValue(value: string): {
  cols: number;
  columnsExpr: string | null;
  columnSpecs: string[] | null;
} | null {
  if (/^\d+$/.test(value)) {
    const cols = Number.parseInt(value, 10);
    if (cols < TABLE_MIN_COLS || cols > TABLE_MAX_COLS) return null;
    return { cols, columnsExpr: null, columnSpecs: null };
  }
  if (value.startsWith("(") && value.endsWith(")")) {
    const close = matchCodeParen(value, 0, value.length);
    if (close !== value.length - 1) return null;
    const parts = splitCodeArgs(value, 1, value.length - 1);
    if (
      !parts ||
      parts.length < TABLE_MIN_COLS ||
      parts.length > TABLE_MAX_COLS
    ) {
      return null;
    }
    const specs: string[] = [];
    for (const part of parts) {
      const atom = value.slice(part.from, part.to);
      if (!SIMPLE_DIM_RE.test(atom)) return null;
      specs.push(atom);
    }
    return {
      cols: specs.length,
      columnsExpr: value,
      columnSpecs: specs,
    };
  }
  return null;
}

function isSimpleCodeExpr(value: string): boolean {
  if (!value) return false;
  let i = 0;
  let paren = 0;
  while (i < value.length) {
    const ch = value[i];
    if (ch === "\\") {
      if (i + 1 >= value.length) return false;
      i += 2;
      continue;
    }
    if (ch === "/" && (value[i + 1] === "/" || value[i + 1] === "*")) {
      return false;
    }
    if (ch === '"') {
      const str = readTypstString(value, i, value.length);
      if (!str) return false;
      i = str.end;
      continue;
    }
    if (ch === "`") {
      const end = readBacktickSpan(value, i, value.length);
      if (end === null) return false;
      i = end;
      continue;
    }
    if (ch === "{" || ch === "}" || ch === "#") return false;
    if (ch === "=" && value[i + 1] === ">") return false;
    if (ch === "." && value[i + 1] === ".") return false;
    if (ch === "(") paren += 1;
    else if (ch === ")") {
      if (paren === 0) return false;
      paren -= 1;
    }
    i += 1;
  }
  return paren === 0;
}

function parseStrokeValue(value: string): {
  border: TableBorderStyle;
  customStroke: string | null;
} | null {
  if (!isSimpleCodeExpr(value)) return null;
  if (value === "none") return { border: "none", customStroke: null };
  if (HORIZONTAL_STROKE_RE.test(value)) {
    return { border: "horizontal", customStroke: null };
  }
  return { border: "grid", customStroke: value };
}

function parseTableHeader(source: string, slice: Slice): TableCell[] | null {
  const prefix = "table.header";
  if (!source.startsWith(prefix, slice.from)) return null;
  let i = slice.from + prefix.length;
  while (i < slice.to && isSpace(source[i])) i += 1;
  if (source[i] !== "(") return null;
  const close = matchCodeParen(source, i, slice.to);
  if (close === null || close + 1 !== slice.to) return null;
  const items = splitCodeArgs(source, i + 1, close);
  if (!items || items.length === 0) return null;
  const cells: TableCell[] = [];
  for (const item of items) {
    if (source.startsWith("..", item.from)) return null;
    if (parseNamedCodeArg(source, item)) return null;
    const cell = parseSimpleCell(source, item);
    if (!cell) return null;
    cells.push(cell);
  }
  return cells;
}

function hasInternalBlankLines(
  source: string,
  from: number,
  to: number,
): boolean {
  const block = source.slice(from, to);
  const lines = block.split("\n");
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.trim().length === 0) return true;
  }
  return false;
}

/**
 * Finds the offset right after the closing `)` of a `#table(...)` call
 * starting at `from`, or `null` if unmatched or commented.
 */
export function matchSimpleTableEnd(
  source: string,
  from: number,
  limit = source.length,
): number | null {
  const bound = Math.max(0, Math.min(limit, source.length));
  if (from < 0 || from >= bound || !source.startsWith("#table", from)) {
    return null;
  }
  const afterName = from + 6;
  if (afterName < bound && IDENT_CONTINUE_RE.test(source[afterName] ?? "")) {
    return null;
  }
  let openParen = afterName;
  while (openParen < bound && isHorizSpace(source[openParen])) openParen += 1;
  if (source[openParen] !== "(") return null;
  const closeParen = matchCodeParen(source, openParen, bound);
  return closeParen === null ? null : closeParen + 1;
}

/**
 * Parses a standard flat `#table(...)` block standing on its own lines with no
 * internal blank lines, `1..12` columns, `1..40` total rows, optional `stroke:`
 * and `align:`, optional single `table.header(...)`, and `[...]` / `"..."`
 * cells. Complex tables return `null` and remain safely as plain Typst source.
 */
export function parseSimpleTable(
  source: string,
  from = 0,
  to = source.length,
): ParsedTable | null {
  const limit = Math.max(0, Math.min(to, source.length));
  let hashPos = Math.max(0, Math.min(from, limit));
  while (hashPos < limit && isHorizSpace(source[hashPos])) hashPos += 1;
  if (!source.startsWith("#table", hashPos)) return null;
  const afterName = hashPos + 6;
  if (afterName < limit && IDENT_CONTINUE_RE.test(source[afterName] ?? "")) {
    return null;
  }

  // Leading characters on the opening line must be spaces or tabs only.
  const firstLineStart = lineStartOf(source, hashPos);
  for (let i = firstLineStart; i < hashPos; i += 1) {
    if (!isHorizSpace(source[i])) return null;
  }
  const indent = source.slice(firstLineStart, hashPos);

  let openParen = afterName;
  while (openParen < limit && isHorizSpace(source[openParen])) openParen += 1;
  if (source[openParen] !== "(") return null;

  const closeParen = matchCodeParen(source, openParen, limit);
  if (closeParen === null) return null;

  const callEnd = closeParen + 1;
  // Trailing characters inside [callEnd, limit] and to the end of that line must be spaces/tabs/CR only.
  for (let i = callEnd; i < limit; i += 1) {
    const ch = source[i];
    if (ch !== " " && ch !== "\t" && ch !== "\r") return null;
  }
  const lastLineEnd = lineEndOf(source, callEnd);
  for (let i = callEnd; i < lastLineEnd; i += 1) {
    const ch = source[i];
    if (ch !== " " && ch !== "\t" && ch !== "\r") return null;
  }

  if (hasInternalBlankLines(source, firstLineStart, callEnd)) return null;

  const args = splitCodeArgs(source, openParen + 1, closeParen);
  if (!args || args.length === 0) return null;

  let seenColumns = false;
  let seenStroke = false;
  let seenAlign = false;
  let cols = 1;
  let columnsExpr: string | null = null;
  let columnSpecs: string[] | null = null;
  let border: TableBorderStyle = "grid";
  let customStroke: string | null = null;
  let alignExpr: string | null = null;
  let header: TableCell[] | null = null;
  const bodyCells: TableCell[] = [];
  let seenPositional = false;

  for (const arg of args) {
    if (source.startsWith("..", arg.from)) return null;
    const named = parseNamedCodeArg(source, arg);
    if (named) {
      if (named.name === "columns") {
        if (seenColumns) return null;
        seenColumns = true;
        const parsedCols = parseColumnsValue(named.value);
        if (!parsedCols) return null;
        cols = parsedCols.cols;
        columnsExpr = parsedCols.columnsExpr;
        columnSpecs = parsedCols.columnSpecs;
        continue;
      }
      if (named.name === "stroke") {
        if (seenStroke) return null;
        seenStroke = true;
        const parsedStroke = parseStrokeValue(named.value);
        if (!parsedStroke) return null;
        border = parsedStroke.border;
        customStroke = parsedStroke.customStroke;
        continue;
      }
      if (named.name === "align") {
        if (seenAlign) return null;
        seenAlign = true;
        if (!isSimpleCodeExpr(named.value)) return null;
        alignExpr = named.value;
        continue;
      }
      return null;
    }

    if (!seenPositional) {
      const parsedHeader = parseTableHeader(source, arg);
      if (parsedHeader !== null) {
        header = parsedHeader;
        seenPositional = true;
        continue;
      }
    }

    const cell = parseSimpleCell(source, arg);
    if (!cell) return null;
    seenPositional = true;
    bodyCells.push(cell);
  }

  if (header !== null && header.length !== cols) return null;
  if (bodyCells.length % cols !== 0) return null;
  const bodyRowsCount = bodyCells.length / cols;
  const totalRows = (header ? 1 : 0) + bodyRowsCount;
  if (totalRows < TABLE_MIN_ROWS || totalRows > TABLE_MAX_ROWS) return null;

  const rows: TableCell[][] = [];
  for (let r = 0; r < bodyRowsCount; r += 1) {
    rows.push(bodyCells.slice(r * cols, (r + 1) * cols));
  }

  return {
    from: hashPos,
    to: callEnd,
    indent,
    cols,
    columnsExpr,
    columnSpecs,
    border,
    customStroke,
    alignExpr,
    header,
    rows,
  };
}

/**
 * Escapes unmatched `[` / `]`, unclosed backtick runs, unescaped comment
 * starters (`//` outside URLs, `/*`), internal blank lines, and trailing odd
 * backslashes in a Typst `[...]` cell while preserving valid balanced `[...]`
 * markup so `parseSimpleTable(serializeTable(table)) !== null` always holds.
 */
function serializeContentText(raw: string): string {
  // Normalize line endings and prevent internal blank lines.
  const normalized = raw.replace(/\r\n?/g, "\n");
  const safeLines = normalized.includes("\n")
    ? normalized
        .split("\n")
        .map((line) => (line.trim().length === 0 ? "\\ " : line))
        .join("\n")
    : normalized;

  // Pass 1: locate unmatched `[` / `]`, unclosed backticks, and comment slashes.
  const escapeAt = new Set<number>();
  const openStack: number[] = [];
  let i = 0;
  while (i < safeLines.length) {
    const ch = safeLines[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (safeLines[i + run] === "`") run += 1;
      const needle = "`".repeat(run);
      const close = safeLines.indexOf(needle, i + run);
      if (close === -1) {
        for (let k = 0; k < run; k += 1) escapeAt.add(i + k);
        i += run;
      } else {
        i = close + run;
      }
      continue;
    }
    if (ch === "/" && safeLines[i + 1] === "/") {
      if (!isUrlSlashes(safeLines, i)) {
        escapeAt.add(i);
        i += 1;
      } else {
        i += 2;
      }
      continue;
    }
    if (ch === "/" && safeLines[i + 1] === "*") {
      escapeAt.add(i);
      i += 2;
      continue;
    }
    if (ch === "[") {
      openStack.push(i);
    } else if (ch === "]") {
      if (openStack.length > 0) {
        openStack.pop();
      } else {
        escapeAt.add(i);
      }
    }
    i += 1;
  }
  for (const idx of openStack) {
    escapeAt.add(idx);
  }

  let out = "";
  for (let idx = 0; idx < safeLines.length; idx += 1) {
    if (escapeAt.has(idx)) out += "\\";
    out += safeLines[idx];
  }

  let trailingBackslashes = 0;
  for (let idx = out.length - 1; idx >= 0 && out[idx] === "\\"; idx -= 1) {
    trailingBackslashes += 1;
  }
  if (trailingBackslashes % 2 === 1) {
    out += "\\";
  }

  return out;
}

function serializeStringText(raw: string): string {
  return raw
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t");
}

function serializeCell(cell: TableCell): string {
  if (cell.kind === "string") {
    return `"${serializeStringText(cell.text)}"`;
  }
  return `[${serializeContentText(cell.text)}]`;
}

/**
 * Emits deterministic indented `\n` Typst `#table(...)`, preserving `indent`,
 * tuple `columnSpecs`, `alignExpr`, and `customStroke` (when untouched).
 */
export function serializeTable(table: ParsedTable): string {
  const indent = table.indent;
  const inner = `${indent}  `;
  const lines: string[] = [`${indent}#table(`];

  if (table.columnSpecs && table.columnSpecs.length === table.cols) {
    const tuple =
      table.columnSpecs.length === 1
        ? `(${table.columnSpecs[0]},)`
        : `(${table.columnSpecs.join(", ")})`;
    lines.push(`${inner}columns: ${tuple},`);
  } else {
    lines.push(`${inner}columns: ${table.cols},`);
  }

  if (table.customStroke !== null) {
    lines.push(`${inner}stroke: ${table.customStroke},`);
  } else if (table.border === "horizontal") {
    lines.push(`${inner}stroke: (x: none),`);
  } else if (table.border === "none") {
    lines.push(`${inner}stroke: none,`);
  }

  if (table.alignExpr !== null) {
    lines.push(`${inner}align: ${table.alignExpr},`);
  }

  if (table.header !== null) {
    lines.push(
      `${inner}table.header(${table.header.map(serializeCell).join(", ")}),`,
    );
  }

  for (const row of table.rows) {
    lines.push(`${inner}${row.map(serializeCell).join(", ")},`);
  }

  lines.push(`${indent})`);
  return lines.join("\n");
}

/**
 * Builds a fresh Typst `#table(...)` block from `TableDialog` options, plus
 * `firstCellOffset` pointing inside the first editable cell.
 */
export function buildTableMarkup(options: TableBuildOptions): {
  text: string;
  firstCellOffset: number;
} {
  const totalRows = clampInt(options.rows, TABLE_MIN_ROWS, TABLE_MAX_ROWS);
  const cols = clampInt(options.cols, TABLE_MIN_COLS, TABLE_MAX_COLS);
  const header: TableCell[] | null = options.headerRow
    ? Array.from({ length: cols }, (_, c) => ({
        kind: "content",
        text: `*${options.colLabel(c + 1)}*`,
      }))
    : null;
  const bodyRowsCount = options.headerRow ? totalRows - 1 : totalRows;
  const rows: TableCell[][] = Array.from({ length: bodyRowsCount }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      if (options.headerCol && c === 0) {
        return { kind: "content", text: `*${options.rowLabel(r + 1)}*` };
      }
      return { kind: "content", text: "" };
    }),
  );

  const table: ParsedTable = {
    from: 0,
    to: 0,
    indent: "",
    cols,
    columnsExpr: null,
    columnSpecs: null,
    border: options.border,
    customStroke: null,
    alignExpr: null,
    header,
    rows,
  };

  const text = serializeTable(table);
  const emptyCell = text.indexOf("[]");
  if (emptyCell !== -1) {
    return { text, firstCellOffset: emptyCell + 1 };
  }
  const firstBracket = text.indexOf("[");
  return {
    text,
    firstCellOffset: firstBracket !== -1 ? firstBracket + 1 : text.length,
  };
}

export const buildTableSource = buildTableMarkup;

/** Total rows in a parsed table (including the optional header row). */
export function tableTotalRows(table: ParsedTable): number {
  return (table.header ? 1 : 0) + table.rows.length;
}

/** Updates a cell by visual row index (`0` is header when present) and column index. */
export function updateTableCell(
  table: ParsedTable,
  rowIndex: number,
  colIndex: number,
  text: string,
): ParsedTable {
  if (colIndex < 0 || colIndex >= table.cols) return table;
  if (table.header !== null && rowIndex === 0) {
    const nextHeader = table.header.map((cell, c) =>
      c === colIndex ? { ...cell, text } : cell,
    );
    return { ...table, header: nextHeader };
  }
  const bodyIdx = table.header !== null ? rowIndex - 1 : rowIndex;
  if (bodyIdx < 0 || bodyIdx >= table.rows.length) return table;
  const nextRows = table.rows.map((row, r) =>
    r === bodyIdx
      ? row.map((cell, c) => (c === colIndex ? { ...cell, text } : cell))
      : row,
  );
  return { ...table, rows: nextRows };
}

/** Appends (or inserts at `bodyIndex`) an empty row, clamped to `1..40` total rows. */
export function addTableRow(
  table: ParsedTable,
  bodyIndex?: number,
): ParsedTable {
  if (tableTotalRows(table) >= TABLE_MAX_ROWS) return table;
  const fresh: TableCell[] = Array.from({ length: table.cols }, () => ({
    kind: "content",
    text: "",
  }));
  const nextRows = [...table.rows];
  if (bodyIndex === undefined || bodyIndex >= nextRows.length) {
    nextRows.push(fresh);
  } else {
    nextRows.splice(Math.max(0, bodyIndex), 0, fresh);
  }
  return { ...table, rows: nextRows };
}

/** Removes the last (or specified) body row, clamped to `1..40` total rows. */
export function removeTableRow(
  table: ParsedTable,
  bodyIndex?: number,
): ParsedTable {
  if (tableTotalRows(table) <= TABLE_MIN_ROWS) return table;
  if (table.rows.length === 0) return table;
  const nextRows = [...table.rows];
  const idx =
    bodyIndex === undefined
      ? nextRows.length - 1
      : Math.max(0, Math.min(bodyIndex, nextRows.length - 1));
  nextRows.splice(idx, 1);
  return { ...table, rows: nextRows };
}

/** Appends a new empty column, clamped to `1..12` columns. */
export function addTableCol(table: ParsedTable): ParsedTable {
  if (table.cols >= TABLE_MAX_COLS) return table;
  const nextCols = table.cols + 1;
  const nextSpecs = table.columnSpecs
    ? [
        ...table.columnSpecs,
        table.columnSpecs[table.columnSpecs.length - 1] ?? "1fr",
      ]
    : null;
  const nextHeader = table.header
    ? [...table.header, { kind: "content" as const, text: "" }]
    : null;
  const nextRows = table.rows.map((row) => [
    ...row,
    { kind: "content" as const, text: "" },
  ]);
  return {
    ...table,
    cols: nextCols,
    columnsExpr: nextSpecs ? `(${nextSpecs.join(", ")})` : null,
    columnSpecs: nextSpecs,
    header: nextHeader,
    rows: nextRows,
  };
}

/** Removes the last column, clamped to `1..12` columns. */
export function removeTableCol(table: ParsedTable): ParsedTable {
  if (table.cols <= TABLE_MIN_COLS) return table;
  const nextCols = table.cols - 1;
  const nextSpecs = table.columnSpecs
    ? table.columnSpecs.slice(0, nextCols)
    : null;
  const nextHeader = table.header ? table.header.slice(0, nextCols) : null;
  const nextRows = table.rows.map((row) => row.slice(0, nextCols));
  return {
    ...table,
    cols: nextCols,
    columnsExpr: nextSpecs
      ? nextSpecs.length === 1
        ? `(${nextSpecs[0]},)`
        : `(${nextSpecs.join(", ")})`
      : null,
    columnSpecs: nextSpecs,
    header: nextHeader,
    rows: nextRows,
  };
}

/**
 * Toggles the header row with zero lost text: promotes body row 0 into
 * `table.header(...)` or demotes `table.header(...)` back to body row 0.
 */
export function toggleTableHeader(table: ParsedTable): ParsedTable {
  if (table.header !== null) {
    return {
      ...table,
      header: null,
      rows: [table.header, ...table.rows],
    };
  }
  if (table.rows.length === 0) return table;
  const [first, ...rest] = table.rows;
  return {
    ...table,
    header: first ?? null,
    rows: rest,
  };
}

/** Switches border style and clears any preserved custom `stroke:` expression. */
export function setTableBorder(
  table: ParsedTable,
  border: TableBorderStyle,
): ParsedTable {
  return {
    ...table,
    border,
    customStroke: null,
  };
}
