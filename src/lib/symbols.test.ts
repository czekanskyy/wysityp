import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SymbolInfo } from "../bindings";

vi.mock("./api", () => ({
  api: { listSymbols: vi.fn() },
}));

import { api } from "./api";
import {
  SYMBOL_CATALOG,
  SYMBOL_CATEGORIES,
  SYMBOL_SEARCH_LIMIT,
  categorySymbols,
  codePointLabel,
  joinCatalog,
  pushRecentSymbol,
  recentSymbols,
  RECENT_SYMBOLS_LIMIT,
  searchSymbols,
} from "./symbols";

const listSymbols = vi.mocked(api.listSymbols);

const GLYPHS: Record<string, string> = {
  alpha: "α",
  Alpha: "Α",
  integral: "∫",
  "integral.double": "∬",
  "lt.eq": "≤",
  "arrow.r": "→",
  RR: "ℝ",
  "inter.serif": "∩︀",
};

/** Every catalog name plus a few the catalog does not know, in a fixed order. */
function engineList(): SymbolInfo[] {
  const names = [
    "Alpha",
    ...SYMBOL_CATALOG.symbols.map((entry) => entry.name),
    "integral.surf",
    "lt.eq.not",
    "arrow.r.long.squiggly",
    "inter.serif",
  ];
  return names.map((name, index) => ({
    name,
    glyph: GLYPHS[name] ?? String.fromCodePoint(0xe000 + index),
  }));
}

const entries = joinCatalog(engineList());

