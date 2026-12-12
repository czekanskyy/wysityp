import { describe, expect, it } from "vitest";
import {
  bareLinks,
  caretMoveReplacesRanges,
  classifySpans,
  contextAt,
  diagnosticApplies,
  editorDiagnostics,
  flattenRanges,
  isOpenableUrl,
  linkAt,
  linkContentRange,
  mathArrowTarget,
  parseImageSpan,
  planDecorations,
  rangesOverlapEachOther,
  spanShownAsSource,
  structureKey,
  type PlanDiagnostic,
  type Span,
} from "./spans";

function kinds(source: string): Span["kind"][] {
  return classifySpans(source, 0, source.length).spans.map((span) => span.kind);
}

function spanOf(source: string, kind: Span["kind"]): Span {
  const span = classifySpans(source, 0, source.length).spans.find(
    (item) => item.kind === kind,
  );
  if (!span) throw new Error(`missing ${kind}`);
  return span;
}

function rendered(source: string, selectionFrom = -1) {
  const spans = classifySpans(source, 0, source.length).spans;
  const selection =
    selectionFrom < 0 ? [] : [{ from: selectionFrom, to: selectionFrom }];
  return planDecorations(source, spans, selection, []);
}

describe("classifySpans", () => {
  it("renders a Polish heading, emphasis, strong text, and a body", () => {
    const source = "= Zażółć gęślą jaźń\n\nTo jest _łódź_ i *źdźbło*.\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const heading = spans.find((span) => span.kind === "heading");
    const emphasis = spans.find((span) => span.kind === "emphasis");
    const strong = spans.find((span) => span.kind === "strong");
    const body = spans.find((span) => span.kind === "body");
    expect(heading?.level).toBe(1);
    expect(heading?.marker).toBe("= ");
    expect(source.slice(heading!.from, heading!.to)).toContain("Zażółć");
    expect(source.slice(emphasis!.from, emphasis!.to)).toBe("_łódź_");
    expect(source.slice(strong!.from, strong!.to)).toBe("*źdźbło*");
    expect(body?.closed).toBe(true);
    expect(emphasis!.from).toBeGreaterThan(body!.from);
    expect(emphasis!.to).toBeLessThanOrEqual(body!.to);
  });

  it("keeps a heading without a space as source", () => {
    expect(kinds("=Tytuł\n")).not.toContain("heading");
  });

  it("sizes deeper headings by the equals", () => {
    expect(spanOf("== Część\n", "heading").level).toBe(2);
    expect(spanOf("=== Część\n", "heading").level).toBe(3);
  });

  it("classifies bullets, numbered items, and terms", () => {
    const source =
      "- alfa\n  - zagnieżdżone\n+ jeden\n+ dwa\n- przerwa\n+ trzy\n\n+ od nowa\n/ termin: opis\n/ bez dwukropka\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const bullets = spans.filter((span) => span.kind === "bullet");
    const enums = spans.filter((span) => span.kind === "enum");
    const terms = spans.filter((span) => span.kind === "term");
    expect(bullets.map((span) => span.level)).toEqual([0, 1, 0]);
    expect(enums).toHaveLength(4);
    expect(terms).toHaveLength(1);
    expect(source.slice(terms[0]!.from, terms[0]!.to)).toContain("termin:");
    const plan = planDecorations(source, spans, [], []);
    const numbers = plan.replaces
      .filter((range) => range.className === "cm-enum-num")
      .map((range) => range.text);
    expect(numbers).toEqual(["1.", "2.", "3.", "1."]);
    const bulletsShown = plan.replaces.filter(
      (range) => range.className === "cm-bullet-mark",
    );
    expect(bulletsShown.map((range) => range.text)).toEqual(["•", "•", "•"]);
  });

  it("renders a quote and its attribution, and leaves other arguments as source", () => {
    const source =
      "#quote(attribution: [Źródło])[Zażółć]\n#quote(block: true)[Nie]\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const quotes = spans.filter((span) => span.kind === "quote");
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.closed).toBe(true);
    const plan = planDecorations(source, spans, [], []);
    expect(plan.points.map((point) => point.text)).toContain("Źródło");
    expect(source.slice(quotes[0]!.from, quotes[0]!.to)).toContain("Zażółć");
  });

  it("does not let an unclosed quote swallow the next paragraph", () => {
    const source = "#quote[bez końca\n\nDalszy akapit łódź\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const quote = spans.find((span) => span.kind === "quote");
    const body = spans.find((span) => span.kind === "body");
    expect(quote?.closed).toBe(false);
    expect(quote && source.slice(quote.from, quote.to)).not.toContain("Dalszy");
    expect(body && source.slice(body.from, body.to)).toContain("łódź");
    expect(spanShownAsSource(quote!, source, [], [])).toBe(true);
  });

  it("leaves hash calls and raw text as source", () => {
    const source =
      "#set page(width: 10cm)\n\nZwykły tekst.\n\n`= nie nagłówek`\n";
    const spans = classifySpans(source, 0, source.length).spans;
    expect(spans.some((span) => span.kind === "heading")).toBe(false);
    expect(
      spans.some(
        (span) =>
          span.kind === "body" &&
          source.slice(span.from, span.to).includes("#set"),
      ),
    ).toBe(false);
    expect(
      spans.some(
        (span) =>
          span.kind === "body" &&
          source.slice(span.from, span.to).includes("nie nagłówek"),
      ),
    ).toBe(false);
    expect(spans.some((span) => span.kind === "body")).toBe(true);
  });

  it("classifies inline and block math and leaves an unmatched dollar", () => {
    const source = "Wzór $a+b$ w zdaniu.\n\n$ x $\n\n$$\n\n$bez końca\n";
    const spans = classifySpans(source, 0, source.length).spans.filter(
      (span) => span.kind === "math",
    );
    expect(spans.map((span) => span.block)).toEqual([false, true, false]);
    expect(source.slice(spans[0]!.from, spans[0]!.to)).toBe("$a+b$");
    const plan = planDecorations(
      source,
      classifySpans(source, 0, source.length).spans,
      [],
      [],
    );
    const chips = plan.replaces.filter(
      (range) => range.text.length > 0 && range.className.startsWith("cm-math"),
    );
    expect(chips.map((chip) => chip.text)).toEqual(["a+b", " x "]);
  });

  it("finds math after a straight quote in prose, where a quote is only a smart quote", () => {
    for (const source of [
      'Powiedział "cena $x$" ok\n',
      'Ekran 5" i wzór $x$ dalej\n',
      'Cytat: "a" i "b $x$\n',
      '#strong["a" $x$]\n',
      '#link("https://a.pl")["tekst $x$"]\n',
    ]) {
      const math = classifySpans(source, 0, source.length).spans.filter(
        (span) => span.kind === "math",
      );
      expect(
        math.map((span) => source.slice(span.from, span.to)),
        source,
      ).toEqual(["$x$"]);
    }
  });

  it("still reads a string in code as text, not as math or emphasis", () => {
    for (const source of [
      '#image("a $b$.png")\n',
      '#set text(lang: "$x$")\n',
      '#let s = "a $b$ c"\n',
      '#"$x$"\n',
      '#table(\n  columns: 2,\n  "a $b$", [c],\n)\n',
      '#{\n  let s = "$x$"\n}\n',
      '#if true [a] else ["b"] + "$x$"\n',
    ]) {
      expect(kinds(source), source).not.toContain("math");
    }
    expect(kinds('#link("https://a.pl/_x_")[w]\n')).not.toContain("emphasis");
  });

  it("tells what Typst reads at a position", () => {
    const at = (marked: string) => {
      const pos = marked.indexOf("|");
      return contextAt(marked.replace("|", ""), pos);
    };
    expect(at("Tekst |")).toEqual({ mode: "markup", afterHash: false });
    expect(at("$x|$")).toEqual({ mode: "math", afterHash: false });
    expect(at("$x|")).toEqual({ mode: "math", afterHash: false });
    expect(at('$"a |"$').mode).toBe("string");
    expect(at('Cytat "a |" $x$').mode).toBe("markup");
    expect(at("`kod |`").mode).toBe("raw");
    expect(at("`kod` |").mode).toBe("markup");
    expect(at("// uwaga |\n").mode).toBe("comment");
    expect(at("/* a */ |").mode).toBe("markup");
    expect(at("https://a.pl |").mode).toBe("markup");
    expect(at("#let x = |").mode).toBe("code");
    expect(at("#let x = 1\n|").mode).toBe("markup");
    expect(at('#link("|")').mode).toBe("string");
    expect(at("#strong[a |]").mode).toBe("markup");
    expect(at("#strong[a] |").mode).toBe("markup");
    expect(at("$#box[a |]$").mode).toBe("markup");
    expect(at("$#box[a] |$").mode).toBe("math");
    expect(at("$#|$")).toEqual({ mode: "code", afterHash: true });
    expect(at("\\$x |\\$").mode).toBe("markup");
  });

  it("opens math as source when the caret is inside and when an arrow would skip it", () => {
    const source = "Przed $x$ po\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const math = spanOf(source, "math");
    const outside = planDecorations(source, spans, [], []);
    expect(outside.replaces.some((range) => range.text === "x")).toBe(true);
    const inside = planDecorations(
      source,
      spans,
      [{ from: math.from + 1, to: math.from + 1 }],
      [],
    );
    expect(
      inside.replaces.some((range) => range.className.startsWith("cm-math")),
    ).toBe(false);
    expect(mathArrowTarget(source, spans, [], math.from, math.to)).toBe(
      math.from + 1,
    );
    expect(mathArrowTarget(source, spans, [], math.to, math.from)).toBe(
      math.to - 1,
    );
  });
});

