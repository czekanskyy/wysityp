// @vitest-environment jsdom
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { m } from "../../paraglide/messages.js";
import { openLayerCount } from "../layers";
import { shortcutOf } from "../actions";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import EditorToolbar from "./EditorToolbar.svelte";

let mounted: Mounted | null = null;

// jsdom measures nothing, so the toolbar's widths come from here.
const sectionWidths: Record<string, number> = {};
let midWidth = 2000;
const observers: (() => void)[] = [];

function labelsOfSections(): Record<string, string> {
  return {
    para: m.tb_sec_para(),
    chars: m.tb_sec_chars(),
    lists: m.tb_sec_lists(),
    math: m.tb_sec_math(),
    insert: m.tb_sec_insert(),
  };
}

function setWidths(widths: Record<string, number>) {
  const labels = labelsOfSections();
  for (const [id, width] of Object.entries(widths)) {
    sectionWidths[labels[id] ?? id] = width;
  }
}

const offsetWidth = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetWidth",
);
const clientWidth = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "clientWidth",
);

beforeAll(() => {
  installBrowserGaps();
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains("tb-sec")) {
        return sectionWidths[this.getAttribute("aria-label") ?? ""] ?? 0;
      }
      if (this.classList.contains("tb-more")) return 28;
      return 0;
    },
  });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return this.classList.contains("tb-mid") ? midWidth : 0;
    },
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        observers.push(this.callback);
      }
      disconnect() {
        const at = observers.indexOf(this.callback);
        if (at >= 0) observers.splice(at, 1);
      }
      unobserve() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    run();
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

beforeEach(() => {
  setWidths({ para: 120, chars: 200, lists: 130, math: 90, insert: 160 });
  midWidth = 2000;
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  observers.length = 0;
  // Nothing the toolbar opened may stay registered once it is gone.
  expect(openLayerCount()).toBe(0);
});

afterAll(() => {
  if (offsetWidth) {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", offsetWidth);
  }
  if (clientWidth) {
    Object.defineProperty(Element.prototype, "clientWidth", clientWidth);
  }
  vi.unstubAllGlobals();
});

function fakeEditor() {
  return {
    focus: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    insertTable: vi.fn(),
    insertImageFromDialog: vi.fn(),
  };
}

function setup(over: Record<string, unknown> = {}) {
  const editor = fakeEditor();
  const session = reactive({
    toolbarMode: "compact" as "compact" | "full",
    locale: "pl",
    uiSize: 100,
    viewMode: "split" as "source" | "split" | "rendered",
    caret: { line: 1, column: 1, lineText: "" },
    colorMenuOpen: false,
    editor: editor as unknown,
    shortcutFor: (id: string) => shortcutOf(id),
    runEditorFormat: vi.fn(),
    applySwatch: vi.fn(),
    setView: vi.fn(),
    setSetting: vi.fn(async () => {}),
    perform: vi.fn(() => true),
    symbolsOpen: false,
    linkDialogOpen: false,
    imageDialogOpen: false,
    tableDialogOpen: false,
    ...over,
  });
  mounted = render(EditorToolbar, {
    session: session as unknown as Session,
  });
  return { session, editor };
}

function bar(): HTMLElement {
  return document.querySelector<HTMLElement>('[role="toolbar"]')!;
}

function group(id: "para" | "chars" | "lists" | "math" | "insert") {
  return [...document.querySelectorAll<HTMLElement>(".tb-sec")].find(
    (el) => el.getAttribute("aria-label") === labelsOfSections()[id],
  )!;
}

function names(root: ParentNode): string[] {
  return [...root.querySelectorAll("button")].map(
    (button) =>
      button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "",
  );
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function visibleSections(): string[] {
  const labels = labelsOfSections();
  return [...document.querySelectorAll<HTMLElement>(".tb-sec")]
    .filter((el) => !el.hidden)
    .map((el) => {
      const name = el.getAttribute("aria-label");
      return Object.entries(labels).find(([, text]) => text === name)![0];
    });
}

function moreButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    `.tb-more button[aria-label="${m.tb_more()}"]`,
  );
}

