/** Source edits for the formatting toolbar. Pure functions so tests can
 * check Polish text and a selection without a window. */

export type RangeEdit = {
  from: number;
  to: number;
  insert: string;
  anchor: number;
  head: number;
};

export type FormatAction =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "bullet"
  | "numbered"
  | "quote"
  | "heading-0"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "math-inline"
  | "math-block"
  | "code-block"
  | "link"
  | "table"
  | "super"
  | "sub"
  | "highlight"
  | "color"
  | "clear"
  | "term"
  | "indent"
  | "outdent"
  | "align-left"
  | "align-center"
  | "align-right"
  | "justify"
  | "footnote"
  | "pagebreak"
  | "outline"
  | "date";

/**
 * Extra input some actions need. `sample` is the localized placeholder for
 * an empty selection (term list, footnote, alignment); `date` is the text
 * the Data tool types.
 */
export type FormatOptions = {
  rows?: number;
  cols?: number;
  sample?: string;
  date?: string;
};

/** The swatch colours of the colour menu (AC-27), as Typst named colours. */
export const COLOR_SWATCHES = [
  "red",
  "orange",
  "green",
  "teal",
  "blue",
  "purple",
] as const;

export type SwatchColor = (typeof COLOR_SWATCHES)[number];

/** The wraps clear formatting removes (AC-26). */
const CLEARED_WRAPS = [
  "highlight",
  "underline",
  "strike",
  "super",
  "sub",
  "text",
  "emph",
  "strong",
];

export type FormatEditor = {
  getText(): string;
  getPlace(): { anchor: number; head: number };
  replaceRange(
    from: number,
    to: number,
    insert: string,
    anchor: number,
    head: number,
  ): void;
  focus(): void;
  insertTable?(rows: number, cols: number): void;
  insertCodeBlock?(lang?: string): void;
  insertMath?(block: boolean): void;
  insertLink?(): void;
  insertImageFromDialog?(): void;
};

type Line = { from: number; to: number; text: string };

const MAX_TABLE = 12;

export function applyRange(source: string, edit: RangeEdit): string {
  return source.slice(0, edit.from) + edit.insert + source.slice(edit.to);
}

