import type { TypstCompletion } from "../bindings";
import { api } from "./api";
import { mathSymbolInsertion, type SymbolInsertion } from "./insert";
import type { AppLocale } from "./locale";
import { contextAt, type Span } from "./spans";
import {
  latexAliasesForLocale,
  snippetsForLocale,
  type CuratedSnippet,
  type LatexCommandAlias,
} from "./suggestSnippets";
import type { SymbolEntry } from "./symbols";
import { foldPolish } from "./ui/fold";

export type TriggerKind = "hash" | "code" | "math" | "latex" | "ref" | "prose";

export type SuggestTrigger = {
  kind: TriggerKind;
  /** UTF-16 start offset of the text replaced upon acceptance. */
  from: number;
  /** UTF-16 end offset (the caret position). */
  to: number;
  /** Query text used for ranking and match highlighting. */
  query: string;
  /** Raw text between `from` and `to`. */
  prefix: string;
  /** Set when completing `#calc.<q>`, `calc.<q>`, `#sym.<q>`, or `sym.<q>`. */
  dottedScope: "calc" | "sym" | null;
  /** True when opened via manual `trigger-suggest` rather than typing. */
  explicit: boolean;
  /** True when prose manual trigger inserts curated snippets with a leading `#`. */
  leadingHash: boolean;
};

export type SuggestionKind =
  | "snippet"
  | "func"
  | "type"
  | "module"
  | "constant"
  | "keyword"
  | "operator"
  | "spacing"
  | "symbol"
  | "label"
  | "heading"
  | "figure";

export type RankedSuggestion = {
  id: string;
  kind: SuggestionKind;
  /** Primary label shown in the popup list. */
  label: string;
  /** Short secondary text beside the label (signature, glyph, or snippet label). */
  detail: string;
  /** Info-card summary text (never HTML). */
  docs: string;
  /** Signature shown at the top of the info card when non-empty. */
  signature: string;
  /** Glyph shown in the badge for symbol entries. */
  glyph: string;
  /** LaTeX alias that matched this suggestion (without leading `\`), if any. */
  latexAlias: string | null;
  /** CodeMirror snippet template when accepted via `snippet()`. */
  snippetTemplate: string | null;
  /** Exact Typst name to insert (for plain/call/module/symbol acceptance). */
  insertName: string;
  /** True when accepting a function or type constructor should insert `()`. */
  callParens: boolean;
  /** True when accepting a statement/clause keyword should append a space. */
  trailingSpace: boolean;
  /** True when accepting a module inserts `.` and opens dotted completion. */
  retriggerDot: boolean;
  /** True when accepting a symbol in math mode (uses `mathSymbolInsertion` + recents). */
  isMathSymbol: boolean;
  /** Pairs of `[from, to]` indices in `label` for CodeMirror's `getMatch`. */
  matchRanges: number[];
  /** Optional source file label for cross-file `@` references (Milestone 2). */
  sourceFile?: string;
  /** Optional 1-based line number for `@` references (Milestone 2). */
  line?: number;
};

export type SuggestData = {
  completions: readonly TypstCompletion[];
  symbols: readonly SymbolEntry[];
  recentSymbols: readonly string[];
  locale: AppLocale;
  snippets?: readonly CuratedSnippet[];
  latexAliases?: readonly LatexCommandAlias[];
};

export const SUGGEST_LIMIT = 50;

/** Statement and clause keywords that append a space unless whitespace follows. */
export const SPACE_KEYWORDS: ReadonlySet<string> = new Set([
  "let",
  "set",
  "show",
  "import",
  "include",
  "if",
  "else",
  "for",
  "while",
  "in",
  "not",
  "and",
  "or",
  "return",
  "as",
  "context",
]);

let cachedCompletions: Promise<TypstCompletion[]> | null = null;

/** Cached loader for bundled Typst 0.15 completions; retries on next call if it fails. */
export function loadTypstCompletions(): Promise<TypstCompletion[]> {
  if (cachedCompletions) return cachedCompletions;
  const pending = api.listTypstCompletions();
  cachedCompletions = pending;
  pending.catch(() => {
    if (cachedCompletions === pending) cachedCompletions = null;
  });
  return pending;
}

/** Clears the cached completion promise (used by tests). */
export function resetTypstCompletionsCache(): void {
  cachedCompletions = null;
}

function trailingBackslashes(source: string, at: number): number {
  let count = 0;
  while (at - count > 0 && source[at - count - 1] === "\\") count += 1;
  return count;
}

