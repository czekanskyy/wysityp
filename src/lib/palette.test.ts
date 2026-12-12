import { describe, expect, it } from "vitest";
import {
  countLines,
  detectPrefixSwitch,
  extractHeadings,
  groupPaletteSearchHits,
  mergePaletteSearchHits,
  offsetFromLineCol,
  parseLineCol,
  searchBufferHits,
} from "./palette";
import { editorText } from "./tabs";

// covers: spec 0021 AC-6, AC-8, AC-9, AC-11
describe("palette helpers", () => {
  it("detects prefix mode switches only in universal mode", () => {
    expect(detectPrefixSwitch("", ">")).toEqual({ mode: ">", query: "" });
    expect(detectPrefixSwitch("", "?całka")).toEqual({
      mode: "?",
      query: "całka",
    });
    expect(detectPrefixSwitch("", "@wstep")).toEqual({
      mode: "@",
      query: "wstep",
    });
    expect(detectPrefixSwitch("", "#egzamin")).toEqual({
      mode: "#",
      query: "egzamin",
    });
    expect(detectPrefixSwitch("", ":42:5")).toEqual({
      mode: ":",
      query: "42:5",
    });
    expect(detectPrefixSwitch("", "analiza")).toBeNull();
    expect(detectPrefixSwitch(">", ">save")).toBeNull();
  });

  it("parses and clamps line / line:col / line,col queries", () => {
    expect(parseLineCol("", 20)).toBeNull();
    expect(parseLineCol("abc", 20)).toBeNull();
    expect(parseLineCol("12", 20)).toEqual({ line: 12, col: 1 });
    expect(parseLineCol("12:8", 20)).toEqual({ line: 12, col: 8 });
    expect(parseLineCol("12, 8", 20)).toEqual({ line: 12, col: 8 });
    expect(parseLineCol("0:0", 20)).toEqual({ line: 1, col: 1 });
    expect(parseLineCol("999:5", 20)).toEqual({ line: 20, col: 5 });
  });

  it("converts 1-based line:col to CRLF-safe UTF-16 offsets", () => {
    const crlf = "pierwsza\r\n😀 druga\r\ntrzecia";
    expect(countLines(crlf)).toBe(3);
    expect(offsetFromLineCol(crlf, 1, 1)).toBe(0);
    // Clamping past end of line 1 stops before \r, never between \r and \n.
    expect(offsetFromLineCol(crlf, 1, 99)).toBe(8);
    expect(crlf[offsetFromLineCol(crlf, 1, 99)]).toBe("\r");
    // Line 2 starts at offset 10; "😀" is 2 UTF-16 code units, so col 4 lands on 'd'.
    const off = offsetFromLineCol(crlf, 2, 4);
    expect(crlf.slice(off, off + 5)).toBe("druga");
  });

  it("extracts headings levels 1..5 via classifySpans while skipping code blocks and comments", () => {
    const src = [
      "= Wstęp",
      "Tekst zwykły",
      "```typ",
      "= Nie nagłówek w kodzie",
      "```",
      "// == Komentarz",
      "== Analiza matematyczna",
      "===== Piąty poziom",
      "====== Szósty poziom pominięty",
    ].join("\n");
    const headings = extractHeadings(src);
    expect(
      headings.map((h) => ({ level: h.level, text: h.text, line: h.line })),
    ).toEqual([
      { level: 1, text: "Wstęp", line: 1 },
      { level: 2, text: "Analiza matematyczna", line: 7 },
      { level: 5, text: "Piąty poziom", line: 8 },
    ]);
  });

  it("replaces stale disk hits for dirty open workspace tabs and appends draft/loose buffer hits", () => {
    const diskHits = [
      { path: "a.typ", line: 1, col: 1, snippet: "stary tekst całka" },
      { path: "b.typ", line: 3, col: 4, snippet: "inna całka na dysku" },
    ];
    const openTabs = [
      {
        path: "a.typ",
        source: "pierwsza linia\nnowa całka w pamięci",
        dirty: true,
        inWorkspace: true,
      },
      {
        path: "C:/Drafts/szkic.typ",
        source: "😀 całka w szkicu",
        dirty: false,
        inWorkspace: false,
      },
    ];
    const merged = mergePaletteSearchHits(diskHits, openTabs, "całka", 6, 60);
    expect(merged).toEqual([
      { path: "a.typ", line: 2, col: 6, snippet: "nowa całka w pamięci" },
      { path: "b.typ", line: 3, col: 4, snippet: "inna całka na dysku" },
      {
        path: "C:/Drafts/szkic.typ",
        line: 1,
        col: 4,
        snippet: "😀 całka w szkicu",
      },
    ]);

    const groups = groupPaletteSearchHits(merged, "całka");
    expect(groups.map((g) => g.path)).toEqual([
      "a.typ",
      "b.typ",
      "C:/Drafts/szkic.typ",
    ]);
    expect(groups[0]?.hits[0]?.segments).toEqual([
      { text: "nowa ", hit: false },
      { text: "całka", hit: true },
      { text: " w pamięci", hit: false },
    ]);

    // Caps per-note hits cleanly.
    const many = searchBufferHits("x.typ", "a\na\na\na", "a", 2);
    expect(many).toHaveLength(2);
  });
});

