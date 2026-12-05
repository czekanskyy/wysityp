// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { SymbolInfo } from "../../bindings";
import { m } from "../../paraglide/messages.js";
import { applyLocale, initLocale } from "../locale";
import { closeTopLayer, openLayerCount } from "../layers";
import type { Session } from "../state/session.svelte";

const hoisted = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock("../symbols", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../symbols")>()),
  loadSymbols: hoisted.load,
}));

import { SYMBOL_CATALOG, joinCatalog, type SymbolEntry } from "../symbols";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import SymbolDialog from "./SymbolDialog.svelte";

const GLYPHS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  theta: "θ",
  integral: "∫",
  "lt.eq": "≤",
  "arrow.r": "→",
};

/** Every catalog name, plus one the catalog does not know. */
function engineList(): SymbolInfo[] {
  const names = [
    ...SYMBOL_CATALOG.symbols.map((entry) => entry.name),
    "arrow.r.long.squiggly",
  ];
  return names.map((name, index) => ({
    name,
    glyph: GLYPHS[name] ?? String.fromCodePoint(0xe000 + index),
  }));
}

const ENTRIES = joinCatalog(engineList());
const GREEK = SYMBOL_CATALOG.symbols
  .filter((entry) => entry.category === "greek")
  .map((entry) => entry.name);

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  initLocale("pl");
});

beforeEach(() => {
  hoisted.load.mockReset();
  hoisted.load.mockResolvedValue(ENTRIES);
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  while (closeTopLayer()) {
    // Nothing the dialog opened may stay registered.
  }
  applyLocale("pl");
});

function setup(over: Record<string, unknown> = {}) {
  const session = reactive({
    locale: "pl",
    symbolsOpen: false,
    recentSymbols: [] as string[],
    insertSymbol: vi.fn((entry: SymbolEntry) => {
      void entry;
      session.symbolsOpen = false;
    }),
    closeSymbols: vi.fn(() => {
      session.symbolsOpen = false;
    }),
    ...over,
  });
  mounted = render(SymbolDialog, { session: session as unknown as Session });
  return session;
}

async function open(over: Record<string, unknown> = {}) {
  const session = setup(over);
  session.symbolsOpen = true;
  await settle();
  return session;
}

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>("dialog.dlg.sym")!;
}

function search(): HTMLInputElement {
  return dialog().querySelector<HTMLInputElement>("input.sym-search")!;
}

