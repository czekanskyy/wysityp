import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { caretOf } from "./editor";
import {
  caretFromOffset,
  countWords,
  proseOf,
  saveShown,
  wordForm,
} from "./statusbar";

describe("caretFromOffset", () => {
  it("starts at line 1, column 1", () => {
    expect(caretFromOffset("", 0)).toEqual({ line: 1, column: 1 });
    expect(caretFromOffset("abc", 0)).toEqual({ line: 1, column: 1 });
  });

  it("counts the column from the line start", () => {
    expect(caretFromOffset("abc", 2)).toEqual({ line: 1, column: 3 });
    expect(caretFromOffset("ab\ncd\nef", 4)).toEqual({ line: 2, column: 2 });
  });

  it("puts the offset right after a break at column 1 of the next line", () => {
    expect(caretFromOffset("ab\ncd", 3)).toEqual({ line: 2, column: 1 });
    expect(caretFromOffset("ab\ncd", 2)).toEqual({ line: 1, column: 3 });
  });

  it("counts UTF-16 units", () => {
    expect(caretFromOffset("a😀b", 3)).toEqual({ line: 1, column: 4 });
  });

  it("clamps an offset outside the text", () => {
    expect(caretFromOffset("ab\ncd", 99)).toEqual({ line: 2, column: 3 });
    expect(caretFromOffset("ab\ncd", -4)).toEqual({ line: 1, column: 1 });
  });

  it("keeps the column of a CRLF break out of the next line", () => {
    // The editor text never holds `\r`, but a stray one must not add a line.
    expect(caretFromOffset("ab\r\ncd", 5)).toEqual({ line: 2, column: 2 });
    expect(caretFromOffset("ab\r\ncd", 2)).toEqual({ line: 1, column: 3 });
  });

  it("puts the end of a text that ends with a break on a new empty line", () => {
    expect(caretFromOffset("ab\ncd\n", 6)).toEqual({ line: 3, column: 1 });
    expect(caretFromOffset("\n", 1)).toEqual({ line: 2, column: 1 });
    expect(caretFromOffset("\n\n\n", 3)).toEqual({ line: 4, column: 1 });
  });

  it("counts a combining mark and an astral letter in UTF-16 units", () => {
    expect(caretFromOffset("áb", 3)).toEqual({ line: 1, column: 4 });
    expect(caretFromOffset("\u{1D4D0}x", 3)).toEqual({ line: 1, column: 4 });
  });

  it("agrees with the editor's own caret", () => {
    const text = "= Tytuł\n\nPierwszy wiersz\nąę\n";
    for (let head = 0; head <= text.length; head += 1) {
      const state = EditorState.create({
        doc: text,
        selection: { anchor: head },
      });
      const live = caretOf(state);
      expect(caretFromOffset(text, head)).toEqual({
        line: live.line,
        column: live.column,
      });
    }
  });
});

