import { describe, expect, it } from "vitest";
import {
  SEARCH_CAP,
  findLineMatchOffset,
  groupSearchHits,
  highlightSnippet,
  nextHitIndex,
  parentDirTrail,
  searchSummaryKind,
} from "./search";

describe("highlightSnippet", () => {
  it("highlights all non-overlapping case-insensitive matches including Polish diacritics", () => {
    expect(
      highlightSnippet("Całka oznaczona i całka Riemanna", "całk"),
    ).toEqual([
      { text: "Całk", hit: true },
      { text: "a oznaczona i ", hit: false },
      { text: "całk", hit: true },
      { text: "a Riemanna", hit: false },
    ]);
  });

  it("handles leading/trailing whitespace in query and empty inputs safely", () => {
    expect(highlightSnippet("hello world", "  WORLD ")).toEqual([
      { text: "hello ", hit: false },
      { text: "world", hit: true },
    ]);
    expect(highlightSnippet("hello", "   ")).toEqual([
      { text: "hello", hit: false },
    ]);
    expect(highlightSnippet("", "hello")).toEqual([]);
  });

  it("handles Unicode length-changing lowercase without corrupting slices", () => {
    // Turkish capital dotted I (`İ`) lowercases to two UTF-16 code units (`i\u0307`).
    const res = highlightSnippet("AİB proof", "proof");
    expect(res).toEqual([
      { text: "AİB ", hit: false },
      { text: "proof", hit: true },
    ]);
  });
});

describe("parentDirTrail", () => {
  it("formats nested parent directories and omits top-level notes", () => {
    expect(parentDirTrail("note.typ")).toBe("");
    expect(parentDirTrail("Analiza/wyklad.typ")).toBe("Analiza");
    expect(parentDirTrail("Analiza/Lista 5/zad1.typ")).toBe(
      "Analiza / Lista 5",
    );
  });
});

describe("groupSearchHits", () => {
  it("groups hits by file in first-seen order with contiguous indices", () => {
    const groups = groupSearchHits(
      [
        { path: "a/one.typ", line: 3, snippet: "first proof" },
        { path: "two.typ", line: 10, snippet: "second proof" },
        { path: "a/one.typ", line: 9, snippet: "another Proof" },
      ],
      "proof",
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      path: "a/one.typ",
      name: "one.typ",
      dir: "a",
    });
    expect(groups[0].hits.map((h) => [h.index, h.line])).toEqual([
      [0, 3],
      [1, 9],
    ]);
    expect(groups[1]).toMatchObject({
      path: "two.typ",
      name: "two.typ",
      dir: "",
    });
    expect(groups[1].hits.map((h) => [h.index, h.line])).toEqual([[2, 10]]);
  });
});

describe("findLineMatchOffset", () => {
  it("returns exact anchor and head on the matching line", () => {
    const text = "Line 1\n= Całka Riemanna\nLine 3";
    const span = findLineMatchOffset(text, 2, "całka");
    expect(text.slice(span.anchor, span.head)).toBe("Całka");
  });

  it("clamps past-end lines and falls back to line start when edited away", () => {
    const text = "alpha\nbeta";
    expect(findLineMatchOffset(text, 2, "missing")).toEqual({
      anchor: 6,
      head: 6,
    });
    expect(findLineMatchOffset(text, 99, "beta")).toEqual({
      anchor: 6,
      head: 10,
    });
  });
});

describe("nextHitIndex", () => {
  it("steps forward and backward with wrap-around", () => {
    expect(nextHitIndex(-1, 3, 1)).toBe(0);
    expect(nextHitIndex(-1, 3, -1)).toBe(2);
    expect(nextHitIndex(2, 3, 1)).toBe(0);
    expect(nextHitIndex(0, 3, -1)).toBe(2);
    expect(nextHitIndex(1, 3, 1)).toBe(2);
    expect(nextHitIndex(-1, 0, 1)).toBe(-1);
  });
});

describe("searchSummaryKind", () => {
  it("selects accurate Polish 3-way plural buckets and cap states", () => {
    expect(searchSummaryKind(1, 1)).toBe("one_one");
    expect(searchSummaryKind(2, 1)).toBe("few_one");
    expect(searchSummaryKind(4, 2)).toBe("few_many");
    expect(searchSummaryKind(5, 1)).toBe("many_one");
    expect(searchSummaryKind(12, 3)).toBe("many_many");
    expect(searchSummaryKind(22, 4)).toBe("few_many");
    expect(searchSummaryKind(SEARCH_CAP, 1)).toBe("cap_one");
    expect(searchSummaryKind(SEARCH_CAP, 5)).toBe("cap_many");
  });
});