describe("planDecorations", () => {
  it("hides a heading marker and styles the words", () => {
    const source = "= Tytuł\n";
    const plan = rendered(source);
    const flat = flattenRanges(plan);
    expect(
      rangesOverlapEachOther(flat.filter((range) => range.from !== range.to)),
    ).toBe(false);
    expect(
      flat.some((range) => range.kind === "replace" && range.text === ""),
    ).toBe(true);
    expect(
      flat.some(
        (range) => range.kind === "mark" && range.className === "cm-h1",
      ),
    ).toBe(true);
  });

  it("keeps an errored heading as source and draws the compiler message once", () => {
    const source = "= Tytuł\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const heading = spanOf(source, "heading");
    const diagnostics: PlanDiagnostic[] = [
      {
        from: heading.from,
        to: heading.to,
        severity: "error",
        message: "unknown variable: tytuł",
        hints: ["sprawdź nazwę"],
      },
    ];
    const plan = planDecorations(source, spans, [], diagnostics);
    expect(plan.styles.some((style) => style.className === "cm-h1")).toBe(
      false,
    );
    expect(plan.points.map((point) => point.text)).toEqual([
      "unknown variable: tytuł sprawdź nazwę",
    ]);
    expect(
      plan.styles.some((style) => style.className === "cm-error-range"),
    ).toBe(true);
  });

  it("does not force a span back to source for a warning", () => {
    const source = "= Tytuł\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const heading = spanOf(source, "heading");
    const plan = planDecorations(
      source,
      spans,
      [],
      [
        {
          from: heading.from,
          to: heading.to,
          severity: "warning",
          message: "unused",
          hints: [],
        },
      ],
    );
    expect(plan.styles.some((style) => style.className === "cm-h1")).toBe(true);
    expect(plan.points).toHaveLength(0);
  });

  it("replaces no decoration ranges when the caret stays inside an open span", () => {
    const source = "= Tytuł dłuższy\n\nDrugi akapit.\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const heading = spanOf(source, "heading");
    const inside = heading.from + heading.marker.length + 1;
    expect(
      caretMoveReplacesRanges(
        source,
        spans,
        [{ from: inside, to: inside }],
        [{ from: inside + 1, to: inside + 1 }],
        [],
      ),
    ).toBe(0);
  });
});

