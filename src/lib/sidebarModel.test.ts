import { describe, expect, it } from "vitest";
import type { TreeNode } from "../bindings";
import {
  childrenOf,
  clampSidebarWidth,
  countNotes,
  freeFolderName,
  nextTheme,
  parentOf,
  renameStem,
  renameTarget,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_START,
  SIDEBAR_STEP,
  sidebarWidthForKey,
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

describe("sidebarWidthForKey", () => {
  it("moves the edge by a step and stays inside the limits", () => {
    expect(sidebarWidthForKey("ArrowRight", 264)).toBe(264 + SIDEBAR_STEP);
    expect(sidebarWidthForKey("ArrowLeft", 264)).toBe(264 - SIDEBAR_STEP);
    expect(sidebarWidthForKey("ArrowLeft", SIDEBAR_MIN)).toBe(SIDEBAR_MIN);
    expect(sidebarWidthForKey("ArrowRight", SIDEBAR_MAX)).toBe(SIDEBAR_MAX);
  });

  it("goes to the limits on Home and End and back to the start on Enter", () => {
    expect(sidebarWidthForKey("Home", 300)).toBe(SIDEBAR_MIN);
    expect(sidebarWidthForKey("End", 300)).toBe(SIDEBAR_MAX);
    expect(sidebarWidthForKey("Enter", 300)).toBe(SIDEBAR_START);
  });

  it("leaves every other key alone", () => {
    for (const key of ["ArrowUp", "ArrowDown", "Tab", " ", "Escape", "a"]) {
      expect(sidebarWidthForKey(key, 300)).toBeNull();
    }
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

describe("freeFolderName", () => {
  it("takes the base name, then the first free number, compared without case", () => {
    expect(freeFolderName([], "Nowy folder")).toBe("Nowy folder");
    expect(freeFolderName(["Nowy folder"], "Nowy folder")).toBe(
      "Nowy folder 2",
    );
    expect(
      freeFolderName(["nowy FOLDER", "Nowy folder 2"], "Nowy folder"),
    ).toBe("Nowy folder 3");
    expect(freeFolderName(["Nowy folder 2"], "Nowy folder")).toBe(
      "Nowy folder",
    );
  });
});

describe("childrenOf", () => {
  it("finds the siblings under a folder at any depth", () => {
    const tree = [
      note("a.typ"),
      folder("lectures", [
        folder("lectures/old", [note("lectures/old/two.typ")]),
      ]),
    ];
    expect(childrenOf(tree, "").map((node) => node.name)).toEqual([
      "a.typ",
      "lectures",
    ]);
    expect(childrenOf(tree, "lectures/old").map((node) => node.name)).toEqual([
      "two.typ",
    ]);
    expect(childrenOf(tree, "missing")).toEqual([]);
  });
});

describe("inline rename names", () => {
  it("edits the name only and keeps a note's .typ", () => {
    expect(parentOf("lectures/one.typ")).toBe("lectures");
    expect(parentOf("top.typ")).toBe("");
    expect(renameStem("lectures/one.typ", "note")).toBe("one");
    expect(renameStem("lectures/old", "folder")).toBe("old");
    expect(renameTarget("lectures/one.typ", "note", " two ")).toBe(
      "lectures/two.typ",
    );
    expect(renameTarget("top.typ", "note", "x.typ")).toBe("x.typ");
    expect(renameTarget("lectures/old", "folder", "new")).toBe("lectures/new");
  });
});