// covers: spec 0021 AC-6, AC-11, edge input for prefix detection and go to line
describe("palette prefix and line parsing edges", () => {
  it("ignores an empty value and a prefix that is not the first character", () => {
    expect(detectPrefixSwitch("", "")).toBeNull();
    expect(detectPrefixSwitch("", " >x")).toBeNull();
    expect(detectPrefixSwitch("", "a#b")).toBeNull();
    expect(detectPrefixSwitch("#", ":5")).toBeNull();
  });

  it("accepts spaces around the separator and refuses broken syntax", () => {
    expect(parseLineCol("  7 : 3 ", 20)).toEqual({ line: 7, col: 3 });
    expect(parseLineCol("7,3", 20)).toEqual({ line: 7, col: 3 });
    for (const bad of ["7:", ":3", "-3", "1.5", "7:x", "7;3", "7 3"]) {
      expect(parseLineCol(bad, 20), bad).toBeNull();
    }
  });

  it("clamps to line 1 when the buffer reports zero lines", () => {
    expect(parseLineCol("5:2", 0)).toEqual({ line: 1, col: 2 });
  });

  it("counts lines for empty, LF, CRLF, and trailing newline buffers", () => {
    expect(countLines("")).toBe(1);
    expect(countLines("a\nb")).toBe(2);
    expect(countLines("a\r\nb\r\n")).toBe(3);
  });
});

// covers: spec 0021 AC-10, AC-11, the offset converter clamps lines and columns
describe("offsetFromLineCol clamping", () => {
  const lf = "ab\ncd\nef";

  it("clamps a line past the end to the last line", () => {
    expect(offsetFromLineCol(lf, 99, 1)).toBe(6);
    expect(offsetFromLineCol(lf, 99, 99)).toBe(8);
  });

  it("treats line or column below 1 as 1", () => {
    expect(offsetFromLineCol(lf, 0, 0)).toBe(0);
    expect(offsetFromLineCol(lf, -4, 2)).toBe(1);
    expect(offsetFromLineCol(lf, 2, -1)).toBe(3);
  });

  it("returns 0 for an empty buffer and stays on an empty CRLF line", () => {
    expect(offsetFromLineCol("", 3, 3)).toBe(0);
    const crlf = "a\r\n\r\nb";
    expect(offsetFromLineCol(crlf, 2, 5)).toBe(3);
    expect(crlf[3]).toBe("\r");
  });
});

// covers: spec 0021 AC-10, headings from CRLF buffers keep clean text and the right offset
describe("extractHeadings edges", () => {
  it("returns nothing for an empty buffer", () => {
    expect(extractHeadings("")).toEqual([]);
  });

  it("reads headings from a CRLF note the way its tab holds it (LF)", () => {
    // Tabs keep editorText (LF only); Rust restores CRLF on save.
    const src = editorText("Intro\r\n= Pierwszy\r\ntekst\r\n=== Trzeci\r\n");
    const headings = extractHeadings(src);
    expect(
      headings.map(({ level, text, line }) => ({ level, text, line })),
    ).toEqual([
      { level: 1, text: "Pierwszy", line: 2 },
      { level: 3, text: "Trzeci", line: 4 },
    ]);
    expect(src.slice(headings[0]!.offset).startsWith("= Pierwszy")).toBe(true);
    expect(src.slice(headings[1]!.offset).startsWith("=== Trzeci")).toBe(true);
  });
});