async function openMore() {
  moreButton()!.click();
  await settle();
  return document.querySelector<HTMLElement>('[role="menu"]')!;
}

function menuLabels(menu: ParentNode): string[] {
  return [...menu.querySelectorAll(".menu-item, .menu-head, .menu-sep")].map(
    (el) =>
      el.classList.contains("menu-sep")
        ? "---"
        : el.classList.contains("menu-head")
          ? `# ${el.textContent?.trim()}`
          : (el.getAttribute("title") ?? ""),
  );
}

async function resizeTo(width: number) {
  midWidth = width;
  for (const callback of [...observers]) callback();
  await settle();
}

// covers: AC-22
describe("toolbar structure and roles", () => {
  it("is a labelled toolbar with one labelled group per section", async () => {
    setup();
    await settle();
    expect(bar().getAttribute("aria-label")).toBe(m.toolbar_label());
    const groups = [...document.querySelectorAll('[role="group"]')].map((el) =>
      el.getAttribute("aria-label"),
    );
    expect(groups).toEqual(Object.values(labelsOfSections()));
  });

  it("draws undo and redo on the left and the three view buttons on the right", async () => {
    const { editor } = setup();
    await settle();
    button(m.undo()).click();
    button(m.redo()).click();
    expect(editor.undo).toHaveBeenCalledTimes(1);
    expect(editor.redo).toHaveBeenCalledTimes(1);
    expect(editor.focus).toHaveBeenCalledTimes(2);
    const radios = [...document.querySelectorAll('[role="radio"]')];
    expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
      m.view_source(),
      m.view_split(),
      m.view_rendered(),
    ]);
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
  });

  it("switches the view and puts focus back in the editor", async () => {
    const { session, editor } = setup();
    await settle();
    button(m.view_rendered()).click();
    expect(session.setView).toHaveBeenCalledWith("rendered");
    expect(editor.focus).toHaveBeenCalled();
  });

  it("keeps the caret: mousedown on a button is cancelled, on the bar it is not", async () => {
    setup();
    await settle();
    const onButton = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    button(m.bold()).dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(true);
    const onBar = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    bar().dispatchEvent(onBar);
    expect(onBar.defaultPrevented).toBe(false);
  });

  it("names every button of the bar", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    for (const label of names(bar())) expect(label.trim()).not.toBe("");
  });
});