describe("editor diagnostics", () => {
  const sent = "łódź = x\n";
  const wordBytes = new TextEncoder().encode("łódź").length;

  it("converts bytes only for the open note when the source still matches", () => {
    const applied = editorDiagnostics(
      [
        {
          file: "",
          start: 0,
          end: wordBytes,
          severity: "error",
          message: "bad",
          hints: [],
        },
        {
          file: "inne.typ",
          start: 0,
          end: 1,
          severity: "error",
          message: "other",
          hints: [],
        },
        {
          file: "notatka.typ",
          start: 0,
          end: wordBytes,
          severity: "warning",
          message: "soft",
          hints: [],
        },
      ],
      sent,
      sent,
      "notatka.typ",
      true,
    );
    expect(applied.map((item) => item.message)).toEqual(["bad", "soft"]);
    expect(applied[0]?.to).toBe("łódź".length);
  });

  it("underlines a loose note when the diagnostic names only the file", () => {
    const applied = editorDiagnostics(
      [
        {
          file: "lecture.typ",
          start: 0,
          end: 1,
          severity: "error",
          message: "loose",
          hints: [],
        },
        {
          file: "other.typ",
          start: 0,
          end: 1,
          severity: "error",
          message: "elsewhere",
          hints: [],
        },
      ],
      sent,
      sent,
      "C:/Users/Ada/Desktop/lecture.typ",
      true,
    );
    expect(applied.map((item) => item.message)).toEqual(["loose"]);
    expect(
      editorDiagnostics(
        [
          {
            file: ".wysityp-buffer.typ",
            start: 0,
            end: 1,
            severity: "warning",
            message: "draft",
            hints: [],
          },
        ],
        sent,
        sent,
        "",
        true,
      ).map((item) => item.message),
    ).toEqual(["draft"]);
  });

  it("drops marks when the buffer moved on after the compile", () => {
    expect(
      editorDiagnostics(
        [
          {
            file: "",
            start: 0,
            end: 2,
            severity: "error",
            message: "stale",
            hints: [],
          },
        ],
        sent,
        `${sent}a`,
        "",
        true,
      ),
    ).toEqual([]);
    expect(
      editorDiagnostics(
        [
          {
            file: "",
            start: 0,
            end: 1,
            severity: "error",
            message: "old",
            hints: [],
          },
        ],
        sent,
        sent,
        "",
        false,
      ),
    ).toEqual([]);
  });
});

