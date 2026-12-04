// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PageFit, PageOutside } from "../pageView";
import {
  accessibleName,
  installBrowserGaps,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import PageViewBar, { type PageViewBarCopy } from "./PageViewBar.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

const plCopy: PageViewBarCopy = {
  toolbarLabel: "Widok strony",
  fitWidth: "Strona na pełną szerokość",
  fitPage: "Pokaż całą stronę",
  zoomIn: "Powiększ (Ctrl+kółko)",
  zoomOut: "Pomniejsz (Ctrl+kółko)",
  zoomMenu: "Powiększenie",
  outside: "Tło wokół strony w kolorze strony",
  round: "Zaokrąglone rogi strony",
  pageOf: (current, total) => `Strona ${current} z ${total}`,
};

function setup(
  over: Partial<{
    copy: PageViewBarCopy;
    fit: PageFit;
    zoom: number;
    outside: PageOutside;
    round: boolean;
    currentPage: number;
    totalPages: number;
  }> = {},
) {
  const callbacks = {
    onFitWidth: vi.fn(),
    onFitPage: vi.fn(),
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onSelectZoom: vi.fn(),
    onToggleOutside: vi.fn(),
    onToggleRound: vi.fn(),
    onMenuClose: vi.fn(),
  };
  const props = reactive({
    copy: plCopy,
    fit: "width" as PageFit,
    zoom: 1,
    outside: "theme" as PageOutside,
    round: true,
    currentPage: 1,
    totalPages: 4,
    ...over,
    ...callbacks,
  });
  mounted = render(PageViewBar, props);
  return { props, callbacks };
}

function bar(): HTMLElement {
  return document.querySelector<HTMLElement>(".vtb")!;
}

// covers: spec 0012 AC-10, AC-11, AC-12, AC-13, AC-14
describe("PageViewBar", () => {
  // covers: AC-10
  it("renders a vertical toolbar with the fixed control set and no pin or autohide button", () => {
    setup();
    const el = bar();
    expect(el).not.toBeNull();
    expect(el.getAttribute("role")).toBe("toolbar");
    expect(el.getAttribute("aria-orientation")).toBe("vertical");
    expect(accessibleName(el)).toBe("Widok strony");

    const buttons = [...el.querySelectorAll<HTMLButtonElement>("button")];
    // Exactly 7 controls: fitWidth, fitPage, zoomIn, zoomPct, zoomOut, outside, round.
    expect(buttons).toHaveLength(7);
    const names = buttons.map((btn) => accessibleName(btn));
    expect(names).toEqual([
      plCopy.fitWidth,
      plCopy.fitPage,
      plCopy.zoomIn,
      plCopy.zoomMenu,
      plCopy.zoomOut,
      plCopy.outside,
      plCopy.round,
    ]);
    for (const btn of buttons) {
      expect(btn.title).not.toBe("");
      expect(btn.title.toLowerCase()).not.toContain("pin");
      expect(btn.title.toLowerCase()).not.toContain("przypn");
      expect(btn.title.toLowerCase()).not.toContain("autohide");
      expect(btn.getAttribute("tabindex")).toBe("0");
    }
    expect(el.querySelectorAll(".vtb-sep")).toHaveLength(2);
  });

  // covers: AC-13
  it("renders the slanted page counter fraction with accessible page-of label and title", () => {
    const { props } = setup({ currentPage: 2, totalPages: 7 });
    const counter = bar().querySelector<HTMLElement>(".vtb-pg")!;
    expect(counter).not.toBeNull();
    expect(counter.getAttribute("aria-label")).toBe("Strona 2 z 7");
    expect(counter.title).toBe("Strona 2 z 7");

    const num = counter.querySelector<HTMLElement>(".n")!;
    const den = counter.querySelector<HTMLElement>(".d")!;
    expect(num.textContent).toBe("2");
    expect(den.textContent).toBe("7");
    expect(num.getAttribute("aria-hidden")).toBe("true");
    expect(den.getAttribute("aria-hidden")).toBe("true");

    props.currentPage = 5;
    props.totalPages = 9;
    flushSync();
    expect(counter.getAttribute("aria-label")).toBe("Strona 5 z 9");
    expect(counter.title).toBe("Strona 5 z 9");
    expect(num.textContent).toBe("5");
    expect(den.textContent).toBe("9");
  });

  // covers: AC-10, AC-11
  it("reflects fit width and fit page active states and invokes callbacks", () => {
    const { props, callbacks } = setup({ fit: "width" });
    const fitWidthBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.fitWidth}"]`,
    )!;
    const fitPageBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.fitPage}"]`,
    )!;

    expect(fitWidthBtn.getAttribute("aria-pressed")).toBe("true");
    expect(fitPageBtn.getAttribute("aria-pressed")).toBe("false");

    fitPageBtn.click();
    expect(callbacks.onFitPage).toHaveBeenCalledTimes(1);

    props.fit = "page";
    flushSync();
    expect(fitWidthBtn.getAttribute("aria-pressed")).toBe("false");
    expect(fitPageBtn.getAttribute("aria-pressed")).toBe("true");

    props.fit = null;
    flushSync();
    expect(fitWidthBtn.getAttribute("aria-pressed")).toBe("false");
    expect(fitPageBtn.getAttribute("aria-pressed")).toBe("false");

    fitWidthBtn.click();
    expect(callbacks.onFitWidth).toHaveBeenCalledTimes(1);
  });

  // covers: AC-9, AC-11
  it("handles zoom in/out buttons and zoom percentage menu with presets and fit entries", async () => {
    const { props, callbacks } = setup({ fit: null, zoom: 1.25 });
    const zoomInBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.zoomIn}"]`,
    )!;
    const zoomOutBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.zoomOut}"]`,
    )!;
    const pctBtn = bar().querySelector<HTMLButtonElement>("button.vtb-pct")!;

    expect(pctBtn.textContent?.trim()).toBe("125%");
    expect(pctBtn.title).toBe(plCopy.zoomMenu);

    zoomInBtn.click();
    zoomOutBtn.click();
    expect(callbacks.onZoomIn).toHaveBeenCalledTimes(1);
    expect(callbacks.onZoomOut).toHaveBeenCalledTimes(1);

    // Open the zoom menu.
    pctBtn.click();
    await settle();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menu.querySelector(".menu-head")?.textContent?.trim()).toBe(
      plCopy.zoomMenu,
    );
    expect(menu.querySelector('[role="separator"]')).not.toBeNull();

    const items = [
      ...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]'),
    ];
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      "50%",
      "75%",
      "100%",
      "125%",
      "150%",
      "200%",
      plCopy.fitWidth,
      plCopy.fitPage,
    ]);
    // 125% is checked while fit is null.
    expect(items[3]!.getAttribute("aria-checked")).toBe("true");
    expect(items[2]!.getAttribute("aria-checked")).toBe("false");
    expect(items[6]!.getAttribute("aria-checked")).toBe("false");
    expect(items[7]!.getAttribute("aria-checked")).toBe("false");

    // Select 150%.
    items[4]!.click();
    await settle();
    expect(callbacks.onSelectZoom).toHaveBeenCalledWith(1.5);
    expect(callbacks.onMenuClose).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="menu"]')).toBeNull();

    // When fit === "width", numeric presets are unchecked and fitWidth is checked.
    props.fit = "width";
    props.zoom = 1;
    flushSync();
    pctBtn.click();
    await settle();
    const reopened = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemcheckbox"]',
      ),
    ];
    expect(reopened[2]!.getAttribute("aria-checked")).toBe("false");
    expect(reopened[6]!.getAttribute("aria-checked")).toBe("true");
    reopened[7]!.click();
    await settle();
    expect(callbacks.onFitPage).toHaveBeenCalledTimes(1);
  });

  // covers: AC-12
  it("toggles outside backdrop (theme/page) and rounded corners with aria-pressed", () => {
    const { props, callbacks } = setup({ outside: "theme", round: true });
    const outsideBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.outside}"]`,
    )!;
    const roundBtn = bar().querySelector<HTMLButtonElement>(
      `button[aria-label="${plCopy.round}"]`,
    )!;

    expect(outsideBtn.getAttribute("aria-pressed")).toBe("false");
    expect(roundBtn.getAttribute("aria-pressed")).toBe("true");

    outsideBtn.click();
    roundBtn.click();
    expect(callbacks.onToggleOutside).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleRound).toHaveBeenCalledTimes(1);

    props.outside = "page";
    props.round = false;
    flushSync();
    expect(outsideBtn.getAttribute("aria-pressed")).toBe("true");
    expect(roundBtn.getAttribute("aria-pressed")).toBe("false");
  });

  // covers: AC-14
  it("prevents default on button mousedown so clicking toolbar controls never steals editor focus", () => {
    setup();
    const buttons = [...bar().querySelectorAll<HTMLButtonElement>("button")];
    for (const btn of buttons) {
      const down = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
      });
      btn.dispatchEvent(down);
      expect(down.defaultPrevented, accessibleName(btn)).toBe(true);
    }

    // Non-button mousedown inside the bar is not cancelled.
    const counter = bar().querySelector<HTMLElement>(".vtb-pg")!;
    const nonButtonDown = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    counter.dispatchEvent(nonButtonDown);
    expect(nonButtonDown.defaultPrevented).toBe(false);
  });
});
