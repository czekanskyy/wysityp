import { describe, expect, it, vi } from "vitest";
import {
  filterSpellIssues,
  findSpellIssueAtPos,
  isBadDictionaryWordError,
  isIssueSuppressed,
  mapByteRangesToUtf16,
  normalizeSpellWord,
  preserveReplacementCase,
  spellMenuCoordinates,
  validateDictionaryInput,
} from "./spell";

const encoder = new TextEncoder();

function issueFor(source: string, needle: string, occurrence = 0) {
  let pos = -1;
  for (let i = 0; i <= occurrence; i += 1) {
    pos = source.indexOf(needle, pos + 1);
  }
  if (pos < 0) throw new Error(`needle ${needle} not found in ${source}`);
  const start_byte = encoder.encode(source.slice(0, pos)).length;
  const end_byte = start_byte + encoder.encode(needle).length;
  return { start_byte, end_byte, word: needle };
}

describe("mapByteRangesToUtf16", () => {
  it("maps ASCII, 2-byte Polish letters, 3-byte symbols, and 4-byte emoji in one pass", () => {
    const source = "Zażółć 🎓 → typoo i drugii 🧮 koniec";
    const issues = [issueFor(source, "typoo"), issueFor(source, "drugii")];
    const mapped = mapByteRangesToUtf16(source, issues);
    expect(mapped).toHaveLength(2);
    expect(source.slice(mapped[0]!.from, mapped[0]!.to)).toBe("typoo");
    expect(source.slice(mapped[1]!.from, mapped[1]!.to)).toBe("drugii");
  });

  it("maps issues right at index 0 and at the exact end of the string", () => {
    const source = "pierwszyy ąę ostatnii";
    const issues = [
      issueFor(source, "pierwszyy"),
      issueFor(source, "ostatnii"),
    ];
    const mapped = mapByteRangesToUtf16(source, issues);
    expect(mapped).toEqual([
      { from: 0, to: 9, word: "pierwszyy" },
      { from: 13, to: 21, word: "ostatnii" },
    ]);
  });

  it("skips out-of-bounds, inverted, empty, and mid-codepoint byte spans safely", () => {
    const source = "żółć typoo";
    const valid = issueFor(source, "typoo");
    const mapped = mapByteRangesToUtf16(source, [
      { start_byte: -1, end_byte: 2, word: "neg" },
      { start_byte: 4, end_byte: 4, word: "empty" },
      { start_byte: 8, end_byte: 4, word: "inverted" },
      { start_byte: 1, end_byte: 3, word: "mid-utf8" },
      { start_byte: 0, end_byte: 999, word: "oob" },
      valid,
    ]);
    expect(mapped).toHaveLength(1);
    expect(source.slice(mapped[0]!.from, mapped[0]!.to)).toBe("typoo");
  });

  // covers: spec 0015 AC-2, AC-8
  it("maps CRLF lines with surrogate pairs and sorts out-of-order byte spans", () => {
    const source = "🎓pierwszyy\r\nZażółć → 🧮drugii\r\nostatnii";
    const third = issueFor(source, "ostatnii");
    const second = issueFor(source, "drugii");
    const first = issueFor(source, "pierwszyy");

    expect(mapByteRangesToUtf16("", [first])).toEqual([]);
    expect(mapByteRangesToUtf16(source, [])).toEqual([]);

    // Deliberately pass issues unsorted to verify sorted UTF-16 output.
    const mapped = mapByteRangesToUtf16(source, [third, first, second]);
    expect(mapped.map((r) => source.slice(r.from, r.to))).toEqual([
      "pierwszyy",
      "drugii",
      "ostatnii",
    ]);
    // 🎓 occupies 2 UTF-16 code units before "pierwszyy".
    expect(mapped[0]!.from).toBe(2);
    expect(mapped[0]!.to).toBe(11);
  });
});

describe("filterSpellIssues", () => {
  it("strips session-ignored words case-insensitively and normalizes smart apostrophes", () => {
    const ignored = new Set(["wysityp", "o'connor"]);
    const filtered = filterSpellIssues(
      [
        { from: 0, to: 7, word: "WYSITyp" },
        { from: 8, to: 16, word: "O\u2019Connor" },
        { from: 17, to: 22, word: "typoo" },
      ],
      ignored,
    );
    expect(filtered).toEqual([{ from: 17, to: 22, word: "typoo" }]);
    expect(normalizeSpellWord("O\u2019Connor")).toBe("o'connor");
  });
});