export function tableSkeleton(rows: number, cols: number): string {
  const rowCount = clampCount(rows);
  const colCount = clampCount(cols);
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
): { text: string; cursor: number } {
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

export function formatEdit(
  source: string,
  from: number,
  to: number,
  action: FormatAction,
  options?: FormatOptions,
): RangeEdit {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const selected = source.slice(start, end);
  const sample = options?.sample ?? "";
  if (action === "super") return toggleWrap(source, start, end, "#super[", "]");
  if (action === "sub") return toggleWrap(source, start, end, "#sub[", "]");
  if (action === "highlight")
    return toggleWrap(source, start, end, "#highlight[", "]");
  if (action === "footnote")
    return toggleWrap(source, start, end, "#footnote[", "]", sample);
  if (action === "clear") return clearEdit(start, end, selected);
  if (action === "color")
    return placed(start, end, selected, 0, selected.length);
  if (action === "indent")
    return rewriteLines(source, from, to, (text) => `  ${text}`);
  if (action === "outdent")
    return rewriteLines(source, from, to, (text) =>
      text.replace(/^ {1,2}/, ""),
    );
  if (action === "term") {
    if (selected) return linePrefix(source, start, end, "/ ");
    return blockInsert(source, start, `/ ${sample}`, 2, 2 + sample.length);
  }
  if (action === "align-left") return alignLine(source, start, end, "left");
  if (action === "align-center")
    return alignLine(source, start, end, "center", sample);
  if (action === "align-right")
    return alignLine(source, start, end, "right", sample);
  if (action === "justify")
    return blockInsert(source, start, "#set par(justify: true)");
  if (action === "pagebreak") return blockInsert(source, start, "#pagebreak()");
  if (action === "outline") return blockInsert(source, start, "#outline()");
  if (action === "date") {
    const text = options?.date ?? "";
    return placed(start, end, text, text.length, text.length);
  }
  if (action === "bold") return wrap(source, start, end, "*", "*");
  if (action === "italic") return wrap(source, start, end, "_", "_");
  if (action === "underline")
    return wrap(source, start, end, "#underline[", "]");
  if (action === "strike") return wrap(source, start, end, "#strike[", "]");
  if (action === "code") return wrap(source, start, end, "`", "`");
  if (action === "quote") return wrap(source, start, end, "#quote[", "]");
  if (action === "bullet") return linePrefix(source, start, end, "- ");
  if (action === "numbered") return linePrefix(source, start, end, "+ ");
  if (action === "heading-0") return heading(source, start, end, 0);
  if (action === "heading-1") return heading(source, start, end, 1);
  if (action === "heading-2") return heading(source, start, end, 2);
  if (action === "heading-3") return heading(source, start, end, 3);
  if (action === "math-inline" || action === "math-block") {
    const skeleton = mathSkeleton(action === "math-block", selected);
    return placed(start, end, skeleton.text, skeleton.cursor, skeleton.cursor);
  }
  if (action === "code-block") {
    const skeleton = codeBlockSkeleton(undefined, selected);
    return placed(start, end, skeleton.text, skeleton.cursor, skeleton.cursor);
  }
  if (action === "link") {
    const skeleton = linkSkeleton(selected);
    return placed(
      start,
      end,
      skeleton.text,
      skeleton.selectFrom,
      skeleton.selectTo,
    );
  }
  const text = tableSkeleton(options?.rows ?? 2, options?.cols ?? 2);
  return placed(start, end, text, text.length, text.length);
}

/** Prefer the editor helpers once they exist. Until then, insert the same
 * source with a range replace. */
export function runFormat(
  editor: FormatEditor,
  action: FormatAction,
  options?: FormatOptions,
): void {
  if (action === "math-inline" && editor.insertMath) {
    editor.insertMath(false);
    return;
  }
  if (action === "math-block" && editor.insertMath) {
    editor.insertMath(true);
    return;
  }
  if (action === "code-block" && editor.insertCodeBlock) {
    editor.insertCodeBlock();
    return;
  }
  if (action === "link" && editor.insertLink) {
    editor.insertLink();
    return;
  }
  if (action === "table" && editor.insertTable) {
    editor.insertTable(options?.rows ?? 2, options?.cols ?? 2);
    return;
  }
  const place = editor.getPlace();
  const edit = formatEdit(
    editor.getText(),
    place.anchor,
    place.head,
    action,
    options,
  );
  editor.replaceRange(edit.from, edit.to, edit.insert, edit.anchor, edit.head);
}

export function canInsertImage(editor: object): boolean {
  return typeof (editor as FormatEditor).insertImageFromDialog === "function";
}

export function runImage(editor: FormatEditor): void {
  editor.insertImageFromDialog?.();
}

/**
 * The default shortcut of each format action, canonical. This is the
 * default table only; the `keys` setting decides what is in force.
 */
export const formatShortcut: Partial<Record<FormatAction, string>> = {
  bold: "Ctrl+B",
  italic: "Ctrl+I",
  underline: "Ctrl+U",
  strike: "Ctrl+Shift+X",
  code: "Ctrl+E",
  bullet: "Ctrl+Shift+8",
  numbered: "Ctrl+Shift+7",
  quote: "Ctrl+Shift+Q",
  "heading-0": "Ctrl+Alt+0",
  "heading-1": "Ctrl+Alt+1",
  "heading-2": "Ctrl+Alt+2",
  "heading-3": "Ctrl+Alt+3",
  "math-inline": "Ctrl+M",
  "math-block": "Ctrl+Shift+M",
  "code-block": "Ctrl+Shift+K",
  link: "Ctrl+K",
  super: "Ctrl+.",
  sub: "Ctrl+=",
  highlight: "Ctrl+Shift+H",
  color: "Ctrl+Shift+C",
  clear: "Ctrl+\\",
  footnote: "Ctrl+Alt+F",
};

/**
 * A colour swatch (AC-27): text colour wraps in `#text(fill: …)`, highlight
 * in `#highlight(fill: ….lighten(60%))`. The same swatch again unwraps.
 */
export function colorEdit(
  source: string,
  from: number,
  to: number,
  kind: "text" | "highlight",
  color: SwatchColor,
): RangeEdit {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const before =
    kind === "text"
      ? `#text(fill: ${color})[`
      : `#highlight(fill: ${color}.lighten(60%))[`;
  return toggleWrap(source, start, end, before, "]");
}

/**
 * Text with the AC-26 wraps and the strong, emphasis, and inline raw marks
 * taken out. Only marks are removed, never content: a `*` or `_` inside a
 * word (`snake_case`, `2*3`), an unpaired one, and anything in math, raw
 * blocks, comments, labels, references, URLs, escapes, and code arguments
 * (`#link("…")`) stay exactly as they were.
 */
export function clearFormatting(text: string): string {
  let out = text;
  for (let round = 0; round < 8; round += 1) {
    const next = unwrapCalls(out);
    if (next === out) break;
    out = next;
  }
  return clearMarks(out);
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const SPACE_CHAR = /\s/u;
const URL_AT = /https?:\/\/[^\s\])>"]*/y;
const LABEL_AT = /<[\p{L}\p{N}_:.-]+>/uy;
const REF_AT = /@[\p{L}\p{N}_:.-]+/uy;
const IDENT_AT = /[\p{L}_][\p{L}\p{N}_-]*/uy;
/** Code keywords whose whole line is code, kept as it is. */
const CODE_LINE = new Set(["let", "set", "show", "import", "include"]);

type Mark = { at: number; run: string; open: boolean; close: boolean };

function stickyMatch(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? "";
}

/** The index after the bracket that closes the one at `open`, strings skipped. */
function closeAfter(text: string, open: number): number {
  const left = text[open];
  const right = left === "(" ? ")" : left === "{" ? "}" : "]";
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") {
      index += 1;
    } else if (char === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') {
        if (text[index] === "\\") index += 1;
        index += 1;
      }
    } else if (char === left) {
      depth += 1;
    } else if (char === right) {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return text.length;
}

