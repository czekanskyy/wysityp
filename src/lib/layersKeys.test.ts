// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { openLayerCount, registerLayer } from "./layers";

// The window listener belongs to the registry, so these tests press real keys.
function press(init: KeyboardEventInit & { key: string }): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
}

// A window capture listener added before the registry's own, as an earlier
// handler of the same key would be. The registry adds its listener when the
// first layer registers, which is after this line runs.
let handledFirst = false;
window.addEventListener(
  "keydown",
  (event) => {
    if (handledFirst) event.preventDefault();
  },
  true,
);

const offs: (() => void)[] = [];
function open(rank: Parameters<typeof registerLayer>[0], close: () => void) {
  const off = registerLayer(rank, () => {
    close();
    off();
  });
  offs.push(off);
  return off;
}

afterEach(() => {
  while (offs.length) offs.pop()?.();
});

// covers: AC-41
describe("Esc layers on the window", () => {
  it("closes the top layer on Escape and swallows the key", () => {
    const close = vi.fn();
    open("palette", close);
    const seenByPage = vi.fn();
    document.addEventListener("keydown", seenByPage);
    const event = press({ key: "Escape" });
    document.removeEventListener("keydown", seenByPage);
    expect(close).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(seenByPage).not.toHaveBeenCalled();
  });

  it("does nothing and does not swallow Escape with no layer open", () => {
    expect(openLayerCount()).toBe(0);
    const event = press({ key: "Escape" });
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores every key but Escape", () => {
    const close = vi.fn();
    open("menu", close);
    for (const key of ["Enter", "Tab", "a", "Esc", "Backspace", " "]) {
      const event = press({ key });
      expect(event.defaultPrevented).toBe(false);
    }
    expect(close).not.toHaveBeenCalled();
  });

  it("ignores Escape while an input method is composing", () => {
    const close = vi.fn();
    open("menu", close);
    const event = press({ key: "Escape", isComposing: true });
    expect(event.defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(openLayerCount()).toBe(1);
  });

  it("ignores Escape that something else already handled", () => {
    const close = vi.fn();
    open("menu", close);
    handledFirst = true;
    const event = press({ key: "Escape" });
    handledFirst = false;
    expect(event.defaultPrevented).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(openLayerCount()).toBe(1);
  });

  it("closes one layer per press, top rank first", () => {
    const closed: string[] = [];
    open("start", () => closed.push("start"));
    open("settings", () => closed.push("settings"));
    open("menu", () => closed.push("menu"));
    press({ key: "Escape" });
    expect(closed).toEqual(["menu"]);
    press({ key: "Escape" });
    press({ key: "Escape" });
    expect(closed).toEqual(["menu", "settings", "start"]);
    const last = press({ key: "Escape" });
    expect(last.defaultPrevented).toBe(false);
  });

  it("leaves a window capture listener added later able to see the key", () => {
    const close = vi.fn();
    open("settings", close);
    const recorder = vi.fn();
    window.addEventListener("keydown", recorder, true);
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
    );
    window.removeEventListener("keydown", recorder, true);
    // stopPropagation, not stopImmediatePropagation: a listener on the same
    // node and phase still runs.
    expect(recorder).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("leaves no layer behind after its owner unregisters", () => {
    const close = vi.fn();
    const off = open("dialog", close);
    expect(openLayerCount()).toBe(1);
    off();
    expect(openLayerCount()).toBe(0);
    const event = press({ key: "Escape" });
    expect(event.defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it("runs a layer's close once per press however many layers register", () => {
    const first = vi.fn();
    const second = vi.fn();
    open("menu", first);
    open("menu", second);
    open("dialog", vi.fn());
    press({ key: "Escape" });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
