import { describe, expect, it } from "vitest";

import {
  ancestorFolders,
  blankTitleSelection,
  createTab,
  crumbParts,
  cycleIndex,
  draftIsDisposable,
  editorText,
  findTabByKey,
  isAbsoluteKey,
  keyWasRemoved,
  moveItem,
  neighborIndex,
  notePlace,
  pathsMatch,
  previewReplaceable,
  pushClosed,
  retargetKey,
  sessionToken,
  storedEditorMatches,
  tabIsSettled,
  tabTitle,
} from "./tabs";

describe("tabs", () => {
  it("names a draft Untitled and a note by its file", () => {
    expect(tabTitle("draft", "C:/drafts/untitled.typ", "Untitled")).toBe(
      "Untitled",
    );
    expect(tabTitle("note", "week/lecture.typ", "Untitled")).toBe(
      "lecture.typ",
    );
    expect(tabTitle("template", "proof.typ", "Untitled")).toBe("proof.typ");
  });

  it("holds a tab's text with LF line breaks, as the editor does", () => {
    expect(editorText("a\r\nb\rc\n")).toBe("a\nb\nc\n");
    const tab = createTab(1, "draft", "d.typ", "= Tytuł\r\n", "Untitled");
    expect(tab.text).toBe("= Tytuł\n");
    expect(tab.origin).toBe("= Tytuł\n");
    expect(draftIsDisposable(tab)).toBe(true);
  });

  it("focuses a note that is already open, ignoring case", () => {
    const tabs = [
      createTab(1, "note", "Week/A.typ", "", "Untitled"),
      createTab(2, "draft", "C:/drafts/untitled.typ", "", "Untitled"),
    ];
    expect(findTabByKey(tabs, "note", "week/a.typ")).toBe(0);
    expect(findTabByKey(tabs, "note", "C:/drafts/untitled.typ")).toBe(-1);
    expect(findTabByKey(tabs, "draft", "c:/drafts/untitled.typ")).toBe(1);
  });

  it("cycles forward and backward and reorders", () => {
    expect(cycleIndex(3, 0, false)).toBe(1);
    expect(cycleIndex(3, 2, false)).toBe(0);
    expect(cycleIndex(3, 0, true)).toBe(2);
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });

  it("retargets a renamed note and closes a deleted folder", () => {
    expect(retargetKey("week/a.typ", "week", "term")).toBe("term/a.typ");
    expect(retargetKey("week", "week", "term")).toBe("term");
    expect(retargetKey("other.typ", "week", "term")).toBe("other.typ");
    expect(keyWasRemoved("week/a.typ", "week")).toBe(true);
    expect(keyWasRemoved("week", "week")).toBe(true);
    expect(keyWasRemoved("weekly.typ", "week")).toBe(false);
  });

  it("names a template for the session and picks a neighbor when one closes", () => {
    expect(sessionToken({ kind: "template", key: "proof.typ" })).toBe(
      "template:proof.typ",
    );
    expect(sessionToken({ kind: "note", key: "a.typ" })).toBe("a.typ");
    expect(neighborIndex(3, 1)).toBe(1);
    expect(neighborIndex(3, 2)).toBe(1);
    expect(neighborIndex(1, 0)).toBe(-1);
  });

  it("selects the blank heading word so the first key replaces it", () => {
    expect(blankTitleSelection("= Tytuł\n")).toEqual({ anchor: 2, head: 7 });
    expect(blankTitleSelection("= Title\n")).toEqual({ anchor: 2, head: 7 });
    expect("= Tytuł\n".slice(2, 7)).toBe("Tytuł");
    expect(blankTitleSelection("= Analiza\n")).toBeNull();
    expect(blankTitleSelection("= Tytuł\n\nnotatka\n")).toBeNull();
  });

  it("treats an untouched or blank draft as disposable and keeps written text", () => {
    const blank = createTab(
      1,
      "draft",
      "C:/drafts/untitled.typ",
      "= Tytuł\n",
      "Untitled",
    );
    expect(draftIsDisposable(blank)).toBe(true);
    expect(draftIsDisposable({ ...blank, text: "  \n" })).toBe(true);
    expect(draftIsDisposable({ ...blank, text: "= Title\n" })).toBe(true);
    expect(draftIsDisposable({ ...blank, text: "= Tytuł\n\nnotatka\n" })).toBe(
      false,
    );
    const restored = createTab(
      2,
      "draft",
      "C:/drafts/untitled-2.typ",
      "= wykład\n",
      "Untitled",
    );
    expect(restored.origin).toBe("");
    expect(draftIsDisposable(restored)).toBe(false);
    const note = createTab(3, "note", "a.typ", "= Tytuł\n", "Untitled");
    expect(draftIsDisposable(note)).toBe(false);
  });

  it("keeps undo history only when it is still the tab document", () => {
    expect(
      storedEditorMatches("= Tytuł\n\nnotatka\n", "= Tytuł\n\nnotatka\n"),
    ).toBe(true);
    expect(storedEditorMatches("= Tytuł\n", "= Tytuł\n\nnotatka\n")).toBe(
      false,
    );
    expect(storedEditorMatches(undefined, "= Tytuł\n")).toBe(false);
  });

  it("treats a relative note and its absolute path as the same file", () => {
    expect(pathsMatch("week/a.typ", "C:/Notes/week/a.typ")).toBe(true);
    expect(pathsMatch("C:/Notes/week/a.typ", "week/a.typ")).toBe(true);
    expect(pathsMatch("week/a.typ", "C:/Other/a.typ")).toBe(false);
    expect(pathsMatch("a.typ", "a.typ")).toBe(true);
  });

  it("never matches two different notes of the opened folder by suffix", () => {
    expect(pathsMatch("notatka.typ", "Analiza/notatka.typ")).toBe(false);
    expect(pathsMatch("Analiza/notatka.typ", "notatka.typ")).toBe(false);
    expect(pathsMatch("C:/Notes/a.typ", "D:/Notes/a.typ")).toBe(false);
    expect(pathsMatch("Week/A.typ", "week/a.typ")).toBe(true);
  });
});

