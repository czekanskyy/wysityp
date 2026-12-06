import { describe, expect, it } from "vitest";
import type { FileRefs, NoteRefs, TypstCompletion } from "../bindings";
import { classifySpans } from "./spans";
import {
  SPACE_KEYWORDS,
  computeAcceptance,
  detectTrigger,
  localLabelChanges,
  slugifyLabel,
  suggestAt,
  type SuggestData,
} from "./suggest";
import { escapeSnippetBraces, snippetsForLocale } from "./suggestSnippets";
import type { SymbolEntry } from "./symbols";

const SAMPLE_COMPLETIONS: TypstCompletion[] = [
  {
    name: "figure",
    scope: "global",
    kind: "func",
    signature: "(body, caption:, …)",
    docs: "A figure with an optional caption.",
  },
  {
    name: "table",
    scope: "global",
    kind: "func",
    signature: "(columns:, ..children)",
    docs: "A table of items.",
  },
  {
    name: "image",
    scope: "global",
    kind: "func",
    signature: "(source, width:)",
    docs: "A raster or vector graphic.",
  },
  {
    name: "emph",
    scope: "global",
    kind: "func",
    signature: "(body)",
    docs: "Emphasizes content.",
  },
  {
    name: "int",
    scope: "global",
    kind: "type",
    signature: "(value)",
    docs: "A whole number.",
  },
  {
    name: "content",
    scope: "global",
    kind: "type",
    signature: "",
    docs: "A piece of document content.",
  },
  {
    name: "calc",
    scope: "global",
    kind: "module",
    signature: "",
    docs: "",
  },
  {
    name: "sym",
    scope: "global",
    kind: "module",
    signature: "",
    docs: "",
  },
  {
    name: "calc.sin",
    scope: "global",
    kind: "func",
    signature: "(angle)",
    docs: "Calculates the sine of an angle.",
  },
  {
    name: "calc.pi",
    scope: "global",
    kind: "constant",
    signature: "",
    docs: "",
  },
  {
    name: "calc.e",
    scope: "global",
    kind: "constant",
    signature: "",
    docs: "",
  },
  {
    name: "red",
    scope: "global",
    kind: "constant",
    signature: "",
    docs: "",
  },
  {
    name: "frac",
    scope: "math",
    kind: "func",
    signature: "(num, denom)",
    docs: "A mathematical fraction.",
  },
  {
    name: "sqrt",
    scope: "math",
    kind: "func",
    signature: "(radicand)",
    docs: "Square root.",
  },
  {
    name: "hat",
    scope: "math",
    kind: "func",
    signature: "(base)",
    docs: "Accent hat.",
  },
  {
    name: "sin",
    scope: "math",
    kind: "operator",
    signature: "",
    docs: "",
  },
  {
    name: "lim",
    scope: "math",
    kind: "operator",
    signature: "",
    docs: "",
  },
  {
    name: "dif",
    scope: "math",
    kind: "operator",
    signature: "",
    docs: "",
  },
  {
    name: "quad",
    scope: "math",
    kind: "spacing",
    signature: "",
    docs: "",
  },
  {
    name: "wide",
    scope: "math",
    kind: "spacing",
    signature: "",
    docs: "",
  },
  ...[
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
    "break",
    "continue",
    "none",
    "auto",
    "true",
    "false",
  ].map((name) => ({
    name,
    scope: "keyword",
    kind: "keyword",
    signature: "",
    docs: "",
  })),
];

const SAMPLE_SYMBOLS: SymbolEntry[] = [
  {
    name: "alpha",
    glyph: "α",
    category: "greek",
    pl: ["alfa"],
    en: ["alpha"],
    latex: "alpha",
  },
  {
    name: "aleph",
    glyph: "ℵ",
    category: "sets",
    pl: ["alef"],
    en: ["aleph"],
    latex: "aleph",
  },
  {
    name: "alt.extra",
    glyph: "⎇",
    category: null,
    pl: [],
    en: [],
    latex: null,
  },
  {
    name: "delta",
    glyph: "δ",
    category: "greek",
    pl: ["delta"],
    en: ["delta"],
    latex: "delta",
  },
  {
    name: "Delta",
    glyph: "Δ",
    category: "greek",
    pl: ["delta"],
    en: ["Delta"],
    latex: "Delta",
  },
  {
    name: "lt.eq",
    glyph: "≤",
    category: "rel",
    pl: ["mniejsze równe"],
    en: ["less or equal"],
    latex: "leq",
  },
  {
    name: "arrow.r",
    glyph: "→",
    category: "arr",
    pl: ["strzałka w prawo"],
    en: ["right arrow"],
    latex: "rightarrow",
  },
  {
    name: "arrow.l",
    glyph: "←",
    category: "arr",
    pl: ["strzałka w lewo"],
    en: ["left arrow"],
    latex: "leftarrow",
  },
];

