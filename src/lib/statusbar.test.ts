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
