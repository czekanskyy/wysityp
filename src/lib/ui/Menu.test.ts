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

import { openLayerCount } from "../layers";
import Menu from "./Menu.svelte";
import type { MenuEntry } from "./types";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
} from "./testSupport.svelte";
import type { Mounted } from "./testSupport.svelte";

let mounted: Mounted | null = null;
const shown: HTMLElement[] = [];

beforeAll(() => {
  installBrowserGaps();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  shown.length = 0;
  expect(openLayerCount()).toBe(0);
});

const entries = [
  { label: "Zmień nazwę", icon: "copy" as const, onclick: vi.fn() },
  { label: "Usuń", icon: "close" as const, danger: true, onclick: vi.fn() },
];

function menuEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="menu"]');
}

// covers: AC-13, AC-33
describe("menus are drawn in the top layer", () => {
  beforeEach(() => {
    // jsdom has no Popover API. Record what the menu puts in the top layer.
    Object.defineProperty(HTMLElement.prototype, "showPopover", {
      configurable: true,
      value(this: HTMLElement) {
        shown.push(this);
      },
    });
  });

  afterEach(() => {
    delete (HTMLElement.prototype as { showPopover?: unknown }).showPopover;
  });
  it("shows a trigger menu as a manual popover, so no ancestor can clip it", async () => {
    // A masked, overflow hidden ancestor, as the sidebar body is.
    const clip = document.createElement("div");
    clip.style.overflow = "hidden";
    clip.style.maskImage = "linear-gradient(#000, #000)";
    document.body.append(clip);
    const host = render(Menu, { label: "Więcej", entries, icon: "more" });
    clip.append(host.host);
    mounted = {
      host: host.host,
      unmount: () => {
        host.unmount();
        clip.remove();
      },
    };
    document.querySelector<HTMLButtonElement>("button[aria-haspopup]")!.click();
    await settle();
    const menu = menuEl()!;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute("popover")).toBe("manual");
    expect(shown).toEqual([menu]);
    key(window, "Escape");
    await settle();
    expect(menuEl()).toBeNull();
  });

  it("shows a point menu as a manual popover too", async () => {
    mounted = render(Menu, {
      label: "Karta",
      entries,
      at: { x: 40, y: 30 },
    });
    await settle();
    const menu = menuEl()!;
    expect(document.querySelector(".menu-wrap")).toBeNull();
    expect(menu.getAttribute("popover")).toBe("manual");
    expect(shown).toEqual([menu]);
    key(window, "Escape");
    await settle();
  });
});

describe("the trigger", () => {
  it("is drawn unless the menu is in point mode", () => {
    mounted = render(Menu, { label: "Więcej", entries, icon: "more" });
    expect(document.querySelector("button[aria-haspopup]")).not.toBeNull();
    mounted.unmount();
    mounted = render(Menu, { label: "Karta", entries, at: null });
    expect(document.querySelector("button[aria-haspopup]")).toBeNull();
    expect(document.querySelector(".menu-wrap")).toBeNull();
  });
});