describe("structure keys", () => {
  function edit(
    source: string,
    caret: number,
    key: "Enter" | "Backspace" | "Tab",
    shift = false,
    composing = false,
    listContinue = true,
    rendered = false,
  ) {
    const spans = classifySpans(source, 0, source.length).spans;
    return structureKey(
      source,
      caret,
      caret,
      spans,
      key,
      shift,
      composing,
      listContinue,
      rendered,
    );
  }

  it("starts a body line from a heading without copying the marker", () => {
    const source = "= Zażółć\n";
    const caret = source.indexOf("\n");
    expect(edit(source, caret, "Enter")).toEqual({
      from: caret,
      to: caret,
      insert: "\n",
      selection: caret + 1,
    });
  });

  it("continues a list item that has text and clears an empty one", () => {
    const filled = "- łódź\n";
    const caret = filled.indexOf("ł") + 1;
    expect(edit(filled, caret, "Enter")?.insert).toBe("\n- ");
    const empty = "  - \n";
    const emptyCaret = 4;
    expect(edit(empty, emptyCaret, "Enter")).toEqual({
      from: 0,
      to: 4,
      insert: "\n",
      selection: 1,
    });
  });

  it("keeps the paragraph after an ended list out of the list", () => {
    const source = "- łódź\n- ";
    const exit = edit(source, source.length, "Enter");
    expect(exit?.insert).toBe("\n");
    const ended =
      source.slice(0, exit!.from) + exit!.insert + source.slice(exit!.to);
    const paragraph =
      ended.slice(0, exit!.selection) + "akapit" + ended.slice(exit!.selection);
    expect(edit(paragraph, paragraph.length, "Enter")).toBeNull();
    expect(paragraph.startsWith("- łódź\n\nakapit")).toBe(true);
  });

  it("stays in a quote that has text and leaves an empty quote line", () => {
    const source = "#quote[łódź]";
    const caret = source.length - 1;
    expect(edit(source, caret, "Enter")).toEqual({
      from: caret,
      to: caret,
      insert: "\n",
      selection: caret + 1,
    });
    const blank = "#quote[\n\n]";
    const emptyCaret = blank.indexOf("\n") + 1;
    expect(edit(blank, emptyCaret, "Enter")?.selection).toBe(blank.length);
    expect(edit(blank, emptyCaret, "Enter")?.insert).toBe("");
  });

  it("removes a marker with Backspace and indents only a list item with Tab", () => {
    const heading = "= Tytuł\n";
    expect(edit(heading, 2, "Backspace")).toEqual({
      from: 0,
      to: 2,
      insert: "",
      selection: 0,
    });
    const item = "- alfa\n";
    expect(edit(item, 4, "Tab")).toEqual({
      from: 0,
      to: 0,
      insert: "  ",
      selection: 6,
    });
    const nested = "  - alfa\n";
    expect(edit(nested, 6, "Tab", true)).toEqual({
      from: 0,
      to: 2,
      insert: "",
      selection: 4,
    });
    expect(edit("Zwykły tekst\n", 3, "Tab")).toBeNull();
    expect(edit(item, 4, "Tab", false, true)).toBeNull();
    expect(edit(item, 2, "Backspace")).toEqual({
      from: 0,
      to: 2,
      insert: "",
      selection: 0,
    });
  });

  // covers: AC-21, Enter on a `N. ` item starts `N+1. `
  it("continues a numbered item with the next number", () => {
    const source = "1. pierwszy\n";
    const caret = source.indexOf("\n");
    expect(edit(source, caret, "Enter")).toEqual({
      from: caret,
      to: caret,
      insert: "\n2. ",
      selection: caret + 4,
    });
    const nested = "  9. dziewiąty\n";
    const at = nested.indexOf("\n");
    expect(edit(nested, at, "Enter")?.insert).toBe("\n  10. ");
  });

  it("continues a numbered item that follows a bullet item", () => {
    const source = "- punkt\n1. pierwszy\n";
    const caret = source.indexOf("\n", 8);
    expect(edit(source, caret, "Enter")?.insert).toBe("\n2. ");
  });

  it("ends a numbered list on an empty item", () => {
    const source = "1. pierwszy\n2. \n";
    const caret = source.indexOf("2. ") + 3;
    expect(edit(source, caret, "Enter")).toEqual({
      from: source.indexOf("2. "),
      to: caret,
      insert: "\n",
      selection: source.indexOf("2. ") + 1,
    });
  });

  it("leaves Enter before a number marker alone", () => {
    const source = "12. tekst\n";
    expect(edit(source, 1, "Enter")).toBeNull();
    expect(edit(source, 0, "Enter")).toBeNull();
  });

  // covers: AC-21, off means Enter only breaks the line
  it("leaves Enter to the editor when list continuation is off", () => {
    const bullet = "- punkt\n";
    expect(edit(bullet, 7, "Enter", false, false, false)).toBeNull();
    const plus = "+ punkt\n";
    expect(edit(plus, 7, "Enter", false, false, false)).toBeNull();
    const numbered = "3. punkt\n";
    expect(edit(numbered, 8, "Enter", false, false, false)).toBeNull();
    const term = "/ termin: opis\n";
    expect(edit(term, 14, "Enter", false, false, false)).toBeNull();
  });

  it("still starts a body line from a heading with list continuation off", () => {
    const source = "= Tytuł\n";
    const caret = source.indexOf("\n");
    expect(edit(source, caret, "Enter", false, false, false)?.insert).toBe(
      "\n",
    );
  });

  it("does nothing for a selection or while composing", () => {
    const source = "= Tytuł\n";
    const spans = classifySpans(source, 0, source.length).spans;
    expect(structureKey(source, 2, 4, spans, "Enter", false, false)).toBeNull();
    expect(structureKey(source, 2, 2, spans, "Enter", false, true)).toBeNull();
  });

  it("inserts a Typst paragraph break on Enter in rendered prose only", () => {
    const line = "Pierwsza linia";
    expect(edit(line, line.length, "Enter", false, false, true, true)).toEqual({
      from: line.length,
      to: line.length,
      insert: "\n\n",
      selection: line.length + 2,
    });
    expect(
      edit(line, line.length, "Enter", false, false, true, false),
    ).toBeNull();
    expect(
      edit(line, line.length, "Enter", true, false, true, true),
    ).toBeNull();

    const withNewline = "Pierwsza linia\n";
    expect(
      edit(withNewline, line.length, "Enter", false, false, true, true),
    ).toEqual({
      from: line.length,
      to: line.length,
      insert: "\n\n",
      selection: line.length + 2,
    });

    const split = "Pierwsza druga";
    expect(edit(split, 9, "Enter", false, false, true, true)).toEqual({
      from: 9,
      to: 9,
      insert: "\n\n",
      selection: 11,
    });

    const spans = classifySpans(split, 0, split.length).spans;
    expect(
      structureKey(
        split,
        9,
        split.length,
        spans,
        "Enter",
        false,
        false,
        true,
        true,
      ),
    ).toEqual({
      from: 9,
      to: split.length,
      insert: "\n\n",
      selection: 11,
    });
    expect(
      structureKey(
        split,
        0,
        split.length,
        spans,
        "Enter",
        false,
        false,
        true,
        true,
      ),
    ).toBeNull();
  });

  it("keeps a single newline on blank lines, line starts, directives, code, math, and explicit breaks in rendered view", () => {
    expect(edit("Pierwsza\n", 9, "Enter", false, false, true, true)).toBeNull();
    expect(
      edit("Pierwsza\n\n", 10, "Enter", false, false, true, true),
    ).toBeNull();
    expect(
      edit("Pierwsza\nDruga", 9, "Enter", false, false, true, true),
    ).toBeNull();
    expect(edit("Pierwsza", 0, "Enter", false, false, true, true)).toBeNull();
    expect(edit("Linia \\", 7, "Enter", false, false, true, true)).toBeNull();
    expect(
      edit("Ścieżka C:\\\\", 12, "Enter", false, false, true, true)?.insert,
    ).toBe("\n\n");
    expect(
      edit("#set text(size: 11pt)", 21, "Enter", false, false, true, true),
    ).toBeNull();
    expect(
      edit("// komentarz", 12, "Enter", false, false, true, true),
    ).toBeNull();
    expect(edit("```typ", 6, "Enter", false, false, true, true)).toBeNull();
    expect(edit("$", 1, "Enter", false, false, true, true)).toBeNull();

    const inlineMath = "Wzór $x + y$";
    expect(
      edit(
        inlineMath,
        inlineMath.indexOf("+"),
        "Enter",
        false,
        false,
        true,
        true,
      ),
    ).toBeNull();
    expect(
      edit(inlineMath, inlineMath.length, "Enter", false, false, true, true)
        ?.insert,
    ).toBe("\n\n");

    const blockMath = "$\n  x + y\n$";
    expect(edit(blockMath, 8, "Enter", false, false, true, true)).toBeNull();

    const inlineRaw = "Kod `foo`";
    expect(
      edit(
        inlineRaw,
        inlineRaw.indexOf("o", 5),
        "Enter",
        false,
        false,
        true,
        true,
      ),
    ).toBeNull();
    expect(
      edit(inlineRaw, inlineRaw.length, "Enter", false, false, true, true)
        ?.insert,
    ).toBe("\n\n");

    const fenced = "```typ\nlet x = 1\n```";
    expect(edit(fenced, 14, "Enter", false, false, true, true)).toBeNull();
  });
});

