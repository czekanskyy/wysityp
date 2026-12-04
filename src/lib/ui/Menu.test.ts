// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { openLayerCount } from "../layers";
import Menu from "./Menu.svelte";
import { installBrowserGaps, key, render, settle } from "./testSupport.svelte";
import type { Mounted } from "./testSupport.svelte";

let mounted: Mounted | null = null;
const shown: HTMLElement[] = [];

beforeAll(() => {
  installBrowserGaps();
  // jsdom has no Popover API. Record what the menu puts in the top layer.
  Object.defineProperty(HTMLElement.prototype, "showPopover", {
    configurable: true,
    value(this: HTMLElement) {
      shown.push(this);
    },
  });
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
