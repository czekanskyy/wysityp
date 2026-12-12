// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { MetadataSnapshot } from "../../bindings";
import { m } from "../../paraglide/messages.js";
import { applyLocale, initLocale } from "../locale";
import { EMPTY_METADATA } from "../metadata";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import TagDialog from "./TagDialog.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

const META: MetadataSnapshot = {
  ...EMPTY_METADATA,
  tag_defs: { Analiza: "blue", Egzamin: "red", Fizyka: "teal" },
  tags: { "a.typ": ["Analiza"], "b.typ": ["Analiza", "Egzamin"] },
  global_tag_counts: { Analiza: 3, Egzamin: 1, Fizyka: 0 },
};

function setup(metadata: MetadataSnapshot = META, open = true) {
  const session = reactive({
    tagDialogTarget: open ? { path: "a.typ", name: "a.typ" } : null,
    metadata,
    locale: "pl",
    accessibleNotePaths: ["a.typ", "b.typ"],
    labels: { dialogClose: "Zamknij", cancel: "Anuluj" },
    closeTagDialog: vi.fn(),
    setNoteTags: vi.fn<(path: string, tags: string[]) => Promise<void>>(
      async () => {},
    ),
    createAndAssignTag: vi.fn(async () => true),
    upsertTagDef: vi.fn(async () => {}),
    deleteTagDef: vi.fn(async () => {}),
  });
  mounted = render(TagDialog, { session: session as unknown as Session });
  return session;
}

const dialog = () =>
  document.querySelector<HTMLDialogElement>("dialog.tag-dlg")!;
const input = () => document.querySelector<HTMLInputElement>("#tag-dlg-input")!;
const rows = () =>
  [...dialog().querySelectorAll<HTMLElement>(".tg-row")].map((row) => ({
    name: row.querySelector(".tg-toggle")?.textContent?.trim(),
    checked: row.querySelector(".tg-toggle")?.getAttribute("aria-checked"),
    count: row.querySelector(".tg-cnt")?.textContent,
  }));
const toggle = (name: string) =>
  [...dialog().querySelectorAll<HTMLButtonElement>(".tg-toggle")].find(
    (el) => el.textContent?.trim() === name,
  )!;
const byLabel = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.getAttribute("aria-label") === label,
  );
// In Polish the chip's remove label and the row's delete label are the same
// words, so each lookup stays inside its own part of the dialog.
const removeChip = (name: string) =>
  [
    ...dialog().querySelectorAll<HTMLButtonElement>(".tg-active .tag-remove"),
  ].find((el) => el.getAttribute("aria-label") === m.tag_remove({ name }));
const deleteRow = (name: string) =>
  [...dialog().querySelectorAll<HTMLButtonElement>(".tg-del")].find(
    (el) => el.getAttribute("aria-label") === m.tag_dlg_delete({ name }),
  )!;
const byText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent?.trim() === text,
  );

function type(value: string) {
  input().value = value;
  input().dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}

function enter() {
  input().dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  flushSync();
}

