import type { PaletteSearchHit } from "../bindings";
import { normalizeMetaKey } from "./metadata";
import { highlightSnippet, parentDirTrail, type SearchSegment } from "./search";
import { classifySpans } from "./spans";
import { fileName } from "./tabs";

export type PaletteMode = "" | ">" | "?" | "@" | "#" | ":";
export type SpecificPaletteMode = Exclude<PaletteMode, "">;

export const PALETTE_MODES: readonly SpecificPaletteMode[] = [
  ">",
  "?",
  "@",
  "#",
  ":",
];

export type PaletteHeading = {
  level: number;
  text: string;
  line: number;
  offset: number;
};

export type PaletteSearchGroup = {
  path: string;
  name: string;
  dir: string;
  hits: {
    path: string;
    line: number;
    col: number;
    snippet: string;
    segments: readonly SearchSegment[];
  }[];
};

const MAX_SNIPPET_CHARS = 160;

/** Detect a leading prefix character in universal mode (`""`) to switch mode in place. */
export function detectPrefixSwitch(
  mode: PaletteMode,
  rawValue: string,
): { mode: SpecificPaletteMode; query: string } | null {
  if (mode !== "" || rawValue.length === 0) return null;
  const first = rawValue[0];
  if (
    first === ">" ||
    first === "?" ||
    first === "@" ||
    first === "#" ||
    first === ":"
  ) {
    return { mode: first, query: rawValue.slice(1) };
  }
  return null;
}

/** Count lines in a buffer (LF or CRLF), always at least 1. */
export function countLines(source: string): number {
  let count = 1;
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

/**
 * Parse `line`, `line:col`, or `line,col` into clamped 1-based `{ line, col }`.
 * Returns `null` when the query is empty or does not match a valid line syntax.
 */
export function parseLineCol(
  query: string,
  totalLines: number,
): { line: number; col: number } | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const match = /^(\d+)(?:\s*[:,]\s*(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const maxLine = Math.max(1, Math.floor(totalLines));
  const rawLine = Number.parseInt(match[1] ?? "1", 10);
  const rawCol = match[2] ? Number.parseInt(match[2], 10) : 1;
  if (!Number.isFinite(rawLine) || !Number.isFinite(rawCol)) return null;
  return {
    line: Math.min(maxLine, Math.max(1, rawLine)),
    col: Math.max(1, rawCol),
  };
}

/**
 * Convert 1-based `{ line, col }` (UTF-16 column) to a UTF-16 offset in `source`.
 * Clamps cleanly within the line's visible content so CRLF buffers never land between `\r` and `\n`.
 */
export function offsetFromLineCol(
  source: string,
  line: number,
  col: number,
): number {
  const targetLine = Math.max(1, Math.floor(line));
  let currentLine = 1;
  let lineStart = 0;
  while (currentLine < targetLine) {
    const nl = source.indexOf("\n", lineStart);
    if (nl < 0) break;
    lineStart = nl + 1;
    currentLine += 1;
  }
  const nl = source.indexOf("\n", lineStart);
  let lineEnd = nl < 0 ? source.length : nl;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 13) {
    lineEnd -= 1;
  }
  const maxColOffset = lineEnd - lineStart;
  const colOffset = Math.min(maxColOffset, Math.max(0, Math.floor(col) - 1));
  return lineStart + colOffset;
}

/**
 * Extract Typst headings (levels 1..5) from an active note buffer via `classifySpans`.
 * Ignores headings inside code blocks, math, and comments.
 */
export function extractHeadings(source: string): PaletteHeading[] {
  if (!source) return [];
  const { spans } = classifySpans(source, 0, source.length);
  const headings: PaletteHeading[] = [];
  let line = 1;
  let cursor = 0;

  for (const span of spans) {
    if (span.kind !== "heading") continue;
    const level = span.level ?? 1;
    if (level < 1 || level > 5) continue;
    while (cursor < span.from) {
      if (source.charCodeAt(cursor) === 10) line += 1;
      cursor += 1;
    }
    const raw = source
      .slice(span.from + span.marker.length, span.to)
      .replace(/\r?\n[\s\S]*$/, "")
      .trim();
    if (!raw) continue;
    headings.push({
      level,
      text: raw,
      line,
      offset: span.from,
    });
  }
  return headings;
}

function truncateSnippet(line: string): string {
  const trimmed = line.trim();
  const chars = [...trimmed];
  if (chars.length <= MAX_SNIPPET_CHARS) return trimmed;
  return `${chars.slice(0, MAX_SNIPPET_CHARS - 1).join("")}…`;
}

/**
 * Scan one in-memory buffer for case-insensitive line matches, returning 1-based
 * `line` and 1-based UTF-16 `col` matching Rust `search_notes_palette`.
 */
export function searchBufferHits(
  path: string,
  source: string,
  query: string,
  maxPerNote: number,
): PaletteSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle || maxPerNote <= 0) return [];
  const hits: PaletteSearchHit[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    if (hits.length >= maxPerNote) break;
    const rawLine = lines[i] ?? "";
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    // Map lowercase index back to UTF-16 index safely even if toLowerCase changes length.
    let lower = "";
    const starts: number[] = [];
    for (let pos = 0; pos < line.length;) {
      const cp = line.codePointAt(pos)!;
      const step = cp > 0xffff ? 2 : 1;
      const chunk = line.slice(pos, pos + step).toLowerCase();
      lower += chunk;
      for (let k = 0; k < chunk.length; k += 1) starts.push(pos);
      pos += step;
    }
    const found = lower.indexOf(needle);
    if (found < 0) continue;
    const utf16Idx = starts[found] ?? 0;
    hits.push({
      path,
      line: i + 1,
      col: utf16Idx + 1,
      snippet: truncateSnippet(line),
    });
  }
  return hits;
}