function isEscaped(source: string, at: number): boolean {
  return trailingBackslashes(source, at) % 2 === 1;
}

function lineStartBefore(source: string, pos: number): number {
  const nl = source.lastIndexOf("\n", Math.max(0, pos - 1));
  return nl === -1 ? 0 : nl + 1;
}

const AT_BOUNDARY = "([{,:;$";

function isRefBoundary(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch) || AT_BOUNDARY.includes(ch);
}

/**
 * Detects whether completion should trigger at `pos` in `source`.
 * Pure and synchronous; suppresses strings, raw blocks, comments, odd-escaped
 * triggers (`\#`, `$\#f$`, `\@`), math line breaks (`\\`, `\\alpha`, `\ `, `\$`),
 * emails (`a@b`), `/` in prose, bare `#` on auto trigger, and single letters in math.
 */
export function detectTrigger(
  source: string,
  pos: number,
  _spans: readonly Span[],
  explicit: boolean,
): SuggestTrigger | null {
  const clamped = Math.max(0, Math.min(pos, source.length));
  const ctx = contextAt(source, clamped);
  if (ctx.mode === "string" || ctx.mode === "raw" || ctx.mode === "comment") {
    return null;
  }

  const lineFrom = lineStartBefore(source, clamped);
  const before = source.slice(lineFrom, clamped);

  // 1. `@` reference in markup or math
  if (ctx.mode === "markup" || ctx.mode === "math") {
    const refMatch = /@([A-Za-z0-9_.:-]*)$/.exec(before);
    if (refMatch) {
      const atPos = clamped - refMatch[0].length;
      const slashes = trailingBackslashes(source, atPos);
      if (slashes % 2 === 1) return null;
      const prevChar = atPos === 0 ? undefined : source[atPos - 1];
      if (slashes >= 2 || isRefBoundary(prevChar)) {
        const query = refMatch[1] ?? "";
        if (ctx.mode === "markup") {
          return {
            kind: "ref",
            from: atPos,
            to: clamped,
            query,
            prefix: refMatch[0],
            dottedScope: null,
            explicit,
            leadingHash: false,
          };
        }
        if (explicit || query.length >= 1) {
          return {
            kind: "ref",
            from: atPos,
            to: clamped,
            query,
            prefix: refMatch[0],
            dottedScope: null,
            explicit,
            leadingHash: false,
          };
        }
        return null;
      }
      // Email-like `student@pwr.edu.pl` never triggers `@` or prose completion.
      if (!explicit) return null;
    }
  }

  // 2. LaTeX `\name` in math only
  if (ctx.mode === "math") {
    const latexMatch = /\\([A-Za-z]+)$/.exec(before);
    if (latexMatch) {
      const slashPos = clamped - latexMatch[0].length;
      if (isEscaped(source, slashPos)) {
        // Odd backslashes before `\name` (e.g. `\\alpha`): never open popup.
        return null;
      }
      const query = latexMatch[1]!;
      return {
        kind: "latex",
        from: slashPos,
        to: clamped,
        query,
        prefix: latexMatch[0],
        dottedScope: null,
        explicit,
        leadingHash: false,
      };
    }
  }

  // 3. `#` expression in markup, math, AND code (keeps `#se` -> `#set` as "hash")
  if (ctx.mode === "markup" || ctx.mode === "math" || ctx.mode === "code") {
    const hashMatch = /#([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*)?)?$/.exec(
      before,
    );
    if (hashMatch) {
      const hashPos = clamped - hashMatch[0].length;
      if (isEscaped(source, hashPos)) return null;
      const prefix = hashMatch[1] ?? "";
      const from = hashPos + 1;
      if (prefix.startsWith("calc.")) {
        return {
          kind: "hash",
          from,
          to: clamped,
          query: prefix.slice(5),
          prefix,
          dottedScope: "calc",
          explicit,
          leadingHash: false,
        };
      }
      if (prefix.startsWith("sym.")) {
        return {
          kind: "hash",
          from,
          to: clamped,
          query: prefix.slice(4),
          prefix,
          dottedScope: "sym",
          explicit,
          leadingHash: false,
        };
      }
      if (prefix.length >= 1 || explicit) {
        return {
          kind: "hash",
          from,
          to: clamped,
          query: prefix,
          prefix,
          dottedScope: null,
          explicit,
          leadingHash: false,
        };
      }
      // Bare `#` on auto trigger never opens.
      return null;
    }
  }

  // 4. Code expression not immediately preceded by `#`
  if (ctx.mode === "code") {
    const codeMatch = /([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*)?)$/.exec(
      before,
    );
    if (codeMatch) {
      const prefix = codeMatch[1]!;
      const from = clamped - prefix.length;
      if (from > 0 && source[from - 1] === "#") {
        // Escaped `\#foo` was already rejected in rule 3.
        return null;
      }
      if (prefix.startsWith("calc.")) {
        return {
          kind: "code",
          from,
          to: clamped,
          query: prefix.slice(5),
          prefix,
          dottedScope: "calc",
          explicit,
          leadingHash: false,
        };
      }
      if (prefix.startsWith("sym.")) {
        return {
          kind: "code",
          from,
          to: clamped,
          query: prefix.slice(4),
          prefix,
          dottedScope: "sym",
          explicit,
          leadingHash: false,
        };
      }
      if (prefix.length >= 2 || explicit) {
        return {
          kind: "code",
          from,
          to: clamped,
          query: prefix,
          prefix,
          dottedScope: null,
          explicit,
          leadingHash: false,
        };
      }
      return null;
    }
    if (explicit) {
      return {
        kind: "code",
        from: clamped,
        to: clamped,
        query: "",
        prefix: "",
        dottedScope: null,
        explicit: true,
        leadingHash: false,
      };
    }
    return null;
  }

  // 5. Math identifier
  if (ctx.mode === "math") {
    // Never trigger right after `\\`, `\ `, `\$`, or a trailing `\`.
    if (
      clamped > 0 &&
      (source[clamped - 1] === "\\" || isEscaped(source, clamped - 1))
    ) {
      return null;
    }
    const mathMatch = /(?:^|[^\\#@A-Za-z0-9])([A-Za-z][A-Za-z0-9.]*)$/.exec(
      before,
    );
    if (mathMatch) {
      const prefix = mathMatch[1]!;
      const from = clamped - prefix.length;
      if (prefix.length >= 2 || prefix.endsWith(".") || explicit) {
        return {
          kind: "math",
          from,
          to: clamped,
          query: prefix,
          prefix,
          dottedScope: null,
          explicit,
          leadingHash: false,
        };
      }
      return null;
    }
    if (explicit) {
      return {
        kind: "math",
        from: clamped,
        to: clamped,
        query: "",
        prefix: "",
        dottedScope: null,
        explicit: true,
        leadingHash: false,
      };
    }
    return null;
  }

  // 6. Plain prose: never auto-open; manual trigger offers curated markup snippets with `#`.
  if (ctx.mode === "markup" && explicit) {
    return {
      kind: "prose",
      from: clamped,
      to: clamped,
      query: "",
      prefix: "",
      dottedScope: null,
      explicit: true,
      leadingHash: true,
    };
  }
  return null;
}