function dataWith(over: Partial<SuggestData> = {}): SuggestData {
  return {
    completions: SAMPLE_COMPLETIONS,
    symbols: SAMPLE_SYMBOLS,
    recentSymbols: [],
    locale: "pl",
    ...over,
  };
}

function triggerAt(sourceWithCaret: string, explicit = false) {
  const pos = sourceWithCaret.indexOf("|");
  if (pos < 0) throw new Error("missing | caret marker");
  const source = sourceWithCaret.slice(0, pos) + sourceWithCaret.slice(pos + 1);
  const spans = classifySpans(source, 0, source.length).spans;
  return detectTrigger(source, pos, spans, explicit);
}

// covers: spec 0014 AC-1, AC-2, AC-3, AC-4
describe("detectTrigger", () => {
  it("suppresses strings, raw blocks, and comments for both auto and manual triggers", () => {
    for (const sample of [
      '#link("https://#fig|")',
      "`#fig|`",
      "```\n#fig|\n```",
      "// #fig|",
      "/* #fig| */",
      '$"\\al|"$',
    ]) {
      expect(triggerAt(sample, false), `auto ${sample}`).toBeNull();
      expect(triggerAt(sample, true), `manual ${sample}`).toBeNull();
    }
  });

  it("respects odd vs even backslash escapes for # and @ in markup and math", () => {
    expect(triggerAt("\\#f|", false)).toBeNull();
    expect(triggerAt("\\#|", true)).toBeNull();
    expect(triggerAt("$\\#f|$", false)).toBeNull();
    expect(triggerAt("\\@x|", false)).toBeNull();
    expect(triggerAt("\\@|", true)).toBeNull();

    const evenHash = triggerAt("\\\\#f|", false);
    expect(evenHash?.kind).toBe("hash");
    expect(evenHash?.query).toBe("f");

    const evenAt = triggerAt("\\\\@ref|", false);
    expect(evenAt?.kind).toBe("ref");
    expect(evenAt?.query).toBe("ref");
  });

  it("handles bare # vs #prefix, keeps #se/#set/#if as hash, and detects dotted calc./sym.", () => {
    expect(triggerAt("#|", false)).toBeNull();
    expect(triggerAt("#|", true)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 1,
      query: "",
    });
    expect(triggerAt("#f|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 2,
      query: "f",
    });
    expect(triggerAt("#se|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 3,
      query: "se",
    });
    expect(triggerAt("#set|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 4,
      query: "set",
    });
    expect(triggerAt("#if|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 3,
      query: "if",
    });
    expect(triggerAt("#calc.|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 6,
      dottedScope: "calc",
      query: "",
    });
    expect(triggerAt("#sym.al|", false)).toMatchObject({
      kind: "hash",
      from: 1,
      to: 7,
      dottedScope: "sym",
      query: "al",
    });
  });

  it("uses 2+ char threshold in code expressions not prefixed by #", () => {
    expect(triggerAt("#{ f| }", false)).toBeNull();
    expect(triggerAt("#{ fi| }", false)).toMatchObject({
      kind: "code",
      query: "fi",
    });
    expect(triggerAt("#{ calc.| }", false)).toMatchObject({
      kind: "code",
      dottedScope: "calc",
      query: "",
    });
    expect(triggerAt("#{ f| }", true)).toMatchObject({
      kind: "code",
      query: "f",
    });
  });

  it("enforces 2+ letter math threshold and LaTeX \\name rules while blocking \\\\, \\\\alpha, \\ , \\$", () => {
    expect(triggerAt("$x|$", false)).toBeNull();
    expect(triggerAt("$x|$", true)).toMatchObject({ kind: "math", query: "x" });
    expect(triggerAt("$al|$", false)).toMatchObject({
      kind: "math",
      query: "al",
    });
    expect(triggerAt("$arrow.|$", false)).toMatchObject({
      kind: "math",
      query: "arrow.",
    });
    expect(triggerAt("$\\a|$", false)).toMatchObject({
      kind: "latex",
      from: 1,
      to: 3,
      query: "a",
    });
    expect(triggerAt("$\\Delta|$", false)).toMatchObject({
      kind: "latex",
      query: "Delta",
    });
    expect(triggerAt("$\\\\|$", false)).toBeNull();
    expect(triggerAt("$\\\\|$", true)).toBeNull();
    expect(triggerAt("$\\\\alpha|$", false)).toBeNull();
    expect(triggerAt("$\\\\alpha|$", true)).toBeNull();
    expect(triggerAt("$\\ |$", false)).toBeNull();
    expect(triggerAt("$\\ |$", true)).toBeNull();
    expect(triggerAt("$\\$|$", false)).toBeNull();
    expect(triggerAt("$\\$|$", true)).toBeNull();
    // After `\\ ` (line break + space), normal math triggers again
    expect(triggerAt("$\\\\ al|$", false)).toMatchObject({
      kind: "math",
      query: "al",
    });
  });

  it("never auto opens on plain prose or / and ignores emails while triggering @ at boundaries", () => {
    expect(triggerAt("Zwykły tekst|", false)).toBeNull();
    expect(triggerAt("Zwykły /|", false)).toBeNull();
    expect(triggerAt("Zwykły /fig|", false)).toBeNull();
    expect(triggerAt("Zwykły tekst|", true)).toMatchObject({
      kind: "prose",
      leadingHash: true,
    });
    expect(triggerAt("student@pwr.edu.pl|", false)).toBeNull();
    expect(triggerAt("student@|", false)).toBeNull();
    expect(triggerAt("Zobacz @|", false)).toMatchObject({
      kind: "ref",
      query: "",
    });
    expect(triggerAt("(@sec|", false)).toMatchObject({
      kind: "ref",
      query: "sec",
    });
    expect(triggerAt("$@|$", false)).toBeNull();
    expect(triggerAt("$@e|$", false)).toMatchObject({
      kind: "ref",
      query: "e",
    });
    expect(triggerAt("$@|$", true)).toMatchObject({
      kind: "ref",
      query: "",
    });
  });
});