describe("isAbsoluteKey", () => {
  it("tells a loose file path from a key inside the opened folder", () => {
    expect(isAbsoluteKey("C:/Users/me/notes/a.typ")).toBe(true);
    expect(isAbsoluteKey("c:\\notes\\a.typ")).toBe(true);
    expect(isAbsoluteKey("\\\\server\\share\\a.typ")).toBe(true);
    expect(isAbsoluteKey("/home/me/a.typ")).toBe(true);
    expect(isAbsoluteKey("lectures/a.typ")).toBe(false);
    expect(isAbsoluteKey("a.typ")).toBe(false);
  });
});

describe("tab strip helpers (spec 0011 M5)", () => {
  // covers: AC-18
  it("keeps the newest ten closed notes, newest last, without repeats", () => {
    let stack: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      stack = pushClosed(stack, `n${index}.typ`);
    }
    expect(stack).toHaveLength(10);
    expect(stack[0]).toBe("n2.typ");
    expect(stack.at(-1)).toBe("n11.typ");
    expect(pushClosed(["a.typ", "b.typ"], "A.TYP")).toEqual(["b.typ", "A.TYP"]);
  });

  // covers: AC-19
  it("lets a preview tab go only while nothing in it waits for disk", () => {
    const tab = {
      ...createTab(1, "note", "a.typ", "= A\n", "U"),
      preview: true,
    };
    expect(previewReplaceable(tab, "= A\n")).toBe(true);
    expect(previewReplaceable(tab, "= A\nx")).toBe(false);
    expect(previewReplaceable({ ...tab, preview: false }, "= A\n")).toBe(false);
    expect(previewReplaceable({ ...tab, dirty: true }, "= A\n")).toBe(false);
    expect(previewReplaceable({ ...tab, savePhase: "saving" }, "= A\n")).toBe(
      false,
    );
    expect(previewReplaceable({ ...tab, conflict: true }, "= A\n")).toBe(false);
    expect(previewReplaceable({ ...tab, saveFailed: true }, "= A\n")).toBe(
      false,
    );
    expect(tabIsSettled(tab)).toBe(true);
    expect(tabIsSettled({ ...tab, savePhase: "unsaved" })).toBe(false);
  });

  // covers: AC-20
  it("builds the breadcrumb for folder notes, loose files, drafts, and templates", () => {
    expect(crumbParts({ kind: "note", key: "a/b/c.typ" }, "Notes")).toEqual([
      { kind: "root", label: "Notes" },
      { kind: "folder", label: "a", path: "a" },
      { kind: "folder", label: "b", path: "a/b" },
    ]);
    expect(crumbParts({ kind: "note", key: "C:\\Docs\\x.typ" }, "")).toEqual([
      { kind: "loose" },
      { kind: "dir", label: "Docs", path: "C:\\Docs" },
    ]);
    expect(crumbParts({ kind: "draft", key: "C:/d/Szkic.typ" }, "N")).toEqual([
      { kind: "drafts" },
    ]);
    expect(crumbParts({ kind: "template", key: "t" }, "N")).toEqual([]);
  });

  it("labels where a note sits and lists its folders", () => {
    expect(notePlace("C:\\Docs\\x.typ", "N")).toBe("C:\\Docs\\x.typ");
    expect(notePlace("a/b.typ", "Notes")).toBe("Notes\\a\\b.typ");
    expect(notePlace("a/b.typ", "")).toBe("a\\b.typ");
    expect(ancestorFolders("a/b/c.typ")).toEqual(["a", "a/b"]);
    expect(ancestorFolders("c.typ")).toEqual([]);
  });
});
