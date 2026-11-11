import { describe, expect, it } from "vitest";

import {
  DRAFTS_UNSAVED,
  draftsProblem,
  hasUnsavedDraft,
  retargetDraftTabs,
} from "./draftsFolder";
import { createTab } from "./tabs";

describe("draftsProblem", () => {
  it("reads each Rust prefix", () => {
    expect(draftsProblem("draft-name-taken: untitled.typ")).toEqual({
      kind: "taken",
      name: "untitled.typ",
    });
    expect(draftsProblem("drafts-move-failed: access denied")).toEqual({
      kind: "failed",
      reason: "access denied",
    });
    expect(draftsProblem("drafts-move-stranded: D:/a.typ")).toEqual({
      kind: "stranded",
      paths: "D:/a.typ",
    });
    expect(draftsProblem("drafts-dir-refused: inside")).toEqual({
      kind: "refused",
    });
    expect(draftsProblem("drafts-dir-has-notes: lecture.typ")).toEqual({
      kind: "hasNotes",
      name: "lecture.typ",
    });
    expect(draftsProblem("drafts-dir-too-wide: C:\\")).toEqual({
      kind: "tooWide",
    });
    expect(draftsProblem("drafts-link-refused: D:/a.assets/x")).toEqual({
      kind: "link",
      path: "D:/a.assets/x",
    });
    expect(draftsProblem(DRAFTS_UNSAVED)).toEqual({ kind: "unsaved" });
    expect(draftsProblem("settings file is broken")).toEqual({
      kind: "other",
      reason: "settings file is broken",
    });
  });
});

describe("retargetDraftTabs", () => {
  const draft = createTab(1, "draft", "C:/data/drafts/untitled.typ", "", "U");
  const note = createTab(2, "note", "lecture.typ", "", "U");
  const loose = createTab(3, "note", "C:/data/drafts/untitled-2.typ", "", "U");

  it("moves draft tabs and bumps their epoch", () => {
    const next = retargetDraftTabs(
      [draft, note, loose],
      [
        { from: "C:/Data/Drafts/UNTITLED.typ", to: "D:/Szkice/untitled.typ" },
        {
          from: "C:/data/drafts/untitled-2.typ",
          to: "D:/Szkice/untitled-2.typ",
        },
      ],
    );
    expect(next[0]).toMatchObject({
      key: "D:/Szkice/untitled.typ",
      epoch: draft.epoch + 1,
      kind: "draft",
    });
    expect(next[1]).toBe(note);
    expect(next[2]).toBe(loose);
  });

  it("leaves every tab alone when nothing moved", () => {
    const tabs = [draft, note];
    expect(retargetDraftTabs(tabs, [])).toEqual(tabs);
  });
});

describe("hasUnsavedDraft", () => {
  const draft = createTab(1, "draft", "C:/d/untitled.typ", "", "U");
  it("is false when every draft is on disk", () => {
    expect(hasUnsavedDraft([draft])).toBe(false);
  });
  it("is true for a draft with unsaved text or a failed save", () => {
    expect(hasUnsavedDraft([{ ...draft, savePhase: "unsaved" }])).toBe(true);
    expect(hasUnsavedDraft([{ ...draft, saveFailed: true }])).toBe(true);
    expect(hasUnsavedDraft([{ ...draft, conflict: true }])).toBe(true);
  });
  it("ignores notes", () => {
    const note = createTab(2, "note", "a.typ", "", "U");
    expect(hasUnsavedDraft([{ ...note, savePhase: "unsaved" }])).toBe(false);
  });
});