// covers: spec 0014 AC-1, AC-2, AC-3, AC-4, AC-7
describe("suggestAt ranking", () => {
  it("ranks curated snippets ahead of functions/keywords, types/modules, and Polish aliases", () => {
    const exactFig = suggestAt(triggerAt("#figure|", false)!, dataWith());
    expect(exactFig[0]?.kind).toBe("snippet");
    expect(exactFig[0]?.label).toBe("figure");
    expect(exactFig[1]?.kind).toBe("func");
    expect(exactFig[1]?.label).toBe("figure");

    const aliasPolish = suggestAt(
      triggerAt("#twierdzenie|", false)!,
      dataWith({ locale: "pl" }),
    );
    expect(aliasPolish[0]?.id).toBe("snippet:markup:theorem");
    expect(aliasPolish[0]?.snippetTemplate).toContain("*Twierdzenie");

    const aliasEn = suggestAt(
      triggerAt("#theorem|", false)!,
      dataWith({ locale: "en" }),
    );
    expect(aliasEn[0]?.id).toBe("snippet:markup:theorem");
    expect(aliasEn[0]?.snippetTemplate).toContain("*Theorem");
  });

  it("completes dotted #calc. functions and constants and #sym. symbols with recent boost", () => {
    const calcAll = suggestAt(triggerAt("#calc.|", false)!, dataWith());
    expect(calcAll.map((item) => item.label)).toEqual([
      "calc.sin",
      "calc.e",
      "calc.pi",
    ]);

    const symRecent = suggestAt(
      triggerAt("#sym.al|", false)!,
      dataWith({ recentSymbols: ["aleph", "alpha"] }),
    );
    expect(symRecent[0]?.label).toBe("sym.aleph");
    expect(symRecent[1]?.label).toBe("sym.alpha");
  });

  it("boosts recent_symbols newest-first in math and matches Polish catalog words from 3+ letters", () => {
    const mathAl = suggestAt(
      triggerAt("$al|$", false)!,
      dataWith({ recentSymbols: ["aleph", "alpha"] }),
    );
    expect(mathAl[0]?.label).toBe("aleph");
    expect(mathAl[1]?.label).toBe("alpha");

    // 2 letters ("st") must not match Polish catalog word "strzałka"
    const twoLetters = suggestAt(triggerAt("$st|$", false)!, dataWith());
    expect(twoLetters.some((item) => item.label === "arrow.r")).toBe(false);

    // 3+ letters ("strz") matches Polish catalog word "strzałka"
    const threeLetters = suggestAt(triggerAt("$strz|$", false)!, dataWith());
    expect(threeLetters.some((item) => item.label === "arrow.r")).toBe(true);
  });

  it("ranks LaTeX aliases case-sensitively first (\\Delta ahead of \\delta) and maps \\leq and \\frac", () => {
    const upper = suggestAt(triggerAt("$\\Delta|$", false)!, dataWith());
    expect(upper[0]?.label).toBe("Delta");
    expect(upper[1]?.label).toBe("delta");

    const leq = suggestAt(triggerAt("$\\leq|$", false)!, dataWith());
    expect(leq[0]?.label).toBe("lt.eq");
    expect(leq[0]?.latexAlias).toBe("leq");

    const frac = suggestAt(triggerAt("$\\frac|$", false)!, dataWith());
    expect(frac[0]?.kind).toBe("snippet");
    expect(frac[0]?.label).toBe("frac");
  });

  it("offers 10 curated markup snippets with leading # on manual prose trigger", () => {
    const prosePl = suggestAt(triggerAt("Tekst |", true)!, dataWith());
    expect(prosePl).toHaveLength(10);
    expect(prosePl.every((item) => item.label.startsWith("#"))).toBe(true);
    expect(prosePl.every((item) => item.snippetTemplate?.startsWith("#"))).toBe(
      true,
    );
  });
});