// covers: AC-24
describe("compact and full", () => {
  it("compact leaves the eight full only tools out of the bar", async () => {
    setup();
    await settle();
    const all = names(bar());
    for (const label of [
      m.fmt_super(),
      m.fmt_sub(),
      m.fmt_term(),
      m.fmt_outdent(),
      m.fmt_indent(),
      m.fmt_footnote(),
      m.fmt_pagebreak(),
      m.fmt_outline(),
    ]) {
      expect(all, label).not.toContain(label);
    }
    expect(names(group("chars"))).toEqual([
      m.bold(),
      m.italic(),
      m.underline(),
      m.strike(),
      m.inline_code(),
      m.fmt_highlight(),
      m.fmt_color(),
      m.fmt_clear(),
    ]);
    expect(bar().classList.contains("full")).toBe(false);
  });

  it("full draws them in their sections and no ⋯ button when everything fits", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    expect(names(group("chars"))).toEqual([
      m.bold(),
      m.italic(),
      m.underline(),
      m.strike(),
      m.fmt_super(),
      m.fmt_sub(),
      m.inline_code(),
      m.fmt_highlight(),
      m.fmt_color(),
      m.fmt_clear(),
    ]);
    expect(names(group("lists"))).toEqual([
      m.bullet_list(),
      m.numbered_list(),
      m.fmt_term(),
      m.quote(),
      m.fmt_outdent(),
      m.fmt_indent(),
      m.fmt_align(),
    ]);
    expect(names(group("insert"))).toEqual([
      m.symbol(),
      m.insert_table(),
      m.insert_image(),
      m.shape(),
      m.insert_link(),
      m.fmt_footnote(),
      m.fmt_pagebreak(),
      m.fmt_outline(),
    ]);
    expect(moreButton()).toBeNull();
    expect(bar().classList.contains("full")).toBe(true);
  });

  it("compact always shows the ⋯ button, even with room to spare", async () => {
    setup();
    await settle();
    expect(visibleSections()).toEqual([
      "para",
      "chars",
      "lists",
      "math",
      "insert",
    ]);
    expect(moreButton()).not.toBeNull();
  });

  it("lists the compact only tools, code block, and date under one header, then the full toggle", async () => {
    setup();
    await settle();
    const menu = await openMore();
    expect(menuLabels(menu)).toEqual([
      `# ${m.tb_more()}`,
      m.fmt_super(),
      m.fmt_sub(),
      m.fmt_term(),
      m.fmt_outdent(),
      m.fmt_indent(),
      m.fmt_footnote(),
      m.fmt_pagebreak(),
      m.fmt_outline(),
      m.code_block(),
      m.fmt_date(),
      "---",
      m.tb_full(),
    ]);
    const toggle = [...menu.querySelectorAll("button")].at(-1)!;
    expect(toggle.getAttribute("role")).toBe("menuitemcheckbox");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("writes toolbar = full from the toggle and toolbar = compact back", async () => {
    const { session } = setup();
    await settle();
    let menu = await openMore();
    [...menu.querySelectorAll<HTMLButtonElement>("button")].at(-1)!.click();
    expect(session.setSetting).toHaveBeenCalledWith({
      key: "toolbar",
      value: "full",
    });
    await settle();
    session.toolbarMode = "full";
    await resizeTo(100);
    menu = await openMore();
    const toggle = [...menu.querySelectorAll<HTMLButtonElement>("button")].at(
      -1,
    )!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    toggle.click();
    expect(session.setSetting).toHaveBeenLastCalledWith({
      key: "toolbar",
      value: "compact",
    });
  });

  it("redraws at once when the mode changes", async () => {
    const { session } = setup();
    await settle();
    expect(names(bar())).not.toContain(m.fmt_super());
    session.toolbarMode = "full";
    await settle();
    expect(names(bar())).toContain(m.fmt_super());
  });

  it("runs a ⋯ item as the same edit the bar button runs", async () => {
    const { session, editor } = setup();
    await settle();
    let menu = await openMore();
    const item = (label: string) =>
      [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")].find(
        (el) => el.getAttribute("title") === label,
      )!;
    item(m.fmt_super()).click();
    expect(session.runEditorFormat).toHaveBeenLastCalledWith("super");
    await settle();
    menu = await openMore();
    item(m.fmt_outline()).click();
    expect(session.runEditorFormat).toHaveBeenLastCalledWith("outline");
    await settle();
    menu = await openMore();
    item(m.code_block()).click();
    expect(session.runEditorFormat).toHaveBeenLastCalledWith("code-block");
    await settle();
    menu = await openMore();
    item(m.fmt_date()).click();
    expect(session.runEditorFormat).toHaveBeenLastCalledWith("date");
    expect(editor.focus).toHaveBeenCalled();
  });

  it("shows each ⋯ item's shortcut from the effective bindings", async () => {
    setup({
      shortcutFor: (id: string) =>
        id === "format:super" ? ["Ctrl", "Alt", "J"] : shortcutOf(id),
    });
    await settle();
    const menu = await openMore();
    const item = [...menu.querySelectorAll<HTMLElement>(".menu-item")].find(
      (el) => el.getAttribute("title") === m.fmt_super(),
    )!;
    expect(item.textContent).toContain("J");
    const sub = [...menu.querySelectorAll<HTMLElement>(".menu-item")].find(
      (el) => el.getAttribute("title") === m.fmt_sub(),
    )!;
    expect(sub.querySelector(".kbd, kbd")).not.toBeNull();
  });
});

// covers: AC-23
describe("overflow in the component", () => {
  // Widths: 120, 200, 130, 90, 160 with 13 per rule and 28 for ⋯.
  it("hides nothing at the exact full width and the insert section one pixel short", async () => {
    setup({ toolbarMode: "full" });
    midWidth = 752;
    await settle();
    await resizeTo(752);
    expect(visibleSections()).toEqual([
      "para",
      "chars",
      "lists",
      "math",
      "insert",
    ]);
    expect(moreButton()).toBeNull();
    await resizeTo(751);
    expect(visibleSections()).toEqual(["para", "chars", "lists", "math"]);
    expect(moreButton()).not.toBeNull();
  });

  it("hides sections lowest priority first as the window narrows", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    await resizeTo(619);
    expect(visibleSections()).toEqual(["para", "chars", "math"]);
    await resizeTo(476);
    expect(visibleSections()).toEqual(["para", "chars"]);
    await resizeTo(373);
    expect(visibleSections()).toEqual(["chars"]);
    await resizeTo(240);
    expect(visibleSections()).toEqual([]);
    expect(moreButton()).not.toBeNull();
  });

  it("brings sections back when the window widens again", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    await resizeTo(300);
    expect(visibleSections().length).toBeLessThan(5);
    await resizeTo(2000);
    expect(visibleSections()).toEqual([
      "para",
      "chars",
      "lists",
      "math",
      "insert",
    ]);
    expect(moreButton()).toBeNull();
  });

  it("lists a hidden section under its own header, then Pozostałe with the rest", async () => {
    setup();
    midWidth = 700;
    await settle();
    expect(visibleSections()).not.toContain("insert");
    const menu = await openMore();
    const labels = menuLabels(menu);
    const heads = labels.filter((label) => label.startsWith("# "));
    // At 700 only the lowest priority section (insert) is hidden.
    expect(heads[0]).toBe(`# ${m.tb_sec_insert()}`);
    expect(heads).not.toContain(`# ${m.tb_sec_lists()}`);
    expect(heads.at(-1)).toBe(`# ${m.tb_rest()}`);
    expect(heads).not.toContain(`# ${m.tb_more()}`);
    // A hidden section lists every tool it holds, including its full only ones.
    expect(labels).toContain(m.fmt_footnote());
    expect(labels).toContain(`${m.insert_table()}…`);
    expect(labels.filter((label) => label === m.fmt_footnote())).toHaveLength(
      1,
    );
  });

  it("draws the soon tools disabled inside ⋯ too", async () => {
    setup({ toolbarMode: "full" });
    midWidth = 100;
    await settle();
    const menu = await openMore();
    const soon = [
      ...menu.querySelectorAll<HTMLButtonElement>(".menu-item"),
    ].filter((el) => el.getAttribute("title")?.includes(m.coming_soon()));
    expect(soon).toHaveLength(2);
    for (const item of soon) expect(item.disabled).toBe(true);
  });

  // covers: spec 0013 AC-1
  it("opens the symbol dialog from its ⋯ entry", async () => {
    const { session } = setup({ toolbarMode: "full" });
    midWidth = 100;
    await settle();
    const menu = await openMore();
    const item = [
      ...menu.querySelectorAll<HTMLButtonElement>(".menu-item"),
    ].find((el) => el.getAttribute("title")?.startsWith(m.symbol()))!;
    expect(item.disabled).toBe(false);
    expect(item.getAttribute("title")).not.toContain(m.coming_soon());
    item.click();
    await settle();
    expect(session.perform).toHaveBeenCalledWith("insert-symbol");
  });

  it("rechecks when the language changes the widths", async () => {
    const { session } = setup({ toolbarMode: "full" });
    midWidth = 752;
    await settle();
    expect(visibleSections()).toHaveLength(5);
    setWidths({ insert: 200 });
    session.locale = "en";
    await settle();
    expect(visibleSections()).toEqual(["para", "chars", "lists", "math"]);
  });

  it("measures again when the UI size changes", async () => {
    const { session } = setup({ toolbarMode: "full" });
    midWidth = 752;
    await settle();
    setWidths({ para: 140 });
    session.uiSize = 115;
    await settle();
    expect(visibleSections()).not.toContain("insert");
  });

  it("stops watching the size when the bar goes away", async () => {
    setup();
    await settle();
    expect(observers.length).toBeGreaterThan(0);
    mounted?.unmount();
    mounted = null;
    expect(observers).toHaveLength(0);
  });
});

