import type { SymbolInfo } from "../bindings";
import { api } from "./api";
import catalogJson from "./symbolCatalog.json";
import { foldPolish } from "./ui/fold";

/**
 * Symbol data for the picker and, later, smart suggestions (spec 0013).
 * The engine list from Rust is the truth for names and glyphs. The catalog
 * adds tabs, Polish and English words, and LaTeX names on top.
 * Nothing here touches the interface.
 */

export const SYMBOL_CATEGORIES = [
  "greek",
  "ops",
  "rel",
  "arr",
  "sets",
  "misc",
] as const;

export type SymbolCategory = (typeof SYMBOL_CATEGORIES)[number];

export type SymbolEntry = {
  name: string;
  glyph: string;
  category: SymbolCategory | null;
  pl: string[];
  en: string[];
  latex: string | null;
};

export type CatalogSymbol = {
  name: string;
  category: string;
  pl: string[];
  en: string[];
  latex?: string;
};

export type SymbolCatalog = {
  categories: string[];
  symbols: CatalogSymbol[];
};

export const SYMBOL_CATALOG: SymbolCatalog = catalogJson;

/** At most 20 rows of 7 in the picker. */
export const SYMBOL_SEARCH_LIMIT = 140;

function isCategory(value: string): value is SymbolCategory {
  return (SYMBOL_CATEGORIES as readonly string[]).includes(value);
}

/** Engine order, with catalog data joined on by name. */
export function joinCatalog(
  infos: readonly SymbolInfo[],
  catalog: SymbolCatalog = SYMBOL_CATALOG,
): SymbolEntry[] {
  const byName = new Map(catalog.symbols.map((entry) => [entry.name, entry]));
  return infos.map((info) => {
    const known = byName.get(info.name);
    return {
      name: info.name,
      glyph: info.glyph,
      category: known && isCategory(known.category) ? known.category : null,
      pl: known ? [...known.pl] : [],
      en: known ? [...known.en] : [],
      latex: known?.latex ?? null,
    };
  });
}

let cached: Promise<SymbolEntry[]> | null = null;

/** The joined list, asked from Rust once per app run. A failure retries next time. */
export function loadSymbols(): Promise<SymbolEntry[]> {
  if (cached) return cached;
  const pending = api.listSymbols().then((infos) => joinCatalog(infos));
  cached = pending;
  pending.catch(() => {
    if (cached === pending) cached = null;
  });
  return pending;
}

const RANK_EXACT = 0;
const RANK_EXACT_FOLDED = 1;
const RANK_PREFIX = 2;
const RANK_WORD = 3;
const RANK_LATEX_OTHER_CASE = 4;
const RANK_SUBSTRING = 5;

function wordMatches(entry: SymbolEntry, needle: string): boolean {
  return [...entry.pl, ...entry.en].some((word) =>
    foldPolish(word).startsWith(needle),
  );
}

function latexMatches(entry: SymbolEntry, needle: string): boolean {
  if (!entry.latex || !needle) return false;
  return entry.latex.toLowerCase().startsWith(needle);
}

function rankOf(
  entry: SymbolEntry,
  raw: string,
  folded: string,
  latexRaw: string,
  latexNeedle: string,
): number | null {
  if (entry.name === raw || entry.glyph === raw) return RANK_EXACT;
  const name = entry.name.toLowerCase();
  if (name === folded) return RANK_EXACT_FOLDED;
  if (name.startsWith(folded)) return RANK_PREFIX;
  if (wordMatches(entry, folded)) return RANK_WORD;
  if (latexMatches(entry, latexNeedle)) {
    // LaTeX names are case sensitive: `\Delta` is not `\delta`, so a match
    // only after folding the case ranks after one with the same case.
    return entry.latex?.startsWith(latexRaw)
      ? RANK_WORD
      : RANK_LATEX_OTHER_CASE;
  }
  if (name.includes(folded)) return RANK_SUBSTRING;
  return null;
}

/**
 * Search the whole engine list (AC-5). Ranks an exact name (or glyph) first,
 * then a name prefix, then a catalog word or LaTeX match with the same letter
 * case, then a LaTeX match in another case, then a name substring. Ties keep
 * engine order. A blank query finds nothing.
 */
export function searchSymbols(
  entries: readonly SymbolEntry[],
  query: string,
  limit: number = SYMBOL_SEARCH_LIMIT,
): SymbolEntry[] {
  const raw = query.trim();
  if (!raw) return [];
  const folded = foldPolish(raw);
  const latexNeedle = folded.startsWith("\\") ? folded.slice(1) : folded;
  const latexRaw = raw.startsWith("\\") ? raw.slice(1) : raw;
  const hits: { entry: SymbolEntry; rank: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    const rank = rankOf(entry, raw, folded, latexRaw, latexNeedle);
    if (rank !== null) hits.push({ entry, rank, index });
  });
  hits.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return hits.slice(0, Math.max(0, limit)).map((hit) => hit.entry);
}

/** One tab, in catalog order. Names the engine does not list are skipped. */
export function categorySymbols(
  entries: readonly SymbolEntry[],
  category: string,
  catalog: SymbolCatalog = SYMBOL_CATALOG,
): SymbolEntry[] {
  if (!isCategory(category)) return [];
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const out: SymbolEntry[] = [];
  for (const item of catalog.symbols) {
    if (item.category !== category) continue;
    const entry = byName.get(item.name);
    if (entry) out.push(entry);
  }
  return out;
}

/** `U+03B1`, or every code point joined by a space. */
export function codePointLabel(glyph: string): string {
  return Array.from(glyph)
    .map(
      (char) =>
        `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`,
    )
    .join(" ");
}

/** At most 14 recent symbols, newest first (spec 0013, D9). */
export const RECENT_SYMBOLS_LIMIT = 14;

/** The recent list after one insertion: the name first, no duplicates, capped. */
export function pushRecentSymbol(
  recent: readonly string[],
  name: string,
  limit: number = RECENT_SYMBOLS_LIMIT,
): string[] {
  return [name, ...recent.filter((item) => item !== name)].slice(
    0,
    Math.max(0, limit),
  );
}

/** The Ostatnie tab: recent names in their order. Names the list lacks are skipped. */
export function recentSymbols(
  entries: readonly SymbolEntry[],
  names: readonly string[],
): SymbolEntry[] {
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const out: SymbolEntry[] = [];
  for (const name of names) {
    const entry = byName.get(name);
    if (entry) out.push(entry);
  }
  return out;
}