// covers: spec 0014 AC-1, AC-2, AC-3, AC-6
describe("computeAcceptance and snippet escaping", () => {
  it("handles all 22 keywords, func/type parens, module dots, constants, and math symbols", () => {
    const emptyData = dataWith();

    // Statement/clause keywords append a space unless whitespace follows
    expect(SPACE_KEYWORDS.size).toBe(16);
    const letItem = suggestAt(triggerAt("#let|", false)!, emptyData)[0]!;
    expect(computeAcceptance("#let", 1, 4, [], letItem)).toMatchObject({
      insert: "let ",
      caret: 5,
    });
    expect(computeAcceptance("#let x", 1, 4, [], letItem)).toMatchObject({
      insert: "let",
      caret: 4,
    });

    // Plain literal keywords insert without space
    for (const kw of ["break", "continue", "none", "auto", "true", "false"]) {
      const item = suggestAt(triggerAt(`#${kw}|`, false)!, emptyData)[0]!;
      expect(
        computeAcceptance(`#${kw}`, 1, 1 + kw.length, [], item).insert,
      ).toBe(kw);
    }

    // Func and constructor type insert parens unless '(' already follows
    const emphItem = suggestAt(triggerAt("#emph|", false)!, emptyData)[0]!;
    expect(computeAcceptance("#emph", 1, 5, [], emphItem)).toMatchObject({
      insert: "emph()",
      caret: 6,
    });
    expect(computeAcceptance("#emph(x)", 1, 5, [], emphItem)).toMatchObject({
      insert: "emph",
      caret: 5,
    });

    const intItem = suggestAt(triggerAt("#int|", false)!, emptyData)[0]!;
    expect(computeAcceptance("#int", 1, 4, [], intItem)).toMatchObject({
      insert: "int()",
      caret: 5,
    });

    const contentItem = suggestAt(
      triggerAt("#content|", false)!,
      emptyData,
    )[0]!;
    expect(computeAcceptance("#content", 1, 8, [], contentItem)).toMatchObject({
      insert: "content",
      caret: 8,
    });

    // Module inserts dot and sets retrigger
    const calcItem = suggestAt(triggerAt("#calc|", false)!, emptyData)[0]!;
    expect(computeAcceptance("#calc", 1, 5, [], calcItem)).toMatchObject({
      insert: "calc.",
      caret: 6,
      retrigger: true,
    });
    expect(computeAcceptance("#calc.sin", 1, 5, [], calcItem)).toMatchObject({
      insert: "calc",
      caret: 6,
      retrigger: true,
    });

    // Constant inserts plain name
    const piItem = suggestAt(triggerAt("#calc.pi|", false)!, emptyData)[0]!;
    expect(computeAcceptance("#calc.pi", 1, 8, [], piItem)).toMatchObject({
      insert: "calc.pi",
      caret: 8,
      retrigger: false,
    });

    // Math operator and spacing insert plain name
    const sinItem = suggestAt(triggerAt("$sin|$", false)!, emptyData).find(
      (i) => i.label === "sin",
    )!;
    expect(computeAcceptance("$sin$", 1, 4, [], sinItem)).toMatchObject({
      insert: "sin",
      caret: 4,
    });

    // Math symbol inside unclosed `$` inserts Typst name and records symbol
    const alphaItem = suggestAt(triggerAt("$al|", false)!, emptyData).find(
      (i) => i.label === "alpha",
    )!;
    expect(computeAcceptance("$al", 1, 3, [], alphaItem)).toMatchObject({
      insert: "alpha",
      caret: 6,
      recordSymbol: "alpha",
    });
  });

  it("escapes literal braces outside ${...} snippet placeholders", () => {
    expect(escapeSnippetBraces("#{ let x = ${1:1} }${0}")).toBe(
      "#\\{ let x = ${1:1} \\}${0}",
    );
    expect(snippetsForLocale("pl")).toHaveLength(20);
    expect(snippetsForLocale("en")).toHaveLength(20);
  });
});