export type BufferSearchSource = {
  path: string;
  source: string;
  dirty: boolean;
  inWorkspace: boolean;
};

/**
 * Merge Rust disk hits with in-memory hits from open dirty workspace tabs
 * (replacing stale disk hits for those paths) and open draft/loose tabs.
 */
export function mergePaletteSearchHits(
  diskHits: readonly PaletteSearchHit[],
  openTabs: readonly BufferSearchSource[],
  query: string,
  maxPerNote: number,
  maxTotal: number,
): PaletteSearchHit[] {
  const dirtyWorkspaceKeys = new Set<string>();
  const extraTabs: BufferSearchSource[] = [];
  const seenBufferKeys = new Set<string>();

  for (const tab of openTabs) {
    if (!tab.path) continue;
    const key = normalizeMetaKey(tab.path);
    if (seenBufferKeys.has(key)) continue;
    if (tab.inWorkspace && tab.dirty) {
      dirtyWorkspaceKeys.add(key);
      seenBufferKeys.add(key);
      extraTabs.push(tab);
    } else if (!tab.inWorkspace) {
      seenBufferKeys.add(key);
      extraTabs.push(tab);
    }
  }

  const merged: PaletteSearchHit[] = [];
  // Dirty open workspace tabs first, then non-dirty disk hits, then open drafts/loose notes.
  for (const tab of extraTabs) {
    if (!tab.inWorkspace) continue;
    if (merged.length >= maxTotal) break;
    const remaining = maxTotal - merged.length;
    merged.push(
      ...searchBufferHits(
        tab.path,
        tab.source,
        query,
        Math.min(maxPerNote, remaining),
      ),
    );
  }

  for (const hit of diskHits) {
    if (merged.length >= maxTotal) break;
    if (dirtyWorkspaceKeys.has(normalizeMetaKey(hit.path))) continue;
    merged.push(hit);
  }

  for (const tab of extraTabs) {
    if (tab.inWorkspace) continue;
    if (merged.length >= maxTotal) break;
    const remaining = maxTotal - merged.length;
    merged.push(
      ...searchBufferHits(
        tab.path,
        tab.source,
        query,
        Math.min(maxPerNote, remaining),
      ),
    );
  }

  return merged;
}

/** Group flat `PaletteSearchHit` entries by path with safe highlighted segments. */
export function groupPaletteSearchHits(
  hits: readonly PaletteSearchHit[],
  query: string,
): PaletteSearchGroup[] {
  const byPath = new Map<string, PaletteSearchHit[]>();
  for (const hit of hits) {
    let bucket = byPath.get(hit.path);
    if (!bucket) {
      bucket = [];
      byPath.set(hit.path, bucket);
    }
    bucket.push(hit);
  }
  const groups: PaletteSearchGroup[] = [];
  for (const [path, list] of byPath) {
    groups.push({
      path,
      name: fileName(path),
      dir: parentDirTrail(path),
      hits: list.map((hit) => ({
        path: hit.path,
        line: hit.line,
        col: hit.col,
        snippet: hit.snippet,
        segments: highlightSnippet(hit.snippet, query),
      })),
    });
  }
  return groups;
}
