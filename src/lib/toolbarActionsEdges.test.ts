import { describe, expect, it } from "vitest";
import {
  COLOR_SWATCHES,
  applyRange,
  clearFormatting,
  colorEdit,
  formatEdit,
  formatShortcut,
  runFormat,
  type FormatAction,
  type FormatEditor,
  type FormatOptions,
  type RangeEdit,
} from "./toolbarActions";

function edited(
  source: string,
  from: number,
  to: number,
  action: FormatAction,
  options?: FormatOptions,
): { text: string; selected: string; edit: RangeEdit } {
  const edit = formatEdit(source, from, to, action, options);
  const text = applyRange(source, edit);
  return { text, selected: text.slice(edit.anchor, edit.head), edit };
}

// Every edit must be a valid CodeMirror change: from <= to, inside the text,
// and the selection inside the new text.
function valid(source: string, edit: RangeEdit): boolean {
  const next = applyRange(source, edit);
  return (
    edit.from <= edit.to &&
    edit.from >= 0 &&
    edit.to <= source.length &&
    edit.anchor >= 0 &&
    edit.head <= next.length
  );
}

describe("wrap toggles (AC-25)", () => {
  it("toggles every wrap action off with the selection a second press leaves", () => {
    const actions: [FormatAction, string][] = [
      ["super", "#super[a]"],
      ["sub", "#sub[a]"],
      ["highlight", "#highlight[a]"],
      ["footnote", "#footnote[a]"],
    ];
    for (const [action, wrapped] of actions) {
      const on = edited("a", 0, 1, action);
      expect(on.text).toBe(wrapped);
      expect(on.selected).toBe("a");
      const off = edited(on.text, on.edit.anchor, on.edit.head, action);
      expect(off.text).toBe("a");
      expect(off.selected).toBe("a");
      // A third press wraps again from the selection the second one left.
      expect(
        edited(off.text, off.edit.anchor, off.edit.head, action).text,
      ).toBe(wrapped);
    }
  });

  it("takes a wrap off when the whole wrap is selected", () => {
    expect(edited("#super[ab]", 0, 10, "super")).toMatchObject({
      text: "ab",
      selected: "ab",
    });
    expect(edited("#footnote[x]", 0, 12, "footnote").text).toBe("x");
    expect(edited("#highlight[x]", 0, 13, "highlight").text).toBe("x");
  });

  it("wraps again, not off, when the selection only touches one side of a wrap", () => {
    // `[` is before the selection but `]` is not right after it.
    expect(edited("#super[ab]", 7, 8, "super").text).toBe("#super[#super[a]b]");
    expect(edited("#super[ab]", 1, 10, "super").text).toBe(
      "##super[super[ab]]",
    );
  });

  it("toggles the wrap that sits only inside a bigger selection", () => {
    const source = "x #sub[2] y";
    expect(edited(source, 2, 9, "sub").text).toBe("x 2 y");
    // A wider selection still wraps, because it is not exactly the wrap.
    expect(edited(source, 0, 11, "sub").text).toBe("#sub[x #sub[2] y]");
  });

  it("unwraps a colour swatch of the same colour and wraps another colour around it", () => {
    const red = colorEdit("a", 0, 1, "text", "red");
    const once = applyRange("a", red);
    expect(once).toBe("#text(fill: red)[a]");
    const blue = colorEdit(once, red.anchor, red.head, "text", "blue");
    // The selection sits inside the red wrap, so blue goes inside it.
    expect(applyRange(once, blue)).toBe(
      "#text(fill: red)[#text(fill: blue)[a]]",
    );
    // Pressing the same swatch with the selection on the wrapped text unwraps.
    const back = colorEdit(once, red.anchor, red.head, "text", "red");
    expect(applyRange(once, back)).toBe("a");
  });

  it("writes every swatch as a Typst named colour for both kinds", () => {
    expect([...COLOR_SWATCHES]).toEqual([
      "red",
      "orange",
      "green",
      "teal",
      "blue",
      "purple",
    ]);
    for (const color of COLOR_SWATCHES) {
      expect(applyRange("x", colorEdit("x", 0, 1, "text", color))).toBe(
        `#text(fill: ${color})[x]`,
      );
      expect(applyRange("x", colorEdit("x", 0, 1, "highlight", color))).toBe(
        `#highlight(fill: ${color}.lighten(60%))[x]`,
      );
    }
  });

  it("puts the caret inside an empty colour wrap and an empty highlight", () => {
    const edit = colorEdit("ab", 1, 1, "highlight", "teal");
    expect(applyRange("ab", edit)).toBe(
      "a#highlight(fill: teal.lighten(60%))[]b",
    );
    expect(edit.anchor).toBe(edit.head);
    expect(applyRange("ab", edit)[edit.anchor]).toBe("]");
  });

  it("reads a backwards selection like a forward one", () => {
    expect(edited("a b c", 3, 2, "super").text).toBe("a #super[b] c");
    expect(edited("a b c", 3, 2, "bold").text).toBe("a *b* c");
    expect(edited("a b c", 3, 2, "clear").text).toBe("a b c");
  });

  it("wraps a selection that spans lines without touching the line breaks", () => {
    expect(edited("ab\ncd", 0, 5, "highlight").text).toBe("#highlight[ab\ncd]");
  });

  it("keeps the selection on the same text for a footnote with a sample", () => {
    const first = edited("Tekst ", 6, 6, "footnote", { sample: "Treść" });
    expect(first.selected).toBe("Treść");
    const off = edited(
      first.text,
      first.edit.anchor,
      first.edit.head,
      "footnote",
      {
        sample: "Treść",
      },
    );
    expect(off.text).toBe("Tekst Treść");
  });
});

