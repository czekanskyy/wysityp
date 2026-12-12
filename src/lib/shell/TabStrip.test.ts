// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { openLayerCount } from "../layers";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import { icons } from "../ui/icons";
import TabStrip from "./TabStrip.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  expect(openLayerCount()).toBe(0);
});

type FakeTab = {
  id: number;
  kind: string;
  name: string;
  dirty: boolean;
  savePhase: string;
  saveFailed: boolean;
  conflict: boolean;
  preview: boolean;
  error: boolean;
};

function tab(id: number, over: Partial<FakeTab> = {}): FakeTab {
  return {
    id,
    kind: "file",
    name: `n${id}.typ`,
    dirty: false,
    savePhase: "saved",
    saveFailed: false,
    conflict: false,
    preview: false,
    error: false,
    ...over,
  };
}

function setup(tabs: FakeTab[], over: Record<string, unknown> = {}) {
  const session = reactive({
    tabs,
    activeId: tabs[0]?.id ?? -1,
    closedTabs: [] as number[],
    previewTabsOn: true,
    topAutohide: false,
    pinInfo() {
      return {
        pinned: !this.topAutohide,
        label: "Przypnij górny panel",
        tip: this.topAutohide ? "Przypnij górny panel" : "Odepnij górny panel",
      };
    },
    togglePanelPin: vi.fn(),
    labels: { appName: "WYSITyp", tabClose: "Zamknij kartę" },
    tabCloseTitle: "Zamknij (Ctrl+W)",
    tabsCopy: {
      none: "Brak otwartych kart",
      more: "Więcej",
      newNote: "Nowa notatka",
      previewSuffix: "(podgląd)",
      reopen: "Otwórz ponownie zamkniętą kartę",
      closeAllTabs: "Zamknij wszystkie karty",
      closeSaved: "Zamknij zapisane",
      previewTabs: "Karty podglądu",
      close: "Zamknij",
      closeOthers: "Zamknij pozostałe",
      closeRight: "Zamknij na prawo",
      closeAll: "Zamknij wszystkie",
      pin: "Przypnij",
      copyPath: "Kopiuj ścieżkę",
      reveal: "Pokaż w folderze",
    },
    tabLabel: (t: FakeTab) => t.name,
    tabIsPreview: (t: FakeTab) => t.preview,
    tabHasError: (id: number) =>
      session.tabs.find((x: FakeTab) => x.id === id)?.error ?? false,
    shortcutFor: (id: string) =>
      id === "close-tab"
        ? ["Ctrl", "W"]
        : id === "reopen-tab"
          ? ["Ctrl", "Shift", "W"]
          : [],
    focusTab: vi.fn(async () => {}),
    closeTab: vi.fn(async () => {}),
    closeTabs: vi.fn(async () => {}),
    pinTab: vi.fn(),
    reorderTabs: vi.fn(),
    copyPath: vi.fn(async () => {}),
    revealTab: vi.fn(),
    requestNewNote: vi.fn(async () => {}),
    reopenTab: vi.fn(async () => {}),
    setSetting: vi.fn(async () => {}),
    ...over,
  });
  mounted = render(TabStrip, { session: session as unknown as Session });
  return session;
}

function tabEls(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
}

function menuItems(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menu"] .menu-item'),
  ];
}

function menuItem(label: string): HTMLButtonElement {
  const found = menuItems().find((el) => el.title === label);
  if (!found) throw new Error(`no menu item ${label}`);
  return found;
}

function contextMenu(target: Element, x = 40, y = 20) {
  target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    }),
  );
}