describe("preserveReplacementCase", () => {
  it("uppercases all-lowercase suggestions when the original word is titlecase", () => {
    expect(preserveReplacementCase("Ksiazka", "książka")).toBe("Książka");
    expect(preserveReplacementCase("Theorm", "theorem")).toBe("Theorem");
    expect(preserveReplacementCase("Zolc", "żółć")).toBe("Żółć");
    expect(preserveReplacementCase("Ćwiczeniee", "ćwiczenie")).toBe(
      "Ćwiczenie",
    );
    expect(preserveReplacementCase("Łodz", "łódź")).toBe("Łódź");
    expect(preserveReplacementCase("Ksiazka", "")).toBe("");
  });

  it("leaves suggestion casing untouched for lowercase, ALL-CAPS, camelCase, or proper-noun suggestions", () => {
    expect(preserveReplacementCase("ksiazka", "książka")).toBe("książka");
    expect(preserveReplacementCase("THEORM", "theorem")).toBe("theorem");
    expect(preserveReplacementCase("TeSt", "test")).toBe("test");
    expect(preserveReplacementCase("Polska", "Polska")).toBe("Polska");
    expect(preserveReplacementCase("Github", "GitHub")).toBe("GitHub");
    expect(preserveReplacementCase("A", "ale")).toBe("ale");
  });
});

describe("dictionary validation and error helpers", () => {
  it("recognizes bad-dictionary-word errors from Error instances and strings", () => {
    expect(
      isBadDictionaryWordError(new Error("bad-dictionary-word: foo bar")),
    ).toBe(true);
    expect(isBadDictionaryWordError("bad-dictionary-word: 123")).toBe(true);
    expect(isBadDictionaryWordError(new Error("io error"))).toBe(false);
    expect(isBadDictionaryWordError(null)).toBe(false);
  });

  it("matches Rust's checked_dictionary_word rules for client hints", () => {
    expect(validateDictionaryInput("  żółć  ")).toBe(true);
    expect(validateDictionaryInput("O'Connor")).toBe(true);
    expect(validateDictionaryInput("O\u2019Connor")).toBe(true);
    expect(validateDictionaryInput("a".repeat(64))).toBe(true);

    expect(validateDictionaryInput("")).toBe(false);
    expect(validateDictionaryInput("   ")).toBe(false);
    expect(validateDictionaryInput("two words")).toBe(false);
    expect(validateDictionaryInput("alpha1")).toBe(false);
    expect(validateDictionaryInput("hyphen-word")).toBe(false);
    expect(validateDictionaryInput("'leading")).toBe(false);
    expect(validateDictionaryInput("trailing'")).toBe(false);
    expect(validateDictionaryInput("\u2019leading")).toBe(false);
    expect(validateDictionaryInput("trailing\u2019")).toBe(false);
    expect(validateDictionaryInput("double''quote")).toBe(false);
    expect(validateDictionaryInput("mixed'\u2019quote")).toBe(false);
    expect(validateDictionaryInput("'")).toBe(false);
    expect(validateDictionaryInput("line\nbreak")).toBe(false);
    expect(validateDictionaryInput("tab\there")).toBe(false);
    expect(validateDictionaryInput("foo/bar")).toBe(false);
    expect(validateDictionaryInput("a".repeat(65))).toBe(false);
  });
});

describe("active-word and menu coordinate helpers", () => {
  it("checks suppression boundaries and finds the issue touching a caret position", () => {
    const issues = [
      { from: 0, to: 5, word: "typoo" },
      { from: 10, to: 16, word: "drugii" },
    ];
    expect(isIssueSuppressed(issues[0]!, null)).toBe(false);
    expect(isIssueSuppressed(issues[0]!, 0)).toBe(true);
    expect(isIssueSuppressed(issues[0]!, 5)).toBe(true);
    expect(isIssueSuppressed(issues[0]!, 6)).toBe(false);

    expect(findSpellIssueAtPos(issues, 3)).toEqual(issues[0]);
    expect(findSpellIssueAtPos(issues, 10)).toEqual(issues[1]);
    expect(findSpellIssueAtPos(issues, 7)).toBeNull();
  });

  it("uses coordsAtPos and falls back cleanly to the editor bounding rect", () => {
    const withCoords = {
      coordsAtPos: vi.fn((pos: number) =>
        pos === 10 ? { left: 120, bottom: 200 } : null,
      ),
      dom: { getBoundingClientRect: () => ({ left: 10, top: 20 }) },
    };
    expect(spellMenuCoordinates(withCoords, 10, 12)).toEqual({
      x: 120,
      y: 204,
    });

    const headFallback = {
      coordsAtPos: vi.fn((pos: number) =>
        pos === 12 ? { left: 150, bottom: 220 } : null,
      ),
      dom: { getBoundingClientRect: () => ({ left: 10, top: 20 }) },
    };
    expect(spellMenuCoordinates(headFallback, 10, 12)).toEqual({
      x: 150,
      y: 224,
    });

    const fallback = {
      coordsAtPos: vi.fn(() => null),
      dom: { getBoundingClientRect: () => ({ left: 40, top: 60 }) },
    };
    expect(spellMenuCoordinates(fallback, 10, 12)).toEqual({
      x: 56,
      y: 92,
    });
  });
});