describe("clear formatting (AC-26)", () => {
  it("leaves plain text and escaped marks alone", () => {
    expect(clearFormatting("zwykły tekst")).toBe("zwykły tekst");
    expect(clearFormatting("\\*a\\* \\_b\\_ \\`c\\`")).toBe(
      "\\*a\\* \\_b\\_ \\`c\\`",
    );
  });

  it("removes doubled marks and a pair at the very start", () => {
    expect(clearFormatting("**mocne** __kursywa__")).toBe("mocne kursywa");
    expect(clearFormatting("*a* b")).toBe("a b");
    expect(clearFormatting("`a`")).toBe("a");
  });

  // Clearing changes marks only, never content: "Typst source is the truth".
  it("keeps an unpaired mark, whose partner may sit outside the selection", () => {
    expect(clearFormatting("*a")).toBe("*a");
    expect(clearFormatting("b_")).toBe("b_");
    expect(clearFormatting("`a")).toBe("`a");
  });

  it("keeps * and _ inside words", () => {
    expect(clearFormatting("snake_case i my_var_2")).toBe(
      "snake_case i my_var_2",
    );
    expect(clearFormatting("2*3 = 6, a 2 * 3 też")).toBe(
      "2*3 = 6, a 2 * 3 też",
    );
    expect(clearFormatting("*pole_x* i _a*b_")).toBe("pole_x i a*b");
  });

  it("leaves math, raw blocks, and comments as they are", () => {
    expect(clearFormatting("$a_1 + b_2$ i *x*")).toBe("$a_1 + b_2$ i x");
    expect(clearFormatting("$ x_(1) * y $")).toBe("$ x_(1) * y $");
    expect(clearFormatting("```py\nx_1 = *2*\n```")).toBe(
      "```py\nx_1 = *2*\n```",
    );
    expect(clearFormatting("`snake_case` i `*a*`")).toBe("snake_case i *a*");
    expect(clearFormatting("a // *uwaga*\n/* _b_ */ *c*")).toBe(
      "a // *uwaga*\n/* _b_ */ c",
    );
  });

  it("leaves URLs, link arguments, labels, and references as they are", () => {
    expect(clearFormatting('#link("https://x.pl/_a_b_")[*tu*]')).toBe(
      '#link("https://x.pl/_a_b_")[tu]',
    );
    expect(clearFormatting("https://x.pl/_a_ i *b*")).toBe(
      "https://x.pl/_a_ i b",
    );
    expect(clearFormatting("= Tytuł <_moja_etykieta_>\n@_moja_etykieta_")).toBe(
      "= Tytuł <_moja_etykieta_>\n@_moja_etykieta_",
    );
    expect(clearFormatting('#set text(font: "_x_")\n*a*')).toBe(
      '#set text(font: "_x_")\na',
    );
    expect(clearFormatting("\\*a\\* i \\_b\\_")).toBe("\\*a\\* i \\_b\\_");
  });

  it("removes nested wraps in any order", () => {
    expect(clearFormatting("#strong[#emph[#underline[a]]]")).toBe("a");
    expect(clearFormatting("#highlight[#text(fill: red)[a] b]")).toBe("a b");
    expect(clearFormatting("#sub[#super[1]]")).toBe("1");
  });

  it("keeps a wrap that is not on the list and unwraps what is inside it", () => {
    expect(clearFormatting("#quote[#strong[a]]")).toBe("#quote[a]");
    expect(clearFormatting("#align(center)[*a*]")).toBe("#align(center)[a]");
    expect(clearFormatting("#footnote[_x_]")).toBe("#footnote[x]");
  });

  it("handles brackets and parentheses inside a wrap's argument and body", () => {
    expect(clearFormatting("#text(fill: rgb(10, 20, 30))[a [b] c]")).toBe(
      "a [b] c",
    );
    expect(clearFormatting("#strong[a \\] b]")).toBe("a \\] b");
    expect(clearFormatting("#text(fill: red)[a (b) c]")).toBe("a (b) c");
  });

  it("leaves an unclosed or content free call as it was", () => {
    expect(clearFormatting("#strong[abc")).toBe("#strong[abc");
    expect(clearFormatting("#text(fill: red")).toBe("#text(fill: red");
    expect(clearFormatting("#strong")).toBe("#strong");
    expect(clearFormatting("#strong(x) a")).toBe("#strong(x) a");
  });

  it("does not take a longer function name for a listed one", () => {
    expect(clearFormatting("#textbook[x]")).toBe("#textbook[x]");
    expect(clearFormatting("#strongly[x]")).toBe("#strongly[x]");
    expect(clearFormatting("#subtitle[x]")).toBe("#subtitle[x]");
  });

  it("keeps Polish letters and the text around the wraps", () => {
    expect(clearFormatting("Zażółć #strike[gęślą] _jaźń_")).toBe(
      "Zażółć gęślą jaźń",
    );
  });

  it("is steady: clearing twice gives the same text", () => {
    const text = "#highlight[*a*] #text(fill: red)[_b_] `c` #sub[#strong[d]]";
    expect(clearFormatting(clearFormatting(text))).toBe(clearFormatting(text));
  });

  it("clears only the selection and leaves the text around it", () => {
    const source = "*a* #strong[b] *c*";
    const result = edited(source, 4, 14, "clear");
    expect(result.text).toBe("*a* b *c*");
    expect(result.selected).toBe("b");
    expect(valid(source, result.edit)).toBe(true);
  });

  it("makes no edit with no selection and a clean selection stays the same text", () => {
    const empty = edited("*a* b", 2, 2, "clear");
    expect(empty.text).toBe("*a* b");
    expect(empty.edit.from).toBe(empty.edit.to);
    expect(edited("plain", 0, 5, "clear").text).toBe("plain");
  });
});