type TextMatch = {
  /** 0 exact cs, 1 exact ci, 2 prefix cs, 3 prefix ci, 4 substring, 5 fuzzy */
  quality: number;
  /** Tie-breaker (lower is better): match offset or gap penalty. */
  penalty: number;
  /** Pairs `[from, to]` in `target` (offset by `shift`). */
  ranges: number[];
};

function mergeRanges(indices: number[], shift: number): number[] {
  if (indices.length === 0) return [];
  const out: number[] = [];
  let start = indices[0]! + shift;
  let end = start + 1;
  for (let i = 1; i < indices.length; i += 1) {
    const next = indices[i]! + shift;
    if (next === end) {
      end += 1;
    } else {
      out.push(start, end);
      start = next;
      end = next + 1;
    }
  }
  out.push(start, end);
  return out;
}

/** Matches `query` against `target` with Polish diacritic folding and match range positions. */
function matchText(
  target: string,
  query: string,
  shift = 0,
  allowFuzzy = true,
): TextMatch | null {
  if (query.length === 0) {
    return { quality: 0, penalty: 0, ranges: [] };
  }
  const hay = foldPolish(target);
  const needle = foldPolish(query);
  if (needle.length === 0) return { quality: 0, penalty: 0, ranges: [] };
  const canMap = hay.length === target.length;

  if (target === query) {
    return {
      quality: 0,
      penalty: 0,
      ranges: [shift, shift + target.length],
    };
  }
  if (hay === needle) {
    return {
      quality: 1,
      penalty: 0,
      ranges: canMap ? [shift, shift + target.length] : [],
    };
  }
  if (target.startsWith(query)) {
    return {
      quality: 2,
      penalty: target.length - query.length,
      ranges: [shift, shift + query.length],
    };
  }
  if (hay.startsWith(needle)) {
    return {
      quality: 3,
      penalty: hay.length - needle.length,
      ranges: canMap ? [shift, shift + needle.length] : [],
    };
  }
  const at = hay.indexOf(needle);
  if (at >= 0) {
    return {
      quality: 4,
      penalty: at * 10 + hay.length,
      ranges: canMap ? [shift + at, shift + at + needle.length] : [],
    };
  }
  if (!allowFuzzy) return null;

  let cursor = 0;
  let gaps = 0;
  const hitIndices: number[] = [];
  for (const ch of needle) {
    const found = hay.indexOf(ch, cursor);
    if (found < 0) return null;
    if (hitIndices.length > 0) gaps += found - cursor;
    hitIndices.push(found);
    cursor = found + 1;
  }
  return {
    quality: 5,
    penalty: gaps * 10 + hitIndices[0]! * 2 + hay.length,
    ranges: canMap ? mergeRanges(hitIndices, shift) : [],
  };
}

