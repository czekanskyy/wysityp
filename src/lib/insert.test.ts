import { describe, expect, it } from "vitest";
import {
  codeBlockSkeleton,
  dollarEdit,
  linkSkeleton,
  mathEnterEdit,
  mathSkeleton,
  mathSpaceBackspaceEdit,
  mathSpaceEdit,
  mathSymbolInsertion,
  symbolInsertion,
  tableSkeleton,
} from "./insert";
import escapeCases from "./markupEscapeCases.json";
import { classifySpans } from "./spans";
import type { Span } from "./spans";

function mathSpan(from: number, to: number): Span {
  return {
    from,
    to,
    kind: "math",
    level: null,
    marker: "$",
    closed: true,
    block: false,
  };
}

describe("dollarEdit", () => {
  it("inserts a pair and leaves the caret inside", () => {
    expect(dollarEdit("ab", 1, 1, [])).toEqual({
      from: 1,
      to: 1,
      insert: "$$",
      selection: 2,
    });
  });

  it("steps over a closer that was just opened", () => {
    const source = "$$";
    expect(dollarEdit(source, 1, 1, [mathSpan(0, 2)])).toEqual({
      from: 1,
      to: 1,
      insert: "",
      selection: 2,
    });
  });

  it("leaves a dollar inside a formula as one character", () => {
    expect(dollarEdit("$x$", 1, 1, [mathSpan(0, 3)])).toBeNull();
  });

  it("steps over the closing dollar", () => {
    expect(dollarEdit("$x$", 2, 2, [mathSpan(0, 3)])).toEqual({
      from: 2,
      to: 2,
      insert: "",
      selection: 3,
    });
  });

  it("does not pair an escaped dollar", () => {
    expect(dollarEdit("\\", 1, 1, [])).toBeNull();
  });

  it("wraps a selection that is outside math", () => {
    expect(dollarEdit("abc", 1, 2, [])).toEqual({
      from: 1,
      to: 2,
      insert: "$b$",
      selection: 4,
    });
  });

  it("does not wrap a selection that is inside math", () => {
    expect(dollarEdit("$abc$", 1, 3, [mathSpan(0, 5)])).toBeNull();
  });
});

describe("insert skeletons", () => {
  it("clamps a table to between 1 and 12", () => {
    expect(tableSkeleton(0, Number.NaN)).toBe(
      "#table(\n  columns: (1fr),\n  [],\n)",
    );
    const wide = tableSkeleton(2, 100);
    expect(wide.split("1fr")).toHaveLength(13);
    expect(wide.match(/\[\]/gu)).toHaveLength(24);
  });

  it("builds a fenced block and a math pair", () => {
    expect(codeBlockSkeleton("rust!")).toEqual({
      text: "```rust\n\n```",
      cursor: "```rust\n".length,
    });
    expect(codeBlockSkeleton(undefined, "łódź")).toEqual({
      text: "```\nłódź\n```",
      cursor: "```\nłódź".length,
    });
    expect(mathSkeleton(false)).toEqual({ text: "$$", cursor: 1 });
    expect(mathSkeleton(true)).toEqual({ text: "$\n  \n$", cursor: 4 });
    expect(mathSkeleton(false, "x")).toEqual({ text: "$x$", cursor: 3 });
  });

  it("selects the url in a link skeleton", () => {
    const link = linkSkeleton("wzór");
    expect(link.text).toBe('#link("https://")[wzór]');
    expect(link.text.slice(link.selectFrom, link.selectTo)).toBe("https://");
  });
});