describe("indent, outdent, and term list on selections (AC-25)", () => {
  it("indents only the lines the selection touches", () => {
    const source = "a\nb\nc\nd";
    expect(edited(source, 2, 5, "indent").text).toBe("a\n  b\n  c\nd");
    expect(edited(source, 2, 2, "indent").text).toBe("a\n  b\nc\nd");
  });

  it("does not indent the line a selection only reaches the start of", () => {
    expect(edited("a\nb", 0, 2, "indent").text).toBe("  a\nb");
    expect(edited("a\nb", 0, 2, "outdent").text).toBe("a\nb");
    expect(edited("  a\n  b", 0, 4, "outdent").text).toBe("a\n  b");
    expect(edited("  a\n  b", 0, 5, "outdent").text).toBe("a\nb");
  });

  it("indents an empty line and keeps the caret on it", () => {
    const result = edited("a\n\nb", 2, 2, "indent");
    expect(result.text).toBe("a\n  \nb");
    expect(valid("a\n\nb", result.edit)).toBe(true);
    expect(result.edit.anchor).toBe(result.edit.head);
  });

  it("outdents one space, two spaces, and never more than two", () => {
    expect(edited(" a", 0, 2, "outdent").text).toBe("a");
    expect(edited("  a", 0, 3, "outdent").text).toBe("a");
    expect(edited("    a", 0, 5, "outdent").text).toBe("  a");
    expect(edited("a", 0, 1, "outdent").text).toBe("a");
    expect(edited("\ta", 0, 2, "outdent").text).toBe("\ta");
  });

  it("keeps a selection on the same letters after an indent", () => {
    const source = "ab\ncd";
    const result = edited(source, 1, 4, "indent");
    expect(result.text).toBe("  ab\n  cd");
    expect(result.selected).toBe("b\n  c");
  });

  it("keeps a selection on the same letters after an outdent", () => {
    const source = "  ab\n  cd";
    const result = edited(source, 3, 8, "outdent");
    expect(result.text).toBe("ab\ncd");
    expect(result.selected).toBe("b\nc");
  });

  it("works on the last line with no trailing break and on an empty note", () => {
    expect(edited("a\nb", 3, 3, "indent").text).toBe("a\n  b");
    expect(edited("", 0, 0, "indent").text).toBe("  ");
    expect(edited("", 0, 0, "outdent").text).toBe("");
  });

  it("indent then outdent gives back the text", () => {
    const source = "a\n b\n\nc";
    const once = edited(source, 0, source.length, "indent");
    const back = edited(once.text, once.edit.anchor, once.edit.head, "outdent");
    expect(back.text).toBe(source);
  });

  it("prefixes every selected line with the term marker and toggles it off", () => {
    const on = edited("a: x\nb: y", 0, 9, "term");
    expect(on.text).toBe("/ a: x\n/ b: y");
    expect(edited(on.text, on.edit.anchor, on.edit.head, "term").text).toBe(
      "a: x\nb: y",
    );
  });

  it("adds the marker to every line when only some already have it", () => {
    expect(edited("/ a: x\nb: y", 0, 11, "term").text).toBe("/ / a: x\n/ b: y");
  });

  it("puts the sample on its own paragraph after the caret's line", () => {
    expect(edited("a\nb", 0, 0, "term", { sample: "T: o" })).toMatchObject({
      text: "a\n\n/ T: o\n\nb",
      selected: "T: o",
    });
    expect(edited("", 0, 0, "term", { sample: "T: o" })).toMatchObject({
      text: "/ T: o",
      selected: "T: o",
    });
  });
});