describe("countWords", () => {
  const cases: [string, string, number][] = [
    ["a heading", "= Tytuł", 1],
    ["marks and emphasis", "*Ala* ma _kota_.", 3],
    ["a function call with content", "#text(fill: red)[dwa słowa]", 2],
    ["math and a comment", "Wzór $a + b$ działa // uwaga", 2],
    ["raw text", "`kod` i tekst", 2],
    ["nothing", "", 0],
  ];
  for (const [name, text, count] of cases) {
    it(`counts ${name}`, () => {
      expect(countWords(text, "pl")).toBe(count);
    });
  }

  it("counts only blank text as zero", () => {
    expect(countWords("  \n\t ", "pl")).toBe(0);
  });

  it("drops a block comment and a fenced block", () => {
    expect(countWords("raz /* dwa\ntrzy */ cztery", "pl")).toBe(2);
    expect(countWords("przed\n```py\nprint(1)\n```\npo", "pl")).toBe(2);
  });

  it("drops nested argument lists", () => {
    expect(countWords('#figure(image("a.png"), caption: [x])[y z]', "pl")).toBe(
      2,
    );
  });

  it("counts a function name without arguments as nothing", () => {
    expect(countWords("#pagebreak() po", "pl")).toBe(1);
    expect(countWords("a #lorem b", "pl")).toBe(2);
  });

  it("keeps a link that holds two slashes", () => {
    expect(countWords("zobacz https://typst.app teraz", "pl")).toBeGreaterThan(
      2,
    );
  });

  it("does not run words together where something was cut", () => {
    expect(countWords("ala/* x */ma", "pl")).toBe(2);
  });

  it("counts an unclosed raw or math span to its end", () => {
    expect(countWords("słowo `nie zamknięte", "pl")).toBe(1);
    expect(countWords("słowo $a + b", "pl")).toBe(1);
  });

  it("counts the same in English", () => {
    expect(countWords("= Title\nTwo words", "en")).toBe(3);
  });

  it("counts Polish letters inside a word as one word", () => {
    expect(countWords("Zażółć gęślą jaźń", "pl")).toBe(3);
    expect(countWords("łódź", "pl")).toBe(1);
  });

  it("counts a number as a word and an apostrophe word as one", () => {
    expect(countWords("Rok 2024", "pl")).toBe(2);
    expect(countWords("don't stop", "en")).toBe(2);
  });

  it("counts the same text with CRLF breaks as with LF", () => {
    expect(countWords("raz\r\ndwa\r\ntrzy", "pl")).toBe(3);
    expect(countWords("// uwaga\r\nraz dwa", "pl")).toBe(2);
  });

  it("counts nothing for a note that is only markup", () => {
    expect(countWords("#pagebreak()", "pl")).toBe(0);
    expect(countWords("#outline()", "pl")).toBe(0);
    expect(countWords("```\nonly raw\n```", "pl")).toBe(0);
    expect(countWords("/* only a comment */", "pl")).toBe(0);
    expect(countWords("$x^2 + y^2$", "pl")).toBe(0);
    expect(countWords("// only a comment", "pl")).toBe(0);
  });

  it("drops an unclosed block comment to the end and keeps what came before", () => {
    expect(countWords("raz dwa /* trzy cztery", "pl")).toBe(2);
  });

  it("does not let a dollar inside raw text start math", () => {
    expect(countWords("`a $ b` tekst $x$ koniec", "pl")).toBe(2);
  });

  it("skips an escaped dollar inside math and an escaped hash outside it", () => {
    expect(countWords("raz $a \\$ b$ dwa", "pl")).toBe(2);
    expect(countWords("raz \\#dwa trzy", "pl")).toBe(3);
  });

  it("keeps the content after a function call and drops the call", () => {
    expect(countWords("#strong[dwa słowa] i koniec", "pl")).toBe(4);
    expect(countWords("#text(fill: red, size: 12pt)[jeden]", "pl")).toBe(1);
  });

  it("cuts an unbalanced argument list at the end of the text", () => {
    expect(countWords("raz #text(fill: red dwa trzy", "pl")).toBe(1);
  });

  it("counts a link as before the first double slash and drops the comment", () => {
    expect(countWords("http://a.pl // uwaga", "pl")).toBeGreaterThan(0);
    expect(countWords("http://a.pl // uwaga", "pl")).toBe(
      countWords("http://a.pl", "pl"),
    );
  });
});

describe("proseOf", () => {
  it("leaves plain text alone", () => {
    expect(proseOf("Ala ma kota")).toBe("Ala ma kota");
  });
});

describe("wordForm", () => {
  it("picks the Polish forms", () => {
    expect(wordForm(1, "pl")).toBe("one");
    for (const n of [2, 3, 4, 22, 23, 24, 102]) {
      expect(wordForm(n, "pl")).toBe("few");
    }
    for (const n of [0, 5, 11, 12, 13, 14, 21, 25, 100, 111]) {
      expect(wordForm(n, "pl")).toBe("many");
    }
  });

  // covers: AC-29
  it("follows the Polish rule across hundreds and teens", () => {
    const few = [22, 23, 24, 32, 42, 102, 122, 1002, 10_022];
    const many = [0, 5, 6, 10, 11, 12, 13, 14, 15, 19, 20, 21, 25, 31, 100];
    const manyTeens = [101, 111, 112, 113, 114, 211, 212, 1000, 1011, 1014];
    for (const n of few) expect(wordForm(n, "pl")).toBe("few");
    for (const n of [...many, ...manyTeens]) {
      expect(wordForm(n, "pl")).toBe("many");
    }
    expect(wordForm(1, "pl")).toBe("one");
    expect(wordForm(2.5, "pl")).toBe("many");
  });

  it("reads any locale but en as Polish", () => {
    expect(wordForm(2, "de")).toBe("few");
    expect(wordForm(2, "")).toBe("few");
  });

  it("maps English other to many", () => {
    expect(wordForm(1, "en")).toBe("one");
    expect(wordForm(0, "en")).toBe("many");
    expect(wordForm(2, "en")).toBe("many");
    expect(wordForm(3, "en")).toBe("many");
  });
});

describe("saveShown", () => {
  const base = {
    conflict: false,
    saveFailed: false,
    savePhase: "saved" as const,
  };

  it("shows saved when no note is open", () => {
    expect(saveShown(undefined)).toBe("saved");
  });

  it("follows the save phase", () => {
    expect(saveShown(base)).toBe("saved");
    expect(saveShown({ ...base, savePhase: "unsaved" })).toBe("unsaved");
    expect(saveShown({ ...base, savePhase: "saving" })).toBe("saving");
  });

  it("lets a failed save win over the phase and a conflict win over both", () => {
    expect(saveShown({ ...base, savePhase: "unsaved", saveFailed: true })).toBe(
      "failed",
    );
    expect(
      saveShown({
        ...base,
        savePhase: "unsaved",
        saveFailed: true,
        conflict: true,
      }),
    ).toBe("conflict");
  });
});