// covers: spec 0014 AC-9, AC-10
describe("slugifyLabel, localLabelChanges, and 4-tier @ ranking", () => {
  it("folds Polish diacritics, strips apostrophes, prefixes figures, enforces 40 chars, and deduplicates", () => {
    const empty = new Set<string>();
    expect(slugifyLabel("Twierdzenie o całce", "heading", empty)).toBe(
      "twierdzenie-o-calce",
    );
    expect(slugifyLabel("Cauchy's theorem", "heading", empty)).toBe(
      "cauchys-theorem",
    );
    expect(slugifyLabel("Wykres funkcji f(x)", "figure", empty)).toBe(
      "fig-wykres-funkcji-f-x",
    );
    expect(slugifyLabel("fig-already", "figure", empty)).toBe("fig-already");
    expect(slugifyLabel("   !!! ", "heading", empty)).toBe("sec");
    expect(slugifyLabel("", "figure", empty)).toBe("fig");

    const longTitle =
      "Bardzo długi tytuł rozdziału o szeregach Fouriera i transformacji Laplacea";
    const slug = slugifyLabel(longTitle, "heading", empty);
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug).toMatch(/^[a-z0-9-]+$/);

    const taken = new Set([slug, `${slug.slice(0, 38).replace(/-+$/, "")}-2`]);
    const next = slugifyLabel(longTitle, "heading", taken);
    expect(next.length).toBeLessThanOrEqual(40);
    expect(next.endsWith("-3")).toBe(true);
    expect(taken.has(next)).toBe(false);

    expect(
      slugifyLabel("Wstęp", "heading", new Set(["wstep", "wstep-2"])),
    ).toBe("wstep-3");
  });

  it("produces sorted ChangeSpecs for targets above and below the caret and avoids double spaces", () => {
    // Target above caret with Polish UTF-8 characters and CRLF
    const above = "= Łódź\r\n\r\nZobacz @";
    const insertByteAbove = new TextEncoder().encode("= Łódź").length;
    const fromAbove = above.indexOf("@");
    const editAbove = localLabelChanges(
      above,
      fromAbove,
      fromAbove + 1,
      insertByteAbove,
      "lodz",
    );
    expect(editAbove.changes).toEqual([
      { from: 6, to: 6, insert: " <lodz>" },
      { from: fromAbove, to: fromAbove + 1, insert: "@lodz" },
    ]);
    expect(editAbove.caret).toBe(fromAbove + " <lodz>".length + "@lodz".length);

    // Target below caret
    const below = "Zobacz @\r\n\r\n= Całka\r\n";
    const insertByteBelow = new TextEncoder().encode(
      "Zobacz @\r\n\r\n= Całka",
    ).length;
    const fromBelow = below.indexOf("@");
    const editBelow = localLabelChanges(
      below,
      fromBelow,
      fromBelow + 1,
      insertByteBelow,
      "calka",
    );
    expect(editBelow.changes).toEqual([
      { from: fromBelow, to: fromBelow + 1, insert: "@calka" },
      {
        from: below.indexOf("\r\n", fromBelow + 5),
        to: below.indexOf("\r\n", fromBelow + 5),
        insert: " <calka>",
      },
    ]);
    expect(editBelow.caret).toBe(fromBelow + "@calka".length);

    // Whitespace already precedes insertPos -> no extra leading space
    const spaced = "= Tytuł \nZobacz @";
    const editSpaced = localLabelChanges(
      spaced,
      spaced.indexOf("@"),
      spaced.indexOf("@") + 1,
      new TextEncoder().encode("= Tytuł ").length,
      "tytul",
    );
    expect(editSpaced.changes[0]).toEqual({
      from: 8,
      to: 8,
      insert: "<tytul>",
    });
  });

  it("ranks @ suggestions in four strict tiers with inclusive self-exclusion, Polish folding, and pathsMatch", () => {
    const source = "= Wstęp <sec-a>\n= Całka oznaczona\n= Bieżący @";
    const enc = new TextEncoder();
    const h2Start = enc.encode("= Wstęp <sec-a>\n").length;
    const h2End = enc.encode("= Wstęp <sec-a>\n= Całka oznaczona").length;
    const h3Start = enc.encode("= Wstęp <sec-a>\n= Całka oznaczona\n").length;
    const h3End = enc.encode(source).length;

    const noteRefs: NoteRefs = {
      targets: [
        {
          kind: "heading",
          label: "sec-a",
          title: "Wstęp",
          file: "notes/main.typ",
          line: 1,
          start_byte: 0,
          end_byte: h2Start - 1,
          insert_byte: null,
        },
        {
          kind: "heading",
          label: null,
          title: "Całka oznaczona",
          file: "notes/main.typ",
          line: 2,
          start_byte: h2Start,
          end_byte: h2End,
          insert_byte: h2End,
        },
        {
          kind: "heading",
          label: null,
          title: "Bieżący",
          file: "notes/main.typ",
          line: 3,
          start_byte: h3Start,
          end_byte: h3End,
          insert_byte: h3End,
        },
      ],
      linked_files: ["Common.typ"],
    };

    const workspaceRefs: FileRefs[] = [
      {
        // Active file on disk must be skipped via pathsMatch
        path: "notes/MAIN.typ",
        targets: [
          {
            kind: "heading",
            label: "sec-a",
            title: "Wstęp",
            file: "notes/MAIN.typ",
            line: 1,
            start_byte: null,
            end_byte: null,
            insert_byte: null,
          },
        ],
      },
      {
        // Other folder file (tier 4)
        path: "other.typ",
        targets: [
          {
            kind: "label",
            label: "aaa-other",
            title: "Inny plik",
            file: "other.typ",
            line: 4,
            start_byte: null,
            end_byte: null,
            insert_byte: null,
          },
        ],
      },
      {
        // Linked file matched case-insensitively with pathsMatch (tier 3)
        path: "common.typ",
        targets: [
          {
            kind: "label",
            label: "zzz-linked",
            title: "Wspólny",
            file: "common.typ",
            line: 2,
            start_byte: null,
            end_byte: null,
            insert_byte: null,
          },
        ],
      },
    ];

    const trig = detectTrigger(source, source.length, [], false)!;
    expect(trig.kind).toBe("ref");

    const all = suggestAt(
      trig,
      dataWith({
        noteRefs,
        workspaceRefs,
        activePath: "notes/main.typ",
        source,
      }),
    );

    // Self-excluded `= Bieżący @` (caret_byte == end_byte), no duplicate `sec-a`,
    // strict tier order: current label -> current unlabelled -> linked -> other.
    expect(all.map((item) => item.label)).toEqual([
      "@sec-a",
      "@calka-oznaczona",
      "@zzz-linked",
      "@aaa-other",
    ]);
    expect(all[1]?.autoLabel).toEqual({
      slug: "calka-oznaczona",
      insertByte: h2End,
      line: 2,
    });
    expect(all[2]?.sourceFile).toBe("common.typ");
    expect(all[2]?.autoLabel).toBeUndefined();
    expect(all[3]?.sourceFile).toBe("other.typ");
    expect(all[3]?.autoLabel).toBeUndefined();

    // Polish folding search on `@calk` matches `Całka oznaczona`.
    const querySource = `${source}calk`;
    const queryTrig = detectTrigger(
      querySource,
      querySource.length,
      [],
      false,
    )!;
    const filtered = suggestAt(
      queryTrig,
      dataWith({
        noteRefs,
        workspaceRefs,
        activePath: "notes/main.typ",
        source: querySource,
      }),
    );
    expect(filtered.map((item) => item.label)).toEqual(["@calka-oznaczona"]);
  });
});