type Scored = {
  item: RankedSuggestion;
  tier: number;
  sub: number;
  penalty: number;
  label: string;
};

function compareScored(a: Scored, b: Scored): number {
  return (
    a.tier - b.tier ||
    a.sub - b.sub ||
    a.penalty - b.penalty ||
    a.label.localeCompare(b.label)
  );
}

function makeSnippetSuggestion(
  snippet: CuratedSnippet,
  leadingHash: boolean,
  matchRanges: number[],
  latexAlias: string | null = null,
): RankedSuggestion {
  const label = leadingHash ? `#${snippet.trigger}` : snippet.trigger;
  const template = leadingHash ? `#${snippet.template}` : snippet.template;
  return {
    id: `snippet:${snippet.scope}:${snippet.id}`,
    kind: "snippet",
    label,
    detail: snippet.label,
    docs: snippet.docs,
    signature: "",
    glyph: "",
    latexAlias,
    snippetTemplate: template,
    insertName: label,
    callParens: false,
    trailingSpace: false,
    retriggerDot: false,
    isMathSymbol: false,
    matchRanges,
  };
}

function makeCompletionSuggestion(
  entry: TypstCompletion,
  matchRanges: number[],
  latexAlias: string | null = null,
): RankedSuggestion {
  const kind = entry.kind as SuggestionKind;
  const callParens =
    kind === "func" || (kind === "type" && entry.signature.length > 0);
  const trailingSpace = kind === "keyword" && SPACE_KEYWORDS.has(entry.name);
  const retriggerDot = kind === "module";
  return {
    id: `typst:${entry.scope}:${entry.name}`,
    kind,
    label: entry.name,
    detail: entry.signature,
    docs: entry.docs,
    signature: entry.signature ? `${entry.name}${entry.signature}` : "",
    glyph: "",
    latexAlias,
    snippetTemplate: null,
    insertName: entry.name,
    callParens,
    trailingSpace,
    retriggerDot,
    isMathSymbol: false,
    matchRanges,
  };
}

function makeSymbolSuggestion(
  symbol: SymbolEntry,
  locale: AppLocale,
  label: string,
  isMathSymbol: boolean,
  matchRanges: number[],
  latexAlias: string | null = null,
): RankedSuggestion {
  const words = locale === "pl" ? symbol.pl : symbol.en;
  const detail = words.length > 0 ? words[0]! : symbol.glyph;
  return {
    id: `sym:${isMathSymbol ? "math" : "code"}:${symbol.name}`,
    kind: "symbol",
    label,
    detail,
    docs: "",
    signature: "",
    glyph: symbol.glyph,
    latexAlias,
    snippetTemplate: null,
    insertName: isMathSymbol ? symbol.name : `sym.${symbol.name}`,
    callParens: false,
    trailingSpace: false,
    retriggerDot: false,
    isMathSymbol,
    matchRanges,
  };
}