describe("bullet and numbered over several lines", () => {
  it("switches a bullet list to a numbered one by adding the other marker", () => {
    const bullets = "- a\n- b";
    const result = edited(bullets, 0, 7, "numbered");
    expect(result.text).toBe("+ - a\n+ - b");
  });

  it("skips the line a selection only reaches the start of", () => {
    expect(edited("a\nb", 0, 2, "bullet").text).toBe("- a\nb");
  });

  it("treats an empty selection in an empty note as one line", () => {
    expect(edited("", 0, 0, "bullet").text).toBe("- ");
    expect(edited("- ", 2, 2, "bullet").text).toBe("");
  });
});

describe("alignment (AC-25)", () => {
  it("wraps the whole line from any caret position", () => {
    const source = "ab cd";
    for (const caret of [0, 2, 5]) {
      expect(edited(source, caret, caret, "align-right").text).toBe(
        "#align(right)[ab cd]",
      );
    }
  });

  it("cycles through right, centre, and left on one line", () => {
    const right = edited("tekst", 0, 0, "align-right");
    const centre = edited(right.text, 3, 3, "align-center");
    expect(centre.text).toBe("#align(center)[tekst]");
    const left = edited(centre.text, 3, 3, "align-left");
    expect(left.text).toBe("tekst");
    // Left on a plain line changes nothing.
    expect(edited("tekst", 2, 2, "align-left").text).toBe("tekst");
  });

  it("leaves the placeholder out when the line has text and uses it when empty", () => {
    expect(edited("a", 0, 0, "align-center", { sample: "Tekst" }).text).toBe(
      "#align(center)[a]",
    );
    expect(edited("a\n\nb", 2, 2, "align-center", { sample: "Tekst" })).toEqual(
      expect.objectContaining({
        text: "a\n#align(center)[Tekst]\nb",
        selected: "Tekst",
      }),
    );
  });

  it("wraps the lines of a multi line selection as one block and unwraps it again", () => {
    const wrapped = edited("a\nb\nc", 0, 5, "align-center");
    expect(wrapped.text).toBe("#align(center)[a\nb\nc]");
    // Selecting the whole wrap again unwraps it. A caret on one line of it
    // sees only that line, so it cannot.
    expect(
      edited(wrapped.text, 0, wrapped.text.length, "align-left").text,
    ).toBe("a\nb\nc");
  });

  it("does not touch the lines above and below the caret's line", () => {
    expect(edited("x\n#align(right)[y]\nz", 5, 5, "align-center").text).toBe(
      "x\n#align(center)[y]\nz",
    );
  });

  it("keeps the line's own content when a wrap holds brackets", () => {
    expect(edited("#align(center)[a [b] c]", 3, 3, "align-right").text).toBe(
      "#align(right)[a [b] c]",
    );
  });

  // `lastIndexOf("\n", -1)` still searches index 0, so a note whose first
  // character is a break once gave an edit with from > to, which CodeMirror
  // refuses (RangeError).
  it("aligns the first line of a note that starts with a blank line", () => {
    const source = "\nabc";
    const result = edited(source, 0, 0, "align-center", { sample: "Tekst" });
    expect(valid(source, result.edit)).toBe(true);
    expect(result.text).toBe("#align(center)[Tekst]\nabc");
  });

  it("treats two wraps on one line as two, not one greedy wrap", () => {
    const source = "#align(left)[a] #align(right)[b]";
    expect(edited(source, 0, 0, "align-center").text).toBe(
      `#align(center)[${source}]`,
    );
    expect(edited(source, 0, 0, "align-left").text).toBe(source);
    // A single wrap with nested brackets still comes off whole.
    expect(edited("#align(right)[#text[x]]", 0, 0, "align-left").text).toBe(
      "#text[x]",
    );
    expect(edited("#align(right)[a]", 0, 0, "align-center").text).toBe(
      "#align(center)[a]",
    );
  });

  // Indent, bullets, numbers, headings, and term list all skip a line the
  // selection only reaches the start of; alignment does the same.
  it("does not wrap the line a selection only reaches the start of", () => {
    expect(edited("a\nb", 0, 2, "align-center").text).toBe(
      "#align(center)[a]\nb",
    );
    expect(edited("a\nb\nc", 0, 4, "align-right").text).toBe(
      "#align(right)[a\nb]\nc",
    );
    // A caret at a line start is still on that line.
    expect(edited("a\nb", 2, 2, "align-center").text).toBe(
      "a\n#align(center)[b]",
    );
  });

  it("gives a valid edit for every caret position", () => {
    const source = "\n= Tytuł\n\n#align(center)[x]\nkoniec\n";
    for (const action of [
      "align-left",
      "align-center",
      "align-right",
    ] as FormatAction[]) {
      for (let at = 0; at <= source.length; at += 1) {
        const edit = formatEdit(source, at, at, action, { sample: "Tekst" });
        expect(valid(source, edit), `${action} at ${at}`).toBe(true);
      }
    }
  });
});