// covers: spec 0015 AC-15
describe("point mode lifecycle, async entries, and clamping", () => {
  it("closes cleanly when at becomes null and passes restore flag to onClose", async () => {
    const onClose = vi.fn();
    const props = reactive<{
      label: string;
      entries: MenuEntry[];
      at: { x: number; y: number } | null;
      returnFocus: boolean;
      onClose: (restore: boolean) => void;
    }>({
      label: "Poprawki pisowni",
      entries: [...entries],
      at: { x: 100, y: 100 },
      returnFocus: false,
      onClose,
    });
    mounted = render(Menu, props);
    await settle();
    expect(menuEl()).not.toBeNull();

    props.at = null;
    await settle();
    expect(menuEl()).toBeNull();

    // Re-open and close with Escape -> restore = true.
    props.at = { x: 100, y: 100 };
    await settle();
    expect(menuEl()).not.toBeNull();
    key(window, "Escape");
    await settle();
    expect(onClose).toHaveBeenLastCalledWith(true);

    // Re-open and close via outside pointerdown -> restore = false.
    props.at = null;
    await settle();
    props.at = { x: 100, y: 100 };
    await settle();
    document.body.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );
    await settle();
    expect(onClose).toHaveBeenLastCalledWith(false);
  });

  it("re-clamps position and moves focus onto the first suggestion when async entries leave loading", async () => {
    const originalH = window.innerHeight;
    const originalW = window.innerWidth;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 300,
    });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 400,
    });
    try {
      const props = reactive<{
        label: string;
        entries: MenuEntry[];
        at: { x: number; y: number } | null;
        returnFocus: boolean;
      }>({
        label: "Poprawki pisowni",
        entries: [
          { label: "Szukam poprawek…", disabled: true, onclick: vi.fn() },
          { separator: true },
          { label: "Dodaj do słownika", icon: "plus", onclick: vi.fn() },
          { label: "Ignoruj w tej sesji", icon: "close", onclick: vi.fn() },
        ],
        at: { x: 350, y: 240 },
        returnFocus: false,
      });
      mounted = render(Menu, props);
      await settle();

      const menu = menuEl()!;
      expect(menu).not.toBeNull();
      // Initially focused on the first enabled fallback action ("Dodaj do słownika").
      expect(document.activeElement?.textContent?.trim()).toBe(
        "Dodaj do słownika",
      );

      // Simulate taller menu once 6 suggestions arrive near the bottom-right corner.
      menu.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 220,
          bottom: 200,
          width: 220,
          height: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;

      props.entries = [
        { label: "matematyka", onclick: vi.fn() },
        { label: "matematyki", onclick: vi.fn() },
        { separator: true },
        { label: "Dodaj do słownika", icon: "plus", onclick: vi.fn() },
        { label: "Ignoruj w tej sesji", icon: "close", onclick: vi.fn() },
      ];
      await settle();

      // Flipped left of at.x (350 - 220 = 130) inside [8, innerWidth - width - 8] and flipped above at.y (240 - 200 = 40).
      expect(parseFloat(menu.style.left)).toBe(130);
      expect(parseFloat(menu.style.top)).toBe(40);
      // Focus moved cleanly to the first enabled suggestion.
      expect(document.activeElement?.textContent?.trim()).toBe("matematyka");
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalH,
      });
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalW,
      });
    }
  });

  it("clamps inside a short viewport and divides screen coordinates by currentCSSZoom", async () => {
    const originalH = window.innerHeight;
    const originalW = window.innerWidth;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 220,
    });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 320,
    });
    try {
      const props = reactive<{
        label: string;
        entries: MenuEntry[];
        at: { x: number; y: number } | null;
        returnFocus: boolean;
      }>({
        label: "Poprawki pisowni",
        entries: [
          { label: "pierwsza", onclick: vi.fn() },
          { label: "druga", onclick: vi.fn() },
        ],
        at: { x: 250, y: 120 },
        returnFocus: false,
      });
      mounted = render(Menu, props);
      await settle();

      const menu = menuEl()!;
      Object.defineProperty(menu, "currentCSSZoom", {
        configurable: true,
        value: 1.25,
      });
      menu.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 200,
          bottom: 180,
          width: 200,
          height: 180,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;

      window.dispatchEvent(new Event("resize"));
      await settle();

      // left: 250 + 200 > 312 -> flips to 250 - 200 = 50, divided by 1.25 = 40.
      // top: spaceBelow=100 < 180 and box.top=120 <= 180 -> clamped to innerHeight - height - 8 = 32, divided by 1.25 = 25.6.
      expect(parseFloat(menu.style.left)).toBeCloseTo(40, 2);
      expect(parseFloat(menu.style.top)).toBeCloseTo(25.6, 2);
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalH,
      });
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalW,
      });
    }
  });

  it("handles empty suggestions state, skips disabled items on ArrowUp/ArrowDown, and closes on Tab with restore=true", async () => {
    const onAdd = vi.fn();
    const onIgnore = vi.fn();
    const onClose = vi.fn();
    const props = reactive<{
      label: string;
      entries: MenuEntry[];
      at: { x: number; y: number } | null;
      returnFocus: boolean;
      onClose: (restore: boolean) => void;
    }>({
      label: "Poprawki pisowni",
      entries: [
        { label: "Szukam poprawek…", disabled: true, onclick: vi.fn() },
        { separator: true },
        { label: "Dodaj do słownika", icon: "plus", onclick: onAdd },
        { label: "Ignoruj w tej sesji", icon: "close", onclick: onIgnore },
      ],
      at: { x: 80, y: 80 },
      returnFocus: false,
      onClose,
    });
    mounted = render(Menu, props);
    await settle();

    // Transition from loading to empty suggestions keeps focus on first enabled action.
    props.entries = [
      { label: "Brak podpowiedzi", disabled: true, onclick: vi.fn() },
      { separator: true },
      { label: "Dodaj do słownika", icon: "plus", onclick: onAdd },
      { label: "Ignoruj w tej sesji", icon: "close", onclick: onIgnore },
    ];
    await settle();
    const menu = menuEl()!;
    expect(document.activeElement?.textContent?.trim()).toBe(
      "Dodaj do słownika",
    );

    // ArrowDown moves to "Ignoruj w tej sesji", wrapping back to "Dodaj do słownika" and skipping disabled row.
    key(menu, "ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe(
      "Ignoruj w tej sesji",
    );
    key(menu, "ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe(
      "Dodaj do słownika",
    );
    key(menu, "ArrowUp");
    expect(document.activeElement?.textContent?.trim()).toBe(
      "Ignoruj w tej sesji",
    );

    // Tab closes with restore = true.
    const tab = key(menu, "Tab");
    expect(tab.defaultPrevented).toBe(true);
    await settle();
    expect(onClose).toHaveBeenLastCalledWith(true);
    expect(menuEl()).toBeNull();
  });
});