describe("symbolInsertion", () => {
  const alpha = { name: "alpha", glyph: "α" };

  /** Insert at the `|` (or, with no `|`, over the `[...]` selection) with real spans. */
  function insertAt(marked: string, symbol = alpha): string {
    let source = marked;
    let from: number;
    let to: number;
    if (!marked.includes("|")) {
      from = marked.indexOf("[");
      source = source.replace("[", "");
      to = source.indexOf("]");
      source = source.replace("]", "");
    } else {
      from = marked.indexOf("|");
      source = source.replace("|", "");
      to = from;
    }
    const spans = classifySpans(source, 0, source.length).spans;
    const edit = symbolInsertion(source, from, to, spans, symbol);
    const next =
      source.slice(0, edit.from) + edit.insert + source.slice(edit.to);
    return `${next.slice(0, edit.caret)}|${next.slice(edit.caret)}`;
  }

  // covers: AC-8, AC-9, AC-10 (spec 0013)
  it.each([
    ["$|$", "$alpha|$"],
    ["$x|$", "$x alpha|$"],
    ["$x |$", "$x alpha|$"],
    ["$|x$", "$alpha |x$"],
    ["$x_|$", "$x_alpha|$"],
    ["$a|(b)$", "$a alpha |(b)$"],
    ["$(a + b)|$", "$(a + b) alpha|$"],
    ["$ x | $", "$ x alpha| $"],
    ["Kąt |", "Kąt α|"],
    ["`kod |`", "`kod α|`"],
    ['$"tekst |"$', '$"tekst α|"$'],
    ["$x|", "$xα|"],
  ])("turns %s into %s", (before, after) => {
    expect(insertAt(before)).toBe(after);
  });

  // covers: AC-8 (spec 0013)
  it("adds no space before attachments, primes, and closers", () => {
    for (const next of ["_", "^", "'", ",", ";", ")", "]", "}"]) {
      expect(insertAt(`$(x|${next}$`)).toBe(`$(x alpha|${next}$`);
    }
    expect(insertAt("$x|\n+ 1$")).toBe("$x alpha|\n+ 1$");
  });

  // covers: AC-8 (spec 0013)
  it("adds a space after a letter, a digit, a dot, and every closer", () => {
    for (const prev of ["2", ".", ")", "]", "}", "ż"]) {
      expect(insertAt(`$${prev}|$`)).toBe(`$${prev} alpha|$`);
    }
    for (const prev of ["+", "(", "_", "^", "&"]) {
      expect(insertAt(`$${prev}|$`)).toBe(`$${prev}alpha|$`);
    }
  });

  // covers: AC-8 (spec 0013)
  it("counts a two unit letter before the caret as a letter", () => {
    expect(insertAt("$𝔸|$")).toBe("$𝔸 alpha|$");
  });

  // covers: AC-8 (spec 0013)
  it("replaces a selection inside math with the name", () => {
    expect(insertAt("$x + [y]$")).toBe("$x + alpha|$");
    expect(insertAt("$x[+]y$")).toBe("$x alpha |y$");
  });

  // covers: AC-9 (spec 0013)
  it("puts the glyph in when the selection leaves the math span", () => {
    expect(insertAt("$x[$ po]")).toBe("$xα|");
    expect(insertAt("[przed $x]$")).toBe("α|$");
  });

  // covers: AC-9 (spec 0013)
  it("tells a closed or escaped quote from an open math string", () => {
    expect(insertAt('$"a" |$')).toBe('$"a" alpha|$');
    expect(insertAt('$\\" |$')).toBe('$\\" alpha|$');
    expect(insertAt('$"a \\" |"$')).toBe('$"a \\" α|"$');
  });

  // covers: AC-8 (spec 0013), review 2026-12-05 minor 1
  it("sees a formula after a straight quote in prose as math", () => {
    expect(insertAt('Powiedział "cena $x|$" ok')).toBe(
      'Powiedział "cena $x alpha|$" ok',
    );
    expect(insertAt('Ekran 5" i wzór $x|$ dalej')).toBe(
      'Ekran 5" i wzór $x alpha|$ dalej',
    );
  });

  // covers: AC-9 (spec 0013)
  it("puts the glyph in headings and lists", () => {
    expect(insertAt("= Kąt |")).toBe("= Kąt α|");
    expect(insertAt("- punkt |")).toBe("- punkt α|");
  });

  // covers: AC-9 (spec 0013)
  it("puts the glyph in on either side of a formula, not only inside it", () => {
    expect(insertAt("|$x$")).toBe("α|$x$");
    expect(insertAt("$x$|")).toBe("$x$α|");
    expect(insertAt("$x$| po")).toBe("$x$α| po");
  });

  // covers: AC-9 (spec 0013)
  it("puts the glyph in a raw span even when it holds dollars", () => {
    expect(insertAt("`$x|$`")).toBe("`$xα|$`");
    expect(insertAt("```\n$x|$\n```")).toBe("```\n$xα|$\n```");
  });

  // covers: AC-9 (spec 0013)
  it("treats escaped dollars as text", () => {
    expect(insertAt("\\$x|\\$")).toBe("\\$xα|\\$");
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 nit
  it("writes a sym path in code, ended by a semicolon right after a hash", () => {
    expect(insertAt("#let x = |")).toBe("#let x = sym.alpha|");
    expect(insertAt("$x + #box(|)$")).toBe("$x + #box(sym.alpha|)$");
    expect(insertAt("#{|x}")).toBe("#{sym.alpha |x}");
    expect(insertAt("$#|$")).toBe("$#sym.alpha|$");
    expect(insertAt("$x #|$")).toBe("$x #sym.alpha|$");
    expect(insertAt("$#|x$")).toBe("$#sym.alpha;|x$");
    expect(insertAt("a #|")).toBe("a #sym.alpha|");
    expect(insertAt("a #| b")).toBe("a #sym.alpha| b");
    expect(insertAt("a #|(b)")).toBe("a #sym.alpha;|(b)");
    expect(insertAt("a #|[b]")).toBe("a #sym.alpha;|[b]");
    expect(insertAt("a #|.")).toBe("a #sym.alpha;|.");
    expect(insertAt("a #|-b")).toBe("a #sym.alpha;|-b");
    expect(insertAt("a #|, b")).toBe("a #sym.alpha|, b");
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 nit
  it("puts the glyph in a content block inside math", () => {
    expect(insertAt("$#box[|]$")).toBe("$#box[α|]$");
    expect(insertAt("$#box[|]$", { name: "dollar", glyph: "$" })).toBe(
      "$#box[\\$|]$",
    );
    // The spans are flat, so math nested in that block gets the glyph, which
    // is valid math.
    expect(insertAt("$#box[a $b|$]$")).toBe("$#box[a $bα|$]$");
  });

  // covers: AC-8 (spec 0013), review 2026-12-05 nit (a backtick in math is not raw)
  it("writes the name between backticks in math, which Typst reads as math", () => {
    expect(insertAt("$`x|`$")).toBe("$`x alpha |`$");
  });

  // covers: AC-8, AC-9 (spec 0013), re-review 2026-12-06 minor 1
  it("writes the glyph after embedded expressions and ended statements in prose, and the name in math", () => {
    const arrow = { name: "arrow.r", glyph: "→" };
    expect(insertAt("Zobacz #strong[uwaga]| dalej", arrow)).toBe(
      "Zobacz #strong[uwaga]→| dalej",
    );
    expect(insertAt('Zobacz #link("https://a.pl")[stronę]|', arrow)).toBe(
      'Zobacz #link("https://a.pl")[stronę]→|',
    );
    expect(insertAt('#image("a.png")|', arrow)).toBe('#image("a.png")→|');
    expect(insertAt("#x|")).toBe("#xα|");
    expect(insertAt("Wartość #x| jest", arrow)).toBe("Wartość #x→| jest");
    expect(insertAt("#let x = 1; Kąt |")).toBe("#let x = 1; Kąt α|");
    expect(insertAt("#let x = { 1 } Kąt |")).toBe("#let x = { 1 } Kąt α|");
    expect(insertAt("#if true [tak] else [nie] i potem |")).toBe(
      "#if true [tak] else [nie] i potem α|",
    );
    expect(insertAt("#if true { a } Kąt |")).toBe("#if true { a } Kąt α|");
    expect(insertAt("#box[#set text(red)] a potem |")).toBe(
      "#box[#set text(red)] a potem α|",
    );
    expect(insertAt("#let x = { 1 } + |")).toBe("#let x = { 1 } + sym.alpha|");
    expect(insertAt("#let f(x) = |")).toBe("#let f(x) = sym.alpha|");
    expect(insertAt("#if true [tak] else |")).toBe(
      "#if true [tak] else sym.alpha|",
    );
    expect(insertAt("$#box(1)|$")).toBe("$#box(1) alpha|$");
  });

  // covers: AC-8 (spec 0013)
  it("finds the right formula when a line holds two", () => {
    expect(insertAt("$a$ i $b|$")).toBe("$a$ i $b alpha|$");
    expect(insertAt("$a|$ i $b$")).toBe("$a alpha|$ i $b$");
    expect(insertAt("$a$ i | $b$")).toBe("$a$ i α| $b$");
  });

  // covers: AC-8 (spec 0013)
  it("keeps the name a separate word before a call and after an attachment", () => {
    expect(insertAt("$x^|(2)$")).toBe("$x^alpha |(2)$");
    expect(insertAt("$x|+ 1$")).toBe("$x alpha |+ 1$");
    expect(insertAt("$x|\t$")).toBe("$x alpha|\t$");
  });

  // covers: AC-8 (spec 0013)
  it("replaces the whole body of a formula with the bare name", () => {
    expect(insertAt("$[x]$")).toBe("$alpha|$");
    expect(insertAt("$ [x + y] $")).toBe("$ alpha| $");
  });

  // covers: AC-10 (spec 0013), review 2026-12-06 nit 4
  it("keeps block math delimiters when replacing or inserting at the edge spaces", () => {
    expect(insertAt("$ [x ]$")).toBe("$ alpha| $");
    expect(insertAt("$[ x] $")).toBe("$ alpha| $");
    expect(insertAt("$[ x ]$")).toBe("$ alpha| $");
    expect(insertAt("$| x $")).toBe("$ alpha| x $");
    expect(insertAt("$ x |$")).toBe("$ x alpha| $");
    expect(insertAt("Wzór $ [x ]$.")).toBe("Wzór $ alpha| $.");
    expect(insertAt("Wzór $ x |$.")).toBe("Wzór $ x alpha| $.");
    expect(insertAt("Wzór $| x $.")).toBe("Wzór $ alpha| x $.");
    expect(insertAt("($[ x ]$)")).toBe("($ alpha| $)");
  });

  // covers: AC-8, AC-9, AC-10 (spec 0013)
  it("works the same in a CRLF note and leaves its line breaks alone", () => {
    expect(insertAt("$x|\r\n$")).toBe("$x alpha|\r\n$");
    expect(insertAt("$\r\n  x|\r\n$")).toBe("$\r\n  x alpha|\r\n$");
    expect(insertAt("$\r\n  |\r\n$")).toBe("$\r\n  alpha|\r\n$");
    expect(insertAt("Kąt |\r\nDalej $y$\r\n")).toBe("Kąt α|\r\nDalej $y$\r\n");
  });

  // covers: AC-8 (spec 0013)
  it("lands the caret after a glyph made of two code units or two code points", () => {
    expect(insertAt("Zbiór |", { name: "AA", glyph: "𝔸" })).toBe("Zbiór 𝔸|");
    expect(insertAt("a |b", { name: "inter.serif", glyph: "∩︀" })).toBe("a ∩︀|b");
  });

  // covers: AC-8 (spec 0013)
  it("adds a space after a letter outside Latin, but not after a lone symbol", () => {
    expect(insertAt("$β|$")).toBe("$β alpha|$");
    expect(insertAt("$→|$")).toBe("$→alpha|$");
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 major
  it("escapes a glyph that is Typst markup when it goes into prose", () => {
    const dollar = { name: "dollar", glyph: "$" };
    expect(insertAt("Cena: |", dollar)).toBe("Cena: \\$|");
    expect(insertAt("Cena: |", { name: "hash", glyph: "#\uFE0E" })).toBe(
      "Cena: \\#\uFE0E|",
    );
    expect(insertAt("a |b", { name: "ast.basic", glyph: "*\uFE0E" })).toBe(
      "a \\*\uFE0E|b",
    );
    for (const glyph of ["_", "\\", "`", "~", "@", "<", "[", "]", '"', "'"]) {
      expect(insertAt("a |b", { name: "x", glyph }), glyph).toBe(
        `a \\${glyph}|b`,
      );
    }
    expect(insertAt("= Cena |", dollar)).toBe("= Cena \\$|");
    expect(insertAt("#strong[cena |]", dollar)).toBe("#strong[cena \\$|]");
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 major
  it("escapes a line start or shorthand character only where Typst reads it so", () => {
    for (const { before, glyph, after, escape } of escapeCases.cases) {
      const marked = `${before}|${after}`;
      const expected = `${before}${escape ? "\\" : ""}${glyph}|${after}`;
      expect(
        insertAt(marked, { name: "x", glyph }),
        JSON.stringify(marked),
      ).toBe(expected);
    }
    const slash = { name: "slash", glyph: "/" };
    expect(insertAt("a |*b*", slash)).toBe("a \\/|*b*");
    expect(insertAt("*b*|", slash)).toBe("*b*\\/|");
    expect(insertAt("[|- a]", { name: "hyph.minus", glyph: "-" })).toBe(
      "[\\-|- a]",
    );
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 major
  it("keeps a markup glyph raw where it is not markup", () => {
    const dollar = { name: "dollar", glyph: "$" };
    expect(insertAt("`kod |`", dollar)).toBe("`kod $|`");
    expect(insertAt("```\nx |\n```", dollar)).toBe("```\nx $|\n```");
    expect(insertAt('#link("|")[a]', dollar)).toBe('#link("$|")[a]');
    expect(insertAt("// uwaga |", dollar)).toBe("// uwaga $|");
    expect(insertAt('$"tekst |"$', dollar)).toBe('$"tekst $|"$');
    expect(insertAt("$x|", dollar)).toBe("$x$|");
    expect(insertAt("#let x = |", dollar)).toBe("#let x = sym.dollar|");
  });

  // covers: AC-9 (spec 0013), review 2026-12-05 major
  it("lets a backslash the student already typed escape the glyph", () => {
    expect(insertAt("a \\|", { name: "dollar", glyph: "$" })).toBe("a \\$|");
    expect(insertAt("a \\\\|", { name: "dollar", glyph: "$" })).toBe(
      "a \\\\\\$|",
    );
  });

  // covers: AC-10 (spec 0013)
  it("never adds whitespace next to a dollar and leaves the rest untouched", () => {
    const source = "Przed $x$ i $ y $ po";
    const at = source.indexOf("x") + 1;
    const spans = classifySpans(source, 0, source.length).spans;
    const edit = symbolInsertion(source, at, at, spans, {
      name: "arrow.r",
      glyph: "→",
    });
    expect(edit).toEqual({
      from: at,
      to: at,
      insert: " arrow.r",
      caret: at + 8,
    });
    const next = source.slice(0, at) + edit.insert + source.slice(at);
    expect(next).toBe("Przed $x arrow.r$ i $ y $ po");
  });
});

// covers: spec 0014 AC-2, AC-3
describe("mathSymbolInsertion", () => {
  const alpha = { name: "alpha", glyph: "α" };
  const leq = { name: "lt.eq", glyph: "≤" };

  it("delegates to symbolInsertion inside closed inline and display math spans", () => {
    const inline = "$al$";
    const inlineSpans = classifySpans(inline, 0, inline.length).spans;
    expect(mathSymbolInsertion(inline, 1, 3, inlineSpans, alpha)).toEqual({
      from: 1,
      to: 3,
      insert: "alpha",
      caret: 6,
    });

    const display = "$ al $";
    const displaySpans = classifySpans(display, 0, display.length).spans;
    expect(mathSymbolInsertion(display, 2, 4, displaySpans, alpha)).toEqual({
      from: 2,
      to: 4,
      insert: "alpha",
      caret: 7,
    });
  });

  it("inserts the Typst symbol name with safe spacing inside unclosed math spans", () => {
    expect(mathSymbolInsertion("$al", 1, 3, [], alpha)).toEqual({
      from: 1,
      to: 3,
      insert: "alpha",
      caret: 6,
    });
    expect(mathSymbolInsertion("$x\\leq", 2, 6, [], leq)).toEqual({
      from: 2,
      to: 6,
      insert: " lt.eq",
      caret: 8,
    });
    expect(mathSymbolInsertion("$\\leqy", 1, 5, [], leq)).toEqual({
      from: 1,
      to: 5,
      insert: "lt.eq ",
      caret: 7,
    });
  });

  it("preserves display math edge spacing, handles unclosed trailing identifiers, and falls back to glyph in prose", () => {
    // Display math preserves outer spaces around `$ ... $`
    const displayExpr = "$ x al $";
    const displaySpans = classifySpans(
      displayExpr,
      0,
      displayExpr.length,
    ).spans;
    const displayEdit = mathSymbolInsertion(
      displayExpr,
      4,
      6,
      displaySpans,
      alpha,
    );
    expect(
      displayExpr.slice(0, displayEdit.from) +
        displayEdit.insert +
        displayExpr.slice(displayEdit.to),
    ).toBe("$ x alpha $");

    // Inline math right after operator needs no leading space
    const inlineOp = "$x+al$";
    const inlineOpSpans = classifySpans(inlineOp, 0, inlineOp.length).spans;
    expect(mathSymbolInsertion(inlineOp, 3, 5, inlineOpSpans, alpha)).toEqual({
      from: 3,
      to: 5,
      insert: "alpha",
      caret: 8,
    });

    // Unclosed math with following identifier adds trailing space
    expect(mathSymbolInsertion("$al x", 1, 3, [], alpha)).toEqual({
      from: 1,
      to: 3,
      insert: "alpha",
      caret: 6,
    });
    expect(mathSymbolInsertion("$alx", 1, 3, [], alpha)).toEqual({
      from: 1,
      to: 3,
      insert: "alpha ",
      caret: 7,
    });
    expect(mathSymbolInsertion("$\\leq", 1, 5, [], leq)).toEqual({
      from: 1,
      to: 5,
      insert: "lt.eq",
      caret: 6,
    });

    // Outside math delegates to symbolInsertion (glyph)
    expect(mathSymbolInsertion("Kąt ", 4, 4, [], alpha)).toEqual({
      from: 4,
      to: 4,
      insert: "α",
      caret: 5,
    });
  });
});

describe("mathSpaceEdit, mathSpaceBackspaceEdit, and mathEnterEdit", () => {
  it("pads both sides with a space inside an empty $$ pair", () => {
    const src = "$$";
    const spans = classifySpans(src, 0, src.length).spans;
    expect(mathSpaceEdit(src, 1, 1, spans)).toEqual({
      from: 1,
      to: 1,
      insert: "  ",
      selection: 2,
    });
  });

  it("does not double-pad between two adjacent math blocks $a$|$b$", () => {
    const src = "$a$$b$";
    const spans = classifySpans(src, 0, src.length).spans;
    expect(mathSpaceEdit(src, 3, 3, spans)).toBeNull();
  });

  it("ignores escaped dollars, non-empty selections, and non-empty math", () => {
    expect(mathSpaceEdit("\\$$", 2, 2, [mathSpan(1, 3)])).toBeNull();
    expect(mathSpaceEdit("$$", 0, 1, [mathSpan(0, 2)])).toBeNull();
    const nonEmpty = "$x$";
    expect(
      mathSpaceEdit(nonEmpty, 2, 2, classifySpans(nonEmpty, 0, 3).spans),
    ).toBeNull();
  });

  it("deletes both symmetric spaces on Backspace inside '$ | $'", () => {
    const src = "$  $";
    const spans = classifySpans(src, 0, src.length).spans;
    expect(mathSpaceBackspaceEdit(src, 2, 2, spans)).toEqual({
      from: 1,
      to: 3,
      insert: "",
      selection: 1,
    });
  });

  it("does not trigger symmetric Backspace when math has content or wrong caret", () => {
    const src = "$ x $";
    const spans = classifySpans(src, 0, src.length).spans;
    expect(mathSpaceBackspaceEdit(src, 2, 2, spans)).toBeNull();
    expect(mathSpaceBackspaceEdit("$  $", 1, 1, [mathSpan(0, 4)])).toBeNull();
  });

  it("expands $$ and '$  $' on Enter into a three-line block with tab indent", () => {
    const empty = "$$";
    expect(
      mathEnterEdit(empty, 1, 1, classifySpans(empty, 0, empty.length).spans),
    ).toEqual({
      from: 1,
      to: 1,
      insert: "\n\t\n",
      selection: 3,
    });

    const padded = "$  $";
    expect(
      mathEnterEdit(
        padded,
        2,
        2,
        classifySpans(padded, 0, padded.length).spans,
      ),
    ).toEqual({
      from: 1,
      to: 3,
      insert: "\n\t\n",
      selection: 3,
    });
  });

  it("preserves outer line indentation when expanding $$ with Enter", () => {
    const indented = "  $$";
    const spans = classifySpans(indented, 0, indented.length).spans;
    expect(mathEnterEdit(indented, 3, 3, spans)).toEqual({
      from: 3,
      to: 3,
      insert: "\n  \t\n  ",
      selection: 7,
    });
    const out = indented.slice(0, 3) + "\n  \t\n  " + indented.slice(3);
    expect(out).toBe("  $\n  \t\n  $");
  });

  it("does not expand Enter between adjacent math blocks $a$|$b$", () => {
    const src = "$a$$b$";
    const spans = classifySpans(src, 0, src.length).spans;
    expect(mathEnterEdit(src, 3, 3, spans)).toBeNull();
  });
});