describe("block inserts (justify, page break, outline, date)", () => {
  it("makes a valid edit at every caret position of a mixed note", () => {
    const source = "\n= Tytuł\n\nakapit\ndrugi\n\n\nkoniec\n";
    const actions: FormatAction[] = ["justify", "pagebreak", "outline"];
    for (const action of actions) {
      for (let at = 0; at <= source.length; at += 1) {
        const edit = formatEdit(source, at, at, action);
        expect(valid(source, edit)).toBe(true);
        const text = applyRange(source, edit);
        // The block is on its own line and the note keeps all its old text.
        const block = edit.insert.trim();
        const lines = text.split("\n");
        expect(lines.filter((line) => line === block)).toHaveLength(1);
        // Taking the block out leaves the old text, apart from line breaks.
        expect(text.replace(block, "").replace(/\n/g, "")).toBe(
          source.replace(/\n/g, ""),
        );
      }
    }
  });

  it("puts the page break at the end of a note with a trailing break", () => {
    expect(edited("a\n", 2, 2, "pagebreak").text).toBe("a\n\n#pagebreak()");
    expect(edited("a\n\n", 3, 3, "outline").text).toBe("a\n\n#outline()");
  });

  it("does not split a line when the caret is in the middle of it", () => {
    expect(edited("ab", 1, 1, "pagebreak").text).toBe("ab\n\n#pagebreak()");
  });

  it("types an empty date as nothing and replaces a selection with the date", () => {
    expect(edited("a", 1, 1, "date").text).toBe("a");
    expect(edited("abc", 0, 3, "date", { date: "3 grudnia 2026" }).text).toBe(
      "3 grudnia 2026",
    );
  });

  it("leaves a date with Typst marks as plain text", () => {
    const edit = formatEdit("", 0, 0, "date", { date: "#x *y*" });
    expect(edit.insert).toBe("#x *y*");
  });
});