function names(found: { name: string }[]): string[] {
  return found.map((entry) => entry.name);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("symbol catalog", () => {
  // covers: AC-12 (spec 0013)
  it("lists the six tabs in order and uses every one", () => {
    expect(SYMBOL_CATALOG.categories).toEqual([...SYMBOL_CATEGORIES]);
    for (const category of SYMBOL_CATEGORIES) {
      expect(
        SYMBOL_CATALOG.symbols.some((entry) => entry.category === category),
      ).toBe(true);
    }
  });

  // covers: AC-12 (spec 0013)
  it("holds each symbol once with a known category and lower case words", () => {
    const seen = new Set<string>();
    for (const entry of SYMBOL_CATALOG.symbols) {
      expect(seen.has(entry.name), entry.name).toBe(false);
      seen.add(entry.name);
      expect(SYMBOL_CATEGORIES as readonly string[]).toContain(entry.category);
      expect(entry.pl.length + entry.en.length).toBeGreaterThan(0);
      for (const word of [...entry.pl, ...entry.en]) {
        expect(word, entry.name).toBe(word.toLocaleLowerCase("pl"));
        expect(word.trim(), entry.name).toBe(word);
      }
      if (entry.latex !== undefined) {
        expect(entry.latex, entry.name).toMatch(/^[A-Za-z]+$/u);
      }
    }
  });

  // covers: AC-12 (spec 0013)
  it("uses the corrected prototype names and keeps the wrong ones out", () => {
    const listed = new Set(SYMBOL_CATALOG.symbols.map((entry) => entry.name));
    for (const name of [
      "plus.o",
      "times.o",
      "partial",
      "inter",
      "planck",
      "chevron.l",
      "chevron.r",
    ]) {
      expect(listed.has(name), name).toBe(true);
    }
    for (const name of [
      "plus.circle",
      "times.circle",
      "diff",
      "sqrt",
      "sect",
      "planck.reduce",
      "angle.l",
      "angle.r",
    ]) {
      expect(listed.has(name), name).toBe(false);
    }
  });

  it("puts infinity, partial, and nabla once, in the analysis tab", () => {
    for (const name of ["infinity", "partial", "nabla"]) {
      const found = SYMBOL_CATALOG.symbols.filter(
        (entry) => entry.name === name,
      );
      expect(found).toHaveLength(1);
      expect(found[0].category).toBe("misc");
    }
  });
});

describe("joinCatalog", () => {
  // covers: AC-12 (spec 0013)
  it("keeps engine order and joins catalog data by name", () => {
    expect(entries.map((entry) => entry.name)).toEqual(
      engineList().map((info) => info.name),
    );
    expect(entries.find((entry) => entry.name === "alpha")).toEqual({
      name: "alpha",
      glyph: "α",
      category: "greek",
      pl: ["alfa"],
      en: ["alpha"],
      latex: "alpha",
    });
  });

  it("gives a symbol outside the catalog no tab and no words", () => {
    expect(entries.find((entry) => entry.name === "integral.surf")).toEqual({
      name: "integral.surf",
      glyph: expect.any(String),
      category: null,
      pl: [],
      en: [],
      latex: null,
    });
  });
});

describe("searchSymbols", () => {
  // covers: AC-5 (spec 0013)
  it("ranks the exact name first", () => {
    const found = searchSymbols(entries, "alpha");
    expect(found[0].name).toBe("alpha");
    expect(names(found)).toContain("Alpha");
  });

  // covers: AC-5 (spec 0013)
  it("finds the integral by a Polish word with or without diacritics", () => {
    expect(names(searchSymbols(entries, "calka"))).toContain("integral");
    expect(names(searchSymbols(entries, "całka"))).toContain("integral");
    expect(names(searchSymbols(entries, "CAŁKA"))).toContain("integral");
  });

  // covers: AC-5 (spec 0013)
  it("finds the arrows by strzalka", () => {
    const found = names(searchSymbols(entries, "strzalka"));
    expect(found).toContain("arrow.r");
    expect(found).toContain("arrow.l");
    expect(found.every((name) => /^(arrow|harpoon)\./u.test(name))).toBe(true);
  });

  // covers: AC-5 (spec 0013)
  it("finds lt.eq by its LaTeX name with or without a backslash", () => {
    expect(searchSymbols(entries, "\\leq")[0].name).toBe("lt.eq");
    expect(searchSymbols(entries, "leq")[0].name).toBe("lt.eq");
  });

  // covers: AC-5 (spec 0013)
  it("finds a symbol by its glyph and RR by its name", () => {
    expect(searchSymbols(entries, "α")[0].name).toBe("alpha");
    expect(searchSymbols(entries, "Α")[0].name).toBe("Alpha");
    expect(searchSymbols(entries, "RR")[0].name).toBe("RR");
  });

  it("finds English words and names outside the catalog", () => {
    expect(names(searchSymbols(entries, "less or"))).toContain("lt.eq");
    expect(names(searchSymbols(entries, "surf"))).toEqual(["integral.surf"]);
  });

  // covers: AC-5 (spec 0013)
  it("ranks exact, then name prefix, then word or LaTeX, then substring", () => {
    const ranked = joinCatalog(
      [
        { name: "xabc", glyph: "1" },
        { name: "zzz", glyph: "2" },
        { name: "yyy", glyph: "3" },
        { name: "abc.long", glyph: "4" },
        { name: "abc", glyph: "5" },
      ],
      {
        categories: [...SYMBOL_CATEGORIES],
        symbols: [
          { name: "zzz", category: "misc", pl: ["ąbc słowo"], en: [] },
          { name: "yyy", category: "misc", pl: [], en: [], latex: "abcd" },
        ],
      },
    );
    expect(names(searchSymbols(ranked, "abc"))).toEqual([
      "abc",
      "abc.long",
      "zzz",
      "yyy",
      "xabc",
    ]);
  });

  // covers: AC-5 (spec 0013)
  it("returns nothing for a blank query or a lone backslash", () => {
    expect(searchSymbols(entries, "")).toEqual([]);
    expect(searchSymbols(entries, "   ")).toEqual([]);
    expect(searchSymbols(entries, "\\")).toEqual([]);
  });

  // covers: AC-5 (spec 0013)
  it("matches a glyph by its exact letter case only", () => {
    const greek = joinCatalog([
      { name: "sigma", glyph: "σ" },
      { name: "Sigma", glyph: "Σ" },
    ]);
    expect(names(searchSymbols(greek, "Σ"))).toEqual(["Sigma"]);
    expect(names(searchSymbols(greek, "σ"))).toEqual(["sigma"]);
  });

  // covers: AC-5 (spec 0013), build note on letter case
  it("ranks the exact name with the same letter case before the other case", () => {
    expect(names(searchSymbols(entries, "Alpha")).slice(0, 2)).toEqual([
      "Alpha",
      "alpha",
    ]);
    expect(names(searchSymbols(entries, "alpha")).slice(0, 2)).toEqual([
      "alpha",
      "Alpha",
    ]);
  });

  // covers: AC-5 (spec 0013)
  it("ignores spaces around the query and the case of a LaTeX name", () => {
    expect(searchSymbols(entries, "  alpha  ")[0].name).toBe("alpha");
    expect(searchSymbols(entries, " α ")[0].name).toBe("alpha");
    expect(searchSymbols(entries, "\\LEQ")[0].name).toBe("lt.eq");
  });

  // covers: AC-5 (spec 0013)
  it("folds Polish letters in the query and in the catalog words alike", () => {
    const folded = joinCatalog([{ name: "zzz", glyph: "1" }], {
      categories: [...SYMBOL_CATEGORIES],
      symbols: [{ name: "zzz", category: "misc", pl: ["żółć łąka"], en: [] }],
    });
    for (const query of ["żółć", "zolc", "ŻÓŁĆ", "zolc łą"]) {
      expect(names(searchSymbols(folded, query)), query).toEqual(["zzz"]);
    }
    expect(names(searchSymbols(folded, "łąka"))).toEqual([]);
  });

  // covers: AC-5 (spec 0013)
  it("finds a word by its start only, not by a word in its middle", () => {
    const words = joinCatalog([{ name: "zzz", glyph: "1" }], {
      categories: [...SYMBOL_CATEGORIES],
      symbols: [
        {
          name: "zzz",
          category: "rel",
          pl: ["mniejsze lub równe"],
          en: ["less or equal"],
        },
      ],
    });
    expect(names(searchSymbols(words, "mniejsze lub"))).toEqual(["zzz"]);
    expect(names(searchSymbols(words, "less"))).toEqual(["zzz"]);
    expect(searchSymbols(words, "rowne")).toEqual([]);
    expect(searchSymbols(words, "equal")).toEqual([]);
  });

  // covers: AC-5 (spec 0013), review 2026-12-05 minor 2
  it("ranks a LaTeX name with the same letter case first", () => {
    expect(searchSymbols(entries, "\\Delta")[0].name).toBe("Delta");
    expect(searchSymbols(entries, "\\delta")[0].name).toBe("delta");
    expect(searchSymbols(entries, "\\Rightarrow")[0].name).toBe(
      "arrow.r.double",
    );
    expect(searchSymbols(entries, "\\rightarrow")[0].name).toBe("arrow.r");
    expect(searchSymbols(entries, "\\De")[0].name).toBe("Delta");
    expect(names(searchSymbols(entries, "\\Delta"))).toContain("delta");
  });

  // covers: AC-5 (spec 0013)
  it("matches a LaTeX name by its start, with at most one leading backslash", () => {
    expect(names(searchSymbols(entries, "\\le"))).toContain("lt.eq");
    expect(searchSymbols(entries, "\\\\leq")).toEqual([]);
  });

  // covers: AC-5 (spec 0013)
  it("returns nothing for a zero or negative limit", () => {
    expect(searchSymbols(entries, "alpha", 0)).toEqual([]);
    expect(searchSymbols(entries, "alpha", -3)).toEqual([]);
  });

  // covers: AC-5 (spec 0013)
  it("caps the results at 140", () => {
    const many = joinCatalog(
      Array.from({ length: 300 }, (_, index) => ({
        name: `arrow.x${index}`,
        glyph: "→",
      })),
    );
    expect(SYMBOL_SEARCH_LIMIT).toBe(140);
    expect(searchSymbols(many, "arrow")).toHaveLength(140);
    expect(searchSymbols(many, "arrow", 7)).toHaveLength(7);
  });
});

describe("categorySymbols", () => {
  it("returns a tab in catalog order", () => {
    const greek = categorySymbols(entries, "greek");
    expect(greek[0].name).toBe("alpha");
    expect(names(greek)).toEqual(
      SYMBOL_CATALOG.symbols
        .filter((entry) => entry.category === "greek")
        .map((entry) => entry.name),
    );
    expect(names(greek)).not.toContain("Alpha");
  });

  it("returns nothing for an unknown tab and skips names the engine lacks", () => {
    expect(categorySymbols(entries, "recent")).toEqual([]);
    const withoutAlpha = entries.filter((entry) => entry.name !== "alpha");
    expect(names(categorySymbols(withoutAlpha, "greek"))[0]).toBe("beta");
  });
});

describe("codePointLabel", () => {
  // covers: AC-4 (spec 0013)
  it("writes upper case hex with at least four digits", () => {
    expect(codePointLabel("α")).toBe("U+03B1");
    expect(codePointLabel("+")).toBe("U+002B");
    expect(codePointLabel("𝔸")).toBe("U+1D538");
    expect(codePointLabel("∩︀")).toBe("U+2229 U+FE00");
  });
});

describe("loadSymbols", () => {
  async function freshModule() {
    vi.resetModules();
    const apiModule = await import("./api");
    const symbols = await import("./symbols");
    return { list: vi.mocked(apiModule.api.listSymbols), symbols };
  }

  // covers: AC-12 (spec 0013)
  it("asks Rust once and joins the catalog", async () => {
    const { list, symbols } = await freshModule();
    list.mockResolvedValue([{ name: "alpha", glyph: "α" }]);
    const first = await symbols.loadSymbols();
    const second = await symbols.loadSymbols();
    expect(list).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(first[0]).toMatchObject({ name: "alpha", category: "greek" });
  });

  it("asks again after a failed call", async () => {
    const { list, symbols } = await freshModule();
    list.mockRejectedValueOnce(new Error("no engine"));
    list.mockResolvedValueOnce([{ name: "RR", glyph: "ℝ" }]);
    await expect(symbols.loadSymbols()).rejects.toThrow("no engine");
    await expect(symbols.loadSymbols()).resolves.toMatchObject([
      { name: "RR", category: "sets" },
    ]);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("is not called by the pure helpers", () => {
    searchSymbols(entries, "alpha");
    categorySymbols(entries, "greek");
    expect(listSymbols).not.toHaveBeenCalled();
  });
});

// covers: spec 0013 AC-3 (Ostatnie from memory), D9
describe("recent symbols in memory", () => {
  it("puts the name first, drops its older copy, and caps at 14", () => {
    expect(RECENT_SYMBOLS_LIMIT).toBe(14);
    expect(pushRecentSymbol([], "alpha")).toEqual(["alpha"]);
    expect(pushRecentSymbol(["beta", "alpha", "RR"], "alpha")).toEqual([
      "alpha",
      "beta",
      "RR",
    ]);
    const full = Array.from({ length: 14 }, (_, index) => `s${index}`);
    const next = pushRecentSymbol(full, "alpha");
    expect(next).toHaveLength(14);
    expect(next[0]).toBe("alpha");
    expect(next).not.toContain("s13");
    expect(full).toHaveLength(14);
  });

  it("maps names to entries in their order and skips unknown names", () => {
    expect(
      names(recentSymbols(entries, ["lt.eq", "retired.name", "alpha"])),
    ).toEqual(["lt.eq", "alpha"]);
    expect(recentSymbols(entries, [])).toEqual([]);
  });
});