function rankDottedCalc(
  query: string,
  completions: readonly TypstCompletion[],
): RankedSuggestion[] {
  const scored: Scored[] = [];
  for (const entry of completions) {
    if (entry.scope !== "global" || !entry.name.startsWith("calc.")) continue;
    const member = entry.name.slice(5);
    const hit = matchText(member, query, 5, query.length >= 2);
    if (!hit) continue;
    const kindSub = entry.kind === "func" ? 0 : 1;
    scored.push({
      item: makeCompletionSuggestion(entry, hit.ranges),
      tier: hit.quality,
      sub: kindSub,
      penalty: hit.penalty,
      label: entry.name,
    });
  }
  scored.sort(compareScored);
  return scored.slice(0, SUGGEST_LIMIT).map((row) => row.item);
}

function rankDottedSym(
  query: string,
  symbols: readonly SymbolEntry[],
  recentIndex: ReadonlyMap<string, number>,
  locale: AppLocale,
): RankedSuggestion[] {
  const foldedQuery = foldPolish(query);
  const scored: Scored[] = [];
  for (const symbol of symbols) {
    const label = `sym.${symbol.name}`;
    let hit = matchText(symbol.name, query, 4, query.length >= 2);
    let tier = hit ? hit.quality : 99;
    let penalty = hit ? hit.penalty : 0;

    if (!hit && query.length >= 3) {
      const words = [...symbol.pl, ...symbol.en];
      const wordHit = words.some((word) =>
        foldPolish(word).startsWith(foldedQuery),
      );
      if (wordHit) {
        tier = 4;
        penalty = symbol.name.length;
        hit = { quality: 4, penalty, ranges: [] };
      }
    }
    if (!hit) continue;

    const recent = recentIndex.get(symbol.name);
    const sub =
      recent !== undefined ? recent : symbol.category !== null ? 100 : 200;
    scored.push({
      item: makeSymbolSuggestion(symbol, locale, label, false, hit.ranges),
      tier,
      sub,
      penalty,
      label,
    });
  }
  scored.sort(compareScored);
  return scored.slice(0, SUGGEST_LIMIT).map((row) => row.item);
}

function rankHashOrCode(
  trigger: SuggestTrigger,
  data: SuggestData,
  snippets: readonly CuratedSnippet[],
  recentIndex: ReadonlyMap<string, number>,
): RankedSuggestion[] {
  if (trigger.dottedScope === "calc") {
    return rankDottedCalc(trigger.query, data.completions);
  }
  if (trigger.dottedScope === "sym") {
    return rankDottedSym(trigger.query, data.symbols, recentIndex, data.locale);
  }

  const query = trigger.query;
  const folded = foldPolish(query);
  const scored: Scored[] = [];

  // 1. Curated markup snippets (10)
  for (let i = 0; i < snippets.length; i += 1) {
    const snippet = snippets[i]!;
    if (snippet.scope !== "markup") continue;
    if (query.length === 0) {
      scored.push({
        item: makeSnippetSuggestion(snippet, false, []),
        tier: 0,
        sub: i,
        penalty: 0,
        label: snippet.trigger,
      });
      continue;
    }
    const triggerHit = matchText(snippet.trigger, query, 0, query.length >= 2);
    let aliasHit = false;
    let aliasExact = false;
    for (const alias of [...snippet.aliases, snippet.label]) {
      const fa = foldPolish(alias);
      if (fa === folded) {
        aliasHit = true;
        aliasExact = true;
        break;
      }
      if (fa.startsWith(folded)) {
        aliasHit = true;
      }
    }
    if (!triggerHit && !aliasHit) continue;

    let tier: number;
    let penalty: number;
    let ranges: number[];
    if (triggerHit && triggerHit.quality <= 1) {
      // Exact match: curated snippet first
      tier = 0;
      penalty = triggerHit.quality;
      ranges = triggerHit.ranges;
    } else if (triggerHit && triggerHit.quality <= 3) {
      // Curated snippet prefix
      tier = 1;
      penalty = triggerHit.penalty;
      ranges = triggerHit.ranges;
    } else if (aliasHit) {
      // Polish / English snippet alias
      tier = 4;
      penalty = aliasExact ? 0 : 10 + i;
      ranges = triggerHit?.ranges ?? [];
    } else if (triggerHit && triggerHit.quality === 4) {
      tier = 5;
      penalty = triggerHit.penalty;
      ranges = triggerHit.ranges;
    } else {
      tier = 6;
      penalty = triggerHit?.penalty ?? 0;
      ranges = triggerHit?.ranges ?? [];
    }
    scored.push({
      item: makeSnippetSuggestion(snippet, false, ranges),
      tier,
      sub: 0,
      penalty,
      label: snippet.trigger,
    });
  }

  // 2. Global Typst functions, types, modules, constants + 22 keywords
  for (const entry of data.completions) {
    if (entry.scope !== "global" && entry.scope !== "keyword") continue;
    if (entry.name.includes(".")) continue;

    const kindSub = entry.kind === "func" || entry.kind === "keyword" ? 1 : 2;
    if (query.length === 0) {
      scored.push({
        item: makeCompletionSuggestion(entry, []),
        tier: entry.kind === "keyword" ? 1 : entry.kind === "func" ? 2 : 3,
        sub: kindSub,
        penalty: 0,
        label: entry.name,
      });
      continue;
    }

    const hit = matchText(entry.name, query, 0, query.length >= 2);
    if (!hit) continue;

    let tier: number;
    if (hit.quality <= 1) {
      tier = 0;
    } else if (hit.quality <= 3) {
      tier = entry.kind === "func" || entry.kind === "keyword" ? 2 : 3;
    } else if (hit.quality === 4) {
      tier = 5;
    } else {
      tier = 6;
    }
    scored.push({
      item: makeCompletionSuggestion(entry, hit.ranges),
      tier,
      sub: kindSub,
      penalty: hit.penalty,
      label: entry.name,
    });
  }

  scored.sort(compareScored);
  return scored.slice(0, SUGGEST_LIMIT).map((row) => row.item);
}