// covers: AC-25
describe("format buttons", () => {
  it("run the format action the button stands for", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    const expected: [string, string][] = [
      [m.bold(), "bold"],
      [m.italic(), "italic"],
      [m.underline(), "underline"],
      [m.strike(), "strike"],
      [m.fmt_super(), "super"],
      [m.fmt_sub(), "sub"],
      [m.inline_code(), "code"],
      [m.fmt_highlight(), "highlight"],
      [m.fmt_clear(), "clear"],
      [m.bullet_list(), "bullet"],
      [m.numbered_list(), "numbered"],
      [m.fmt_term(), "term"],
      [m.quote(), "quote"],
      [m.fmt_outdent(), "outdent"],
      [m.fmt_indent(), "indent"],
      [m.inline_math(), "math-inline"],
      [m.block_math(), "math-block"],
      [m.insert_link(), "link"],
      [m.fmt_footnote(), "footnote"],
      [m.fmt_pagebreak(), "pagebreak"],
      [m.fmt_outline(), "outline"],
    ];
    for (const [label, action] of expected) {
      button(label).click();
      expect(session.runEditorFormat, label).toHaveBeenLastCalledWith(action);
    }
    expect(session.runEditorFormat).toHaveBeenCalledTimes(expected.length);
  });

  it("show the shortcut in the tooltip and as aria-keyshortcuts", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    expect(button(m.bold()).title).toBe(`${m.bold()} (Ctrl+B)`);
    expect(button(m.bold()).getAttribute("aria-keyshortcuts")).toBe("Ctrl+B");
    expect(button(m.fmt_super()).title).toContain("Ctrl+.");
    expect(button(m.fmt_footnote()).title).toContain("Ctrl+Alt+F");
    // No chord, so the tooltip is the bare label.
    expect(button(m.fmt_term()).title).toBe(m.fmt_term());
    expect(button(m.fmt_term()).hasAttribute("aria-keyshortcuts")).toBe(false);
  });

  it("follow a rebound chord and an unbound one in the tooltip", async () => {
    setup({
      toolbarMode: "full",
      shortcutFor: (id: string) =>
        id === "format:bold" ? [] : id === "format:italic" ? ["Ctrl", "J"] : [],
    });
    await settle();
    expect(button(m.bold()).title).toBe(m.bold());
    expect(button(m.italic()).title).toBe(`${m.italic()} (Ctrl+J)`);
  });

  it("draws shape and blocks disabled with the coming soon tooltip", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    for (const label of [m.shape()]) {
      const el = button(label);
      expect(el.disabled).toBe(true);
      expect(el.getAttribute("aria-disabled")).toBe("true");
      expect(el.title).toContain(m.coming_soon());
      expect(el.tabIndex).toBe(-1);
      el.click();
    }
    const blocks = document.querySelector<HTMLButtonElement>("button.dd.sm")!;
    expect(blocks.disabled).toBe(true);
    expect(blocks.title).toContain(m.coming_soon());
    blocks.click();
    expect(session.runEditorFormat).not.toHaveBeenCalled();
  });

  // covers: spec 0013 AC-1, AC-14
  it("enables the symbol button with its shortcut, and opens the dialog", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    const el = button(m.symbol());
    expect(el.disabled).toBe(false);
    expect(el.title).toBe(`${m.symbol()} (Ctrl+Alt+M)`);
    expect(el.title).not.toContain(m.coming_soon());
    el.click();
    expect(session.perform).toHaveBeenCalledWith("insert-symbol");
  });

  // covers: spec 0013 AC-14
  it("shows the symbol label alone when its chord is cleared or follows a new one", async () => {
    const cleared = setup({
      toolbarMode: "full",
      shortcutFor: (id: string) =>
        id === "insert-symbol" ? [] : shortcutOf(id),
    });
    await settle();
    expect(button(m.symbol()).title).toBe(m.symbol());
    cleared.session.shortcutFor = (id: string) =>
      id === "insert-symbol" ? ["Ctrl", "Shift", "Y"] : shortcutOf(id);
    await settle();
    expect(button(m.symbol()).title).toBe(`${m.symbol()} (Ctrl+Shift+Y)`);
  });

  it("runs insert-image through session.perform whenever an editor is open", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    expect(button(m.insert_image()).disabled).toBe(false);
    expect(button(m.insert_image()).title).toBe(m.insert_image());
    button(m.insert_image()).click();
    expect(session.perform).toHaveBeenLastCalledWith("insert-image");
  });

  it("does not throw with no editor open", async () => {
    setup({ toolbarMode: "full", editor: null });
    await settle();
    expect(() => button(m.undo()).click()).not.toThrow();
    expect(() => button(m.insert_image()).click()).not.toThrow();
    expect(button(m.insert_image()).disabled).toBe(true);
  });
});