// covers: AC-15
describe("roles, labels, and state", () => {
  it("is a tablist named after the app, with one tab per note", () => {
    setup([tab(1), tab(2), tab(3)]);
    const list = document.querySelector('[role="tablist"]')!;
    expect(list.getAttribute("aria-label")).toBe("WYSITyp");
    expect(tabEls()).toHaveLength(3);
  });

  it("marks exactly the active tab as selected, and moves it with the session", async () => {
    const session = setup([tab(1), tab(2), tab(3)]);
    const selected = () =>
      tabEls().map((el) => el.getAttribute("aria-selected"));
    expect(selected()).toEqual(["true", "false", "false"]);
    session.activeId = 3;
    await settle();
    expect(selected()).toEqual(["false", "false", "true"]);
    expect(tabEls()[2]!.classList.contains("active")).toBe(true);
  });

  it("gives every tab a title, a tab stop, and a named close button", () => {
    setup([tab(1), tab(2, { preview: true })]);
    const els = tabEls();
    expect(els[0]!.title).toBe("n1.typ");
    expect(els[1]!.title).toBe("n2.typ (podgląd)");
    for (const el of els) {
      expect(el.tabIndex).toBe(0);
      const close = el.querySelector<HTMLButtonElement>("button.x")!;
      expect(close.getAttribute("aria-label")).toBe("Zamknij kartę");
      expect(close.title).toBe("Zamknij (Ctrl+W)");
      expect(close.tabIndex).toBe(-1);
    }
  });

  it("marks preview, unsaved, conflict, and error tabs", () => {
    setup([
      tab(1, { preview: true }),
      tab(2, { dirty: true }),
      tab(3, { savePhase: "saving" }),
      tab(4, { saveFailed: true }),
      tab(5, { conflict: true }),
      tab(6, { error: true }),
      tab(7),
    ]);
    const cls = (index: number) => [...tabEls()[index]!.classList];
    expect(cls(0)).toContain("preview");
    expect(cls(1)).toContain("dirty");
    expect(cls(2)).toContain("dirty");
    expect(cls(3)).toContain("dirty");
    expect(cls(4)).toContain("dirty");
    expect(cls(4)).toContain("conflict");
    expect(cls(5)).toContain("err");
    for (const name of ["preview", "dirty", "conflict", "err", "active"]) {
      expect(cls(6)).not.toContain(name);
    }
  });

  it("says so when no tab is open and still offers the new note button", () => {
    setup([]);
    expect(tabEls()).toHaveLength(0);
    expect(document.querySelector(".tabs-none")?.textContent).toBe(
      "Brak otwartych kart",
    );
    expect(
      document.querySelector('button[aria-label="Nowa notatka"]'),
    ).not.toBeNull();
  });
});

describe("activating and closing", () => {
  it("focuses a tab on click, Enter, and Space (and stops the page scrolling)", () => {
    const session = setup([tab(1), tab(2)]);
    tabEls()[1]!.click();
    expect(session.focusTab).toHaveBeenLastCalledWith(2);
    const enter = key(tabEls()[0]!, "Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(session.focusTab).toHaveBeenLastCalledWith(1);
    const space = key(tabEls()[1]!, " ");
    expect(space.defaultPrevented).toBe(true);
    expect(session.focusTab).toHaveBeenLastCalledWith(2);
    expect(session.focusTab).toHaveBeenCalledTimes(3);
  });

  it("leaves other keys alone", () => {
    const session = setup([tab(1)]);
    const press = key(tabEls()[0]!, "a");
    expect(press.defaultPrevented).toBe(false);
    expect(session.focusTab).not.toHaveBeenCalled();
  });

  it("pins a preview tab on a double click", () => {
    const session = setup([tab(1, { preview: true })]);
    tabEls()[0]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(session.pinTab).toHaveBeenCalledWith(1);
  });

  it("closes through the close button without also focusing the tab", () => {
    const session = setup([tab(1), tab(2)]);
    tabEls()[1]!.querySelector<HTMLButtonElement>("button.x")!.click();
    expect(session.closeTab).toHaveBeenCalledWith(2);
    expect(session.focusTab).not.toHaveBeenCalled();
  });

  it("closes on a middle click and ignores the other buttons", () => {
    const session = setup([tab(1)]);
    const el = tabEls()[0]!;
    const down = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 1,
    });
    el.dispatchEvent(down);
    // The browser's autoscroll must not start.
    expect(down.defaultPrevented).toBe(true);
    const left = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    el.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(false);
    el.dispatchEvent(
      new MouseEvent("auxclick", {
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    );
    expect(session.closeTab).not.toHaveBeenCalled();
    el.dispatchEvent(
      new MouseEvent("auxclick", {
        bubbles: true,
        cancelable: true,
        button: 1,
      }),
    );
    expect(session.closeTab).toHaveBeenCalledWith(1);
  });

  it("asks for a new note from the plus button", () => {
    const session = setup([tab(1)]);
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Nowa notatka"]')!
      .click();
    expect(session.requestNewNote).toHaveBeenCalledTimes(1);
  });
});

// covers: AC-14, AC-16
describe("the strip's own buttons", () => {
  it("draws the new note, more, and float-only pin buttons, with no stray menu trigger", () => {
    setup([tab(1), tab(2)]);
    const buttons = [
      ...document.querySelectorAll<HTMLButtonElement>(".tabs button"),
    ].filter((el) => !el.classList.contains("x"));
    expect(buttons.map((el) => el.getAttribute("aria-label"))).toEqual([
      "Nowa notatka",
      "Więcej",
      "Przypnij górny panel",
    ]);
    expect(buttons[2]!.classList.contains("float-only")).toBe(true);
    // The context menu is a point menu: it has no trigger while it is closed.
    expect(
      document.querySelectorAll('.tabs [aria-haspopup="menu"]'),
    ).toHaveLength(1);
    expect(
      document.querySelector('.tab-act [aria-haspopup="menu"]'),
    ).not.toBeNull();
    expect(
      [...document.querySelector(".tabs")!.children].map((el) => el.className),
    ).toEqual(["tabs-scroll", "tab-act"]);
  });

  it("draws action buttons at the 28 px size, not the 20 px sidebar size", () => {
    setup([tab(1)]);
    const buttons =
      document.querySelectorAll<HTMLButtonElement>(".tab-act button");
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button.classList.contains("ibtn")).toBe(true);
      expect(button.classList.contains("sm")).toBe(true);
      expect(button.classList.contains("xs")).toBe(false);
    }
  });
});

