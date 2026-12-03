// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TOAST_ACTION_EXTRA_MS,
  TOAST_FADE_MS,
  TOAST_LIFETIME_MS,
  type Toast,
} from "../toasts";
import Toasts from "./Toasts.svelte";
import { reactive, render, type Mounted } from "./testSupport.svelte";

let mounted: Mounted | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

function show(initial: Toast[]) {
  const props = reactive({
    toasts: initial,
    closeLabel: "Zamknij powiadomienie",
    ondismiss: vi.fn((id: number) => {
      props.toasts = props.toasts.filter((item) => item.id !== id);
    }),
  });
  mounted = render(Toasts, props);
  return props;
}

function items(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(".toast")];
}

function advance(ms: number) {
  vi.advanceTimersByTime(ms);
  flushSync();
}

// covers: AC-31
describe("Toasts roles and content", () => {
  it("gives an error role alert and every other type role status", () => {
    show([
      { id: 1, type: "err", text: "boom" },
      { id: 2, type: "ok", text: "fine" },
      { id: 3, type: "warn", text: "careful" },
      { id: 4, type: "info", text: "fyi" },
    ]);
    expect(items().map((item) => item.getAttribute("role"))).toEqual([
      "alert",
      "status",
      "status",
      "status",
    ]);
    expect(items().map((item) => item.className)).toEqual([
      "toast err",
      "toast ok",
      "toast warn",
      "toast info",
    ]);
  });

  it("names the close button and shows the text", () => {
    show([{ id: 1, type: "ok", text: "Zapisano" }]);
    expect(document.querySelector(".toast-msg")?.textContent).toBe("Zapisano");
    const close = document.querySelector(".toast button.ibtn");
    expect(close?.getAttribute("aria-label")).toBe("Zamknij powiadomienie");
  });

  it("shows an action button only when the toast has one", () => {
    show([
      { id: 1, type: "info", text: "plain" },
      {
        id: 2,
        type: "info",
        text: "with",
        action: { label: "Cofnij", run() {} },
      },
    ]);
    const [plain, withAction] = items();
    expect(plain.querySelectorAll("button")).toHaveLength(1);
    expect(withAction.querySelectorAll("button")).toHaveLength(2);
    expect(withAction.textContent).toContain("Cofnij");
  });

  it("is a plain container with no toasts", () => {
    show([]);
    expect(items()).toHaveLength(0);
    expect(document.querySelector(".toasts")).not.toBeNull();
  });
});