function longNote(): string {
  const parts: string[] = ["= Wykład\n\n"];
  parts.push("- pierwsza\n- druga pozycja\n\n");
  parts.push("#quote(attribution: [Skrypt])[Cytat z łodzią]\n\n");
  for (let index = 0; index < 520; index += 1) {
    const polish = index % 2 === 0 ? "zażółć gęślą jaźń" : "łódź i źródło";
    const math = index % 25 === 0 ? " wzór $a+b$ dalej" : "";
    parts.push(
      `Akapit ${index} ${polish} słowa notatki studenta na marginesie zeszytu.${math}\n\n`,
    );
  }
  return parts.join("");
}

describe("long note window", () => {
  it("reads only the dirty window for one inserted letter", () => {
    const source = longNote();
    const words = source.split(/\s+/).filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(5000);
    expect(source.match(/\$a\+b\$/g)?.length ?? 0).toBeGreaterThanOrEqual(20);
    expect(source).toContain("zażółć");
    const needle = "Akapit 260";
    const at = source.indexOf(needle);
    expect(at).toBeGreaterThan(0);
    const change = at + needle.length;
    const result = classifySpans(source, change, change + 1);
    expect(result.charsRead).toBe(result.windowTo - result.windowFrom);
    expect(result.charsRead).toBeLessThan(source.length / 10);
    expect(result.windowFrom).toBeGreaterThan(0);
    expect(result.windowTo).toBeLessThan(source.length);
    for (const span of result.spans) {
      expect(span.from).toBeGreaterThanOrEqual(result.windowFrom);
      expect(span.to).toBeLessThanOrEqual(result.windowTo);
    }
    expect(result.spans.some((span) => span.from < 10)).toBe(false);
  });
});