/**
 * Where a span that clear formatting must not touch ends, or -1 when no
 * such span starts at `at`.
 */
function keptSpanEnd(text: string, at: number): number {
  const char = text[at];
  const next = text[at + 1];
  if (char === "\\") return Math.min(at + 2, text.length);
  const url = stickyMatch(URL_AT, text, at);
  if (url) return at + url.length;
  if (char === "/" && next === "/") {
    const end = text.indexOf("\n", at);
    return end < 0 ? text.length : end;
  }
  if (char === "/" && next === "*") {
    const end = text.indexOf("*/", at + 2);
    return end < 0 ? text.length : end + 2;
  }
  if (char === "$") {
    let index = at + 1;
    while (index < text.length && text[index] !== "$") {
      index += text[index] === "\\" ? 2 : 1;
    }
    return Math.min(index + 1, text.length);
  }
  if (char === "`" && next === "`") {
    let run = 0;
    while (text[at + run] === "`") run += 1;
    if (run === 2) return at + 2;
    const fence = "`".repeat(run);
    const end = text.indexOf(fence, at + run);
    return end < 0 ? text.length : end + run;
  }
  if (char === "<") {
    const label = stickyMatch(LABEL_AT, text, at);
    if (label) return at + label.length;
  }
  if (char === "@") {
    const ref = stickyMatch(REF_AT, text, at);
    if (ref) return at + ref.length;
  }
  if (char === "#") {
    if (next === "(" || next === "{" || next === "[") {
      return closeAfter(text, at + 1);
    }
    const name = stickyMatch(IDENT_AT, text, at + 1);
    if (!name) return -1;
    let end = at + 1 + name.length;
    if (CODE_LINE.has(name)) {
      const line = text.indexOf("\n", end);
      return line < 0 ? text.length : line;
    }
    // A call's arguments and a field or method chain are code. A content
    // block after them is markup again and is cleared like the rest.
    for (;;) {
      if (text[end] === "(") {
        end = closeAfter(text, end);
      } else if (text[end] === "." && stickyMatch(IDENT_AT, text, end + 1)) {
        end += 1 + stickyMatch(IDENT_AT, text, end + 1).length;
      } else {
        return end;
      }
    }
  }
  return -1;
}

/**
 * Take out paired `*` and `_` marks and inline raw backticks. A mark opens
 * where no word is before it and text follows, and closes where text is
 * before it and no word follows, as Typst reads them.
 */
function clearMarks(text: string): string {
  let out = "";
  const marks: Mark[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at] ?? "";
    const kept = keptSpanEnd(text, at);
    if (kept > at) {
      out += text.slice(at, kept);
      at = kept;
      continue;
    }
    if (char === "`") {
      const close = text.indexOf("`", at + 1);
      if (close < 0) {
        out += char;
        at += 1;
      } else {
        out += text.slice(at + 1, close);
        at = close + 1;
      }
      continue;
    }
    if (char === "*" || char === "_") {
      let end = at;
      while (text[end] === char) end += 1;
      const run = text.slice(at, end);
      const before = text[at - 1];
      const after = text[end];
      const wordBefore = before !== undefined && WORD_CHAR.test(before);
      const wordAfter = after !== undefined && WORD_CHAR.test(after);
      if (!(wordBefore && wordAfter)) {
        marks.push({
          at: out.length,
          run,
          open: !wordBefore && after !== undefined && !SPACE_CHAR.test(after),
          close: !wordAfter && before !== undefined && !SPACE_CHAR.test(before),
        });
      }
      out += run;
      at = end;
      continue;
    }
    out += char;
    at += 1;
  }
  return dropPairs(out, marks);
}