describe("Toasts timing", () => {
  it("fades out after the lifetime and then asks to be dismissed", () => {
    const props = show([{ id: 7, type: "ok", text: "x" }]);
    advance(TOAST_LIFETIME_MS - 1);
    expect(items()[0].classList.contains("out")).toBe(false);
    advance(1);
    expect(items()[0].classList.contains("out")).toBe(true);
    expect(props.ondismiss).not.toHaveBeenCalled();
    advance(TOAST_FADE_MS);
    expect(props.ondismiss).toHaveBeenCalledWith(7);
    expect(items()).toHaveLength(0);
  });

  it("stays longer when it has an action", () => {
    const props = show([
      { id: 1, type: "info", text: "x", action: { label: "Cofnij", run() {} } },
    ]);
    advance(TOAST_LIFETIME_MS + TOAST_ACTION_EXTRA_MS - 1);
    expect(items()[0].classList.contains("out")).toBe(false);
    advance(1);
    expect(items()[0].classList.contains("out")).toBe(true);
    advance(TOAST_FADE_MS);
    expect(props.ondismiss).toHaveBeenCalledTimes(1);
  });

  it("pauses while the pointer is over it and resumes on leave", () => {
    const props = show([{ id: 1, type: "ok", text: "x" }]);
    const el = items()[0];
    advance(TOAST_LIFETIME_MS - 1000);
    el.dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
    expect(el.querySelector(".toast-bar")?.classList.contains("held")).toBe(
      true,
    );
    advance(60_000);
    expect(el.classList.contains("out")).toBe(false);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    flushSync();
    expect(el.querySelector(".toast-bar")?.classList.contains("held")).toBe(
      false,
    );
    advance(999);
    expect(el.classList.contains("out")).toBe(false);
    advance(1);
    expect(el.classList.contains("out")).toBe(true);
    advance(TOAST_FADE_MS);
    expect(props.ondismiss).toHaveBeenCalledTimes(1);
  });

  it("pauses while focus is inside and resumes when it leaves the toast", () => {
    show([
      { id: 1, type: "info", text: "x", action: { label: "Cofnij", run() {} } },
    ]);
    const el = items()[0];
    const button = el.querySelector("button")!;
    button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    flushSync();
    advance(60_000);
    expect(el.classList.contains("out")).toBe(false);
    // Focus moving between the toast's own buttons keeps the pause.
    const other = el.querySelectorAll("button")[1];
    el.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: other }),
    );
    flushSync();
    advance(60_000);
    expect(el.classList.contains("out")).toBe(false);
    // Focus leaving the toast resumes the clock.
    el.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: null }),
    );
    flushSync();
    advance(TOAST_LIFETIME_MS + TOAST_ACTION_EXTRA_MS);
    expect(el.classList.contains("out")).toBe(true);
  });

  it("stays paused while either hover or focus holds it", () => {
    show([{ id: 1, type: "ok", text: "x" }]);
    const el = items()[0];
    el.dispatchEvent(new MouseEvent("mouseenter"));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    flushSync();
    el.dispatchEvent(new MouseEvent("mouseleave"));
    flushSync();
    advance(60_000);
    expect(el.classList.contains("out")).toBe(false);
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    flushSync();
    advance(TOAST_LIFETIME_MS);
    expect(el.classList.contains("out")).toBe(true);
  });
});

describe("Toasts actions and closing", () => {
  it("runs the action once, then leaves", () => {
    const run = vi.fn();
    const props = show([
      { id: 3, type: "info", text: "x", action: { label: "Cofnij", run } },
    ]);
    const button = items()[0].querySelectorAll("button")[0];
    button.click();
    flushSync();
    expect(run).toHaveBeenCalledTimes(1);
    expect(items()[0].classList.contains("out")).toBe(true);
    advance(TOAST_FADE_MS);
    expect(props.ondismiss).toHaveBeenCalledWith(3);
    // The lifetime clock was cancelled, so nothing fires again.
    advance(TOAST_LIFETIME_MS * 3);
    expect(props.ondismiss).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("closes with the close button and dismisses only once", () => {
    const props = show([{ id: 1, type: "warn", text: "x" }]);
    const close = document.querySelector<HTMLButtonElement>(".toast .ibtn")!;
    close.click();
    flushSync();
    close.click();
    flushSync();
    advance(TOAST_FADE_MS);
    advance(TOAST_LIFETIME_MS * 2);
    expect(props.ondismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps the other toasts running when one is dismissed", () => {
    const props = show([
      { id: 1, type: "ok", text: "a" },
      { id: 2, type: "ok", text: "b" },
    ]);
    document.querySelectorAll<HTMLButtonElement>(".toast .ibtn")[0].click();
    flushSync();
    advance(TOAST_FADE_MS);
    expect(props.ondismiss).toHaveBeenCalledWith(1);
    expect(items().map((item) => item.textContent)).toEqual([
      expect.stringContaining("b"),
    ]);
    // The second toast has run for the fade time already.
    advance(TOAST_LIFETIME_MS - TOAST_FADE_MS - 1);
    expect(items()[0].classList.contains("out")).toBe(false);
    advance(1);
    expect(items()[0].classList.contains("out")).toBe(true);
  });

  it("stops every clock when the host unmounts", () => {
    const props = show([{ id: 1, type: "ok", text: "x" }]);
    mounted?.unmount();
    mounted = null;
    advance(TOAST_LIFETIME_MS + TOAST_FADE_MS + 1000);
    expect(props.ondismiss).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
