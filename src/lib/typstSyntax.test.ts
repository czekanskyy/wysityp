import { describe, expect, it } from "vitest";

import { tokenizeTypst } from "./typstSyntax";

function pairs(source: string): [string, string][] {
  return tokenizeTypst(source).map((t) => [source.slice(t.from, t.to), t.cls]);
}

describe("tokenizeTypst", () => {
  it("highlights headings, comments, labels, references, and list markers", () => {
    const src = [
      "= Analiza matematyczna <sec:analiza>",
      "// komentarz liniowy",
      "/* blok /* zagnieżdżony */ koniec */",
      "- Zobacz @sec:analiza oraz https://typst.app",
    ].join("\n");

    const toks = pairs(src);
    expect(toks).toContainEqual(["=", "cm-syn-heading-mk"]);
    expect(toks).toContainEqual([" Analiza matematyczna ", "cm-syn-heading"]);
    expect(toks).toContainEqual(["<sec:analiza>", "cm-syn-lbl"]);
    expect(toks).toContainEqual(["// komentarz liniowy", "cm-syn-com"]);
    expect(toks).toContainEqual([
      "/* blok /* zagnieżdżony */ koniec */",
      "cm-syn-com",
    ]);
    expect(toks).toContainEqual(["-", "cm-syn-mk"]);
    expect(toks).toContainEqual(["@sec:analiza", "cm-syn-lbl"]);
    expect(toks).toContainEqual(["https://typst.app", "cm-syn-link"]);
  });

  it("highlights #set/#let/#show keywords, functions, named params, strings, numbers, and booleans", () => {
    const src = [
      '#set page(paper: "a4", margin: 2.5cm, numbering: auto)',
      "#let f(x) = calc.sin(x) + 1",
      "#table(columns: 2, fill: none)[A][B]",
    ].join("\n");

    const toks = pairs(src);
    expect(toks).toContainEqual(["#set", "cm-syn-kw"]);
    expect(toks).toContainEqual(["page", "cm-syn-fn"]);
    expect(toks).toContainEqual(["paper", "cm-syn-param"]);
    expect(toks).toContainEqual(['"a4"', "cm-syn-str"]);
    expect(toks).toContainEqual(["2.5cm", "cm-syn-num"]);
    expect(toks).toContainEqual(["auto", "cm-syn-bool"]);
    expect(toks).toContainEqual(["#let", "cm-syn-kw"]);
    expect(toks).toContainEqual(["calc.sin", "cm-syn-fn"]);
    expect(toks).toContainEqual(["#table", "cm-syn-fn"]);
    expect(toks).toContainEqual(["columns", "cm-syn-param"]);
    expect(toks).toContainEqual(["none", "cm-syn-bool"]);
  });

  it("highlights inline and multiline math, symbols, functions, and raw fences", () => {
    const src = [
      "Wzór: $ sum_(i=1)^n frac(1, i^2) arrow.r pi $",
      "```python",
      "def x(): return 1",
      "```",
    ].join("\n");

    const toks = pairs(src);
    expect(toks).toContainEqual(["$", "cm-syn-math-delim"]);
    expect(toks).toContainEqual(["frac", "cm-syn-fn"]);
    expect(toks).toContainEqual(["arrow.r", "cm-syn-lbl"]);
    expect(toks).toContainEqual(["pi", "cm-syn-math"]);
    expect(toks).toContainEqual(["```", "cm-syn-mk"]);
    expect(toks).toContainEqual(["python", "cm-syn-lbl"]);
    expect(toks).toContainEqual(["\ndef x(): return 1\n", "cm-syn-raw"]);
  });

  it("emits strictly sorted, non-overlapping spans", () => {
    const src =
      "= Tytuł\n*pogrubienie* i _kursywa_ i `kod` oraz #if true [ok]\n$\n\talpha + 2\n$";
    const toks = tokenizeTypst(src);
    for (let i = 0; i < toks.length; i += 1) {
      expect(toks[i]!.to).toBeGreaterThan(toks[i]!.from);
      if (i > 0) {
        expect(toks[i]!.from).toBeGreaterThanOrEqual(toks[i - 1]!.to);
      }
    }
  });
});