function tabs(): HTMLButtonElement[] {
  return [...dialog().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function selectedTab(): string | null {
  return (
    tabs()
      .find((tab) => tab.getAttribute("aria-selected") === "true")
      ?.textContent?.trim() ?? null
  );
}

function cells(): HTMLElement[] {
  return [...dialog().querySelectorAll<HTMLElement>('[role="option"]')];
}

function cellNames(): string[] {
  return cells().map((cell) => cell.getAttribute("title") ?? "");
}

function selectedCell(): HTMLElement | undefined {
  return cells().find((cell) => cell.getAttribute("aria-selected") === "true");
}

function detail(): HTMLElement {
  return dialog().querySelector<HTMLElement>(".sym-det")!;
}

async function type(text: string) {
  const input = search();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}

function button(label: string): HTMLButtonElement {
  const found = [
    ...dialog().querySelectorAll<HTMLButtonElement>("button"),
  ].find(
    (el) =>
      el.textContent?.trim() === label ||
      el.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

// covers: spec 0013 AC-2
describe("the symbol dialog frame", () => {
  it("stays closed and loads nothing until the session opens it", async () => {
    setup();
    await settle();
    expect(dialog().open).toBe(false);
    expect(hoisted.load).not.toHaveBeenCalled();
  });

  it("shows the head, a focused search box, tabs, grid, detail, and foot", async () => {
    await open();
    const el = dialog();
    expect(el.open).toBe(true);
    expect(el.querySelector(".dlg-title h2")?.textContent).toBe(m.sym_title());
    expect(el.querySelector(".dlg-title p")?.textContent).toBe(m.sym_sub());
    expect(el.querySelector(".dlg-ic")).not.toBeNull();
    expect(document.activeElement).toBe(search());
    expect(search().placeholder).toBe(m.sym_search_placeholder());
    expect(search().getAttribute("aria-label")).toBe(m.sym_search_label());
    expect(
      el.querySelector('[role="tablist"]')?.getAttribute("aria-label"),
    ).toBe(m.sym_tabs_label());
    const grid = el.querySelector('[role="listbox"]')!;
    expect(grid.getAttribute("aria-label")).toBe(m.sym_grid_label());
    expect(search().getAttribute("aria-controls")).toBe(grid.id);
    expect(el.querySelector(".sym-det")).not.toBeNull();
    expect(el.querySelector(".dlg-hint")?.textContent).toBe(m.sym_hint());
    expect(button(m.cancel())).toBeTruthy();
    expect(button(m.sym_insert()).classList.contains("primary")).toBe(true);
    expect(button(m.dlg_close())).toBeTruthy();
    expect(hoisted.load).toHaveBeenCalledTimes(1);
  });

  it("switches its words live with the locale", async () => {
    const session = await open();
    applyLocale("en");
    session.locale = "en";
    await settle();
    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      "Insert symbol",
    );
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual([
      "Recent",
      "Greek",
      "Operators",
      "Relations",
      "Arrows",
      "Sets and logic",
      "Analysis and more",
    ]);
  });

  it("shows the load failure and asks again on the next open", async () => {
    hoisted.load.mockRejectedValueOnce(new Error("no engine"));
    const session = await open();
    expect(dialog().querySelector(".sym-empty")?.textContent).toBe(
      m.sym_load_failed(),
    );
    expect(button(m.sym_insert()).disabled).toBe(true);
    session.symbolsOpen = false;
    await settle();
    session.symbolsOpen = true;
    await settle();
    expect(hoisted.load).toHaveBeenCalledTimes(2);
    expect(cellNames()).toEqual(GREEK);
  });
});

// covers: spec 0013 AC-3
describe("tabs", () => {
  it("lists Ostatnie and the six categories in order", async () => {
    await open();
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual([
      m.sym_cat_recent(),
      m.sym_cat_greek(),
      m.sym_cat_ops(),
      m.sym_cat_rel(),
      m.sym_cat_arr(),
      m.sym_cat_sets(),
      m.sym_cat_misc(),
    ]);
  });

  it("opens on Greckie when nothing was inserted yet", async () => {
    await open();
    expect(selectedTab()).toBe(m.sym_cat_greek());
    expect(cellNames()).toEqual(GREEK);
  });

  it("opens on Ostatnie when the recent list has symbols", async () => {
    await open({ recentSymbols: ["lt.eq", "alpha"] });
    expect(selectedTab()).toBe(m.sym_cat_recent());
    expect(cellNames()).toEqual(["lt.eq", "alpha"]);
  });

  it("shows the empty hint on an empty Ostatnie tab", async () => {
    await open();
    tabs()[0]!.click();
    await settle();
    expect(cells()).toHaveLength(0);
    expect(dialog().querySelector(".sym-empty")?.textContent).toBe(
      m.sym_recent_empty(),
    );
    expect(detail().textContent?.trim()).toBe(m.sym_detail_empty());
  });

  it("clears the search when a tab is clicked", async () => {
    await open();
    await type("alpha");
    expect(selectedTab()).toBeNull();
    tabs()[4]!.click();
    await settle();
    expect(search().value).toBe("");
    expect(selectedTab()).toBe(m.sym_cat_arr());
    expect(cellNames()).toContain("arrow.r");
    expect(document.activeElement).toBe(search());
  });
});

// covers: spec 0013 AC-4
describe("grid cells and the detail panel", () => {
  it("draws the glyph above the name with the name as title", async () => {
    await open();
    const first = cells()[0]!;
    expect(first.querySelector(".g")?.textContent).toBe("α");
    expect(first.querySelector(".n")?.textContent).toBe("alpha");
    expect(first.title).toBe("alpha");
  });

  it("shows the selected symbol's math, text, Unicode, and LaTeX rows", async () => {
    await open();
    const panel = detail();
    expect(panel.querySelector(".big")?.textContent).toBe("α");
    expect(panel.querySelector(".nm")?.textContent).toBe("alpha");
    const rows = [...panel.querySelectorAll("dt")].map((dt) => [
      dt.textContent,
      dt.nextElementSibling?.textContent,
    ]);
    expect(rows).toEqual([
      [m.sym_detail_math(), "$alpha$"],
      [m.sym_detail_text(), "α"],
      [m.sym_detail_unicode(), "U+03B1"],
      [m.sym_detail_latex(), "\\alpha"],
    ]);
  });

  it("leaves the LaTeX row out when the catalog knows none", async () => {
    await open();
    await type("arrow.r.long.squiggly");
    expect(detail().querySelector(".nm")?.textContent).toBe(
      "arrow.r.long.squiggly",
    );
    const terms = [...detail().querySelectorAll("dt")].map(
      (dt) => dt.textContent,
    );
    expect(terms).not.toContain(m.sym_detail_latex());
  });

  it("selects a cell on hover and on click", async () => {
    await open();
    cells()[2]!.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 10, clientY: 10 }),
    );
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[2]);
    expect(detail().querySelector(".nm")?.textContent).toBe(GREEK[2]);
    cells()[3]!.click();
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[3]);
  });

  it("ignores a move event when the pointer did not move", async () => {
    await open();
    cells()[2]!.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    await settle();
    key(search(), "ArrowRight");
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[3]);
    // A scroll puts another cell under the still pointer.
    cells()[5]!.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 5, clientY: 5 }),
    );
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[3]);
  });
});

