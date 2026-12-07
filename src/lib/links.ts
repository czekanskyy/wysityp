import { bareLinks, linkContentRange, type Span } from "./spans";

export type LinkContext = {
  mode: "insert" | "edit";
  replaceFrom: number;
  replaceTo: number;
  initialUrl: string;
  initialText: string;
};

const MAX_LINK_BYTES = 2000;
const LINK_SCHEME_PREFIX = /^(?:https:\/\/|http:\/\/|mailto:)/i;
// Mirrors Rust `char::is_control() || char::is_whitespace()`.
// eslint-disable-next-line no-control-regex
const DISALLOWED_URL_CHAR = /[\s\u0000-\u001f\u007f-\u009f]/u;

/**
 * Validates a link URL with strict parity to Rust `media::allowed_link`:
 * requires `https://`, `http://`, or `mailto:` (case insensitive) with a
 * non-empty target after the scheme, UTF-8 byte length <= 2000, and no
 * whitespace or control characters.
 */
export function isValidLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (new TextEncoder().encode(trimmed).byteLength > MAX_LINK_BYTES) {
    return false;
  }
  if (DISALLOWED_URL_CHAR.test(trimmed)) return false;
  const match = LINK_SCHEME_PREFIX.exec(trimmed);
  if (!match) return false;
  return trimmed.length > match[0].length;
}

/** Escapes backslashes and double quotes for a Typst string literal. */
export function escapeTypstString(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

/**
 * Escapes `[` and `]` inside a Typst `[...]` content block (when preceded by
 * an even number of backslashes) and escapes a trailing odd `\` so it can
 * never escape the closing `]`.
 */
export function escapeContentBrackets(value: string): string {
  let out = "";
  let backslashes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i] ?? "";
    if (ch === "\\") {
      backslashes += 1;
      out += ch;
      continue;
    }
    if ((ch === "[" || ch === "]") && backslashes % 2 === 0) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
    backslashes = 0;
  }
  if (backslashes % 2 === 1) {
    out += "\\";
  }
  return out;
}

/** Unescapes `\[` and `\]` inside Typst content while preserving `\\` pairs. */
export function unescapeContentBrackets(value: string): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const ch = value[i] ?? "";
    if (ch === "\\" && i + 1 < value.length) {
      const next = value[i + 1] ?? "";
      if (next === "[" || next === "]") {
        out += next;
        i += 2;
        continue;
      }
      if (next === "\\") {
        out += "\\\\";
        i += 2;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Formats `#link("url")[text]` when trimmed text is non-empty, or
 * `#link("url")` when trimmed text is empty.
 */
export function formatLinkMarkup(url: string, text: string): string {
  const escapedUrl = escapeTypstString(url.trim());
  const trimmedText = text.trim();
  if (!trimmedText) return `#link("${escapedUrl}")`;
  return `#link("${escapedUrl}")[${escapeContentBrackets(trimmedText)}]`;
}

/**
 * Determines whether the link dialog opens in edit mode (caret or selection
 * inside an existing `#link("url")[text]`, `#link("url")`, or bare URL) or
 * insert mode (URL or text prefill from selection, or blank).
 */
export function detectLinkContext(
  source: string,
  from: number,
  to: number,
  spans: readonly Span[],
): LinkContext {
  const selFrom = Math.max(0, Math.min(from, to, source.length));
  const selTo = Math.max(0, Math.min(Math.max(from, to), source.length));

  const linkSpans = spans.filter((span) => span.kind === "link" && span.closed);
  const enclosingLink =
    linkSpans.find((span) =>
      selFrom === selTo
        ? selFrom > span.from && selFrom < span.to
        : selFrom >= span.from && selTo <= span.to,
    ) ?? linkSpans.find((span) => selFrom >= span.from && selTo <= span.to);

  if (enclosingLink) {
    const content = linkContentRange(source, enclosingLink);
    const initialText = content
      ? unescapeContentBrackets(source.slice(content.from, content.to))
      : "";
    return {
      mode: "edit",
      replaceFrom: enclosingLink.from,
      replaceTo: enclosingLink.to,
      initialUrl: enclosingLink.marker,
      initialText,
    };
  }

  const bare = bareLinks(source, spans as Span[]);
  const enclosingBare =
    bare.find((link) =>
      selFrom === selTo
        ? selFrom > link.from && selFrom < link.to
        : selFrom >= link.from && selTo <= link.to,
    ) ?? bare.find((link) => selFrom >= link.from && selTo <= link.to);

  if (enclosingBare) {
    return {
      mode: "edit",
      replaceFrom: enclosingBare.from,
      replaceTo: enclosingBare.to,
      initialUrl: enclosingBare.url,
      initialText: "",
    };
  }

  if (selFrom < selTo) {
    const selected = source.slice(selFrom, selTo);
    const trimmed = selected.trim();
    if (LINK_SCHEME_PREFIX.test(trimmed)) {
      return {
        mode: "insert",
        replaceFrom: selFrom,
        replaceTo: selTo,
        initialUrl: trimmed,
        initialText: "",
      };
    }
    return {
      mode: "insert",
      replaceFrom: selFrom,
      replaceTo: selTo,
      initialUrl: "",
      initialText: selected,
    };
  }

  return {
    mode: "insert",
    replaceFrom: selFrom,
    replaceTo: selTo,
    initialUrl: "",
    initialText: "",
  };
}
