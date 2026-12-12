import { describe, expect, it } from "vitest";
import type { MetadataSnapshot, TreeNode } from "../bindings";
import {
  allWorkspaceNotePaths,
  canonicalTagName,
  decoColorOf,
  decoIconToUiIcon,
  decoUiIconOf,
  EMPTY_METADATA,
  FOLDER_DECO_ICONS,
  globalTagCountOf,
  ITEM_COLOR_IDS,
  lookupDeco,
  lookupTags,
  nextUnusedTagColor,
  normalizeMetaKey,
  NOTE_DECO_ICONS,
  scopedTagCounts,
  sortedDefinedTags,
  TAG_COLOR_IDS,
  tagColorOf,
  usedScopedTags,
} from "./metadata";
import { icons } from "./ui/icons";

// covers: spec 0021 AC-1, AC-2, AC-13, AC-14, AC-16
describe("metadata helpers", () => {
  it("exposes exact icon and colour catalogs", () => {
    expect(NOTE_DECO_ICONS).toHaveLength(18);
    expect(FOLDER_DECO_ICONS).toHaveLength(18);
    expect(ITEM_COLOR_IDS).toHaveLength(9);
    expect(TAG_COLOR_IDS).toHaveLength(7);
  });

  it("normalizes Windows slashes and casing for lookup", () => {
    expect(normalizeMetaKey("Analiza\\Wykład 1.typ/")).toBe(
      "analiza/wykład 1.typ",
    );
    const snap: MetadataSnapshot = {
      ...EMPTY_METADATA,
      deco: {
        "Analiza/wyklad.typ": { icon: "sigma", color: "blue" },
        Fizyka: { icon: "atom", color: "teal" },
      },
      tags: {
        "Analiza/wyklad.typ": ["egzamin", "wazne"],
      },
      tag_defs: {
        egzamin: "red",
        wazne: "amber",
      },
      global_tag_counts: {
        egzamin: 4,
        wazne: 1,
      },
    };

    expect(lookupDeco(snap, "analiza\\WYKLAD.TYP")).toEqual({
      icon: "sigma",
      color: "blue",
    });
    expect(decoUiIconOf(snap, "analiza/wyklad.typ", "note")).toBe("sigma");
    expect(decoColorOf(snap, "analiza/wyklad.typ")).toBe("blue");
    expect(decoUiIconOf(snap, "Fizyka", "folder", true)).toBe("atom");
    expect(decoUiIconOf(snap, "missing", "folder", true)).toBe("openFolder");
    expect(decoUiIconOf(snap, "missing", "folder", false)).toBe("folder");
    expect(decoIconToUiIcon("file", "note")).toBe("note");
    expect(decoIconToUiIcon("edit", "note")).toBe("rename");

    expect(lookupTags(snap, "ANALIZA\\wyklad.typ")).toEqual([
      "egzamin",
      "wazne",
    ]);
    expect(canonicalTagName(snap, "EGZAMIN")).toBe("egzamin");
    expect(tagColorOf(snap, "EGZAMIN")).toBe("red");
    expect(tagColorOf(snap, "unknown")).toBe("gray");
    expect(globalTagCountOf(snap, "EGZAMIN")).toBe(4);
    expect(globalTagCountOf(snap, "unknown")).toBe(0);
  });

  it("picks the first unused non-gray tag colour and falls back to blue", () => {
    expect(nextUnusedTagColor({})).toBe("blue");
    expect(nextUnusedTagColor({ a: "blue", b: "green" })).toBe("amber");
    expect(
      nextUnusedTagColor({
        a: "blue",
        b: "green",
        c: "amber",
        d: "red",
        e: "violet",
        f: "teal",
      }),
    ).toBe("blue");
  });

  it("computes scoped tag counts and sorted workspace tags", () => {
    const tree: TreeNode[] = [
      {
        kind: "folder",
        name: "Semestr",
        path: "Semestr",
        children: [
          { kind: "note", name: "a.typ", path: "Semestr/a.typ", children: [] },
          { kind: "note", name: "b.typ", path: "Semestr/b.typ", children: [] },
        ],
      },
      { kind: "note", name: "c.typ", path: "c.typ", children: [] },
    ];
    const wsPaths = allWorkspaceNotePaths(tree);
    expect(wsPaths).toEqual(["Semestr/a.typ", "Semestr/b.typ", "c.typ"]);

    const snap: MetadataSnapshot = {
      ...EMPTY_METADATA,
      tag_defs: {
        źródło: "teal",
        analiza: "blue",
        puste: "gray",
      },
      tags: {
        "Semestr/a.typ": ["analiza", "źródło"],
        "Semestr/b.typ": ["analiza"],
      },
    };
    expect(sortedDefinedTags(snap, "pl")).toEqual([
      "analiza",
      "puste",
      "źródło",
    ]);
    const counts = scopedTagCounts(snap, wsPaths);
    expect(counts.get("analiza")).toBe(2);
    expect(counts.get("źródło")).toBe(1);
    expect(counts.get("puste")).toBeUndefined();

    expect(usedScopedTags(snap, wsPaths, "pl")).toEqual([
      { name: "analiza", color: "blue", count: 2 },
      { name: "źródło", color: "teal", count: 1 },
    ]);
  });
});