describe("paragraph and alignment menus (AC-25, AC-28)", () => {
  it("labels the paragraph menu after the caret's line", async () => {
    const { session } = setup();
    await settle();
    const label = () =>
      document.querySelector(
        `button[aria-label="${m.paragraph_style()}"] .dd-l`,
      )?.textContent;
    expect(label()).toBe(m.tb_para_plain());
    session.caret = { line: 1, column: 1, lineText: "= Tytuł" };
    await settle();
    expect(label()).toBe(m.heading_1());
    session.caret = { line: 1, column: 1, lineText: "== Dwa" };
    await settle();
    expect(label()).toBe(m.heading_2());
    session.caret = { line: 1, column: 1, lineText: "- punkt" };
    await settle();
    expect(label()).toBe(m.bullet_list());
    session.caret = { line: 1, column: 1, lineText: "/ Termin: opis" };
    await settle();
    expect(label()).toBe(m.fmt_term());
  });

  it("lists the four styles, a separator, then the five list items with shortcuts", async () => {
    setup();
    await settle();
    button(m.paragraph_style()).click();
    await settle();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menuLabels(menu)).toEqual([
      m.body_text(),
      m.heading_1(),
      m.heading_2(),
      m.heading_3(),
      "---",
      m.bullet_list(),
      m.numbered_list(),
      m.fmt_term(),
      m.quote(),
      m.code_block(),
    ]);
    const first = menu.querySelector(".menu-item")!;
    expect(first.textContent).toContain("0");
  });

  it("runs a style from the menu, closes it, and puts focus in the editor", async () => {
    const { session, editor } = setup();
    await settle();
    button(m.paragraph_style()).click();
    await settle();
    [...document.querySelectorAll<HTMLButtonElement>(".menu-item")]
      .find((el) => el.getAttribute("title") === m.heading_2())!
      .click();
    expect(session.runEditorFormat).toHaveBeenCalledWith("heading-2");
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(editor.focus).toHaveBeenCalled();
  });

  it("offers left, centre, right, and justify and runs each", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    const expected: [string, string][] = [
      [m.fmt_align_left(), "align-left"],
      [m.fmt_align_center(), "align-center"],
      [m.fmt_align_right(), "align-right"],
      [m.fmt_align_justify(), "justify"],
    ];
    for (const [label, action] of expected) {
      button(m.fmt_align()).click();
      await settle();
      const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
      expect(menuLabels(menu)).toEqual(expected.map(([name]) => name));
      [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")]
        .find((el) => el.getAttribute("title") === label)!
        .click();
      expect(session.runEditorFormat).toHaveBeenLastCalledWith(action);
      await settle();
    }
  });

  it("closes a menu with Escape, one layer, and leaves no layer behind", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    button(m.fmt_align()).click();
    await settle();
    expect(openLayerCount()).toBe(1);
    const press = key(window, "Escape");
    await settle();
    expect(press.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(openLayerCount()).toBe(0);
  });

  it("closes the menu with Tab and keeps arrow keys inside it", async () => {
    setup({ toolbarMode: "full" });
    await settle();
    button(m.fmt_align()).click();
    await settle();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")];
    expect(document.activeElement).toBe(items[0]);
    key(items[0]!, "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    key(items[1]!, "ArrowUp");
    key(items[0]!, "ArrowUp");
    expect(document.activeElement).toBe(items.at(-1));
    key(items.at(-1)!, "Tab");
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });
});