function dropPairs(text: string, marks: Mark[]): string {
  const open = new Map<string, Mark>();
  const drop: Mark[] = [];
  for (const mark of marks) {
    const char = mark.run[0] ?? "";
    const opened = open.get(char);
    if (opened && mark.close) {
      drop.push(opened, mark);
      open.delete(char);
    } else if (!opened && mark.open) {
      open.set(char, mark);
    }
  }
  drop.sort((left, right) => left.at - right.at);
  let out = "";
  let last = 0;
  for (const mark of drop) {
    out += text.slice(last, mark.at);
    last = mark.at + mark.run.length;
  }
  return out + text.slice(last);
}

function unwrapCalls(text: string): string {
  const names = CLEARED_WRAPS.join("|");
  const head = new RegExp(`#(?:${names})\\b`, "g");
  let out = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = head.exec(text))) {
    let at = match.index + match[0].length;
    if (text[at] === "(") {
      const close = matching(text, at, "(", ")");
      if (close < 0) continue;
      at = close + 1;
    }
    if (text[at] !== "[") continue;
    const close = matching(text, at, "[", "]");
    if (close < 0) continue;
    out += text.slice(last, match.index) + text.slice(at + 1, close);
    last = close + 1;
    head.lastIndex = close + 1;
  }
  return out + text.slice(last);
}

/** The index of the bracket that closes the one at `open`, or -1. */
function matching(
  text: string,
  open: number,
  left: string,
  right: string,
): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === left) depth += 1;
    else if (char === right) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function clearEdit(start: number, end: number, selected: string): RangeEdit {
  if (!selected) return placed(start, end, "", 0, 0);
  const text = clearFormatting(selected);
  return placed(start, end, text, 0, text.length);
}

/**
 * Wrap the selection, or take the same wrap off when the selection already
 * has it, inside or just around it.
 */
function toggleWrap(
  source: string,
  start: number,
  end: number,
  before: string,
  after: string,
  sample = "",
): RangeEdit {
  const selected = source.slice(start, end);
  if (
    selected &&
    source.slice(start - before.length, start) === before &&
    source.slice(end, end + after.length) === after
  ) {
    const from = start - before.length;
    return {
      from,
      to: end + after.length,
      insert: selected,
      anchor: from,
      head: from + selected.length,
    };
  }
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return placed(start, end, inner, 0, inner.length);
  }
  const body = selected || sample;
  return placed(
    start,
    end,
    before + body + after,
    before.length,
    before.length + body.length,
  );
}

/**
 * Put a block on its own paragraph at the caret: after the caret's line
 * when that line has text, else on the blank line itself.
 */
export function blockInsert(
  source: string,
  at: number,
  text: string,
  caretFrom = text.length,
  caretTo = caretFrom,
): RangeEdit {
  const lineFrom = source.lastIndexOf("\n", at - 1) + 1;
  let lineTo = source.indexOf("\n", at);
  if (lineTo < 0) lineTo = source.length;
  const line = source.slice(lineFrom, lineTo);
  let where = at;
  let pre = "";
  if (line.trim()) {
    where = lineTo;
    pre = "\n\n";
  } else if (
    lineFrom > 0 &&
    source[lineFrom - 2] !== "\n" &&
    source.slice(0, lineFrom).trim()
  ) {
    pre = "\n";
  }
  const rest = source.slice(where);
  let post = "\n\n";
  if (!rest.trim() || rest.startsWith("\n\n")) post = "";
  else if (rest.startsWith("\n")) post = "\n";
  return {
    from: where,
    to: where,
    insert: pre + text + post,
    anchor: where + pre.length + caretFrom,
    head: where + pre.length + caretTo,
  };
}

/**
 * Alignment on the caret's whole line or lines (AC-25): centre and right
 * wrap in `#align(…)[…]`, replacing an existing wrap; left takes it off.
 */