function rankMath(
  trigger: SuggestTrigger,
  data: SuggestData,
  snippets: readonly CuratedSnippet[],
  recentIndex: ReadonlyMap<string, number>,
): RankedSuggestion[] {
  const query = trigger.query;
  const folded = foldPolish(query);
  const scored: Scored[] = [];

  // 1. Curated math snippets (10)
  for (let i = 0; i < snippets.length; i += 1) {
    const snippet = snippets[i]!;
    if (snippet.scope !== "math") continue;
    if (query.length === 0) {
      scored.push({
        item: makeSnippetSuggestion(snippet, false, []),
        tier: 0,
        sub: 100 + i,
        penalty: 0,
        label: snippet.trigger,
      });
      continue;
    }
    const hit = matchText(snippet.trigger, query, 0, query.length >= 2);
    const aliasHit =
      query.length >= 2 &&
      snippet.aliases.some((alias) => foldPolish(alias).startsWith(folded));
    if (!hit && !aliasHit) continue;
    const matchTier = hit
      ? hit.quality <= 1
        ? hit.quality
        : hit.quality <= 3
          ? 2
          : hit.quality === 4
            ? 4
            : 5
      : 3;
    scored.push({
      item: makeSnippetSuggestion(snippet, false, hit?.ranges ?? []),
      tier: matchTier,
      sub: 100,
      penalty: hit?.penalty ?? 0,
      label: snippet.trigger,
    });
  }

  // 2. Math engine functions, operators, and spacings
  for (const entry of data.completions) {
    if (entry.scope !== "math") continue;
    if (query.length === 0) {
      scored.push({
        item: makeCompletionSuggestion(entry, []),
        tier: 0,
        sub: 200,
        penalty: 0,
        label: entry.name,
      });
      continue;
    }
    const hit = matchText(entry.name, query, 0, query.length >= 2);
    if (!hit) continue;
    const matchTier =
      hit.quality <= 1
        ? hit.quality
        : hit.quality <= 3
          ? 2
          : hit.quality === 4
            ? 4
            : 5;
    scored.push({
      item: makeCompletionSuggestion(entry, hit.ranges),
      tier: matchTier,
      sub: 200,
      penalty: hit.penalty,
      label: entry.name,
    });
  }

  // 3. Symbols from `list_symbols` (recent_symbols boosted first within same match tier)
  for (const symbol of data.symbols) {
    const recent = recentIndex.get(symbol.name);
    const sourceSub =
      recent !== undefined ? recent : symbol.category !== null ? 300 : 400;

    if (query.length === 0) {
      if (recent === undefined && symbol.category === null) continue;
      scored.push({
        item: makeSymbolSuggestion(symbol, data.locale, symbol.name, true, []),
        tier: 0,
        sub: sourceSub,
        penalty: 0,
        label: symbol.name,
      });
      continue;
    }

    const hit = matchText(symbol.name, query, 0, query.length >= 2);
    let matchTier: number | null = null;
    let penalty = 0;
    let ranges: number[] = [];

    if (hit) {
      matchTier =
        hit.quality <= 1
          ? hit.quality
          : hit.quality <= 3
            ? 2
            : hit.quality === 4
              ? 4
              : 5;
      penalty = hit.penalty;
      ranges = hit.ranges;
    } else if (query.length >= 3) {
      // Polish and English catalog words match from 3+ letters (AC-2)
      const wordHit = [...symbol.pl, ...symbol.en].some((word) =>
        foldPolish(word).startsWith(folded),
      );
      if (wordHit) {
        matchTier = 3;
        penalty = symbol.name.length;
      }
    }

    if (matchTier === null) continue;
    scored.push({
      item: makeSymbolSuggestion(
        symbol,
        data.locale,
        symbol.name,
        true,
        ranges,
      ),
      tier: matchTier,
      sub: sourceSub,
      penalty,
      label: symbol.name,
    });
  }

  scored.sort(compareScored);
  return scored.slice(0, SUGGEST_LIMIT).map((row) => row.item);
}

