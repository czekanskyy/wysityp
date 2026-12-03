import { describe, expect, it } from "vitest";

import {
  FULL_ONLY,
  TOOLBAR_SECTIONS,
  hiddenSections,
  morePlan,
  moreShown,
  paragraphStyleOf,
  sectionTools,
  type FitInput,
  type SectionId,
} from "./toolbarLayout";

const widths: Record<SectionId, number> = {
  para: 120,
  chars: 200,
  lists: 130,
  math: 90,
  insert: 160,
};

function fit(available: number, mode: FitInput["mode"] = "full"): SectionId[] {
  return hiddenSections({ widths, available, rule: 13, more: 28, mode });
}

describe("toolbar sections", () => {
  it("keeps the AC-22 order and the AC-23 priorities", () => {
    expect(TOOLBAR_SECTIONS.map((section) => section.id)).toEqual([
      "para",
      "chars",
      "lists",
      "math",
      "insert",
    ]);
    const byPriority = [...TOOLBAR_SECTIONS]
      .sort((a, b) => a.priority - b.priority)
      .map((section) => section.id);
    expect(byPriority).toEqual(["insert", "lists", "math", "para", "chars"]);
  });

  it("leaves the full only tools out of the compact bar", () => {
    const chars = TOOLBAR_SECTIONS[1]!;
    expect(sectionTools(chars, "compact")).toEqual([
      "bold",
      "italic",
      "underline",
      "strike",
      "code",
      "highlight",
      "color",
      "clear",
    ]);
    expect(sectionTools(chars, "full")).toContain("super");
    const all = TOOLBAR_SECTIONS.flatMap((section) =>
      sectionTools(section, "compact"),
    );
    for (const tool of FULL_ONLY) expect(all).not.toContain(tool);
  });
});

describe("hiddenSections", () => {
  // Full sum: 700 + 4 rules of 13 = 752.
  it("hides nothing when everything fits", () => {
    expect(fit(752)).toEqual([]);
    expect(fit(2000)).toEqual([]);
  });

  it("hides whole sections, lowest priority first", () => {
    // One short: insert goes, and ⋯ with its rule comes in.
    expect(fit(751)).toEqual(["insert"]);
    // Without insert: 540 + 3 rules + ⋯ 28 + rule = 620.
    expect(fit(620)).toEqual(["insert"]);
    expect(fit(619)).toEqual(["insert", "lists"]);
    expect(fit(300)).toEqual(["insert", "lists", "math", "para"]);
    expect(fit(10)).toEqual(["insert", "lists", "math", "para", "chars"]);
  });

  it("counts the ⋯ button in compact even with nothing hidden", () => {
    // 752 + 28 + 13 = 793.
    expect(fit(793, "compact")).toEqual([]);
    expect(fit(792, "compact")).toEqual(["insert"]);
  });

  it("gives the same answer for the same input", () => {
    expect(fit(500)).toEqual(fit(500));
  });

  it("shows ⋯ in compact always and in full only with a hidden section", () => {
    expect(moreShown("compact", [])).toBe(true);
    expect(moreShown("full", [])).toBe(false);
    expect(moreShown("full", ["insert"])).toBe(true);
  });
});

describe("morePlan", () => {
  it("lists the compact only tools, code block, and date in compact", () => {
    expect(morePlan([], "compact")).toEqual({
      sections: [],
      rest: [
        "super",
        "sub",
        "term",
        "outdent",
        "indent",
        "footnote",
        "pagebreak",
        "outline",
        "code-block",
        "date",
      ],
    });
  });

  it("lists hidden sections in bar order and does not repeat their tools", () => {
    const plan = morePlan(["insert", "lists"], "compact");
    expect(plan.sections.map((section) => section.id)).toEqual([
      "lists",
      "insert",
    ]);
    expect(plan.sections[0]?.tools).toContain("term");
    expect(plan.rest).toEqual(["super", "sub", "code-block", "date"]);
  });

  it("lists only code block and date in full with nothing hidden", () => {
    expect(morePlan([], "full")).toEqual({
      sections: [],
      rest: ["code-block", "date"],
    });
  });
});

describe("paragraphStyleOf", () => {
  it("names the caret line's style", () => {
    expect(paragraphStyleOf("Zwykły tekst")).toBe("plain");
    expect(paragraphStyleOf("= Wstęp")).toBe("heading-1");
    expect(paragraphStyleOf("=== Trzeci")).toBe("heading-3");
    expect(paragraphStyleOf("==== Czwarty")).toBe("heading-more");
    expect(paragraphStyleOf("  - punkt")).toBe("bullet");
    expect(paragraphStyleOf("+ jeden")).toBe("numbered");
    expect(paragraphStyleOf("1. jeden")).toBe("numbered");
    expect(paragraphStyleOf("/ Termin: opis")).toBe("term");
    expect(paragraphStyleOf("=bez spacji")).toBe("plain");
  });
});