// covers: AC-27
describe("colour menu", () => {
  it("opens from the button, marks it pressed, and closes with Escape", async () => {
    const { session } = setup();
    await settle();
    const color = button(m.fmt_color());
    expect(color.getAttribute("aria-pressed")).toBe("false");
    color.click();
    await settle();
    expect(session.colorMenuOpen).toBe(true);
    expect(button(m.fmt_color()).getAttribute("aria-pressed")).toBe("true");
    const pop = document.querySelector('[role="dialog"]');
    expect(pop?.getAttribute("aria-label")).toBe(m.fmt_color());
    key(window, "Escape");
    await settle();
    expect(session.colorMenuOpen).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(openLayerCount()).toBe(0);
  });

  it("shows two rows of a default and six named swatches", async () => {
    setup();
    await settle();
    button(m.fmt_color()).click();
    await settle();
    const swatches = [
      ...document.querySelectorAll<HTMLButtonElement>(".cmenu-sw"),
    ].map((el) => el.getAttribute("aria-label"));
    const colors = [
      m.color_none(),
      m.color_red(),
      m.color_orange(),
      m.color_green(),
      m.color_teal(),
      m.color_blue(),
      m.color_purple(),
    ];
    expect(swatches).toEqual([
      ...colors.map((name) => `${m.color_text()}: ${name}`),
      ...colors.map((name) => `${m.color_highlight()}: ${name}`),
    ]);
    expect(document.querySelectorAll(".cmenu-label")).toHaveLength(2);
  });

  it("applies a text swatch, a highlight swatch, and the default of each", async () => {
    const { session } = setup();
    await settle();
    button(m.fmt_color()).click();
    await settle();
    const swatch = (label: string) =>
      document.querySelector<HTMLButtonElement>(
        `.cmenu-sw[aria-label="${label}"]`,
      )!;
    swatch(`${m.color_text()}: ${m.color_red()}`).click();
    expect(session.applySwatch).toHaveBeenLastCalledWith("text", "red");
    swatch(`${m.color_highlight()}: ${m.color_purple()}`).click();
    expect(session.applySwatch).toHaveBeenLastCalledWith("highlight", "purple");
    swatch(`${m.color_text()}: ${m.color_none()}`).click();
    expect(session.applySwatch).toHaveBeenLastCalledWith("text", null);
    swatch(`${m.color_highlight()}: ${m.color_none()}`).click();
    expect(session.applySwatch).toHaveBeenLastCalledWith("highlight", null);
    expect(session.applySwatch).toHaveBeenCalledTimes(4);
  });

  it("keeps the selection when a swatch is pressed", async () => {
    setup();
    await settle();
    button(m.fmt_color()).click();
    await settle();
    const down = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    document.querySelector(".cmenu-sw")!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it("opens from the ⋯ menu and hangs from ⋯ when the character section is hidden", async () => {
    const { session } = setup();
    midWidth = 100;
    await settle();
    expect(visibleSections()).not.toContain("chars");
    const menu = await openMore();
    [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")]
      .find((el) => el.getAttribute("title")?.startsWith(m.fmt_color()))!
      .click();
    await settle();
    expect(session.colorMenuOpen).toBe(true);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("does not outlive the toolbar", async () => {
    const { session } = setup();
    await settle();
    button(m.fmt_color()).click();
    await settle();
    expect(session.colorMenuOpen).toBe(true);
    mounted?.unmount();
    mounted = null;
    expect(session.colorMenuOpen).toBe(false);
    expect(openLayerCount()).toBe(0);
  });
});

// covers: spec 0016 AC-10
describe("table dialog trigger", () => {
  it("opens TableDialog via session.perform('format:table') from the toolbar button and removes the 6x6 popover", async () => {
    const { session } = setup({ toolbarMode: "full" });
    await settle();
    button(m.insert_table()).click();
    await settle();
    expect(session.perform).toHaveBeenLastCalledWith("format:table");
    expect(document.querySelector(".table-grid")).toBeNull();
    expect(document.querySelector(".table-pop")).toBeNull();
    expect(openLayerCount()).toBe(0);
  });

  it("opens TableDialog from the ⋯ overflow menu entry", async () => {
    const { session } = setup({ toolbarMode: "full" });
    midWidth = 100;
    await settle();
    const menu = await openMore();
    const item = [
      ...menu.querySelectorAll<HTMLButtonElement>(".menu-item"),
    ].find((el) => el.getAttribute("title") === `${m.insert_table()}…`)!;
    expect(item).toBeTruthy();
    item.click();
    await settle();
    expect(session.perform).toHaveBeenLastCalledWith("format:table");
  });

  // covers: spec 0016 AC-1, AC-5, AC-10, D10
  it("opens Link, Image, and Table dialogs from ⋯ without stealing focus back to the editor while a dialog opens", async () => {
    const { session, editor } = setup({
      toolbarMode: "full",
      linkDialogOpen: false,
      imageDialogOpen: false,
      tableDialogOpen: false,
      perform: vi.fn((id: string) => {
        if (id === "format:table") session.tableDialogOpen = true;
        if (id === "insert-image") session.imageDialogOpen = true;
        return true;
      }),
      runEditorFormat: vi.fn((action: string) => {
        if (action === "link") session.linkDialogOpen = true;
      }),
    });
    midWidth = 100;
    await settle();

    // Table from ⋯
    let menu = await openMore();
    [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")]
      .find((el) => el.getAttribute("title") === `${m.insert_table()}…`)!
      .click();
    await settle();
    expect(session.tableDialogOpen).toBe(true);
    expect(editor.focus).not.toHaveBeenCalled();

    // Image from ⋯
    session.tableDialogOpen = false;
    menu = await openMore();
    [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")]
      .find((el) => el.getAttribute("title") === `${m.insert_image()}…`)!
      .click();
    await settle();
    expect(session.imageDialogOpen).toBe(true);
    expect(editor.focus).not.toHaveBeenCalled();

    // Link from ⋯
    session.imageDialogOpen = false;
    menu = await openMore();
    [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")]
      .find((el) =>
        el.getAttribute("title")?.startsWith(`${m.insert_link()}…`),
      )!
      .click();
    await settle();
    expect(session.linkDialogOpen).toBe(true);
    expect(editor.focus).not.toHaveBeenCalled();
  });
});
