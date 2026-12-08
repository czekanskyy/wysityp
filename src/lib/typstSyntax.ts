/**
 * Fast, stateful Typst source-mode syntax tokenizer for CodeMirror 6.
 * Produces sorted, non-overlapping token spans for Source and Split views
 * without interfering with Rendered page decorations.
 */

export type SyntaxClass =
  | "cm-syn-com"
  | "cm-syn-kw"
  | "cm-syn-bool"
  | "cm-syn-fn"
  | "cm-syn-param"
  | "cm-syn-var"
  | "cm-syn-str"
  | "cm-syn-num"
  | "cm-syn-op"
  | "cm-syn-punct"
  | "cm-syn-lbl"
  | "cm-syn-link"
  | "cm-syn-raw"
  | "cm-syn-esc"
  | "cm-syn-mk"
  | "cm-syn-heading"
  | "cm-syn-heading-mk"
  | "cm-syn-strong"
  | "cm-syn-emph"
  | "cm-syn-math"
  | "cm-syn-math-delim";

export type SyntaxToken = {
  from: number;
  to: number;
  cls: SyntaxClass;
};

const KEYWORDS = new Set([
  "let",
  "set",
  "show",
  "import",
  "include",
  "if",
  "else",
  "for",
  "while",
  "return",
  "in",
  "not",
  "and",
  "or",
  "as",
  "context",
  "break",
  "continue",
]);

const BOOLEANS = new Set(["true", "false", "none", "auto"]);

const STATEMENT_KEYWORDS = new Set([
  "let",
  "set",
  "show",
  "import",
  "include",
  "if",
  "else",
  "for",
  "while",
  "return",
  "context",
]);

const NUM_RE =
  /^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|cm|mm|em|fr|%|deg|rad|in)?(?![a-zA-Z_])/;