// covers: spec 0021 AC-5, AC-13, the page catalogs match the Rust allow lists exactly
describe("metadata catalogs", () => {
  it("lists the same 18 note icons and 18 folder icons as metadata.rs, in order", () => {
    expect([...NOTE_DECO_ICONS]).toEqual([
      "file",
      "book",
      "bookmark",
      "sigma",
      "func",
      "grid",
      "atom",
      "flask",
      "chart",
      "code",
      "globe",
      "bulb",
      "star",
      "heart",
      "flag",
      "calendar",
      "cap",
      "edit",
    ]);
    expect([...FOLDER_DECO_ICONS]).toEqual([
      "folder",
      "book",
      "cap",
      "sigma",
      "func",
      "grid",
      "atom",
      "flask",
      "chart",
      "code",
      "globe",
      "bulb",
      "star",
      "heart",
      "flag",
      "calendar",
      "package",
      "bookmark",
    ]);
  });

  it("lists the default plus 8 item colours and 7 tag colours that Rust accepts", () => {
    expect([...ITEM_COLOR_IDS]).toEqual([
      "",
      "red",
      "orange",
      "amber",
      "green",
      "teal",
      "blue",
      "violet",
      "pink",
    ]);
    expect([...TAG_COLOR_IDS]).toEqual([
      "gray",
      "blue",
      "green",
      "amber",
      "red",
      "violet",
      "teal",
    ]);
  });

  it("maps every catalog icon to a real UI icon instead of the fallback", () => {
    for (const id of NOTE_DECO_ICONS) {
      const ui = decoIconToUiIcon(id, "note");
      expect(ui in icons, `${id} -> ${ui}`).toBe(true);
      if (id !== "file" && id !== "edit") expect(ui).toBe(id);
    }
    for (const id of FOLDER_DECO_ICONS) {
      const ui = decoIconToUiIcon(id, "folder");
      expect(ui in icons, `${id} -> ${ui}`).toBe(true);
      if (id !== "folder") expect(ui).toBe(id);
    }
  });
});

// covers: spec 0021 AC-13, AC-14, AC-16, edge cases of the lookup helpers
describe("metadata lookups on edge input", () => {
  const snap: MetadataSnapshot = {
    ...EMPTY_METADATA,
    deco: {
      "a.typ": { icon: "not-an-icon", color: "neon" },
      Folder: { icon: "folder" },
    },
    tags: { "a.typ": ["Egzamin", "Ghost"] },
    tag_defs: { Egzamin: "red", Broken: "magenta" },
    global_tag_counts: { Egzamin: 0 },
  };

  it("returns nothing for an empty path", () => {
    expect(lookupDeco(snap, "")).toBeNull();
    expect(lookupTags(snap, "")).toEqual([]);
    expect(decoColorOf(snap, "")).toBe("");
  });

  it("falls back to the default icon and colour for unknown stored values", () => {
    expect(decoUiIconOf(snap, "a.typ", "note")).toBe("note");
    expect(decoUiIconOf(snap, "A.TYP", "folder", true)).toBe("openFolder");
    expect(decoColorOf(snap, "a.typ")).toBe("");
    expect(decoUiIconOf(snap, "folder", "folder", true)).toBe("openFolder");
    expect(decoIconToUiIcon(null, "note")).toBe("note");
    expect(decoIconToUiIcon("", "folder")).toBe("folder");
  });

  it("treats blank and unknown tag names as missing and an illegal colour as gray", () => {
    expect(canonicalTagName(snap, "   ")).toBeNull();
    expect(canonicalTagName(snap, " egzamin ")).toBe("Egzamin");
    expect(canonicalTagName(snap, "Ghost")).toBeNull();
    expect(tagColorOf(snap, "Broken")).toBe("gray");
    expect(globalTagCountOf(snap, "egzamin")).toBe(0);
  });

  it("counts a path once even when it is listed twice in other casing", () => {
    const counts = scopedTagCounts(snap, ["a.typ", "A.TYP", "a.typ/", ""]);
    expect(counts.get("Egzamin")).toBe(1);
  });

  it("shows a used but undefined tag as gray", () => {
    expect(usedScopedTags(snap, ["a.typ"], "en")).toEqual([
      { name: "Egzamin", color: "red", count: 1 },
      { name: "Ghost", color: "gray", count: 1 },
    ]);
  });

  it("does not count gray as a used colour when picking the next one", () => {
    expect(nextUnusedTagColor({ a: "gray" })).toBe("blue");
    expect(nextUnusedTagColor({ a: "blue", b: undefined })).toBe("green");
  });

  it("walks nested folders and skips empty folders", () => {
    const tree: TreeNode[] = [
      { kind: "folder", name: "E", path: "E", children: [] },
      {
        kind: "folder",
        name: "A",
        path: "A",
        children: [
          {
            kind: "folder",
            name: "B",
            path: "A/B",
            children: [
              { kind: "note", name: "x.typ", path: "A/B/x.typ", children: [] },
            ],
          },
        ],
      },
    ];
    expect(allWorkspaceNotePaths(tree)).toEqual(["A/B/x.typ"]);
    expect(allWorkspaceNotePaths([])).toEqual([]);
  });
});
