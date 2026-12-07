import { describe, expect, it } from "vitest";
import {
  applyRange,
  clearFormatting,
  colorEdit,
  formatEdit,
  formatShortcut,
  tableSkeleton,
  type FormatOptions,
} from "./toolbarActions";

function edited(
  source: string,
  from: number,
  to: number,
  action: Parameters<typeof formatEdit>[3],
  options?: FormatOptions,
): { text: string; selected: string } {
  const edit = formatEdit(source, from, to, action, options);
  const text = applyRange(source, edit);
  return { text, selected: text.slice(edit.anchor, edit.head) };
}

describe("toolbar actions", () => {
  it("wraps a Polish selection and leaves the word selected", () => {
    const word = "całką";
    const source = `Przed ${word} po`;
    const from = source.indexOf(word);
    const to = from + word.length;
    expect(edited(source, from, to, "bold")).toEqual({
      text: "Przed *całką* po",
      selected: "całką",
    });
    expect(edited(source, from, to, "italic").text).toBe("Przed _całką_ po");
    expect(edited(source, from, to, "underline").text).toBe(
      "Przed #underline[całką] po",
    );
    expect(edited(source, from, to, "strike").text).toBe(
      "Przed #strike[całką] po",
    );
    expect(edited(source, from, to, "code").text).toBe("Przed `całką` po");
    expect(edited(source, from, to, "quote").text).toBe(
      "Przed #quote[całką] po",
    );
  });

  it("puts the caret inside an empty wrap", () => {
    const source = "Łódź";
    const edit = formatEdit(source, 4, 4, "bold");
    expect(applyRange(source, edit)).toBe("Łódź**");
    expect(edit.anchor).toBe(5);
    expect(edit.head).toBe(5);
  });

  it("replaces a heading marker and keeps the caret on the same letter", () => {
    const source = "Łódź jest całką";
    const caret = source.indexOf("jest");
    const edit = formatEdit(source, caret, caret, "heading-1");
    const text = applyRange(source, edit);
    expect(text).toBe("= Łódź jest całką");
    expect(text[edit.anchor]).toBe("j");
    expect(edited("== Całka w Łodzi", 0, 0, "heading-3").text).toBe(
      "=== Całka w Łodzi",
    );
    expect(edited("= Całka\n", 0, 0, "heading-0").text).toBe("Całka\n");
    expect(edited("==== Zbędny\ntekst", 0, 0, "heading-2").text).toBe(
      "== Zbędny\ntekst",
    );
  });

  it("toggles list markers on Polish lines, including a selection", () => {
    const source = "Łódź\ncałka";
    expect(edited(source, 0, source.length, "bullet").text).toBe(
      "- Łódź\n- całka",
    );
    expect(edited("- Łódź\n- całka", 0, 14, "bullet").text).toBe("Łódź\ncałka");
    expect(edited("Zbiór", 0, 5, "numbered").text).toBe("+ Zbiór");
  });

  it("inserts math, a link, a code block, and a table around Polish text", () => {
    expect(edited("całka", 0, 5, "math-inline").text).toBe("$całka$");
    const block = formatEdit("całka", 0, 5, "math-block");
    expect(applyRange("całka", block)).toBe("$\n  całka\n$");
    const link = edited("całka", 0, 5, "link");
    expect(link.text).toBe('#link("https://")[całka]');
    expect(link.selected).toBe("https://");
    const code = formatEdit("łódź", 0, 4, "code-block");
    expect(applyRange("łódź", code)).toBe("```\nłódź\n```");
    expect(code.anchor).toBe(4 + "łódź".length);
    const table = formatEdit("x", 1, 1, "table", { rows: 2, cols: 3 });
    expect(table.insert).toBe(
      [
        "#table(",
        "  columns: (1fr, 1fr, 1fr),",
        "  [], [], [],",
        "  [], [], [],",
        ")",
      ].join("\n"),
    );
  });

  it("clamps the table size", () => {
    expect(tableSkeleton(0, 99)).toContain(
      "columns: (1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr, 1fr)",
    );
    expect(
      tableSkeleton(0, 99)
        .split("\n")
        .filter((line) => line.includes("[]")),
    ).toHaveLength(1);
  });
});