describe("TagDialog", () => {
  // covers: AC-14
  it("stays closed with no target", () => {
    setup(META, false);
    expect(dialog().open).toBe(false);
  });

  // covers: AC-14
  it("lists every defined tag with its in scope count and ticks the note's tags", () => {
    setup();
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain(m.tag_dlg_title());
    expect(dialog().textContent).toContain("a.typ");
    expect(rows()).toEqual([
      { name: "Analiza", checked: "true", count: "2" },
      { name: "Egzamin", checked: "false", count: "1" },
      { name: "Fizyka", checked: "false", count: "0" },
    ]);
    expect(
      [...dialog().querySelectorAll(".tg-active .tag")].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["Analiza"]);
  });

  // covers: AC-14
  it("toggles a tag on and off and removes an active chip", async () => {
    const session = setup();
    toggle("Egzamin").click();
    await settle();
    expect(session.setNoteTags).toHaveBeenLastCalledWith("a.typ", [
      "Analiza",
      "Egzamin",
    ]);
    toggle("Analiza").click();
    await settle();
    expect(session.setNoteTags).toHaveBeenLastCalledWith("a.typ", []);
    removeChip("Analiza")!.click();
    await settle();
    expect(session.setNoteTags).toHaveBeenLastCalledWith("a.typ", []);
  });

  // covers: AC-14, review finding: two quick clicks never drop the first change
  it("runs quick tag toggles one after another from the latest tags", async () => {
    const session = setup();
    session.setNoteTags.mockImplementation(
      async (path: string, tags: string[]) => {
        session.metadata = {
          ...session.metadata,
          tags: { ...session.metadata.tags, [path]: tags },
        };
      },
    );
    toggle("Egzamin").click();
    toggle("Fizyka").click();
    await settle();
    await settle();
    expect(session.setNoteTags).toHaveBeenCalledTimes(2);
    expect(session.setNoteTags).toHaveBeenLastCalledWith("a.typ", [
      "Analiza",
      "Egzamin",
      "Fizyka",
    ]);
  });

  // covers: AC-14, review finding: a metadata refresh keeps what you typed
  it("keeps the typed name when metadata refreshes while open", () => {
    const session = setup();
    type("Nowy");
    session.metadata = {
      ...session.metadata,
      tag_defs: { ...session.metadata.tag_defs, Inny: "green" },
    };
    flushSync();
    expect(input().value).toBe("Nowy");
  });

  // covers: AC-17, verify finding D4: a language switch reaches the open dialog
  it("follows a language switch while open and keeps the typed name", () => {
    initLocale("pl");
    const session = setup();
    type("Nowy");
    expect(dialog().textContent).toContain(m.tag_dlg_active_label());
    applyLocale("en");
    session.locale = "en";
    flushSync();
    try {
      expect(dialog().textContent).toContain(
        m.tag_dlg_active_label({}, { locale: "en" }),
      );
      expect(dialog().textContent).not.toContain(
        m.tag_dlg_active_label({}, { locale: "pl" }),
      );
      expect(input().value).toBe("Nowy");
    } finally {
      applyLocale("pl");
    }
  });

  // covers: AC-14
  it("filters the list as you type and offers create only for a new name", () => {
    setup();
    type("egz");
    expect(rows().map((r) => r.name)).toEqual(["Egzamin"]);
    expect(byText(m.tag_dlg_create({ name: "egz" }))).toBeDefined();

    type("  EGZAMIN ");
    expect(byText(m.tag_dlg_create({ name: "EGZAMIN" }))).toBeUndefined();

    type("zzz");
    expect(dialog().textContent).toContain(m.tag_dlg_empty());

    type("x".repeat(41));
    expect(dialog().querySelector(".tg-new-row")).toBeNull();
  });

  // covers: AC-14
  it("creates a tag with the next unused colour, or the colour you pick", async () => {
    const session = setup();
    type(" Seminarium ");
    const swatches = [
      ...dialog().querySelectorAll<HTMLButtonElement>(
        ".tg-swatches [role=radio]",
      ),
    ];
    expect(swatches).toHaveLength(7);
    expect(
      swatches
        .find((el) => el.getAttribute("aria-checked") === "true")
        ?.getAttribute("aria-label"),
    ).toBe(m.tag_color_green());
    enter();
    await settle();
    expect(session.createAndAssignTag).toHaveBeenLastCalledWith(
      "a.typ",
      "Seminarium",
      "green",
    );
    expect(input().value).toBe("");

    type("Lab");
    byLabel(m.tag_color_violet())!.click();
    flushSync();
    byText(m.tag_dlg_create({ name: "Lab" }))!.click();
    await settle();
    expect(session.createAndAssignTag).toHaveBeenLastCalledWith(
      "a.typ",
      "Lab",
      "violet",
    );
  });

  // covers: AC-14
  it("keeps the typed name when the create is refused", async () => {
    const session = setup();
    session.createAndAssignTag.mockResolvedValueOnce(false);
    type("Nowy");
    enter();
    await settle();
    expect(input().value).toBe("Nowy");
  });

  // covers: AC-14
  it("toggles an existing tag on Enter when the name matches in any case", async () => {
    const session = setup();
    type("fizyka");
    enter();
    await settle();
    expect(session.createAndAssignTag).not.toHaveBeenCalled();
    expect(session.setNoteTags).toHaveBeenLastCalledWith("a.typ", [
      "Analiza",
      "Fizyka",
    ]);
    expect(input().value).toBe("");
  });

  // covers: AC-14
  it("recolours a tag from its colour dot", async () => {
    const session = setup();
    const dot = byLabel(m.tag_dlg_color_change({ name: "Egzamin" }))!;
    dot.click();
    flushSync();
    expect(dot.getAttribute("aria-expanded")).toBe("true");
    const recolor = dialog().querySelector(".tg-recolor")!;
    [...recolor.querySelectorAll<HTMLButtonElement>("[role=radio]")]
      .find((el) => el.getAttribute("aria-label") === m.tag_color_amber())!
      .click();
    await settle();
    expect(session.upsertTagDef).toHaveBeenCalledWith("Egzamin", "amber");
    expect(dialog().querySelector(".tg-recolor")).toBeNull();
  });

  // covers: AC-14
  it("deletes an unused tag at once and asks first for a tag in use", async () => {
    const session = setup();
    deleteRow("Fizyka").click();
    await settle();
    expect(session.deleteTagDef).toHaveBeenCalledWith("Fizyka");

    deleteRow("Analiza").click();
    await settle();
    expect(session.deleteTagDef).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(
      m.tag_dlg_delete_body({ count: 3 }),
    );
    byText(m.tag_dlg_delete_confirm())!.click();
    await settle();
    expect(session.deleteTagDef).toHaveBeenLastCalledWith("Analiza");
  });

  // covers: AC-14
  it("cancels a pending delete without deleting", async () => {
    const session = setup();
    deleteRow("Egzamin").click();
    await settle();
    byText("Anuluj")!.click();
    await settle();
    expect(session.deleteTagDef).not.toHaveBeenCalled();
  });

  // covers: AC-1, AC-14
  it("turns read only metadata into a locked view", async () => {
    const session = setup({ ...META, read_only: true });
    expect(dialog().querySelector(".tg-ro")?.textContent).toBe(
      m.tag_dlg_readonly(),
    );
    expect(removeChip("Analiza")).toBeUndefined();
    expect(toggle("Egzamin").disabled).toBe(true);
    expect(deleteRow("Egzamin").disabled).toBe(true);
    type("Nowy");
    expect(dialog().querySelector(".tg-new-row")).toBeNull();
    enter();
    await settle();
    expect(session.createAndAssignTag).not.toHaveBeenCalled();
  });

  // covers: AC-14
  // A screen reader must tell "take this tag off the note" from "delete it
  // everywhere".
  it("names the chip remove button and the row delete button differently", () => {
    setup();
    const remove = removeChip("Analiza")!.getAttribute("aria-label");
    const del = deleteRow("Analiza").getAttribute("aria-label");
    expect(remove).not.toBe(del);
  });

  // covers: AC-14
  it("closes through the session", () => {
    const session = setup();
    byLabel("Zamknij")!.click();
    flushSync();
    expect(session.closeTagDialog).toHaveBeenCalled();
  });
});
