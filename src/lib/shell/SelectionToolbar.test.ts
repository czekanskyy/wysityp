// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { closeTopLayer, openLayerCount } from "../layers";
import {
  installBrowserGaps,
  render,
  type Mounted,
} from "../ui/testSupport.svelte";
import SelectionToolbar, {
  type SelectionToolbarCopy,
} from "./SelectionToolbar.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

const copy: SelectionToolbarCopy = {
  label: "Formatuj zaznaczenie",
  editSource: "Edytuj źródło",
  bold: "Pogrubienie",
  italic: "Kursywa",
  underline: "Podkreślenie",
  highlight: "Wyróżnienie",
  code: "Kod w linii",
  inlineMath: "Wzór w linii",
  link: "Odnośnik",
};

describe("SelectionToolbar", () => {
  it("renders the seven format buttons and Edit source with no AI button", () => {
    const onFormat = vi.fn();
    const onEditSource = vi.fn();
    const onClose = vi.fn();
    mounted = render(SelectionToolbar, {
      selection: {
        anchor: 0,
        head: 5,
        from: 0,
        to: 5,
        rect: { top: 200, bottom: 220, left: 300, right: 380 },
      },
      copy,
      shortcutFor: () => [],
      onFormat,
      onEditSource,
      onClose,
    });

    const bar = document.querySelector<HTMLElement>(".float-tb")!;
    expect(bar).toBeTruthy();
    expect(bar.getAttribute("role")).toBe("toolbar");
    expect(bar.textContent).toContain("Edytuj źródło");
    expect(bar.textContent).not.toContain("Zapytaj");

    const iconButtons = bar.querySelectorAll("button.ibtn");
    expect(iconButtons).toHaveLength(7);

    // Clicking math-inline dispatches "math-inline" and closes the bar.
    const mathBtn = bar.querySelector<HTMLButtonElement>(
      'button[aria-label="Wzór w linii"]',
    )!;
    const down = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    mathBtn.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    mathBtn.click();
    expect(onFormat).toHaveBeenCalledWith("math-inline");
    expect(onClose).toHaveBeenCalledTimes(1);

    // Edit source triggers callback.
    const editBtn = bar.querySelector<HTMLButtonElement>("button.btn.ghost")!;
    editBtn.click();
    expect(onEditSource).toHaveBeenCalledTimes(1);
  });

  it("flips below the selection when above would cross the 8 px top margin and divides by currentCSSZoom", () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 800,
      configurable: true,
    });

    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 36,
        right: 260,
        width: 260,
        height: 36,
        toJSON: () => ({}),
      });

    try {
      const onClose = vi.fn();
      mounted = render(SelectionToolbar, {
        selection: {
          anchor: 0,
          head: 4,
          from: 0,
          to: 4,
          rect: { top: 20, bottom: 40, left: 400, right: 480 },
        },
        copy,
        shortcutFor: () => [],
        onFormat: vi.fn(),
        onEditSource: vi.fn(),
        onClose,
      });

      const bar = document.querySelector<HTMLElement>(".float-tb")!;
      // 20 - 36 - 8 = -24 < 8 -> flips below to r.bottom + 8 = 48.
      expect(bar.style.top).toBe("48px");
      // (400 + 480) / 2 - 260 / 2 = 310.
      expect(bar.style.left).toBe("310px");

      // With currentCSSZoom = 1.15, trigger resize so place() recalculates.
      Object.defineProperty(bar, "currentCSSZoom", {
        value: 1.15,
        configurable: true,
      });
      window.dispatchEvent(new Event("resize"));
      flushSync();
      expect(parseFloat(bar.style.top)).toBeCloseTo(48 / 1.15, 2);
      expect(parseFloat(bar.style.left)).toBeCloseTo(310 / 1.15, 2);
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, "innerWidth", {
        value: originalWidth,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: originalHeight,
        configurable: true,
      });
    }
  });

  it("registers an Esc layer at menu rank and closes on outside pointerdown", () => {
    const onClose = vi.fn();
    mounted = render(SelectionToolbar, {
      selection: {
        anchor: 0,
        head: 5,
        from: 0,
        to: 5,
        rect: { top: 200, bottom: 220, left: 300, right: 380 },
      },
      copy,
      shortcutFor: () => [],
      onFormat: vi.fn(),
      onEditSource: vi.fn(),
      onClose,
    });

    expect(openLayerCount()).toBe(1);
    expect(closeTopLayer()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    document.body.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  // covers: spec 0012 AC-15, AC-16
  it("opens 8 px above selection when room exists, clamps horizontally within 8 px viewport margin, and wires all 7 format actions with shortcuts", () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", {
      value: 500,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 800,
      configurable: true,
    });
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 36,
        right: 260,
        width: 260,
        height: 36,
        toJSON: () => ({}),
      });

    try {
      const onFormat = vi.fn();
      const onClose = vi.fn();
      mounted = render(SelectionToolbar, {
        selection: {
          anchor: 0,
          head: 4,
          from: 0,
          to: 4,
          // Near right edge of 500 px viewport -> centeredLeft = 460 - 130 = 330 > 500 - 260 - 8 = 232.
          rect: { top: 200, bottom: 220, left: 440, right: 480 },
        },
        copy,
        shortcutFor: (id) => (id === "format:bold" ? ["Ctrl", "B"] : []),
        onFormat,
        onEditSource: vi.fn(),
        onClose,
      });

      const bar = document.querySelector<HTMLElement>(".float-tb")!;
      // Opens 8 px above: 200 - 36 - 8 = 156.
      expect(bar.style.top).toBe("156px");
      // Clamped to 500 - 260 - 8 = 232.
      expect(bar.style.left).toBe("232px");

      const boldBtn = bar.querySelector<HTMLButtonElement>(
        'button[aria-label="Pogrubienie"]',
      )!;
      expect(boldBtn.title).toBe("Pogrubienie (Ctrl+B)");

      const expectedActions = [
        "bold",
        "italic",
        "underline",
        "highlight",
        "code",
        "math-inline",
        "link",
      ];
      const iconButtons = [
        ...bar.querySelectorAll<HTMLButtonElement>("button.ibtn"),
      ];
      expect(iconButtons).toHaveLength(7);
      for (const btn of iconButtons) btn.click();
      expect(onFormat.mock.calls.map(([a]) => a)).toEqual(expectedActions);
      expect(onClose).toHaveBeenCalledTimes(7);
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, "innerWidth", {
        value: originalWidth,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: originalHeight,
        configurable: true,
      });
    }
  });
});
