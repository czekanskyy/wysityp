import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileRefs, NoteRefs, TypstCompletion } from "../bindings";
import { api } from "./api";
import { classifySpans } from "./spans";
import {
  SPACE_KEYWORDS,
  SUGGEST_LIMIT,
  computeAcceptance,
  detectTrigger,
  loadTypstCompletions,
  localLabelChanges,
  remapByteOffset,
  remapNoteRefs,
  resetTypstCompletionsCache,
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

// covers: spec 0014 AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-8, AC-9, AC-10
describe("additional edge cases across triggers, ranking, acceptance, and refs", () => {
  afterEach(() => {
    resetTypstCompletionsCache();
    vi.restoreAllMocks();
  });

  it("triggers # inside math, keeps bare # before delimiters quiet, and handles #let and dotted sym. in code", () => {
    expect(triggerAt("$#f|$", false)).toMatchObject({
      kind: "hash",
      from: 2,
      to: 3,
      query: "f",
    });
    expect(triggerAt("$#calc.|$", false)).toMatchObject({
      kind: "hash",
      dottedScope: "calc",
      query: "",
    });
    expect(triggerAt("$#sym.al|$", false)).toMatchObject({
      kind: "hash",
      dottedScope: "sym",
      query: "al",
    });
    // Bare # followed by opening delimiters never auto-opens
    for (const sample of ["#[|", "#{|", "#(|", '#"|']) {
      expect(triggerAt(sample, false), sample).toBeNull();
    }
    // Inside `#let` code expression: 1 char stays quiet, 2+ chars opens `"code"`
    expect(triggerAt("#let x = f|", false)).toBeNull();
    expect(triggerAt("#let x = fi|", false)).toMatchObject({
      kind: "code",
      query: "fi",
    });
    expect(triggerAt("#{ sym.al| }", false)).toMatchObject({
      kind: "code",
      dottedScope: "sym",
      query: "al",
    });
  });

  it("keeps single math variables quiet, opens unclosed math spans, and checks even/odd slashes for LaTeX", () => {
    for (const v of ["$x|$", "$y|$", "$n|$"]) {
      expect(triggerAt(v, false), v).toBeNull();
    }
    // Unclosed math spans (e.g. autopair off)
    expect(triggerAt("$al|", false)).toMatchObject({
      kind: "math",
      from: 1,
      to: 3,
      query: "al",
    });
    expect(triggerAt("$\\leq|", false)).toMatchObject({
      kind: "latex",
      from: 1,
      to: 5,
      query: "leq",
    });
    // Even number of preceding backslashes (2 before `\alpha`) triggers LaTeX; odd (3) suppresses
    expect(triggerAt("$\\\\\\alpha|$", false)).toMatchObject({
      kind: "latex",
      from: 3,
      to: 9,
      query: "alpha",
    });
    expect(triggerAt("$\\\\\\\\alpha|$", false)).toBeNull();
  });

  it("triggers @ after every opening boundary and never treats emails as ref triggers", () => {
    for (const boundary of ["", " ", "\t", "(", "[", "{", ",", ";", ":", "$"]) {
      const sample = boundary === "$" ? `${boundary}@x|$` : `${boundary}@|`;
      expect(triggerAt(sample, false)?.kind, JSON.stringify(sample)).toBe(
        "ref",
      );
    }
    for (const email of [
      "jan@example.com|",
      "a.b@c.pl|",
      "user1@domain.org|",
    ]) {
      expect(triggerAt(email, false), `auto ${email}`).toBeNull();
      expect(triggerAt(email, true)?.kind, `manual ${email}`).not.toBe("ref");
    }
  });

  it("enforces strict # ranking tiers, matchRanges, Polish alias folding, and 50-item cap", () => {
    // Prefix tiers for `#c`: func/keyword prefix (`context`/`continue`) ahead of type/module/constant (`content`/`calc`)
    const cList = suggestAt(triggerAt("#c|", false)!, dataWith());
    const contextIdx = cList.findIndex((i) => i.label === "context");
    const contentIdx = cList.findIndex((i) => i.label === "content");
    const calcIdx = cList.findIndex((i) => i.label === "calc");
    expect(contextIdx).toBeGreaterThanOrEqual(0);
    expect(contentIdx).toBeGreaterThan(contextIdx);
    expect(calcIdx).toBeGreaterThan(contextIdx);
    expect(cList[contextIdx]?.matchRanges).toEqual([0, 1]);

    // Dotted `#calc.si` shifts matchRanges past `"calc."` (offset 5)
    const calcSin = suggestAt(triggerAt("#calc.si|", false)!, dataWith())[0]!;
    expect(calcSin.label).toBe("calc.sin");
    expect(calcSin.matchRanges).toEqual([5, 7]);

    // Polish diacritic folding matches snippet Polish labels/aliases from ASCII queries
    // and folds diacritics in direct suggestAt queries.
    expect(
      suggestAt(triggerAt("#wyrownanie|", false)!, dataWith())[0]?.id,
    ).toBe("snippet:markup:align");
    expect(suggestAt(triggerAt("#spis|", false)!, dataWith())[0]?.id).toBe(
      "snippet:markup:outline",
    );
    expect(
      suggestAt(
        {
          kind: "hash",
          from: 1,
          to: 9,
          query: "wyrównaj",
          prefix: "wyrównaj",
          dottedScope: null,
          explicit: false,
          leadingHash: false,
        },
        dataWith(),
      )[0]?.id,
    ).toBe("snippet:markup:align");
    expect(
      suggestAt(
        {
          kind: "hash",
          from: 1,
          to: 6,
          query: "dowód",
          prefix: "dowód",
          dottedScope: null,
          explicit: false,
          leadingHash: false,
        },
        dataWith(),
      )[0]?.id,
    ).toBe("snippet:markup:proof");

    // Cap at SUGGEST_LIMIT (50)
    const many: TypstCompletion[] = Array.from({ length: 80 }, (_, idx) => ({
      name: `fn${String(idx).padStart(2, "0")}`,
      scope: "global",
      kind: "func",
      signature: "(x)",
      docs: "",
    }));
    const capped = suggestAt(
      triggerAt("#fn|", false)!,
      dataWith({ completions: many }),
    );
    expect(capped).toHaveLength(SUGGEST_LIMIT);
  });

  it("ranks math tiers: recents > math snippets > math funcs/ops > catalog symbols > engine symbols", () => {
    const mathAl = suggestAt(
      triggerAt("$al|$", false)!,
      dataWith({ recentSymbols: [] }),
    );
    // Catalog symbol `aleph` / `alpha` ranks ahead of uncategorized engine symbol `alt.extra`
    const alphaIdx = mathAl.findIndex((i) => i.label === "alpha");
    const extraIdx = mathAl.findIndex((i) => i.label === "alt.extra");
    expect(alphaIdx).toBeGreaterThanOrEqual(0);
    expect(extraIdx).toBeGreaterThan(alphaIdx);

    // Recent uncategorized symbol `alt.extra` beats non-recent catalog symbols in the same match tier
    const boosted = suggestAt(
      triggerAt("$al|$", false)!,
      dataWith({ recentSymbols: ["alt.extra"] }),
    );
    expect(boosted[0]?.label).toBe("alt.extra");

    // Curated math snippet `frac` ranks ahead of engine math func `frac`
    const fr = suggestAt(triggerAt("$frac|$", false)!, dataWith());
    expect(fr[0]?.kind).toBe("snippet");
    expect(fr[0]?.label).toBe("frac");
    expect(fr[1]?.kind).toBe("func");
    expect(fr[1]?.label).toBe("frac");
  });

  it("supports supplemental LaTeX aliases, math func/spacing acceptance, constructor parens, and all 16 space keywords", () => {
    const sinHits = suggestAt(triggerAt("$\\sin|$", false)!, dataWith());
    expect(sinHits[0]).toMatchObject({ label: "sin", kind: "operator" });
    expect(computeAcceptance("$\\sin$", 1, 5, [], sinHits[0]!)).toMatchObject({
      insert: "sin",
      caret: 4,
    });

    const qquadHits = suggestAt(triggerAt("$\\qquad|$", false)!, dataWith());
    expect(qquadHits[0]).toMatchObject({ label: "wide", kind: "spacing" });
    expect(
      computeAcceptance("$\\qquad$", 1, 7, [], qquadHits[0]!),
    ).toMatchObject({ insert: "wide", caret: 5 });

    const hatHits = suggestAt(triggerAt("$\\hat|$", false)!, dataWith());
    expect(hatHits[0]).toMatchObject({ label: "hat", kind: "func" });
    expect(computeAcceptance("$\\hat$", 1, 5, [], hatHits[0]!)).toMatchObject({
      insert: "hat()",
      caret: 5,
    });
    expect(
      computeAcceptance("$\\hat(x)$", 1, 5, [], hatHits[0]!),
    ).toMatchObject({
      insert: "hat",
      caret: 4,
    });

    const textPl = suggestAt(
      triggerAt("$\\text|$", false)!,
      dataWith({ locale: "pl" }),
    )[0]!;
    expect(textPl.kind).toBe("snippet");
    expect(textPl.snippetTemplate).toContain("tekst");
    const textEn = suggestAt(
      triggerAt("$\\text|$", false)!,
      dataWith({ locale: "en" }),
    )[0]!;
    expect(textEn.snippetTemplate).toContain("text");

    // Math spacing plain acceptance
    const quadItem = suggestAt(triggerAt("$quad|$", false)!, dataWith()).find(
      (i) => i.label === "quad",
    )!;
    expect(computeAcceptance("$quad$", 1, 5, [], quadItem)).toMatchObject({
      insert: "quad",
      caret: 5,
    });

    // Type constructor skips parens when '(' already follows
    const intItem = suggestAt(triggerAt("#int|", false)!, dataWith())[0]!;
    expect(computeAcceptance("#int(1)", 1, 4, [], intItem)).toMatchObject({
      insert: "int",
      caret: 4,
    });

    // Every one of the 16 statement/clause keywords appends space unless whitespace (\t, \n, ' ') follows
    for (const kw of SPACE_KEYWORDS) {
      const item = suggestAt(triggerAt(`#${kw}|`, false)!, dataWith()).find(
        (i) => i.kind === "keyword" && i.label === kw,
      )!;
      expect(
        computeAcceptance(`#${kw}`, 1, 1 + kw.length, [], item).insert,
        kw,
      ).toBe(`${kw} `);
      expect(
        computeAcceptance(`#${kw}\tx`, 1, 1 + kw.length, [], item).insert,
        `${kw} tab`,
      ).toBe(kw);
      expect(
        computeAcceptance(`#${kw}\nx`, 1, 1 + kw.length, [], item).insert,
        `${kw} nl`,
      ).toBe(kw);
    }
  });

  it("handles emoji + Polish UTF-8/UTF-16 offsets in localLabelChanges and figure self-exclusion + untitled fallback", () => {
    // 4-byte UTF-8 emoji (2 UTF-16 code units) + 2-byte Polish chars before CRLF
    const doc = "= 🚀 Łódź\r\n\r\nZobacz @";
    const enc = new TextEncoder();
    const insertByte = enc.encode("= 🚀 Łódź").length;
    const at = doc.indexOf("@");
    const edit = localLabelChanges(doc, at, at + 1, insertByte, "lodz");
    expect(edit.changes).toEqual([
      { from: "= 🚀 Łódź".length, to: "= 🚀 Łódź".length, insert: " <lodz>" },
      { from: at, to: at + 1, insert: "@lodz" },
    ]);
    expect(edit.caret).toBe(at + " <lodz>".length + "@lodz".length);

    // Target after caret with emoji preceding both caret and target
    const docAfter = "🚀 Zobacz @\r\n\r\n#figure(rect())\r\n";
    const figInsertByte = enc.encode(
      "🚀 Zobacz @\r\n\r\n#figure(rect())",
    ).length;
    const atAfter = docAfter.indexOf("@");
    const editAfter = localLabelChanges(
      docAfter,
      atAfter,
      atAfter + 1,
      figInsertByte,
      "fig",
    );
    const figEndUtf16 = docAfter.indexOf("\r\n", atAfter + 5);
    expect(editAfter.changes).toEqual([
      { from: atAfter, to: atAfter + 1, insert: "@fig" },
      { from: figEndUtf16, to: figEndUtf16, insert: " <fig>" },
    ]);
    expect(editAfter.caret).toBe(atAfter + "@fig".length);

    // Inclusive self-exclusion inside unlabelled `#figure(...)` caption + untitled fallback deduplication
    const figSrc = "#figure(rect(), caption: [Zobacz @])\n#figure(rect())\n";
    const f1End = enc.encode("#figure(rect(), caption: [Zobacz @])").length;
    const f2Start = enc.encode("#figure(rect(), caption: [Zobacz @])\n").length;
    const f2End = enc.encode(
      "#figure(rect(), caption: [Zobacz @])\n#figure(rect())",
    ).length;
    const caretInF1 = figSrc.indexOf("@") + 1;
    const noteRefs: NoteRefs = {
      targets: [
        {
          kind: "figure",
          label: null,
          title: "Zobacz",
          file: "a.typ",
          line: 1,
          start_byte: 0,
          end_byte: f1End,
          insert_byte: f1End,
        },
        {
          kind: "figure",
          label: null,
          title: "",
          file: "a.typ",
          line: 2,
          start_byte: f2Start,
          end_byte: f2End,
          insert_byte: f2End,
        },
      ],
      linked_files: [],
    };
    const workspaceRefs: FileRefs[] = [
      {
        path: "other.typ",
        targets: [
          {
            kind: "figure",
            label: "fig",
            title: "Existing",
            file: "other.typ",
            line: 1,
            start_byte: null,
            end_byte: null,
            insert_byte: null,
          },
        ],
      },
    ];
    const trig = detectTrigger(figSrc, caretInF1, [], false)!;
    const results = suggestAt(
      trig,
      dataWith({
        noteRefs,
        workspaceRefs,
        activePath: "a.typ",
        source: figSrc,
        locale: "pl",
      }),
    );
    // First figure excluded because caret is inside its span; second untitled figure deduplicates `<fig>` -> `fig-2`
    expect(results.map((r) => r.label)).toEqual(["@fig-2", "@fig"]);
    expect(results[0]?.detail).toBe("Rysunek");
    expect(results[0]?.autoLabel?.slug).toBe("fig-2");
    expect(results[1]?.autoLabel).toBeUndefined();
  });

  it("caches loadTypstCompletions on success and retries after a rejection", async () => {
    resetTypstCompletionsCache();
    const spy = vi
      .spyOn(api, "listTypstCompletions")
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce(SAMPLE_COMPLETIONS);

    await expect(loadTypstCompletions()).rejects.toThrow("transient");
    const first = await loadTypstCompletions();
    const second = await loadTypstCompletions();
    expect(first).toBe(SAMPLE_COMPLETIONS);
    expect(second).toBe(SAMPLE_COMPLETIONS);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("remaps downstream, interior, and upstream ref byte offsets across non-structural edits and rejects structural edits", () => {
    const enc = new TextEncoder();
    const base = "= Wstęp <wstep>\n\n🚀 Zobacz @\n\n= Całka oznaczona\n";
    const wstepEnd = enc.encode("= Wstęp <wstep>").length;
    const calkaStart = enc.encode("= Wstęp <wstep>\n\n🚀 Zobacz @\n\n").length;
    const calkaEnd = enc.encode(
      "= Wstęp <wstep>\n\n🚀 Zobacz @\n\n= Całka oznaczona",
    ).length;
    const cached: NoteRefs = {
      targets: [
        {
          kind: "heading",
          label: "wstep",
          title: "Wstęp",
          file: "a.typ",
          line: 1,
          start_byte: 0,
          end_byte: wstepEnd,
          insert_byte: null,
        },
        {
          kind: "heading",
          label: null,
          title: "Całka oznaczona",
          file: "a.typ",
          line: 5,
          start_byte: calkaStart,
          end_byte: calkaEnd,
          insert_byte: calkaEnd,
        },
      ],
      linked_files: ["other.typ"],
    };

    // Typing non-ASCII text at `@` shifts downstream `Całka oznaczona` by UTF-8 byte delta
    const typed = "= Wstęp <wstep>\n\n🚀 Zobacz @cał\n\n= Całka oznaczona\n";
    const delta = enc.encode("cał").length;
    const remapped = remapNoteRefs(base, cached, typed)!;
    expect(remapped.targets[0]).toEqual(cached.targets[0]);
    expect(remapped.targets[1]?.start_byte).toBe(calkaStart + delta);
    expect(remapped.targets[1]?.end_byte).toBe(calkaEnd + delta);
    expect(remapped.targets[1]?.insert_byte).toBe(calkaEnd + delta);
    expect(remapByteOffset(base, typed, calkaEnd)).toBe(calkaEnd + delta);

    // Backspacing back removes the delta cleanly
    const backspaced = remapNoteRefs(typed, remapped, base)!;
    expect(backspaced.targets[1]?.insert_byte).toBe(calkaEnd);

    // Typing `@h` inside `= Heading @` stretches end_byte & insert_byte so self-exclusion stays inclusive
    const headingBase = "= Heading @";
    const hLen = enc.encode(headingBase).length;
    const hCached: NoteRefs = {
      targets: [
        {
          kind: "heading",
          label: null,
          title: "Heading @",
          file: "a.typ",
          line: 1,
          start_byte: 0,
          end_byte: hLen,
          insert_byte: hLen,
        },
      ],
      linked_files: [],
    };
    const headingTyped = "= Heading @h";
    const hRemapped = remapNoteRefs(headingBase, hCached, headingTyped)!;
    expect(hRemapped.targets[0]?.start_byte).toBe(0);
    expect(hRemapped.targets[0]?.end_byte).toBe(hLen + 1);
    expect(hRemapped.targets[0]?.insert_byte).toBe(hLen + 1);

    // Editing at byte 0 (`x= Heading`) alters syntax boundary -> null
    expect(remapNoteRefs("= Heading", hCached, "x= Heading")).toBeNull();

    // Structural edits (`\n`, `<`, `>`, `#`, `=`) return null so Rust re-parses
    expect(
      remapNoteRefs(
        base,
        cached,
        "= Wstęp <wstep>\n\n🚀 Zobacz @\n= New\n\n= Całka oznaczona\n",
      ),
    ).toBeNull();
    expect(remapByteOffset(base, `${base}\n`, calkaEnd)).toBeNull();
  });
});
