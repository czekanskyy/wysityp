import type { SearchHit } from "../bindings";
import { fileName } from "./tabs";

/** Mirrors `SEARCH_RESULT_CAP` in `src-tauri/src/files.rs`. */
export const SEARCH_CAP = 100;

export type SearchSegment = {
  text: string;
  hit: boolean;
};

export type SearchHitItem = {
  index: number;
  id: string;
  path: string;
  line: number;
  snippet: string;
  segments: readonly SearchSegment[];
};

export type SearchFileGroup = {
  path: string;
  name: string;
  dir: string;
  hits: readonly SearchHitItem[];
};

export type SearchSummaryKind =
  | "cap_one"
  | "cap_many"
  | "one_one"
  | "few_one"
  | "many_one"
  | "few_many"
  | "many_many";

type LowerIndex = {
  lower: string;
  starts: number[];
  ends: number[];
};

/**
 * Lowercase `text` while keeping a UTF-16 index map back to `text`, so
 * case-insensitive slices stay valid even when a code point changes length on
 * `.toLowerCase()` (e.g. `İ` -> `i\u0307`).
 */
function buildLowerIndex(text: string): LowerIndex {
  let lower = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const chunk = text.slice(i, i + step).toLowerCase();
    lower += chunk;
    for (let k = 0; k < chunk.length; k += 1) {
      starts.push(i);
      ends.push(i + step);
    }
    i += step;
  }
  return { lower, starts, ends };
}

/**
 * Split `snippet` into plain and matched runs for non-overlapping
 * case-insensitive occurrences of `query.trim()`.
 */
export function highlightSnippet(
  snippet: string,
  query: string,
): SearchSegment[] {
  const needle = query.trim().toLowerCase();
  if (!needle || !snippet) {
    return snippet ? [{ text: snippet, hit: false }] : [];
  }
  const { lower, starts, ends } = buildLowerIndex(snippet);
  const segments: SearchSegment[] = [];
  let cursorOrig = 0;
  let searchFrom = 0;
  while (searchFrom <= lower.length - needle.length) {
    const found = lower.indexOf(needle, searchFrom);
    if (found < 0) break;
    const origStart = starts[found];
    const origEnd = ends[found + needle.length - 1];
    if (origStart === undefined || origEnd === undefined) break;
    if (origStart < cursorOrig) {
      searchFrom = found + 1;
      continue;
    }
    if (origStart > cursorOrig) {
      segments.push({ text: snippet.slice(cursorOrig, origStart), hit: false });
    }
    segments.push({ text: snippet.slice(origStart, origEnd), hit: true });
    cursorOrig = origEnd;
    searchFrom = found + needle.length;
  }
  if (cursorOrig < snippet.length) {
    segments.push({ text: snippet.slice(cursorOrig), hit: false });
  }
  return segments;
}

/** Parent folders of a workspace-relative path, formatted as `"A / B"` or `""`. */
export function parentDirTrail(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const at = normalized.lastIndexOf("/");
  if (at <= 0) return "";
  return normalized
    .slice(0, at)
    .split("/")
    .filter((part) => part.length > 0)
    .join(" / ");
}

/**
 * Group flat `SearchHit` entries by file path in first-appearance order,
 * assigning contiguous display indices `0..N-1` and highlighted segments.
 */
export function groupSearchHits(
  hits: readonly SearchHit[],
  query: string,
): SearchFileGroup[] {
  const byPath = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    let bucket = byPath.get(hit.path);
    if (!bucket) {
      bucket = [];
      byPath.set(hit.path, bucket);
    }
    bucket.push(hit);
  }
  const groups: SearchFileGroup[] = [];
  let index = 0;
  for (const [path, list] of byPath) {
    const items: SearchHitItem[] = list.map((hit, local) => ({
      index: index++,
      id: `${hit.path}:${hit.line}:${local}`,
      path: hit.path,
      line: hit.line,
      snippet: hit.snippet,
      segments: highlightSnippet(hit.snippet, query),
    }));
    groups.push({
      path,
      name: fileName(path),
      dir: parentDirTrail(path),
      hits: items,
    });
  }
  return groups;
}

/**
 * Find the character offset span `[anchor, head]` of the first case-insensitive
 * match of `query.trim()` on 1-based `line` in normalized `\n` editor text.
 * Clamps `line` to `1..lineCount` and falls back to `{ anchor: lineStart, head: lineStart }`
 * if the line was edited since the search ran.
 */
export function findLineMatchOffset(
  text: string,
  line: number,
  query: string,
): { anchor: number; head: number } {
  const targetLine = Math.max(1, Math.floor(line));
  let currentLine = 1;
  let lineStart = 0;
  while (currentLine < targetLine) {
    const nl = text.indexOf("\n", lineStart);
    if (nl < 0) break;
    lineStart = nl + 1;
    currentLine += 1;
  }
  const nl = text.indexOf("\n", lineStart);
  const lineEnd = nl < 0 ? text.length : nl;
  const lineText = text.slice(lineStart, lineEnd);
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return { anchor: lineStart, head: lineStart };
  }
  const { lower, starts, ends } = buildLowerIndex(lineText);
  const found = lower.indexOf(needle);
  if (found < 0) {
    return { anchor: lineStart, head: lineStart };
  }
  const origStart = starts[found];
  const origEnd = ends[found + needle.length - 1];
  if (origStart === undefined || origEnd === undefined) {
    return { anchor: lineStart, head: lineStart };
  }
  return { anchor: lineStart + origStart, head: lineStart + origEnd };
}

/** Wrap forward (`+1`) or backward (`-1`) across `total` hits. Returns `-1` when empty. */
export function nextHitIndex(
  current: number,
  total: number,
  delta: 1 | -1,
): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) {
    return delta > 0 ? 0 : total - 1;
  }
  return (current + delta + total) % total;
}

/** Polish 3-way plural bucket (also drives English 2-way via matching keys). */
export function searchSummaryKind(
  total: number,
  files: number,
): SearchSummaryKind {
  const manyFiles = files !== 1;
  if (total >= SEARCH_CAP) {
    return manyFiles ? "cap_many" : "cap_one";
  }
  if (total === 1) {
    return "one_one";
  }
  const mod10 = total % 10;
  const mod100 = total % 100;
  const isFew = mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14);
  if (isFew) {
    return manyFiles ? "few_many" : "few_one";
  }
  return manyFiles ? "many_many" : "many_one";
}
