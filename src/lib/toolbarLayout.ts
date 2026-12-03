/**
 * The formatting toolbar's sections and overflow (spec 0011, AC-22 to
 * AC-24). Pure data and functions, so the overflow rule is tested without a
 * window: the component only measures widths and asks `hiddenSections`.
 */

import type { ToolbarMode } from "./appearance";

export type SectionId = "para" | "chars" | "lists" | "math" | "insert";

/** One control of the bar. Format ids match `FormatAction`. */
export type ToolId =
  | "para"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "super"
  | "sub"
  | "code"
  | "highlight"
  | "color"
  | "clear"
  | "bullet"
  | "numbered"
  | "term"
  | "quote"
  | "outdent"
  | "indent"
  | "align"
  | "math-inline"
  | "math-block"
  | "blocks"
  | "symbol"
  | "table"
  | "image"
  | "shape"
  | "link"
  | "footnote"
  | "pagebreak"
  | "outline"
  | "code-block"
  | "date";

export type ToolbarSection = {
  id: SectionId;
  /** Lower leaves first when the bar runs out of room. */
  priority: number;
  tools: readonly ToolId[];
};

/** Left to right, as the bar draws them (AC-22). */
export const TOOLBAR_SECTIONS: readonly ToolbarSection[] = [
  { id: "para", priority: 4, tools: ["para"] },
  {
    id: "chars",
    priority: 5,
    tools: [
      "bold",
      "italic",
      "underline",
      "strike",
      "super",
      "sub",
      "code",
      "highlight",
      "color",
      "clear",
    ],
  },
  {
    id: "lists",
    priority: 2,
    tools: [
      "bullet",
      "numbered",
      "term",
      "quote",
      "outdent",
      "indent",
      "align",
    ],
  },
  { id: "math", priority: 3, tools: ["math-inline", "math-block", "blocks"] },
  {
    id: "insert",
    priority: 1,
    tools: [
      "symbol",
      "table",
      "image",
      "shape",
      "link",
      "footnote",
      "pagebreak",
      "outline",
    ],
  },
];

/** Drawn only with the full toolbar; compact lists them in ⋯ (AC-24). */
export const FULL_ONLY: ReadonlySet<ToolId> = new Set<ToolId>([
  "super",
  "sub",
  "term",
  "outdent",
  "indent",
  "footnote",
  "pagebreak",
  "outline",
]);

/** The tools a section draws in this mode. */
export function sectionTools(
  section: ToolbarSection,
  mode: ToolbarMode,
): ToolId[] {
  return section.tools.filter(
    (tool) => mode === "full" || !FULL_ONLY.has(tool),
  );
}

export type FitInput = {
  /** Each section's own width, without rules. */
  widths: Readonly<Record<SectionId, number>>;
  /** The width the middle column has. */
  available: number;
  /** The width one rule takes between two visible sections. */
  rule: number;
  /** The ⋯ button's width. */
  more: number;
  mode: ToolbarMode;
};

/**
 * The sections that leave the bar, lowest priority first, until the rest
 * fits (AC-23). ⋯ counts whenever it shows: always in compact, and in full
 * as soon as one section is hidden. Same input, same answer.
 */
export function hiddenSections(input: FitInput): SectionId[] {
  const order = [...TOOLBAR_SECTIONS].sort((a, b) => a.priority - b.priority);
  const hidden: SectionId[] = [];
  const needed = () => {
    const shown = TOOLBAR_SECTIONS.filter(
      (section) => !hidden.includes(section.id),
    );
    let width = shown.reduce(
      (sum, section) => sum + Math.max(0, input.widths[section.id] ?? 0),
      0,
    );
    width += input.rule * Math.max(0, shown.length - 1);
    if (input.mode === "compact" || hidden.length > 0) {
      width += input.more + (shown.length > 0 ? input.rule : 0);
    }
    return width;
  };
  while (hidden.length < order.length && needed() > input.available + 0.5) {
    const next = order[hidden.length];
    if (!next) break;
    hidden.push(next.id);
  }
  return hidden;
}

/** True when ⋯ shows (AC-23). */
export function moreShown(mode: ToolbarMode, hidden: readonly SectionId[]) {
  return mode === "compact" || hidden.length > 0;
}

export type MorePlan = {
  /** Each hidden section, in bar order, with every tool it holds. */
  sections: { id: SectionId; tools: ToolId[] }[];
  /** Pozostałe: compact only tools not listed above, code block, date. */
  rest: ToolId[];
};

/** What the ⋯ menu lists (AC-24). */
export function morePlan(
  hidden: readonly SectionId[],
  mode: ToolbarMode,
): MorePlan {
  const sections = TOOLBAR_SECTIONS.filter((section) =>
    hidden.includes(section.id),
  ).map((section) => ({ id: section.id, tools: [...section.tools] }));
  const listed = new Set(sections.flatMap((section) => section.tools));
  const rest: ToolId[] =
    mode === "full" ? [] : [...FULL_ONLY].filter((tool) => !listed.has(tool));
  rest.push("code-block", "date");
  return { sections, rest };
}

export type ParagraphStyle =
  | "plain"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-more"
  | "bullet"
  | "numbered"
  | "term";

/** The style of the caret's line, for the paragraph menu's label. */
export function paragraphStyleOf(line: string): ParagraphStyle {
  const heading = /^(=+)\s/.exec(line);
  if (heading) {
    const level = heading[1]?.length ?? 1;
    if (level === 1) return "heading-1";
    if (level === 2) return "heading-2";
    if (level === 3) return "heading-3";
    return "heading-more";
  }
  if (/^\s*-\s/.test(line)) return "bullet";
  if (/^\s*(\+|\d+\.)\s/.test(line)) return "numbered";
  if (/^\s*\/\s/.test(line)) return "term";
  return "plain";
}
