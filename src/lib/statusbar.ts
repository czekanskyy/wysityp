// Pure helpers for the status bar (spec 0011, AC-29). No DOM, no session.

/** Line and column, both 1 based, for a head offset into the editor text. */
export type CaretPlace = { line: number; column: number };

/**
 * The line and column of an offset. The editor text uses `\n` line breaks.
 * The line is 1 plus the number of `\n` before the offset. The column is 1
 * plus the distance from the start of that line, in UTF-16 units. An offset
 * past the text counts as the end of the text, and one below zero as zero.
 */
export function caretFromOffset(text: string, offset: number): CaretPlace {
  const head = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lineStart = 0;
  for (let at = text.indexOf("\n"); at !== -1 && at < head;) {
    line += 1;
    lineStart = at + 1;
    at = text.indexOf("\n", lineStart);
  }
  return { line, column: head - lineStart + 1 };
}

function skipTo(text: string, needle: string, from: number): number {
  const at = text.indexOf(needle, from);
  return at === -1 ? text.length : at + needle.length;
}

/** The end of a `(...)` list that starts at `from`, or `from` when none does. */
function skipArguments(text: string, from: number): number {
  if (text[from] !== "(") return from;
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
  }
  return text.length;
}

/**
 * The note text with what is not prose taken out: comments (`//` and
 * block), raw text in backticks (inline and fenced), math between `$`, and a
 * function name after `#` with its parenthesised argument list. Every cut
 * leaves one space, so two words never run together. A `//` right after a
 * colon is a link, not a comment, and stays.
 */
export function proseOf(text: string): string {
  let out = "";
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    const next = text[at + 1];
    if (char === "\\") {
      out += " ";
      at += 2;
    } else if (char === "/" && next === "*") {
      out += " ";
      at = skipTo(text, "*/", at + 2);
    } else if (char === "/" && next === "/" && text[at - 1] !== ":") {
      out += " ";
      const end = text.indexOf("\n", at);
      at = end === -1 ? text.length : end;
    } else if (text.startsWith("```", at)) {
      out += " ";
      at = skipTo(text, "```", at + 3);
    } else if (char === "`") {
      out += " ";
      const close = text.indexOf("`", at + 1);
      const end = text.indexOf("\n", at + 1);
      at =
        close !== -1 && (end === -1 || close < end)
          ? close + 1
          : end === -1
            ? text.length
            : end;
    } else if (char === "$") {
      out += " ";
      let close = at + 1;
      while (close < text.length && text[close] !== "$") {
        close += text[close] === "\\" ? 2 : 1;
      }
      at = Math.min(close + 1, text.length);
    } else if (char === "#" && next !== undefined && /[A-Za-z_]/.test(next)) {
      const name = /^[A-Za-z_][\w-]*/.exec(text.slice(at + 1));
      const afterName = at + 1 + (name?.[0].length ?? 0);
      out += " ";
      at = skipArguments(text, afterName);
    } else {
      out += char;
      at += 1;
    }
  }
  return out;
}

/** The words in a note, by the counting rule of the status bar. */
export function countWords(text: string, locale: string): number {
  const prose = proseOf(text);
  if (prose.trim() === "") return 0;
  let words = 0;
  const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
  for (const part of segmenter.segment(prose)) {
    if (part.isWordLike) words += 1;
  }
  return words;
}

export type WordForm = "one" | "few" | "many";

/**
 * Which word form a count takes. Polish has `one`, `few`, and `many`.
 * English has `one` and `other`, and `other` takes the `many` text.
 */
export function wordForm(count: number, locale: string): WordForm {
  const rule = new Intl.PluralRules(locale === "en" ? "en" : "pl").select(
    count,
  );
  if (rule === "one" || rule === "few") return rule;
  return "many";
}

export type SaveShown = "saved" | "unsaved" | "saving" | "conflict" | "failed";

/** The save state the bar shows. A conflict or a failed save wins. */
export function saveShown(
  tab:
    | {
        conflict: boolean;
        saveFailed: boolean;
        savePhase: "saved" | "unsaved" | "saving";
      }
    | undefined,
): SaveShown {
  if (!tab) return "saved";
  if (tab.conflict) return "conflict";
  if (tab.saveFailed) return "failed";
  return tab.savePhase;
}