const IDENT_RE = /^[a-zA-Z_][\w-]*(?:\.[a-zA-Z_][\w-]*)*/;
const MATH_IDENT_RE = /^[a-zA-Z][\w-]*(?:\.[a-zA-Z][\w-]*)*/;
const REF_RE = /^@[a-zA-Z0-9_][a-zA-Z0-9_:.-]*/;
const LABEL_RE = /^<[a-zA-Z0-9_][a-zA-Z0-9_:.-]*>/;
const URL_RE = /^https?:\/\/[^\s<>()[\]"'`]+/;

type Frame =
  | { kind: "markup" }
  | { kind: "content" }
  | { kind: "code"; close: ")" | "}" }
  | { kind: "stmt" };

function isIdentChar(ch: string | undefined): boolean {
  return ch !== undefined && /[a-zA-Z0-9_-]/.test(ch);
}

/** Tokenize Typst source into sorted, non-overlapping syntax spans. */
export function tokenizeTypst(source: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  const len = source.length;
  if (len === 0) return tokens;

  const push = (from: number, to: number, cls: SyntaxClass) => {
    if (to > from) tokens.push({ from, to, cls });
  };

  const stack: Frame[] = [{ kind: "markup" }];
  const top = (): Frame => stack[stack.length - 1]!;

  let i = 0;
  let lineStart = true;
  let inHeading = false;
  let inMath = false;

  const scanBlockComment = (start: number): number => {
    let depth = 1;
    let j = start + 2;
    while (j < len && depth > 0) {
      if (source[j] === "/" && source[j + 1] === "*") {
        depth += 1;
        j += 2;
      } else if (source[j] === "*" && source[j + 1] === "/") {
        depth -= 1;
        j += 2;
      } else {
        j += 1;
      }
    }
    push(start, j, "cm-syn-com");
    return j;
  };

  const scanLineComment = (start: number): number => {
    let j = start + 2;
    while (j < len && source[j] !== "\n") j += 1;
    push(start, j, "cm-syn-com");
    return j;
  };

  const scanString = (start: number): number => {
    let j = start + 1;
    while (j < len) {
      if (source[j] === "\\") {
        j += 2;
        continue;
      }
      if (source[j] === '"') {
        j += 1;
        break;
      }
      j += 1;
    }
    push(start, j, "cm-syn-str");
    return j;
  };

  const scanRaw = (start: number): number => {
    let ticks = 0;
    while (start + ticks < len && source[start + ticks] === "`") ticks += 1;

    if (ticks >= 3) {
      // Multi-line or inline fenced raw block
      const delimEnd = start + ticks;
      push(start, delimEnd, "cm-syn-mk");
      let j = delimEnd;
      // Optional language tag right after opening fence
      let langEnd = j;
      while (langEnd < len && /[a-zA-Z0-9_+-]/.test(source[langEnd]!)) {
        langEnd += 1;
      }
      if (langEnd > j) {
        push(j, langEnd, "cm-syn-lbl");
        j = langEnd;
      }
      const bodyStart = j;
      let closeStart = -1;
      while (j < len) {
        if (source[j] === "`") {
          let run = 0;
          while (j + run < len && source[j + run] === "`") run += 1;
          if (run >= ticks) {
            closeStart = j;
            j += run;
            break;
          }
          j += run;
          continue;
        }
        j += 1;
      }
      if (closeStart >= 0) {
        push(bodyStart, closeStart, "cm-syn-raw");
        push(closeStart, j, "cm-syn-mk");
        return j;
      }
      push(bodyStart, len, "cm-syn-raw");
      return len;
    }

    // Inline single/double backtick raw
    let j = start + ticks;
    while (j < len) {
      if (source[j] === "`") {
        let run = 0;
        while (j + run < len && source[j + run] === "`") run += 1;
        if (run === ticks) {
          j += run;
          break;
        }
        j += run;
        continue;
      }
      j += 1;
    }
    push(start, j, "cm-syn-raw");
    return j;
  };

  while (i < len) {
    const ch = source[i]!;

    if (ch === "\n") {
      if (top().kind === "stmt") stack.pop();
      inHeading = false;
      lineStart = true;
      i += 1;
      continue;
    }

    // Inside math mode ($ ... $)
    if (inMath) {
      if (ch === "$") {
        push(i, i + 1, "cm-syn-math-delim");
        inMath = false;
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "\\") {
        const end = Math.min(i + 2, len);
        push(i, end, "cm-syn-esc");
        i = end;
        lineStart = false;
        continue;
      }
      if (ch === "/" && source[i + 1] === "/") {
        i = scanLineComment(i);
        lineStart = false;
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        i = scanBlockComment(i);
        lineStart = false;
        continue;
      }
      if (ch === '"') {
        i = scanString(i);
        lineStart = false;
        continue;
      }
      if (ch === " " || ch === "\t" || ch === "\r") {
        i += 1;
        continue;
      }
      const numMatch = !isIdentChar(source[i - 1])
        ? NUM_RE.exec(source.slice(i))
        : null;
      if (numMatch) {
        push(i, i + numMatch[0].length, "cm-syn-num");
        i += numMatch[0].length;
        lineStart = false;
        continue;
      }
      const idMatch = MATH_IDENT_RE.exec(source.slice(i));
      if (idMatch) {
        const word = idMatch[0];
        const nextCh = source[i + word.length];
        const cls: SyntaxClass =
          nextCh === "("
            ? "cm-syn-fn"
            : word.includes(".")
              ? "cm-syn-lbl"
              : "cm-syn-math";
        push(i, i + word.length, cls);
        i += word.length;
        lineStart = false;
        continue;
      }
      if ("+-*/=^_&|<>~!".includes(ch)) {
        push(i, i + 1, "cm-syn-op");
        i += 1;
        lineStart = false;
        continue;
      }
      if ("()[]{},;:".includes(ch)) {
        push(i, i + 1, "cm-syn-punct");
        i += 1;
        lineStart = false;
        continue;
      }
      push(i, i + 1, "cm-syn-math");
      i += 1;
      lineStart = false;
      continue;
    }

    // Comments work in both markup and code (avoid matching `https://`)
    if (ch === "/" && source[i + 1] === "/" && source[i - 1] !== ":") {
      i = scanLineComment(i);
      lineStart = false;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i = scanBlockComment(i);
      lineStart = false;
      continue;
    }

    const frame = top();

    // Code mode: inside (...), {...}, or after #let/#set/#show/#import/...
    if (frame.kind === "code" || frame.kind === "stmt") {
      if (ch === " " || ch === "\t" || ch === "\r") {
        i += 1;
        continue;
      }
      if (ch === '"') {
        i = scanString(i);
        lineStart = false;
        continue;
      }
      if (ch === "`") {
        i = scanRaw(i);
        lineStart = false;
        continue;
      }
      if (ch === "$") {
        push(i, i + 1, "cm-syn-math-delim");
        inMath = true;
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === ";" && frame.kind === "stmt") {
        push(i, i + 1, "cm-syn-punct");
        stack.pop();
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "(") {
        push(i, i + 1, "cm-syn-punct");
        stack.push({ kind: "code", close: ")" });
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "{") {
        push(i, i + 1, "cm-syn-punct");
        stack.push({ kind: "code", close: "}" });
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "[") {
        push(i, i + 1, "cm-syn-punct");
        stack.push({ kind: "content" });
        i += 1;
        lineStart = false;
        continue;
      }
      if (
        (ch === ")" || ch === "}") &&
        frame.kind === "code" &&
        frame.close === ch
      ) {
        push(i, i + 1, "cm-syn-punct");
        stack.pop();
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "]" && stack.length > 1) {
        // Unmatched closing bracket in a statement; unwind to matching content frame if any
        if (frame.kind === "stmt") {
          stack.pop();
          continue;
        }
      }
      if (ch === "#") {
        // Nested # inside code (rare)
        push(i, i + 1, "cm-syn-punct");
        i += 1;
        lineStart = false;
        continue;
      }
      if (ch === "@") {
        const refMatch = REF_RE.exec(source.slice(i));
        if (refMatch) {
          push(i, i + refMatch[0].length, "cm-syn-lbl");
          i += refMatch[0].length;
          lineStart = false;
          continue;
        }
      }
      if (ch === "<") {
        const lblMatch = LABEL_RE.exec(source.slice(i));
        if (lblMatch) {
          push(i, i + lblMatch[0].length, "cm-syn-lbl");
          i += lblMatch[0].length;
          lineStart = false;
          continue;
        }
      }
      const numMatch = !isIdentChar(source[i - 1])
        ? NUM_RE.exec(source.slice(i))
        : null;
      if (numMatch) {
        push(i, i + numMatch[0].length, "cm-syn-num");
        i += numMatch[0].length;
        lineStart = false;
        continue;
      }
      const idMatch = IDENT_RE.exec(source.slice(i));
      if (idMatch) {
        const word = idMatch[0];
        const after = source.slice(i + word.length);
        let cls: SyntaxClass;
        if (KEYWORDS.has(word)) {
          cls = "cm-syn-kw";
        } else if (BOOLEANS.has(word)) {
          cls = "cm-syn-bool";
        } else if (/^\s*:(?!:)/.test(after)) {
          cls = "cm-syn-param";
        } else if (after[0] === "(" || after[0] === "[") {
          cls = "cm-syn-fn";
        } else {
          cls = "cm-syn-var";
        }
        push(i, i + word.length, cls);
        i += word.length;
        lineStart = false;
        continue;
      }
      if ("=+-*/<>!&|:".includes(ch)) {
        push(i, i + 1, "cm-syn-op");
        i += 1;
        lineStart = false;
        continue;
      }
      if (",.;".includes(ch)) {
        push(i, i + 1, "cm-syn-punct");
        i += 1;
        lineStart = false;
        continue;
      }
      i += 1;
      lineStart = false;
      continue;
    }

    // Markup or content [...] mode
    if (lineStart) {
      let ws = i;
      while (ws < len && (source[ws] === " " || source[ws] === "\t")) ws += 1;
      if (ws > i) {
        i = ws;
        continue;
      }
      lineStart = false;

      // Heading: =+ followed by space or EOL
      if (ch === "=") {
        let eq = i;
        while (eq < len && source[eq] === "=") eq += 1;
        if (
          eq === len ||
          source[eq] === " " ||
          source[eq] === "\t" ||
          source[eq] === "\n"
        ) {
          push(i, eq, "cm-syn-heading-mk");
          inHeading = true;
          i = eq;
          continue;
        }
      }

      // List markers: -, +, /, or 1. followed by space
      const listMatch = /^([-+/]|\d+\.)(?=[ \t])/.exec(source.slice(i));
      if (listMatch) {
        push(i, i + listMatch[0].length, "cm-syn-mk");
        i += listMatch[0].length;
        continue;
      }
    }

    if (ch === "\\") {
      const end = Math.min(i + 2, len);
      push(i, end, "cm-syn-esc");
      i = end;
      continue;
    }

    if (ch === "`") {
      i = scanRaw(i);
      continue;
    }

    if (ch === "$") {
      push(i, i + 1, "cm-syn-math-delim");
      inMath = true;
      i += 1;
      continue;
    }

    if (ch === "]") {
      if (frame.kind === "content") {
        push(i, i + 1, "cm-syn-punct");
        stack.pop();
        i += 1;
        continue;
      }
    }

    if (ch === "[" && frame.kind === "content") {
      push(i, i + 1, "cm-syn-punct");
      stack.push({ kind: "content" });
      i += 1;
      continue;
    }

    // Hash code entry: #keyword, #func(...), #{...}, #[...], #(expr)
    if (ch === "#") {
      const next = source[i + 1];
      if (next === "{") {
        push(i, i + 2, "cm-syn-punct");
        stack.push({ kind: "code", close: "}" });
        i += 2;
        continue;
      }
      if (next === "(") {
        push(i, i + 2, "cm-syn-punct");
        stack.push({ kind: "code", close: ")" });
        i += 2;
        continue;
      }
      if (next === "[") {
        push(i, i + 2, "cm-syn-punct");
        stack.push({ kind: "content" });
        i += 2;
        continue;
      }
      const idMatch = IDENT_RE.exec(source.slice(i + 1));
      if (idMatch) {
        const word = idMatch[0];
        const end = i + 1 + word.length;
        const isKw = KEYWORDS.has(word);
        const isBool = BOOLEANS.has(word);
        const cls: SyntaxClass = isKw
          ? "cm-syn-kw"
          : isBool
            ? "cm-syn-bool"
            : "cm-syn-fn";
        push(i, end, cls);
        i = end;
        if (STATEMENT_KEYWORDS.has(word)) {
          stack.push({ kind: "stmt" });
        } else if (source[i] === "(") {
          push(i, i + 1, "cm-syn-punct");
          stack.push({ kind: "code", close: ")" });
          i += 1;
        } else if (source[i] === "[") {
          push(i, i + 1, "cm-syn-punct");
          stack.push({ kind: "content" });
          i += 1;
        }
        continue;
      }
    }

    if (ch === "@") {
      const refMatch = REF_RE.exec(source.slice(i));
      if (refMatch) {
        push(i, i + refMatch[0].length, "cm-syn-lbl");
        i += refMatch[0].length;
        continue;
      }
    }

    if (ch === "<") {
      const lblMatch = LABEL_RE.exec(source.slice(i));
      if (lblMatch) {
        push(i, i + lblMatch[0].length, "cm-syn-lbl");
        i += lblMatch[0].length;
        continue;
      }
    }

    if (
      ch === "h" &&
      (source.startsWith("https://", i) || source.startsWith("http://", i))
    ) {
      const urlMatch = URL_RE.exec(source.slice(i));
      if (urlMatch) {
        push(i, i + urlMatch[0].length, "cm-syn-link");
        i += urlMatch[0].length;
        continue;
      }
    }

    // Inline bold *...* or italic _..._ (same line, non-empty, not inside identifiers for _)
    if (
      (ch === "*" || (ch === "_" && !isIdentChar(source[i - 1]))) &&
      source[i + 1] !== undefined &&
      source[i + 1] !== " " &&
      source[i + 1] !== "\t" &&
      source[i + 1] !== "\n" &&
      source[i + 1] !== ch
    ) {
      let close = -1;
      for (let j = i + 1; j < len && source[j] !== "\n"; j += 1) {
        if (source[j] === "\\") {
          j += 1;
          continue;
        }
        if (
          source[j] === ch &&
          source[j - 1] !== " " &&
          source[j - 1] !== "\t" &&
          (ch === "*" || !isIdentChar(source[j + 1]))
        ) {
          close = j;
          break;
        }
      }
      if (close > i + 1) {
        push(i, i + 1, "cm-syn-mk");
        push(
          i + 1,
          close,
          inHeading
            ? "cm-syn-heading"
            : ch === "*"
              ? "cm-syn-strong"
              : "cm-syn-emph",
        );
        push(close, close + 1, "cm-syn-mk");
        i = close + 1;
        continue;
      }
    }

    // Plain run (if inside heading, style run as heading)
    let j = i + 1;
    while (j < len) {
      const c = source[j]!;
      if (
        c === "\n" ||
        c === "\\" ||
        c === "`" ||
        c === "$" ||
        c === "#" ||
        c === "@" ||
        c === "<" ||
        c === "*" ||
        c === "_" ||
        c === "]" ||
        c === "[" ||
        c === "/" ||
        c === "h"
      ) {
        break;
      }
      j += 1;
    }
    if (inHeading) {
      push(i, j, "cm-syn-heading");
    }
    i = j;
  }

  return tokens;
}
