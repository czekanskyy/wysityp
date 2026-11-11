import { describe, expect, it } from "vitest";
import type { TreeNode } from "../bindings";
import {
  clampSidebarWidth,
  countNotes,
  nextTheme,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_START,
} from "./sidebarModel";

function note(path: string): TreeNode {
  return {
    name: path.split("/").pop() ?? path,
    path,
    kind: "note",
    children: [],
  };
}

function folder(path: string, children: TreeNode[]): TreeNode {
  return {
    name: path.split("/").pop() ?? path,
    path,
    kind: "folder",
    children,
  };
}

describe("clampSidebarWidth", () => {
  it("keeps the width between 240 and 440 px and starts at 264 px", () => {
    expect(SIDEBAR_START).toBe(264);
    expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN);
    expect(clampSidebarWidth(900)).toBe(SIDEBAR_MAX);
    expect(clampSidebarWidth(300.4)).toBe(300);
  });

  it("goes back to the start width for a broken value", () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_START);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(SIDEBAR_START);
  });
});

describe("countNotes", () => {
  it("counts notes at every depth and never counts folders", () => {
    const tree = [
      note("a.typ"),
      folder("lectures", [
        note("lectures/one.typ"),
        folder("lectures/old", [note("lectures/old/two.typ")]),
        folder("lectures/empty", []),
      ]),
    ];
    expect(countNotes(tree)).toBe(3);
    expect(countNotes([])).toBe(0);
  });
});

describe("nextTheme", () => {
  it("cycles system, light, dark, then system", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });
});
