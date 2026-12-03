import { describe, expect, it } from "vitest";

import {
  FULL_ONLY,
  TOOLBAR_SECTIONS,
  hiddenSections,
  morePlan,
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
// Full sum: 700 + 4 rules of 13 = 752.

function fit(
  available: number,
  mode: FitInput["mode"] = "full",
  own: Record<SectionId, number> = widths,
): SectionId[] {
  return hiddenSections({
    widths: own,
    available,
    rule: 13,
    more: 28,
    mode,
  });
}

// covers: AC-23
describe("overflow at the boundary widths", () => {
  it("allows half a pixel of slack, no more", () => {
    expect(fit(751.5)).toEqual([]);
    expect(fit(751.49)).toEqual(["insert"]);
    expect(fit(792.5, "compact")).toEqual([]);
    expect(fit(792.49, "compact")).toEqual(["insert"]);
  });

  it("changes at each step of the priority order, one section at a time", () => {
    // Needed widths: all 752; no insert 540+39+41=620; no lists 410+26+41=477;
    // no math 320+13+41=374; no para 200+0+41... computed below.
    expect(fit(620)).toEqual(["insert"]);
    expect(fit(619)).toEqual(["insert", "lists"]);
    // chars + math + para = 410, 2 rules, ⋯ and its rule: 410 + 26 + 41 = 477.
    expect(fit(477)).toEqual(["insert", "lists"]);
    expect(fit(476)).toEqual(["insert", "lists", "math"]);
    // chars + para = 320, 1 rule, ⋯ and its rule: 320 + 13 + 41 = 374.
    expect(fit(374)).toEqual(["insert", "lists", "math"]);
    expect(fit(373)).toEqual(["insert", "lists", "math", "para"]);
    // chars alone: 200 + 0 + ⋯ and its rule 41 = 241.
    expect(fit(241)).toEqual(["insert", "lists", "math", "para"]);
    expect(fit(240)).toEqual(["insert", "lists", "math", "para", "chars"]);
  });

  it("never hides more when there is more room", () => {
    let previous = Infinity;
    for (let available = 0; available <= 900; available += 1) {
      const count = fit(available).length;
      expect(count).toBeLessThanOrEqual(previous);
      previous = count;
    }
    previous = Infinity;
    for (let available = 0; available <= 900; available += 1) {
      const count = fit(available, "compact").length;
      expect(count).toBeLessThanOrEqual(previous);
      previous = count;
    }
  });

  it("always hides a prefix of the priority order", () => {
    const order = [...TOOLBAR_SECTIONS]
      .sort((a, b) => a.priority - b.priority)
      .map((section) => section.id);
    for (let available = 0; available <= 900; available += 7) {
      for (const mode of ["full", "compact"] as const) {
        const hidden = fit(available, mode);
        expect(hidden).toEqual(order.slice(0, hidden.length));
      }
    }
  });

  it("compact hides at least as much as full for the same room", () => {
    for (let available = 0; available <= 900; available += 3) {
      expect(fit(available, "compact").length).toBeGreaterThanOrEqual(
        fit(available, "full").length,
      );
    }
  });

  it("hides every section when the column has no room at all", () => {
    for (const mode of ["full", "compact"] as const) {
      expect(fit(0, mode)).toHaveLength(TOOLBAR_SECTIONS.length);
      expect(fit(-50, mode)).toHaveLength(TOOLBAR_SECTIONS.length);
    }
  });

  it("copes with a section that measures zero or negative", () => {
    const flat = { ...widths, insert: 0, math: -20 };
    // A negative width counts as zero, so only the rules and the others count.
    expect(fit(2000, "full", flat)).toEqual([]);
    const needed = 120 + 200 + 130 + 4 * 13;
    expect(fit(needed, "full", flat)).toEqual([]);
    // One short: insert goes, but its zero width does not pay for the ⋯
    // button, so lists goes too.
    expect(fit(needed - 1, "full", flat)).toEqual(["insert", "lists"]);
  });

  it("copes with every section measuring zero before the first layout", () => {
    const zero: Record<SectionId, number> = {
      para: 0,
      chars: 0,
      lists: 0,
      math: 0,
      insert: 0,
    };
    // Only the rules remain: 4 x 13 = 52.
    expect(fit(52, "full", zero)).toEqual([]);
    expect(fit(120, "compact", zero)).toEqual([]);
  });

  it("does not depend on the order the widths were written in", () => {
    const shuffled: Record<SectionId, number> = {
      insert: 160,
      math: 90,
      lists: 130,
      chars: 200,
      para: 120,
    };
    for (const available of [100, 300, 500, 700]) {
      expect(fit(available, "full", shuffled)).toEqual(fit(available));
    }
  });

  it("does not change its input", () => {
    const frozen = Object.freeze({ ...widths });
    expect(() => fit(300, "full", frozen)).not.toThrow();
  });

  it("is stable for a width that grows by one unit size (a UI size change)", () => {
    const bigger = Object.fromEntries(
      Object.entries(widths).map(([id, width]) => [id, width * 1.15]),
    ) as Record<SectionId, number>;
    // The same room hides at least as many sections at a larger UI size.
    for (const available of [300, 500, 700]) {
      expect(fit(available, "full", bigger).length).toBeGreaterThanOrEqual(
        fit(available).length,
      );
    }
  });
});

// covers: AC-24
describe("what each mode draws and lists", () => {
  it("full draws every tool of every section", () => {
    const drawn = TOOLBAR_SECTIONS.flatMap((section) =>
      sectionTools(section, "full"),
    );
    const all = TOOLBAR_SECTIONS.flatMap((section) => [...section.tools]);
    expect(drawn).toEqual(all);
  });

  it("compact draws every tool but the full only ones, in the same order", () => {
    for (const section of TOOLBAR_SECTIONS) {
      expect(sectionTools(section, "compact")).toEqual(
        section.tools.filter((tool) => !FULL_ONLY.has(tool)),
      );
    }
  });

  it("keeps the full only set to exactly the eight tools of AC-24", () => {
    expect([...FULL_ONLY].sort()).toEqual(
      [
        "super",
        "sub",
        "term",
        "outdent",
        "indent",
        "footnote",
        "pagebreak",
        "outline",
      ].sort(),
    );
  });

  it("puts every full only tool in some section so the bar can draw it", () => {
    const all = new Set(TOOLBAR_SECTIONS.flatMap((section) => section.tools));
    for (const tool of FULL_ONLY) expect(all.has(tool)).toBe(true);
  });

  it("lists nothing twice in the more menu, whatever is hidden", () => {
    const ids = TOOLBAR_SECTIONS.map((section) => section.id);
    for (let mask = 0; mask < 1 << ids.length; mask += 1) {
      const hidden = ids.filter((_, index) => mask & (1 << index));
      for (const mode of ["full", "compact"] as const) {
        const plan = morePlan(hidden, mode);
        const tools = [
          ...plan.sections.flatMap((section) => section.tools),
          ...plan.rest,
        ];
        expect(new Set(tools).size).toBe(tools.length);
        // A tool the bar does not draw is always reachable from the menu.
        const drawn = TOOLBAR_SECTIONS.filter(
          (section) => !hidden.includes(section.id),
        ).flatMap((section) => sectionTools(section, mode));
        const all = TOOLBAR_SECTIONS.flatMap((section) => [...section.tools]);
        for (const tool of all) {
          expect(
            drawn.includes(tool) || tools.includes(tool),
            `${tool} with ${hidden.join(",")} in ${mode}`,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps code block and date out of every section", () => {
    const all = TOOLBAR_SECTIONS.flatMap((section) => [...section.tools]);
    expect(all).not.toContain("code-block");
    expect(all).not.toContain("date");
    expect(morePlan(["insert"], "full").rest).toEqual(["code-block", "date"]);
  });

  it("lists a hidden section's whole tool set, even in compact", () => {
    const plan = morePlan(["chars"], "compact");
    expect(plan.sections[0]?.tools).toEqual([...TOOLBAR_SECTIONS[1]!.tools]);
    // super and sub are already in the section, so rest does not repeat them.
    expect(plan.rest).not.toContain("super");
    expect(plan.rest).not.toContain("sub");
    expect(plan.rest).toContain("term");
  });

  it("returns a fresh plan each time", () => {
    const first = morePlan([], "compact");
    first.rest.push("bold");
    expect(morePlan([], "compact").rest).not.toContain("bold");
  });
});

describe("paragraphStyleOf edge cases", () => {
  it("reads an empty line as plain", () => {
    expect(paragraphStyleOf("")).toBe("plain");
    expect(paragraphStyleOf("   ")).toBe("plain");
  });

  it("needs a space after the marks", () => {
    expect(paragraphStyleOf("=")).toBe("plain");
    expect(paragraphStyleOf("= ")).toBe("heading-1");
    expect(paragraphStyleOf("-x")).toBe("plain");
    expect(paragraphStyleOf("+x")).toBe("plain");
    expect(paragraphStyleOf("/x")).toBe("plain");
    expect(paragraphStyleOf("1.x")).toBe("plain");
  });

  it("reads headings by their level and a heading of five or more as more", () => {
    expect(paragraphStyleOf("== Dwa")).toBe("heading-2");
    expect(paragraphStyleOf("===== Pięć")).toBe("heading-more");
    expect(paragraphStyleOf("=\tTab")).toBe("heading-1");
  });

  it("reads an indented list item and a numbered item with several digits", () => {
    expect(paragraphStyleOf("    - zagnieżdżony")).toBe("bullet");
    expect(paragraphStyleOf("\t+ krok")).toBe("numbered");
    expect(paragraphStyleOf("12. dwanaście")).toBe("numbered");
    expect(paragraphStyleOf("  / Term: opis")).toBe("term");
  });

  it("does not take a mark inside the line for a style", () => {
    expect(paragraphStyleOf("tekst = coś")).toBe("plain");
    expect(paragraphStyleOf("a - b")).toBe("plain");
  });
});