function alignLine(
  source: string,
  start: number,
  end: number,
  kind: "left" | "center" | "right",
  sample = "",
): RangeEdit {
  // `lastIndexOf` with -1 still looks at index 0, so the first line needs
  // its own case or a note that opens with a break gets from > to.
  const lineFrom = start === 0 ? 0 : source.lastIndexOf("\n", start - 1) + 1;
  // A selection that ends right after a break only reaches the next line's
  // start, so that line is not part of it (as indent and lists read it).
  const last = end > start && source[end - 1] === "\n" ? end - 1 : end;
  let lineTo = source.indexOf("\n", last);
  if (lineTo < 0) lineTo = source.length;
  let line = source.slice(lineFrom, lineTo);
  // Only one wrap whose `[` closes at the very end of the line counts, so
  // `#align(left)[a] #align(right)[b]` is two wraps, not one around "a] …b".
  const opened = /^#align\((?:left|center|right)\)\[/.exec(line);
  if (
    opened &&
    matching(line, opened[0].length - 1, "[", "]") === line.length - 1
  ) {
    line = line.slice(opened[0].length, -1);
  }
  if (kind === "left") return placed(lineFrom, lineTo, line, 0, line.length);
  const body = line || sample;
  const before = `#align(${kind})[`;
  return placed(
    lineFrom,
    lineTo,
    `${before}${body}]`,
    before.length,
    before.length + body.length,
  );
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const whole = Math.floor(value);
  if (whole < 1) return 1;
  if (whole > MAX_TABLE) return MAX_TABLE;
  return whole;
}

function wrap(
  source: string,
  start: number,
  end: number,
  before: string,
  after: string,
): RangeEdit {
  const selected = source.slice(start, end);
  return placed(
    start,
    end,
    before + selected + after,
    before.length,
    before.length + selected.length,
  );
}

function placed(
  start: number,
  end: number,
  insert: string,
  cursorFrom: number,
  cursorTo: number,
): RangeEdit {
  return {
    from: start,
    to: end,
    insert,
    anchor: start + cursorFrom,
    head: start + cursorTo,
  };
}

function linesOf(source: string): Line[] {
  const lines: Line[] = [];
  let from = 0;
  for (const text of source.split("\n")) {
    lines.push({ from, to: from + text.length, text });
    from += text.length + 1;
  }
  return lines;
}

function affectedLineIndexes(
  source: string,
  from: number,
  to: number,
): number[] {
  const lines = linesOf(source);
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const picked: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;
    const nextFrom = lines[index + 1]?.from ?? Number.POSITIVE_INFINITY;
    if (end === line.from && end > start) continue;
    const onLine = start >= line.from && start < nextFrom;
    const overlaps = start < nextFrom && end > line.from;
    if (start === end ? onLine : overlaps) picked.push(index);
  }
  if (picked.length === 0 && lines.length > 0) picked.push(lines.length - 1);
  return picked;
}

function rewriteLines(
  source: string,
  from: number,
  to: number,
  rewrite: (text: string) => string,
): RangeEdit {
  const lines = linesOf(source);
  const indexes = affectedLineIndexes(source, from, to);
  const first = indexes[0] ?? 0;
  const last = indexes[indexes.length - 1] ?? first;
  const parts: string[] = [];
  const deltas: number[] = [];
  for (let index = first; index <= last; index += 1) {
    const line = lines[index];
    const next = line ? rewrite(line.text) : "";
    parts.push(next);
    deltas.push(next.length - (line?.text.length ?? 0));
  }
  const regionFrom = lines[first]?.from ?? 0;
  const regionTo = lines[last]?.to ?? source.length;
  const mapPos = (pos: number) => {
    if (pos <= regionFrom) return pos;
    let shift = 0;
    for (let index = first; index <= last; index += 1) {
      const line = lines[index];
      const delta = deltas[index - first] ?? 0;
      if (!line) continue;
      if (pos <= line.from) return pos + shift;
      if (pos <= line.to) {
        const rel = Math.max(0, pos - line.from + delta);
        return line.from + shift + rel;
      }
      shift += delta;
    }
    return pos + shift;
  };
  return {
    from: regionFrom,
    to: regionTo,
    insert: parts.join("\n"),
    anchor: mapPos(from),
    head: mapPos(to),
  };
}

function heading(
  source: string,
  from: number,
  to: number,
  level: 0 | 1 | 2 | 3,
): RangeEdit {
  const want = level === 0 ? "" : `${"=".repeat(level)} `;
  return rewriteLines(source, from, to, (text) => {
    const marker = /^(=+) /.exec(text)?.[0] ?? "";
    return want + text.slice(marker.length);
  });
}

function linePrefix(
  source: string,
  from: number,
  to: number,
  prefix: string,
): RangeEdit {
  const lines = linesOf(source);
  const indexes = affectedLineIndexes(source, from, to);
  const remove = indexes.every((index) =>
    (lines[index]?.text ?? "").startsWith(prefix),
  );
  return rewriteLines(source, from, to, (text) => {
    if (remove)
      return text.startsWith(prefix) ? text.slice(prefix.length) : text;
    return prefix + text;
  });
}