describe("spec 0011 toolbar actions (AC-25 to AC-27)", () => {
  it("wraps superscript, subscript, highlight, and footnote", () => {
    const source = "x a y";
    expect(edited(source, 2, 3, "super")).toEqual({
      text: "x #super[a] y",
      selected: "a",
    });
    expect(edited(source, 2, 3, "sub").text).toBe("x #sub[a] y");
    expect(edited(source, 2, 3, "highlight").text).toBe("x #highlight[a] y");
    expect(edited(source, 2, 3, "footnote").text).toBe("x #footnote[a] y");
  });

  it("takes the same wrap off again, around or inside the selection", () => {
    const first = formatEdit("a", 0, 1, "super");
    const once = applyRange("a", first);
    expect(once).toBe("#super[a]");
    const second = formatEdit(once, first.anchor, first.head, "super");
    expect(applyRange(once, second)).toBe("a");
    expect(edited("#sub[2]", 0, 7, "sub")).toEqual({
      text: "2",
      selected: "2",
    });
    // A different wrap is not taken off.
    expect(edited("#sub[2]", 0, 7, "super").text).toBe("#super[#sub[2]]");
  });

  it("fills an empty footnote with the sample and selects it", () => {
    expect(
      edited("Tekst ", 6, 6, "footnote", { sample: "Treść przypisu" }),
    ).toEqual({
      text: "Tekst #footnote[Treść przypisu]",
      selected: "Treść przypisu",
    });
    expect(edited("ab", 1, 1, "super")).toEqual({
      text: "a#super[]b",
      selected: "",
    });
  });

  it("clears the listed wraps and marks inside the selection", () => {
    expect(
      clearFormatting(
        "#highlight(fill: red.lighten(60%))[*ważne*] i #text(fill: blue)[_x_] `k`",
      ),
    ).toBe("ważne i x k");
    expect(
      clearFormatting("#underline[#strike[a]] #super[1] #sub[2] #emph[b]"),
    ).toBe("a 1 2 b");
    expect(clearFormatting("#strong[c] \\*zostaje\\*")).toBe("c \\*zostaje\\*");
    expect(clearFormatting("#quote[cytat]")).toBe("#quote[cytat]");
    expect(edited("p *a* k", 2, 5, "clear")).toEqual({
      text: "p a k",
      selected: "a",
    });
  });

  it("changes nothing on clear with no selection", () => {
    const edit = formatEdit("*a*", 1, 1, "clear");
    expect(applyRange("*a*", edit)).toBe("*a*");
  });

  it("writes the colour swatches as Typst named colours and toggles them", () => {
    const text = colorEdit("a b", 2, 3, "text", "red");
    expect(applyRange("a b", text)).toBe("a #text(fill: red)[b]");
    const mark = colorEdit("a b", 2, 3, "highlight", "teal");
    const marked = applyRange("a b", mark);
    expect(marked).toBe("a #highlight(fill: teal.lighten(60%))[b]");
    const back = colorEdit(marked, mark.anchor, mark.head, "highlight", "teal");
    expect(applyRange(marked, back)).toBe("a b");
  });

  it("indents and outdents every line by two spaces", () => {
    expect(edited("a\nb", 0, 3, "indent").text).toBe("  a\n  b");
    expect(edited("   a\n b\nc", 0, 8, "outdent").text).toBe(" a\nb\nc");
    expect(edited("x", 1, 1, "indent")).toEqual({ text: "  x", selected: "" });
  });

  it("prefixes a term or inserts the sample on its own line", () => {
    expect(edited("Pojęcie: opis", 0, 7, "term").text).toBe("/ Pojęcie: opis");
    expect(edited("Wstęp", 5, 5, "term", { sample: "Termin: opis" })).toEqual({
      text: "Wstęp\n\n/ Termin: opis",
      selected: "Termin: opis",
    });
  });

  it("aligns the caret's whole line and replaces an existing wrap", () => {
    const source = "a\nśrodek\nb";
    const caret = source.indexOf("rod");
    expect(edited(source, caret, caret, "align-center")).toEqual({
      text: "a\n#align(center)[środek]\nb",
      selected: "środek",
    });
    const wrapped = "#align(center)[x]";
    expect(edited(wrapped, 3, 3, "align-right").text).toBe("#align(right)[x]");
    expect(edited(wrapped, 3, 3, "align-left").text).toBe("x");
    expect(edited("", 0, 0, "align-right", { sample: "Tekst" })).toEqual({
      text: "#align(right)[Tekst]",
      selected: "Tekst",
    });
  });

  it("inserts justify, page break, and outline as their own paragraph", () => {
    expect(edited("akapit", 3, 3, "justify").text).toBe(
      "akapit\n\n#set par(justify: true)",
    );
    expect(edited("a\n\nb", 2, 2, "pagebreak").text).toBe(
      "a\n\n#pagebreak()\n\nb",
    );
    expect(edited("a\nb", 1, 1, "outline").text).toBe("a\n\n#outline()\n\nb");
    expect(edited("", 0, 0, "pagebreak").text).toBe("#pagebreak()");
  });

  it("types the date as plain text over the selection", () => {
    expect(edited("dziś: X", 6, 7, "date", { date: "3 grudnia 2026" })).toEqual(
      { text: "dziś: 3 grudnia 2026", selected: "" },
    );
  });

  it("keeps the selection for the colour menu action", () => {
    expect(edited("ab", 0, 2, "color")).toEqual({ text: "ab", selected: "ab" });
  });

  it("gives the new chords from the Actions table", () => {
    expect(formatShortcut.super).toBe("Ctrl+.");
    expect(formatShortcut.sub).toBe("Ctrl+=");
    expect(formatShortcut.highlight).toBe("Ctrl+Shift+H");
    expect(formatShortcut.color).toBe("Ctrl+Shift+C");
    expect(formatShortcut.clear).toBe("Ctrl+\\");
    expect(formatShortcut.footnote).toBe("Ctrl+Alt+F");
    expect(formatShortcut.term).toBeUndefined();
  });

  // covers: spec 0016 AC-4
  it('preserves label-free #link("url") code arguments in clearFormatting while stripping surrounding marks', () => {
    expect(
      clearFormatting(
        '*ważne* #link("https://example.com/_a_*b*") oraz _kursywa_',
      ),
    ).toBe('ważne #link("https://example.com/_a_*b*") oraz kursywa');
    expect(clearFormatting('#link("https://typst.app/a_b")[*tekst*]')).toBe(
      '#link("https://typst.app/a_b")[tekst]',
    );
  });
});
