import { describe, expect, it } from "vitest";
import { keysLine } from "./startPage";

describe("keysLine (AC-36)", () => {
  it("splits a line into words and shortcuts in order", () => {
    expect(
      keysLine("Open <0> or look at <1>.", [
        ["Ctrl", "K"],
        ["Ctrl", "/"],
      ]),
    ).toEqual([
      { text: "Open " },
      { keys: ["Ctrl", "K"] },
      { text: " or look at " },
      { keys: ["Ctrl", "/"] },
      { text: "." },
    ]);
  });

  it("keeps the translator's word order", () => {
    expect(keysLine("<1> then <0>", [["A"], ["B"]])).toEqual([
      { keys: ["B"] },
      { text: " then " },
      { keys: ["A"] },
    ]);
  });

  it("returns one text part when there is no slot", () => {
    expect(keysLine("Nothing here", [])).toEqual([{ text: "Nothing here" }]);
  });

  it("draws an empty shortcut for a slot that has no keys", () => {
    expect(keysLine("<0>", [])).toEqual([{ keys: [] }]);
    expect(keysLine("", [])).toEqual([]);
  });
});