describe("the chord table (AC-25, AC-42)", () => {
  const chords = Object.entries(formatShortcut) as [FormatAction, string][];

  it("has no chord twice", () => {
    const seen = new Map<string, FormatAction>();
    for (const [action, chord] of chords) {
      expect(seen.get(chord), `${chord} for ${action}`).toBeUndefined();
      seen.set(chord, action);
    }
  });

  it("uses the spec's chord for each new action", () => {
    expect(formatShortcut).toMatchObject({
      super: "Ctrl+.",
      sub: "Ctrl+=",
      highlight: "Ctrl+Shift+H",
      color: "Ctrl+Shift+C",
      clear: "Ctrl+\\",
      footnote: "Ctrl+Alt+F",
    });
  });

  it("uses none of the chords spec 0010 reserves for the app", () => {
    // Ctrl+Alt plus A, C, E, L, N, O, S, X, Z, plus Settings and the sidebar.
    const reserved = new Set(
      ["A", "C", "E", "L", "N", "O", "S", "X", "Z"].map((l) => `Ctrl+Alt+${l}`),
    );
    reserved.add("Ctrl+,");
    reserved.add("Ctrl+Alt+B");
    reserved.add("Ctrl+Shift+W");
    for (const [action, chord] of chords) {
      expect(reserved.has(chord), `${action} ${chord}`).toBe(false);
    }
  });

  it("has a chord that starts with Ctrl for every action", () => {
    for (const [, chord] of chords)
      expect(chord.startsWith("Ctrl+")).toBe(true);
  });

  it("gives the actions without a chord no entry", () => {
    for (const action of [
      "term",
      "indent",
      "outdent",
      "align-left",
      "align-center",
      "align-right",
      "justify",
      "pagebreak",
      "outline",
      "date",
      "table",
    ] as FormatAction[]) {
      expect(formatShortcut[action]).toBeUndefined();
    }
  });
});

describe("runFormat", () => {
  function fakeEditor(text: string, anchor: number, head: number) {
    const calls: unknown[][] = [];
    const editor: FormatEditor = {
      getText: () => text,
      getPlace: () => ({ anchor, head }),
      replaceRange: (...args) => {
        calls.push(args);
      },
      focus: () => {},
    };
    return { editor, calls };
  }

  it("sends a plain edit through replaceRange with the selection the edit asks for", () => {
    const { editor, calls } = fakeEditor("ab", 0, 2);
    runFormat(editor, "super");
    expect(calls).toEqual([[0, 2, "#super[ab]", 7, 9]]);
  });

  it("reads a backwards selection from the editor", () => {
    const { editor, calls } = fakeEditor("ab", 2, 0);
    runFormat(editor, "bold");
    expect(calls).toEqual([[0, 2, "*ab*", 1, 3]]);
  });

  it("uses the editor's own helpers for math, code block, link, and table", () => {
    const calls: string[] = [];
    const editor: FormatEditor = {
      getText: () => "",
      getPlace: () => ({ anchor: 0, head: 0 }),
      replaceRange: () => calls.push("range"),
      focus: () => {},
      insertMath: (block) => calls.push(block ? "math-block" : "math-inline"),
      insertCodeBlock: () => calls.push("code-block"),
      insertLink: () => calls.push("link"),
      insertTable: (rows, cols) => calls.push(`table ${rows}x${cols}`),
    };
    runFormat(editor, "math-inline");
    runFormat(editor, "math-block");
    runFormat(editor, "code-block");
    runFormat(editor, "link");
    runFormat(editor, "table", { rows: 3, cols: 4 });
    runFormat(editor, "table");
    expect(calls).toEqual([
      "math-inline",
      "math-block",
      "code-block",
      "link",
      "table 3x4",
      "table 2x2",
    ]);
  });
});