// covers: AC-17
describe("tab context menu", () => {
  it("opens at the pointer with the five close and path actions", async () => {
    setup([tab(1), tab(2), tab(3)]);
    contextMenu(tabEls()[1]!, 60, 30);
    await settle();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menuItems().map((el) => el.title)).toEqual([
      "Zamknij",
      "Zamknij pozostałe",
      "Zamknij na prawo",
      "Zamknij wszystkie",
      "Kopiuj ścieżkę",
      "Pokaż w folderze",
    ]);
    expect(menu.style.top).toBe("30px");
    expect(menu.style.left).toBe("60px");
    expect(menuItem("Zamknij").textContent).toContain("W");
  });

  it("does not let the browser's own menu through", () => {
    setup([tab(1)]);
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    tabEls()[0]!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("runs each action on the tab that was clicked, not the active one", async () => {
    const session = setup([tab(1), tab(2), tab(3)]);
    const run = async (label: string) => {
      contextMenu(tabEls()[1]!);
      await settle();
      menuItem(label).click();
      await settle();
    };
    await run("Zamknij");
    expect(session.closeTab).toHaveBeenLastCalledWith(2);
    await run("Zamknij pozostałe");
    expect(session.closeTabs).toHaveBeenLastCalledWith("others", 2);
    await run("Zamknij na prawo");
    expect(session.closeTabs).toHaveBeenLastCalledWith("right", 2);
    await run("Zamknij wszystkie");
    expect(session.closeTabs).toHaveBeenLastCalledWith("all");
    await run("Kopiuj ścieżkę");
    expect(session.copyPath).toHaveBeenLastCalledWith(2);
    await run("Pokaż w folderze");
    expect(session.revealTab).toHaveBeenLastCalledWith(2);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("disables what cannot apply: others with one tab, right of the last tab", async () => {
    setup([tab(1)]);
    contextMenu(tabEls()[0]!);
    await settle();
    expect(menuItem("Zamknij pozostałe").disabled).toBe(true);
    expect(menuItem("Zamknij na prawo").disabled).toBe(true);
    expect(menuItem("Zamknij").disabled).toBe(false);
    expect(menuItem("Zamknij pozostałe").getAttribute("aria-disabled")).toBe(
      "true",
    );
    key(window, "Escape");
    await settle();
  });

  it("allows close right on a tab that has one after it", async () => {
    setup([tab(1), tab(2)]);
    contextMenu(tabEls()[0]!);
    await settle();
    expect(menuItem("Zamknij na prawo").disabled).toBe(false);
    key(window, "Escape");
    await settle();
  });

  it("offers Pin only on a preview tab", async () => {
    const session = setup([tab(1, { preview: true }), tab(2)]);
    contextMenu(tabEls()[1]!);
    await settle();
    expect(menuItems().map((el) => el.title)).not.toContain("Przypnij");
    key(window, "Escape");
    await settle();
    contextMenu(tabEls()[0]!);
    await settle();
    menuItem("Przypnij").click();
    expect(session.pinTab).toHaveBeenCalledWith(1);
    await settle();
  });

  it("disables copy path and reveal on a template, which has no file", async () => {
    setup([tab(1, { kind: "template" })]);
    contextMenu(tabEls()[0]!);
    await settle();
    expect(menuItem("Kopiuj ścieżkę").disabled).toBe(true);
    expect(menuItem("Pokaż w folderze").disabled).toBe(true);
    key(window, "Escape");
    await settle();
  });

  it("opens from the keyboard under the tab: ContextMenu and Shift+F10", async () => {
    setup([tab(1), tab(2)]);
    const first = key(tabEls()[0]!, "ContextMenu");
    expect(first.defaultPrevented).toBe(true);
    await settle();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    key(window, "Escape");
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    key(tabEls()[1]!, "F10", { shiftKey: true });
    await settle();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    key(window, "Escape");
    await settle();
    // F10 alone does nothing.
    key(tabEls()[1]!, "F10");
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("closes with Escape through the layer registry and leaves no layer", async () => {
    setup([tab(1)]);
    contextMenu(tabEls()[0]!);
    await settle();
    expect(openLayerCount()).toBe(1);
    const press = key(window, "Escape");
    await settle();
    expect(press.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(openLayerCount()).toBe(0);
  });

  it("reopens on a second right click after it was closed", async () => {
    setup([tab(1), tab(2)]);
    contextMenu(tabEls()[0]!);
    await settle();
    key(window, "Escape");
    await settle();
    contextMenu(tabEls()[1]!);
    await settle();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    key(window, "Escape");
    await settle();
  });

  it("closes on a pointer press outside the menu", async () => {
    setup([tab(1)]);
    contextMenu(tabEls()[0]!);
    await settle();
    document.body.dispatchEvent(
      new Event("pointerdown", { bubbles: true, cancelable: true }),
    );
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });
});

// covers: AC-16
describe("the more menu", () => {
  async function openMore() {
    document
      .querySelector<HTMLButtonElement>('.tab-act button[aria-label="Więcej"]')!
      .click();
    await settle();
  }

  it("lists reopen, close all, close saved, and the preview switch", async () => {
    setup([tab(1)], { closedTabs: [9] });
    await openMore();
    expect(menuItems().map((el) => el.title)).toEqual([
      "Otwórz ponownie zamkniętą kartę",
      "Zamknij wszystkie karty",
      "Zamknij zapisane",
      "Karty podglądu",
    ]);
    const toggle = menuItem("Karty podglądu");
    expect(toggle.getAttribute("role")).toBe("menuitemcheckbox");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    key(window, "Escape");
    await settle();
  });

  it("disables reopen while nothing has been closed", async () => {
    setup([tab(1)]);
    await openMore();
    expect(menuItem("Otwórz ponownie zamkniętą kartę").disabled).toBe(true);
    key(window, "Escape");
    await settle();
  });

  it("runs reopen, close all, and close saved", async () => {
    const session = setup([tab(1)], { closedTabs: [9] });
    await openMore();
    menuItem("Otwórz ponownie zamkniętą kartę").click();
    expect(session.reopenTab).toHaveBeenCalledTimes(1);
    await settle();
    await openMore();
    menuItem("Zamknij wszystkie karty").click();
    expect(session.closeTabs).toHaveBeenLastCalledWith("all");
    await settle();
    await openMore();
    menuItem("Zamknij zapisane").click();
    expect(session.closeTabs).toHaveBeenLastCalledWith("saved");
    await settle();
  });

  it("disables the close actions with no tab open", async () => {
    setup([], { closedTabs: [9] });
    await openMore();
    expect(menuItem("Zamknij wszystkie karty").disabled).toBe(true);
    expect(menuItem("Zamknij zapisane").disabled).toBe(true);
    expect(menuItem("Otwórz ponownie zamkniętą kartę").disabled).toBe(false);
    key(window, "Escape");
    await settle();
  });

  it("writes the opposite of the current preview tabs setting", async () => {
    const session = setup([tab(1)]);
    await openMore();
    menuItem("Karty podglądu").click();
    expect(session.setSetting).toHaveBeenLastCalledWith({
      key: "preview_tabs",
      value: false,
    });
    await settle();
    session.previewTabsOn = false;
    await openMore();
    expect(menuItem("Karty podglądu").getAttribute("aria-checked")).toBe(
      "false",
    );
    menuItem("Karty podglądu").click();
    expect(session.setSetting).toHaveBeenLastCalledWith({
      key: "preview_tabs",
      value: true,
    });
    await settle();
  });

  it("shows the reopen shortcut from the effective bindings", async () => {
    setup([tab(1)], { closedTabs: [9] });
    await openMore();
    expect(menuItem("Otwórz ponownie zamkniętą kartę").textContent).toContain(
      "Shift",
    );
    key(window, "Escape");
    await settle();
  });
});

describe("drag to reorder", () => {
  function drag(type: string, target: Element, clientX = 0) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX,
    });
    target.dispatchEvent(event);
    return event;
  }

  it("marks every tab draggable", () => {
    setup([tab(1), tab(2)]);
    for (const el of tabEls())
      expect(el.getAttribute("draggable")).toBe("true");
  });

  it("moves a tab to the right of a later one", async () => {
    const session = setup([tab(1), tab(2), tab(3)]);
    drag("dragstart", tabEls()[0]!);
    // jsdom lays nothing out, so every box is 0 wide and a press past 0 is "after".
    const over = drag("dragover", tabEls()[2]!, 5);
    expect(over.defaultPrevented).toBe(true);
    await settle();
    expect(tabEls()[2]!.classList.contains("drop-r")).toBe(true);
    drag("drop", tabEls()[2]!);
    expect(session.reorderTabs).toHaveBeenCalledWith(0, 2);
    await settle();
    expect(tabEls().some((el) => el.className.includes("drop-"))).toBe(false);
    expect(tabEls()[0]!.classList.contains("dragging")).toBe(false);
  });

  it("moves a tab to the left of an earlier one", async () => {
    const session = setup([tab(1), tab(2), tab(3)]);
    drag("dragstart", tabEls()[2]!);
    drag("dragover", tabEls()[0]!, 0);
    await settle();
    expect(tabEls()[0]!.classList.contains("drop-l")).toBe(true);
    drag("drop", tabEls()[0]!);
    expect(session.reorderTabs).toHaveBeenCalledWith(2, 0);
  });

  it("does nothing when a tab is dropped where it already is", () => {
    const session = setup([tab(1), tab(2), tab(3)]);
    drag("dragstart", tabEls()[1]!);
    drag("dragover", tabEls()[1]!, 0);
    drag("drop", tabEls()[1]!);
    expect(session.reorderTabs).not.toHaveBeenCalled();
    // Right of the tab before it is the same slot too.
    drag("dragstart", tabEls()[1]!);
    drag("dragover", tabEls()[0]!, 5);
    drag("drop", tabEls()[0]!);
    expect(session.reorderTabs).not.toHaveBeenCalled();
  });

  it("ignores a dragover that did not start on a tab, so files can fall through", () => {
    const session = setup([tab(1), tab(2)]);
    const over = drag("dragover", tabEls()[1]!, 5);
    expect(over.defaultPrevented).toBe(false);
    drag("drop", tabEls()[1]!);
    expect(session.reorderTabs).not.toHaveBeenCalled();
  });

  it("clears the marks when the drag ends without a drop", async () => {
    setup([tab(1), tab(2)]);
    drag("dragstart", tabEls()[0]!);
    drag("dragover", tabEls()[1]!, 5);
    await settle();
    expect(tabEls()[0]!.classList.contains("dragging")).toBe(true);
    drag("dragend", tabEls()[0]!);
    await settle();
    expect(tabEls()[0]!.classList.contains("dragging")).toBe(false);
    expect(tabEls().some((el) => el.className.includes("drop-"))).toBe(false);
  });
});

describe("tab icons (spec 0021)", () => {
  const firstD = (id: keyof typeof icons) => {
    const part = icons[id][0];
    return part && part.kind === "path" ? part.d : "";
  };
  const kindOf = (index: number) =>
    tabEls()[index]!.querySelector<HTMLElement>(".kind")!;

  // covers: AC-13
  it("draws each tab's chosen icon and colour from the session", () => {
    setup([tab(1), tab(2)], {
      tabIcon: (t: FakeTab) => (t.id === 1 ? "sigma" : "note"),
      tabIconColor: (t: FakeTab) => (t.id === 1 ? "teal" : ""),
    });
    const first = kindOf(0);
    expect(first.getAttribute("aria-hidden")).toBe("true");
    expect(first.classList.contains("colored")).toBe(true);
    expect(first.style.getPropertyValue("--ic")).toBe("var(--ic-teal)");
    expect(first.querySelector("path")?.getAttribute("d")).toBe(
      firstD("sigma"),
    );

    const second = kindOf(1);
    expect(second.classList.contains("colored")).toBe(false);
    expect(second.style.getPropertyValue("--ic")).toBe("");
    expect(second.querySelector("path")?.getAttribute("d")).toBe(
      firstD("note"),
    );
  });

  // covers: AC-13
  it("follows a metadata change without a remount", () => {
    const session = setup([tab(1)], {
      deco: "" as string,
      tabIcon(this: { deco: string }) {
        return this.deco ? "star" : "note";
      },
      tabIconColor(this: { deco: string }) {
        return this.deco;
      },
    });
    expect(kindOf(0).classList.contains("colored")).toBe(false);
    (session as unknown as { deco: string }).deco = "pink";
    flushSync();
    expect(kindOf(0).classList.contains("colored")).toBe(true);
    expect(kindOf(0).querySelector("path")?.getAttribute("d")).toBe(
      firstD("star"),
    );
  });
});