describe("code, images, and links", () => {
  it("draws inline code and a fenced block", () => {
    const inline = spanOf("Wynik `x` jest.", "raw");
    expect(inline.block).toBe(false);
    expect(inline.marker).toBe("`");
    const fenced = "```rust\nlet x = 1\n```\n";
    const block = spanOf(fenced, "raw");
    expect(block.block).toBe(true);
    expect(block.marker).toBe("rust");
    const plan = rendered(fenced);
    const marks = flattenRanges(plan).filter((range) => range.kind === "mark");
    expect(marks.some((range) => range.className.includes("cm-raw"))).toBe(
      true,
    );
    expect(plan.points.some((point) => point.text === "rust")).toBe(true);
    expect(spanShownAsSource(block, fenced, [], [])).toBe(false);
  });

  it("shows an image path and keeps a table as source", () => {
    const source = '#image("lecture.assets/slide.png")\n';
    const image = spanOf(source, "image");
    expect(image.block).toBe(true);
    expect(image.marker).toBe("lecture.assets/slide.png");
    const plan = rendered(source);
    const replaced = flattenRanges(plan).find(
      (range) =>
        range.kind === "replace" && range.className.includes("cm-image"),
    );
    expect(replaced && replaced.kind === "replace" ? replaced.text : "").toBe(
      "lecture.assets/slide.png",
    );
    const table = "#table(\n  columns: (1fr),\n  [a],\n)\n";
    expect(kinds(table)).not.toContain("image");
    expect(kinds('Zobacz #image("a.png") tu.')).toContain("image");
  });

  it("draws a link call and a bare url", () => {
    const source = '#link("https://example.com/a")[wzór]\n';
    const link = spanOf(source, "link");
    expect(link.marker).toBe("https://example.com/a");
    const plan = rendered(source);
    const marked = flattenRanges(plan).find(
      (range) => range.kind === "mark" && range.className === "cm-link",
    );
    expect(marked ? source.slice(marked.from, marked.to) : "").toBe("wzór");
    const bare = "Zobacz https://example.com/b.\n";
    expect(
      bareLinks(bare, classifySpans(bare, 0, bare.length).spans)[0]?.url,
    ).toBe("https://example.com/b");
    expect(
      linkAt(
        source,
        classifySpans(source, 0, source.length).spans,
        link.from + 8,
      ),
    ).toBe("https://example.com/a");
    expect(isOpenableUrl("javascript:alert(1)")).toBe(false);
    expect(isOpenableUrl("mailto:a@b.c")).toBe(true);
  });

  // covers: spec 0016 AC-4
  it('recognizes and renders label-free #link("url") spans', () => {
    const source = 'Zobacz #link("https://typst.app") tu.\n';
    const spans = classifySpans(source, 0, source.length).spans;
    const link = spans.find((span) => span.kind === "link");
    expect(link).toBeDefined();
    expect(link?.marker).toBe("https://typst.app");
    expect(linkContentRange(source, link!)).toBeNull();
    // Covered by link span so bareLinks does not double-count it.
    expect(bareLinks(source, spans)).toEqual([]);

    const plan = rendered(source);
    const flat = flattenRanges(plan);
    const marked = flat.find(
      (range) => range.kind === "mark" && range.className === "cm-link",
    );
    expect(marked ? source.slice(marked.from, marked.to) : "").toBe(
      "https://typst.app",
    );
    expect(linkAt(source, spans, link!.from + 10)).toBe("https://typst.app");

    // Caret inside reveals raw source.
    const revealed = rendered(source, link!.from + 10);
    expect(
      flattenRanges(revealed).some(
        (range) =>
          range.kind === "replace" &&
          range.from === link!.from &&
          range.text === "",
      ),
    ).toBe(false);
  });

  // covers: spec 0016 AC-9
  it("recognizes #figure(image(...), caption: [...]) as block image, skips lists/headings inside it, widens dirtyWindow, and leaves non-image figures untouched", () => {
    const single =
      '#figure(image("a.png", width: 70%), caption: [Wykres \\[1\\]])\n';
    const singleSpan = spanOf(single, "image");
    expect(singleSpan.block).toBe(true);
    expect(singleSpan.marker).toBe("a.png");
    expect(parseImageSpan(single, singleSpan)).toEqual({
      path: "a.png",
      width: "70%",
      caption: "Wykres [1]",
      isFigure: true,
    });

    const multi = [
      "Wstęp.",
      "",
      "#figure(",
      '  image("/img/plot.png", width: 8cm),',
      "  caption: [",
      "- nie lista",
      "= nie nagłówek",
      "  ],",
      ")",
      "",
      "Koniec.",
    ].join("\n");
    const fullSpans = classifySpans(multi, 0, multi.length).spans;
    const figSpan = fullSpans.find((s) => s.kind === "image");
    expect(figSpan?.block).toBe(true);
    expect(figSpan?.marker).toBe("/img/plot.png");
    // scanListsAndHeadings must skip lines inside the block figure.
    expect(fullSpans.some((s) => s.kind === "bullet")).toBe(false);
    expect(fullSpans.some((s) => s.kind === "heading")).toBe(false);
    expect(parseImageSpan(multi, figSpan!)).toMatchObject({
      path: "/img/plot.png",
      width: "8cm",
      isFigure: true,
    });

    // Multi-line edit inside caption widens dirtyWindow across the full #figure.
    const capPos = multi.indexOf("nie lista");
    const partial = classifySpans(multi, capPos, capPos);
    expect(partial.windowFrom).toBeLessThanOrEqual(multi.indexOf("#figure("));
    expect(partial.windowTo).toBeGreaterThanOrEqual(multi.indexOf(")") + 1);
    expect(partial.spans.some((s) => s.kind === "image")).toBe(true);

    // Non-image #figure(rect(...)) remains untouched.
    const rectFig =
      "#figure(\n  rect(width: 4cm),\n  caption: [Prostokąt],\n)\n";
    expect(kinds(rectFig)).not.toContain("image");

    // Plain #image with width extracts width cleanly.
    const plainImg = '#image("lec.assets/pic.png", width: 50%)\n';
    const imgSpan = spanOf(plainImg, "image");
    expect(parseImageSpan(plainImg, imgSpan)).toEqual({
      path: "lec.assets/pic.png",
      width: "50%",
      caption: null,
      isFigure: false,
    });

    // Multi-line #figure skips numbered (+) and term (/) lines too, and supports string captions.
    const multiAll = [
      "Przed.",
      "",
      "#figure(",
      '  image("a.png", width: 12mm),',
      "  caption: [",
      "- bullet",
      "+ numbered",
      "= heading",
      "/ term: desc",
      "  ],",
      ")",
      "",
      "Po.",
    ].join("\n");
    const allSpans = classifySpans(multiAll, 0, multiAll.length).spans;
    expect(allSpans.some((s) => s.kind === "bullet")).toBe(false);
    expect(allSpans.some((s) => s.kind === "enum")).toBe(false);
    expect(allSpans.some((s) => s.kind === "heading")).toBe(false);
    expect(allSpans.some((s) => s.kind === "term")).toBe(false);

    // Editing near the start of #figure widens forward to include closing paren.
    const headEdit = multiAll.indexOf("image(");
    const fwdWidened = classifySpans(multiAll, headEdit, headEdit);
    expect(fwdWidened.windowTo).toBeGreaterThanOrEqual(
      multiAll.indexOf("\n)") + 2,
    );
    expect(fwdWidened.spans.some((s) => s.kind === "image")).toBe(true);

    // String caption and missing width parse cleanly; non-image span returns null.
    const strFig = '#figure(image("a.png"), caption: "Opis \\"1\\"")\n';
    const strSpan = spanOf(strFig, "image");
    expect(parseImageSpan(strFig, strSpan)).toEqual({
      path: "a.png",
      width: null,
      caption: 'Opis "1"',
      isFigure: true,
    });
    const headingSpan = spanOf("= Tytuł\n", "heading");
    expect(parseImageSpan("= Tytuł\n", headingSpan)).toBeNull();
  });

  // covers: spec 0016 AC-13, AC-14, AC-16
  it("recognizes flat #table(...) blocks, skips lists/headings inside them, widens dirtyWindow, reveals on caret/error, and leaves complex tables as source", () => {
    const doc = [
      "Wstęp.",
      "",
      "  #table(",
      "    columns: 2,",
      "    table.header([*A*], [*B*]),",
      "    [- nie lista], [= nie nagłówek],",
      "    [+ nie numer], [/ nie termin: opis],",
      "  )",
      "",
      "Koniec.",
    ].join("\n");

    const spans = classifySpans(doc, 0, doc.length).spans;
    const tbl = spans.find((s) => s.kind === "table");
    expect(tbl).toBeDefined();
    expect(tbl!.block).toBe(true);
    expect(doc.slice(tbl!.from, tbl!.to)).toMatch(/^#table\([\s\S]*\)$/);
    // Lists (-, +, /) and headings (=) inside table cells must not become block spans.
    expect(spans.some((s) => s.kind === "bullet")).toBe(false);
    expect(spans.some((s) => s.kind === "enum")).toBe(false);
    expect(spans.some((s) => s.kind === "heading")).toBe(false);
    expect(spans.some((s) => s.kind === "term")).toBe(false);

    // Line-aligned replace covers leading indent through end of closing line.
    const planOutside = planDecorations(doc, spans, [{ from: 0, to: 0 }], []);
    const tblReplace = planOutside.replaces.find(
      (r) => r.className === "cm-table",
    );
    expect(tblReplace).toBeDefined();
    expect(tblReplace!.from).toBe(doc.indexOf("  #table("));
    expect(tblReplace!.to).toBe(tbl!.to);

    // Caret strictly inside table reveals raw source.
    const planInside = planDecorations(
      doc,
      spans,
      [{ from: tbl!.from + 1, to: tbl!.from + 1 }],
      [],
    );
    expect(planInside.replaces.some((r) => r.className === "cm-table")).toBe(
      false,
    );

    // Warning diagnostic does NOT reveal raw source; error diagnostic DOES.
    const planWarning = planDecorations(
      doc,
      spans,
      [{ from: 0, to: 0 }],
      [
        {
          from: tbl!.from + 10,
          to: tbl!.from + 15,
          severity: "warning",
          message: "minor hint",
          hints: [],
        },
      ],
    );
    expect(planWarning.replaces.some((r) => r.className === "cm-table")).toBe(
      true,
    );

    const planError = planDecorations(
      doc,
      spans,
      [{ from: 0, to: 0 }],
      [
        {
          from: tbl!.from + 10,
          to: tbl!.from + 15,
          severity: "error",
          message: "bad cell",
          hints: [],
        },
      ],
    );
    expect(planError.replaces.some((r) => r.className === "cm-table")).toBe(
      false,
    );

    // Multi-line edit inside table widens dirtyWindow backward and forward across the full #table.
    const cellPos = doc.indexOf("nie lista");
    const partial = classifySpans(doc, cellPos, cellPos);
    expect(partial.windowFrom).toBeLessThanOrEqual(doc.indexOf("  #table("));
    expect(partial.windowTo).toBeGreaterThanOrEqual(tbl!.to);
    expect(partial.spans.some((s) => s.kind === "table")).toBe(true);

    const headEdit = doc.indexOf("columns: 2");
    const fwdPartial = classifySpans(doc, headEdit, headEdit);
    expect(fwdPartial.windowTo).toBeGreaterThanOrEqual(tbl!.to);
    expect(fwdPartial.spans.some((s) => s.kind === "table")).toBe(true);

    // bareLinks ignores URLs inside #table(...) so they don't collide with widget replace.
    const urlTable = "#table(\n  columns: 1,\n  [https://typst.app],\n)\n";
    const urlSpans = classifySpans(urlTable, 0, urlTable.length).spans;
    expect(bareLinks(urlTable, urlSpans)).toEqual([]);

    // Complex tables (colspan, hline, internal blank line, comment) stay plain source.
    for (const complex of [
      "#table(\n  columns: 2,\n  table.cell(colspan: 2)[wide],\n)\n",
      "#table(\n  columns: 2,\n  [a], [b],\n  table.hline(),\n  [c], [d],\n)\n",
      "#table(\n  columns: 2,\n\n  [a], [b],\n)\n",
      "#table(\n  columns: 2, // comment\n  [a], [b],\n)\n",
    ]) {
      expect(kinds(complex), complex).not.toContain("table");
    }
  });
});

describe("diagnosticApplies (spec 0012 AC-23, AC-24, AC-25)", () => {
  it("matches empty diagnostic file and normalized workspace note paths", () => {
    expect(diagnosticApplies("", "notes/a.typ")).toBe(true);
    expect(diagnosticApplies("notes/a.typ", "notes/a.typ")).toBe(true);
    expect(diagnosticApplies("notes\\a.typ", "notes/a.typ")).toBe(true);
    expect(diagnosticApplies("Notes/A.typ", "notes/a.typ")).toBe(true);
    expect(diagnosticApplies("shared/defs.typ", "notes/a.typ")).toBe(false);
  });

  it("matches .wysityp-buffer.typ for template tabs and empty note paths", () => {
    expect(diagnosticApplies(".wysityp-buffer.typ", "")).toBe(true);
    expect(diagnosticApplies(".wysityp-buffer.typ", "template:lecture")).toBe(
      true,
    );
    expect(
      diagnosticApplies("C:\\Temp\\.wysityp-buffer.typ", "template:lecture"),
    ).toBe(true);
    expect(diagnosticApplies("shared/defs.typ", "")).toBe(false);
    expect(diagnosticApplies("shared/defs.typ", "template:lecture")).toBe(
      false,
    );
  });

  it("matches relative diagnostic filenames against absolute draft and loose note paths", () => {
    expect(
      diagnosticApplies("szkic-1.typ", "C:\\Data\\drafts\\szkic-1.typ"),
    ).toBe(true);
    expect(
      diagnosticApplies("drafts/szkic-1.typ", "C:\\Data\\drafts\\szkic-1.typ"),
    ).toBe(true);
    expect(
      diagnosticApplies("other.typ", "C:\\Data\\drafts\\szkic-1.typ"),
    ).toBe(false);
    expect(diagnosticApplies("loose.typ", "D:\\Users\\Jan\\loose.typ")).toBe(
      true,
    );
    expect(
      diagnosticApplies("C:\\Other\\notes.typ", "D:\\Users\\Jan\\loose.typ"),
    ).toBe(false);
  });
});

describe("dirty window mode seeding and URL protection (re-review 2026-12-06 minor 2)", () => {
  it("ignores code strings in a dirty window that starts inside a multi-paragraph block or call", () => {
    const code = [
      "Wstęp.",
      "",
      "#let f(x) = {",
      "  let a = 1",
      "",
      "  let b = 2",
      "",
      '  let s = x.replace("_", " ") + "_"',
      "}",
      "",
    ].join("\n");
    const posCode = code.indexOf("x.replace");
    const codeResult = classifySpans(code, posCode, posCode);
    expect(codeResult.windowFrom).toBeGreaterThan(code.indexOf("#let f"));
    expect(codeResult.spans.some((span) => span.kind === "emphasis")).toBe(
      false,
    );

    const call = [
      "Wstęp.",
      "",
      "#figure(",
      "  caption: [a],",
      "",
      "  gap: 1em,",
      "",
      '  kind: "Cena $5 i $6",',
      ")",
      "",
    ].join("\n");
    const posCall = call.indexOf("Cena");
    const callResult = classifySpans(call, posCall, posCall);
    expect(callResult.windowFrom).toBeGreaterThan(call.indexOf("#figure("));
    expect(callResult.spans.some((span) => span.kind === "math")).toBe(false);
  });

  it("keeps math spans after http and https URLs on the same line", () => {
    for (const line of [
      'Zobacz "https://a.pl" i wzór $x$ dalej',
      "Zobacz https://a.pl i wzór $x$ dalej",
      "Zobacz http://a.pl i wzór $x$ dalej",
    ]) {
      const spans = classifySpans(line, 0, line.length).spans;
      expect(
        spans.some((span) => span.kind === "math"),
        line,
      ).toBe(true);
    }
  });
});

// Spec 0002 AC-2 and AC-4: places where a student's text looks like markup
// but Typst does not read it that way, so the page must not draw it either.
describe("markup Typst does not read (spec 0002)", () => {
  // covers: AC-4, an unclosed emphasis or strong run stays visible source
  it("keeps an unclosed emphasis or strong run as source, cut at the blank line", () => {
    for (const [source, kind, run] of [
      ["To _niedomknięte\n\nDalej_ tekst.\n", "emphasis", "_niedomknięte"],
      ["To *mocne\n\ndalej* tekst.\n", "strong", "*mocne"],
    ] as const) {
      const span = spanOf(source, kind);
      expect(source.slice(span.from, span.to)).toBe(run);
      expect(span.closed).toBe(false);
      const plan = rendered(source);
      expect(plan.replaces).toEqual([]);
      expect(plan.points).toEqual([]);
    }
  });

  // covers: AC-2, a comment line is not a list item or a heading
  it("does not read a list marker or a heading inside a line comment", () => {
    expect(kinds("// - nie lista\n// = nie nagłówek\nTekst\n")).toEqual([
      "body",
    ]);
  });

  // covers: AC-2, an escaped dollar is a price, not math
  it("reads an escaped dollar as text, not as the start of math", () => {
    expect(kinds("Cena \\$5 i \\$6 razem.\n")).toEqual(["body"]);
  });

  // covers: AC-2, AC-5, lines inside block math are math, not list items or headings
  it("keeps a minus or equals line inside block math as part of the math", () => {
    const source = "$ a\n- b\n= c $\n";
    const spans = classifySpans(source, 0, source.length).spans;
    expect(spans.map((span) => [span.kind, span.from, span.to])).toEqual([
      ["math", 0, source.length - 1],
    ]);
  });

  // covers: AC-2, dollars inside inline code are code
  it("reads dollars inside backticks as raw text, not as a formula", () => {
    const source = "Wzór $a$ i `kod $x$` dalej.\n";
    const spans = classifySpans(source, 0, source.length).spans;
    const math = spans.filter((span) => span.kind === "math");
    expect(math.map((span) => source.slice(span.from, span.to))).toEqual([
      "$a$",
    ]);
    expect(
      source.slice(spanOf(source, "raw").from, spanOf(source, "raw").to),
    ).toBe("`kod $x$`");
  });
});