// covers: spec 0021 AC-9, buffer scan matches Rust: folds case, counts UTF-16, strips CR, truncates long snippets
describe("searchBufferHits edges", () => {
  it("returns nothing for a blank query or a zero cap", () => {
    expect(searchBufferHits("a.typ", "całka", "   ", 6)).toEqual([]);
    expect(searchBufferHits("a.typ", "całka", "całka", 0)).toEqual([]);
  });

  it("folds Polish upper case and reports one hit per line", () => {
    const hits = searchBufferHits("a.typ", "CAŁKA i całka\r\nnic", "całka", 6);
    expect(hits).toEqual([
      { path: "a.typ", line: 1, col: 1, snippet: "CAŁKA i całka" },
    ]);
  });

  it("keeps UTF-16 columns right when lower casing makes a letter longer", () => {
    // "İ" is one UTF-16 unit but lower cases to two ("i" + combining dot).
    const hits = searchBufferHits("t.typ", "İstanbul całka", "całka", 6);
    expect(hits[0]?.col).toBe(10);
  });

  it("cuts a snippet over 160 characters with an ellipsis", () => {
    const line = `całka ${"x".repeat(300)}`;
    const [hit] = searchBufferHits("long.typ", line, "całka", 6);
    expect([...hit!.snippet]).toHaveLength(160);
    expect(hit!.snippet.endsWith("…")).toBe(true);
    expect(hit!.snippet.startsWith("całka ")).toBe(true);
  });
});

// covers: spec 0021 AC-9, merge rules for clean, dirty, duplicate, and capped buffers
describe("mergePaletteSearchHits rules", () => {
  const disk = [
    { path: "A.typ", line: 1, col: 1, snippet: "całka na dysku" },
    { path: "b.typ", line: 2, col: 1, snippet: "całka b" },
  ];

  it("keeps disk hits for a clean open workspace tab", () => {
    const merged = mergePaletteSearchHits(
      disk,
      [
        {
          path: "b.typ",
          source: "inna całka w pamięci",
          dirty: false,
          inWorkspace: true,
        },
      ],
      "całka",
      6,
      60,
    );
    expect(merged).toEqual(disk);
  });

  it("drops disk hits for a dirty tab (any casing) even when the buffer no longer matches", () => {
    const merged = mergePaletteSearchHits(
      disk,
      [{ path: "a.typ", source: "usunięte", dirty: true, inWorkspace: true }],
      "całka",
      6,
      60,
    );
    expect(merged).toEqual([disk[1]]);
  });

  it("scans a duplicated or empty path tab only once", () => {
    const tab = {
      path: "C:/x/luzny.typ",
      source: "całka",
      dirty: false,
      inWorkspace: false,
    };
    const merged = mergePaletteSearchHits(
      [],
      [tab, { ...tab, path: "c:\\X\\LUZNY.typ" }, { ...tab, path: "" }],
      "całka",
      6,
      60,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.path).toBe("C:/x/luzny.typ");
  });

  it("never returns more than the total cap across all sources", () => {
    const merged = mergePaletteSearchHits(
      disk,
      [
        {
          path: "d.typ",
          source: "całka\ncałka\ncałka",
          dirty: true,
          inWorkspace: true,
        },
        { path: "C:/l.typ", source: "całka", dirty: false, inWorkspace: false },
      ],
      "całka",
      2,
      3,
    );
    expect(merged.map((h) => h.path)).toEqual(["d.typ", "d.typ", "A.typ"]);
  });
});

// covers: spec 0021 AC-9, groups keep first appearance order and show name plus folder trail
describe("groupPaletteSearchHits layout", () => {
  it("groups by path in first appearance order with file name and folder trail", () => {
    const groups = groupPaletteSearchHits(
      [
        {
          path: "Semestr/Analiza/w1.typ",
          line: 1,
          col: 1,
          snippet: "<b>całka</b>",
        },
        { path: "top.typ", line: 2, col: 1, snippet: "całka" },
        { path: "Semestr/Analiza/w1.typ", line: 5, col: 3, snippet: "x całka" },
      ],
      "całka",
    );
    expect(groups.map((g) => [g.path, g.name, g.dir, g.hits.length])).toEqual([
      ["Semestr/Analiza/w1.typ", "w1.typ", "Semestr / Analiza", 2],
      ["top.typ", "top.typ", "", 1],
    ]);
    // Markup in a snippet stays plain text inside segments.
    expect(groups[0]!.hits[0]!.segments.map((s) => s.text).join("")).toBe(
      "<b>całka</b>",
    );
  });

  it("returns no groups for no hits", () => {
    expect(groupPaletteSearchHits([], "x")).toEqual([]);
  });
});
