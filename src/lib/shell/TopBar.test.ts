// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { MetadataSnapshot } from "../../bindings";
import { m } from "../../paraglide/messages.js";
import { EMPTY_METADATA } from "../metadata";
import type { Session } from "../state/session.svelte";
import type { TabModel } from "../tabs";
import {
  installBrowserGaps,
  reactive,
  render,
  type Mounted,
} from "../ui/testSupport.svelte";
import TopBar from "./TopBar.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

const META: MetadataSnapshot = {
  ...EMPTY_METADATA,
  tag_defs: { Analiza: "blue", Egzamin: "red" },
  tags: {
    "Kurs/a.typ": ["Analiza", "Egzamin"],
    "C:/Drafts/szkic.typ": ["Egzamin"],
  },
};

type FakeTab = { id: number; kind: string; key: string; name: string };

function setup(tab: FakeTab, metadata: MetadataSnapshot = META) {
  const session = reactive({
    rootName: "Notes",
    metadata,
    exporting: false,
    tabsCopy: {
      crumbs: "Ścieżka",
      drafts: "Szkice",
      loose: "Poza folderem",
      looseTitle: "Plik spoza folderu",
      pdf: "Eksportuj PDF",
    },
    tabLabel: (t: FakeTab) => t.name,
    revealFolder: vi.fn(),
    revealTab: vi.fn(),
    exportPdf: vi.fn(async () => {}),
    openPaletteMode: vi.fn(),
    removeNoteTag: vi.fn(async () => {}),
    openTagDialog: vi.fn(),
  });
  mounted = render(TopBar, {
    session: session as unknown as Session,
    tab: tab as unknown as TabModel,
  });
  return session;
}

const note: FakeTab = { id: 1, kind: "file", key: "Kurs/a.typ", name: "a.typ" };
const chips = () =>
  [...document.querySelectorAll<HTMLElement>(".top-tags .wt-tag")].map(
    (el) => ({
      name: el.querySelector(".tag-main")?.textContent?.trim(),
      color: [...(el.querySelector(".tag")?.classList ?? [])].find(
        (c) => c !== "tag",
      ),
      tip: el.title,
    }),
  );
const addButton = () =>
  document.querySelector<HTMLButtonElement>(".top-tags .tag-add");

describe("TopBar tag chips", () => {
  // covers: AC-15
  it("shows the note's tags in their colours with a filter tip", () => {
    setup(note);
    expect(chips()).toEqual([
      {
        name: "Analiza",
        color: "blue",
        tip: m.tag_filter_tip({ name: "Analiza" }),
      },
      {
        name: "Egzamin",
        color: "red",
        tip: m.tag_filter_tip({ name: "Egzamin" }),
      },
    ]);
    expect(addButton()?.textContent?.trim()).toBe(m.tag_add_btn());
    expect(addButton()?.title).toBe(m.tag_add_tip());
  });

  // covers: AC-12, AC-15
  it("opens # mode filtered by a chip's tag when the chip is pressed", () => {
    const session = setup(note);
    document
      .querySelectorAll<HTMLButtonElement>(".top-tags .tag-main")[1]!
      .click();
    expect(session.openPaletteMode).toHaveBeenCalledWith("#", "Egzamin");
  });

  // covers: AC-14, AC-15
  it("removes a tag from the note and opens the tags dialog from + Tag", () => {
    const session = setup(note);
    const remove = [
      ...document.querySelectorAll<HTMLButtonElement>(".top-tags .tag-remove"),
    ];
    expect(remove.map((el) => el.getAttribute("aria-label"))).toEqual([
      m.tag_remove({ name: "Analiza" }),
      m.tag_remove({ name: "Egzamin" }),
    ]);
    remove[0]!.click();
    expect(session.removeNoteTag).toHaveBeenCalledWith("Kurs/a.typ", "Analiza");
    addButton()!.click();
    expect(session.openTagDialog).toHaveBeenCalledWith("Kurs/a.typ", "a.typ");
  });

  // covers: AC-15
  it("matches a draft's tags by its disk path in either slash style", () => {
    setup({
      id: 2,
      kind: "draft",
      key: "C:\\Drafts\\szkic.typ",
      name: "szkic.typ",
    });
    expect(chips().map((c) => c.name)).toEqual(["Egzamin"]);
  });

  // covers: AC-15
  it("shows only + Tag for a note with no tags", () => {
    setup({ id: 3, kind: "file", key: "inna.typ", name: "inna.typ" });
    expect(chips()).toEqual([]);
    expect(addButton()).not.toBeNull();
  });

  // covers: AC-1, AC-15
  it("drops the remove buttons when metadata is read only but keeps the filter", () => {
    const session = setup(note, { ...META, read_only: true });
    expect(document.querySelectorAll(".top-tags .tag-remove")).toHaveLength(0);
    document.querySelector<HTMLButtonElement>(".top-tags .tag-main")!.click();
    expect(session.openPaletteMode).toHaveBeenCalledWith("#", "Analiza");
  });

  // covers: AC-15
  it("shows no tag strip on a template tab", () => {
    setup({ id: 4, kind: "template", key: "template:lecture", name: "Wykład" });
    expect(document.querySelector(".top-tags")).toBeNull();
  });
});