// covers: spec 0013 AC-5
describe("search", () => {
  it("finds symbols outside the catalog and selects no tab", async () => {
    await open();
    await type("long.squiggly");
    expect(cellNames()).toEqual(["arrow.r.long.squiggly"]);
    expect(selectedTab()).toBeNull();
  });

  it("finds by Polish word with or without diacritics, LaTeX, and glyph", async () => {
    await open();
    await type("calka");
    expect(cellNames()[0]).toBe("integral");
    await type("całka");
    expect(cellNames()[0]).toBe("integral");
    await type("\\leq");
    expect(cellNames()[0]).toBe("lt.eq");
    await type("α");
    expect(cellNames()[0]).toBe("alpha");
  });

  it("shows the no match line with the query", async () => {
    await open();
    await type("zzzz");
    expect(cells()).toHaveLength(0);
    expect(dialog().querySelector(".sym-empty")?.textContent).toBe(
      m.sym_empty({ query: "zzzz" }),
    );
    expect(button(m.sym_insert()).disabled).toBe(true);
  });
});

// covers: spec 0013 AC-6
describe("keyboard and insertion", () => {
  it("selects the first cell each time the list changes", async () => {
    await open();
    key(search(), "ArrowDown");
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[7]);
    await type("arrow");
    expect(selectedCell()).toBe(cells()[0]);
    tabs()[1]!.click();
    await settle();
    expect(selectedCell()?.title).toBe(GREEK[0]);
  });

  it("moves by one cell left and right and by a row of 7 up and down", async () => {
    await open();
    const moves: [string, number][] = [
      ["ArrowRight", 1],
      ["ArrowRight", 2],
      ["ArrowDown", 9],
      ["ArrowLeft", 8],
      ["ArrowUp", 1],
      ["ArrowLeft", 0],
      ["ArrowLeft", 0],
      ["ArrowUp", 0],
    ];
    for (const [name, at] of moves) {
      const event = key(search(), name);
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(selectedCell()?.title, name).toBe(GREEK[at]);
    }
  });

  it("keeps the search box focused and points it at the selected cell", async () => {
    await open();
    key(search(), "ArrowRight");
    await settle();
    const cell = selectedCell()!;
    expect(cell.getAttribute("aria-selected")).toBe("true");
    expect(search().getAttribute("aria-activedescendant")).toBe(cell.id);
    expect(document.activeElement).toBe(search());
  });

  it("leaves left and right to the caret while the box holds text", async () => {
    await open();
    await type("arrow");
    const first = selectedCell();
    const left = key(search(), "ArrowRight");
    await settle();
    expect(left.defaultPrevented).toBe(false);
    expect(selectedCell()).toBe(first);
    const down = key(search(), "ArrowDown");
    await settle();
    expect(down.defaultPrevented).toBe(true);
    expect(selectedCell()).not.toBe(first);
  });

  it("inserts the selected symbol on Enter", async () => {
    const session = await open();
    key(search(), "ArrowRight");
    await settle();
    const enter = key(search(), "Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(session.insertSymbol).toHaveBeenCalledTimes(1);
    expect(session.insertSymbol.mock.calls[0]![0]).toMatchObject({
      name: GREEK[1],
    });
  });

  it("inserts on a double click and on the Insert button", async () => {
    const session = await open();
    cells()[4]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(session.insertSymbol.mock.calls[0]![0]).toMatchObject({
      name: GREEK[4],
    });
    session.symbolsOpen = true;
    await settle();
    button(m.sym_insert()).click();
    expect(session.insertSymbol.mock.calls[1]![0]).toMatchObject({
      name: GREEK[0],
    });
  });

  it("does not insert while a composition is running", async () => {
    const session = await open();
    key(search(), "Enter", { isComposing: true });
    expect(session.insertSymbol).not.toHaveBeenCalled();
  });

  it("closes without inserting on Esc, Cancel, and the close button", async () => {
    const session = await open();
    expect(openLayerCount()).toBe(1);
    closeTopLayer();
    await settle();
    expect(session.closeSymbols).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(false);
    session.symbolsOpen = true;
    await settle();
    button(m.cancel()).click();
    await settle();
    expect(session.closeSymbols).toHaveBeenCalledTimes(2);
    session.symbolsOpen = true;
    await settle();
    button(m.dlg_close()).click();
    await settle();
    expect(session.closeSymbols).toHaveBeenCalledTimes(3);
    expect(session.insertSymbol).not.toHaveBeenCalled();
  });

  it("keeps focus in the search box when a cell is pressed", async () => {
    await open();
    const down = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    cells()[1]!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it("starts clean on the next open", async () => {
    const session = await open();
    await type("arrow");
    session.symbolsOpen = false;
    await settle();
    session.recentSymbols = ["beta"];
    session.symbolsOpen = true;
    await settle();
    expect(search().value).toBe("");
    expect(selectedTab()).toBe(m.sym_cat_recent());
    expect(cellNames()).toEqual(["beta"]);
    expect(hoisted.load).toHaveBeenCalledTimes(1);
  });
});