function rankLatex(
  trigger: SuggestTrigger,
  data: SuggestData,
  snippets: readonly CuratedSnippet[],
  latexAliases: readonly LatexCommandAlias[],
  recentIndex: ReadonlyMap<string, number>,
): RankedSuggestion[] {
  const query = trigger.query;
  const lower = query.toLowerCase();
  const scored: Scored[] = [];
  const mathCompletions = new Map<string, TypstCompletion>();
  for (const entry of data.completions) {
    if (entry.scope === "math") mathCompletions.set(entry.name, entry);
  }

  function scoreLatexName(
    name: string,
  ): { tier: number; penalty: number } | null {
    if (name === query) return { tier: 0, penalty: 0 };
    if (name.toLowerCase() === lower) return { tier: 1, penalty: 0 };
    if (name.startsWith(query)) {
      return { tier: 2, penalty: name.length - query.length };
    }
    if (name.toLowerCase().startsWith(lower)) {
      return { tier: 3, penalty: name.length - query.length };
    }
    const at = name.toLowerCase().indexOf(lower);
    if (at >= 0) return { tier: 4, penalty: at * 10 + name.length };
    return null;
  }

  // 1. Curated math snippets with LaTeX aliases (`\frac`, `\sqrt`, `\sum`, `\int`, ...)
  for (const snippet of snippets) {
    if (snippet.scope !== "math" || !snippet.latex) continue;
    const hit = scoreLatexName(snippet.latex);
    if (!hit) continue;
    scored.push({
      item: makeSnippetSuggestion(snippet, false, [], snippet.latex),
      tier: hit.tier,
      sub: 100,
      penalty: hit.penalty,
      label: snippet.trigger,
    });
  }

  // 2. Supplemental LaTeX aliases (`\sin`, `\hat`, `\mathbb`, `\text`, ...)
  for (const alias of latexAliases) {
    const hit = scoreLatexName(alias.latex);
    if (!hit) continue;
    if (alias.kind === "template" && alias.template) {
      scored.push({
        item: {
          id: `latex:tpl:${alias.latex}`,
          kind: "snippet",
          label: `"${data.locale === "pl" ? "tekst" : "text"}"`,
          detail: `\\${alias.latex}`,
          docs: "",
          signature: "",
          glyph: "",
          latexAlias: alias.latex,
          snippetTemplate: alias.template,
          insertName: alias.target,
          callParens: false,
          trailingSpace: false,
          retriggerDot: false,
          isMathSymbol: false,
          matchRanges: [],
        },
        tier: hit.tier,
        sub: 150,
        penalty: hit.penalty,
        label: alias.latex,
      });
      continue;
    }
    const engineEntry = mathCompletions.get(alias.target);
    const kind: SuggestionKind =
      alias.kind === "func"
        ? "func"
        : alias.kind === "spacing"
          ? "spacing"
          : "operator";
    const signature = engineEntry?.signature ?? "";
    scored.push({
      item: {
        id: `latex:${alias.latex}:${alias.target}`,
        kind,
        label: alias.target,
        detail: signature || `\\${alias.latex}`,
        docs: engineEntry?.docs ?? "",
        signature: signature ? `${alias.target}${signature}` : "",
        glyph: "",
        latexAlias: alias.latex,
        snippetTemplate: null,
        insertName: alias.target,
        callParens: kind === "func",
        trailingSpace: false,
        retriggerDot: false,
        isMathSymbol: false,
        matchRanges: [],
      },
      tier: hit.tier,
      sub: 200,
      penalty: hit.penalty,
      label: alias.target,
    });
  }

  // 3. Symbols from `list_symbols` with LaTeX aliases (`\alpha`, `\Delta`, `\leq`, ...)
  for (const symbol of data.symbols) {
    if (!symbol.latex) continue;
    const hit = scoreLatexName(symbol.latex);
    if (!hit) continue;
    const recent = recentIndex.get(symbol.name);
    const sub = recent !== undefined ? recent : 300;
    scored.push({
      item: makeSymbolSuggestion(
        symbol,
        data.locale,
        symbol.name,
        true,
        [],
        symbol.latex,
      ),
      tier: hit.tier,
      sub,
      penalty: hit.penalty,
      label: symbol.name,
    });
  }

  scored.sort(compareScored);
  return scored.slice(0, SUGGEST_LIMIT).map((row) => row.item);
}