// Spec 0004, menu state transitions and keyboard: a trigger menu focuses its
// first enabled item, runs an item on Enter or click and closes, and gives
// focus back to the trigger.
describe("trigger menu keyboard and focus", () => {
  function trigger(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>("button[aria-haspopup]")!;
  }

  function items(): HTMLButtonElement[] {
    return [
      ...document.querySelectorAll<HTMLButtonElement>("button.menu-item"),
    ];
  }

  // covers: AC-5 state transitions, opening focuses the first enabled item
  it("opens on the trigger, marks it expanded, and focuses the first enabled item", async () => {
    const run = vi.fn();
    mounted = render(Menu, {
      label: "Więcej",
      entries: [
        { label: "Niedostępne", disabled: true, onclick: vi.fn() },
        { separator: true },
        { label: "Zmień nazwę", onclick: run },
      ],
    });
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    trigger().click();
    await settle();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(menuEl()?.getAttribute("aria-label")).toBe("Więcej");
    expect(document.activeElement?.textContent?.trim()).toBe("Zmień nazwę");
    expect(items()[0]?.disabled).toBe(true);
    key(window, "Escape");
    await settle();
  });

  // covers: AC-5 API table, all entries disabled: the menu does not open
  it("stays closed with focus on the trigger when every entry is disabled", async () => {
    mounted = render(Menu, {
      label: "Więcej",
      entries: [
        { label: "Jeden", disabled: true, onclick: vi.fn() },
        { label: "Dwa", disabled: true, onclick: vi.fn() },
      ],
    });
    trigger().focus();
    trigger().click();
    await settle();
    expect(menuEl()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger());
  });

  // covers: keyboard, Enter and click run the item and close
  it("runs a clicked item once, closes, and returns focus to the trigger", async () => {
    const rename = vi.fn();
    const remove = vi.fn();
    mounted = render(Menu, {
      label: "Więcej",
      entries: [
        { label: "Zmień nazwę", onclick: rename },
        { label: "Usuń", danger: true, onclick: remove },
      ],
    });
    trigger().click();
    await settle();
    key(menuEl()!, "ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe("Usuń");
    (document.activeElement as HTMLButtonElement).click();
    await settle();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(rename).not.toHaveBeenCalled();
    expect(menuEl()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  // covers: keyboard, Escape closes and returns focus to the trigger
  it("closes on Escape and returns focus to the trigger without running anything", async () => {
    const run = vi.fn();
    mounted = render(Menu, {
      label: "Więcej",
      entries: [{ label: "Zmień nazwę", onclick: run }],
    });
    trigger().click();
    await settle();
    expect(menuEl()).not.toBeNull();
    key(window, "Escape");
    await settle();
    expect(menuEl()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(run).not.toHaveBeenCalled();
  });

  // covers: state transitions, a click outside closes
  it("closes on a pointer press outside the menu", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted = render(Menu, {
      label: "Więcej",
      entries: [{ label: "Zmień nazwę", onclick: vi.fn() }],
    });
    trigger().click();
    await settle();
    outside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await settle();
    expect(menuEl()).toBeNull();
    outside.remove();
  });

  // covers: AC-6, a menu item label is one line with its title
  it("repeats each item label in its title and keeps markup as text", async () => {
    const label = "Przenieś do folderu <b>Semestr 3</b> z wykładami";
    mounted = render(Menu, {
      label: "Więcej",
      entries: [{ label, onclick: vi.fn() }],
    });
    trigger().click();
    await settle();
    expect(items()[0]?.title).toBe(label);
    expect(items()[0]?.querySelector("b")).toBeNull();
    key(window, "Escape");
    await settle();
  });
});