/**
 * Computes and ranks all completions deterministically for a detected trigger.
 * Pure and synchronous; CodeMirror receives `filter: false` with explicit `matchRanges`.
 */
export function suggestAt(
  trigger: SuggestTrigger,
  data: SuggestData,
): RankedSuggestion[] {
  const snippets = data.snippets ?? snippetsForLocale(data.locale);
  const latexAliases = data.latexAliases ?? latexAliasesForLocale(data.locale);
  const recentIndex = new Map<string, number>();
  data.recentSymbols.forEach((name, idx) => {
    if (!recentIndex.has(name)) recentIndex.set(name, idx);
  });

  switch (trigger.kind) {
    case "prose":
      return snippets
        .filter((snippet) => snippet.scope === "markup")
        .map((snippet) => makeSnippetSuggestion(snippet, true, []));
    case "hash":
    case "code":
      return rankHashOrCode(trigger, data, snippets, recentIndex);
    case "math":
      return rankMath(trigger, data, snippets, recentIndex);
    case "latex":
      return rankLatex(trigger, data, snippets, latexAliases, recentIndex);
    case "ref":
      // Populated in Milestone 2 (`@` reference indexer).
      return [];
  }
}

export type TextAcceptance = {
  from: number;
  to: number;
  insert: string;
  caret: number;
  retrigger: boolean;
  recordSymbol: string | null;
};

/**
 * Pure computation of the document edit for accepting any non-snippet,
 * non-auto-label suggestion (functions, types, modules, constants, keywords,
 * math operators/spacings, and math or `sym.` symbols).
 */
export function computeAcceptance(
  source: string,
  from: number,
  to: number,
  spans: Span[],
  item: RankedSuggestion,
): TextAcceptance {
  if (item.isMathSymbol) {
    const edit: SymbolInsertion = mathSymbolInsertion(source, from, to, spans, {
      name: item.insertName,
      glyph: item.glyph,
    });
    return {
      from: edit.from,
      to: edit.to,
      insert: edit.insert,
      caret: edit.caret,
      retrigger: false,
      recordSymbol: item.insertName,
    };
  }

  const nextChar = source[to] ?? "";

  if (item.callParens) {
    if (nextChar === "(") {
      return {
        from,
        to,
        insert: item.insertName,
        caret: from + item.insertName.length,
        retrigger: false,
        recordSymbol: null,
      };
    }
    const insert = `${item.insertName}()`;
    return {
      from,
      to,
      insert,
      caret: from + item.insertName.length + 1,
      retrigger: false,
      recordSymbol: null,
    };
  }

  if (item.retriggerDot) {
    if (nextChar === ".") {
      return {
        from,
        to,
        insert: item.insertName,
        caret: from + item.insertName.length + 1,
        retrigger: true,
        recordSymbol: null,
      };
    }
    const insert = `${item.insertName}.`;
    return {
      from,
      to,
      insert,
      caret: from + insert.length,
      retrigger: true,
      recordSymbol: null,
    };
  }

  if (item.trailingSpace) {
    const insert = /\s/.test(nextChar)
      ? item.insertName
      : `${item.insertName} `;
    return {
      from,
      to,
      insert,
      caret: from + insert.length,
      retrigger: false,
      recordSymbol: null,
    };
  }

  return {
    from,
    to,
    insert: item.insertName,
    caret: from + item.insertName.length,
    retrigger: false,
    recordSymbol: null,
  };
}
