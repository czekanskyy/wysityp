import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TOAST_ACTION_EXTRA_MS,
  TOAST_LIFETIME_MS,
  TOAST_MAX,
  createToastTimer,
  pushToast,
  removeToast,
  toastLifetime,
  type Toast,
} from "./toasts";

function toast(id: number, text = `t${id}`, type: Toast["type"] = "info") {
  return { id, type, text } satisfies Toast;
}

// covers: AC-31
describe("pushToast", () => {
  it("appends in order", () => {
    const list = pushToast(pushToast([], toast(1)), toast(2));
    expect(list.map((item) => item.id)).toEqual([1, 2]);
  });

  it("never grows past four and drops the oldest first", () => {
    let list: Toast[] = [];
    for (let id = 1; id <= TOAST_MAX + 3; id += 1) {
      list = pushToast(list, toast(id));
      expect(list.length).toBeLessThanOrEqual(TOAST_MAX);
    }
    expect(list.map((item) => item.id)).toEqual([4, 5, 6, 7]);
  });

  it("replaces an identical toast and moves it to the end", () => {
    let list = pushToast([], toast(1, "same", "err"));
    list = pushToast(list, toast(2, "other", "err"));
    list = pushToast(list, toast(3, "same", "err"));
    expect(list.map((item) => item.id)).toEqual([2, 3]);
  });

  it("keeps toasts with the same text but another type", () => {
    let list = pushToast([], toast(1, "same", "err"));
    list = pushToast(list, toast(2, "same", "ok"));
    expect(list).toHaveLength(2);
  });

  it("keeps toasts with the same type but another text", () => {
    let list = pushToast([], toast(1, "a", "warn"));
    list = pushToast(list, toast(2, "b", "warn"));
    expect(list).toHaveLength(2);
  });

  it("does not grow when a full list gets a repeat", () => {
    let list: Toast[] = [];
    for (let id = 1; id <= TOAST_MAX; id += 1)
      list = pushToast(list, toast(id));
    list = pushToast(list, toast(9, "t1"));
    expect(list.map((item) => item.id)).toEqual([2, 3, 4, 9]);
  });

  it("never changes the list it was given", () => {
    const before = [toast(1)];
    const snapshot = [...before];
    pushToast(before, toast(2));
    expect(before).toEqual(snapshot);
  });
});

describe("removeToast", () => {
  it("removes one id and ignores an unknown id", () => {
    const list = [toast(1), toast(2)];
    expect(removeToast(list, 1).map((item) => item.id)).toEqual([2]);
    expect(removeToast(list, 99)).toHaveLength(2);
  });
});

describe("toastLifetime", () => {
  it("adds the extra time only for an action toast", () => {
    expect(toastLifetime(false)).toBe(TOAST_LIFETIME_MS);
    expect(toastLifetime(true)).toBe(TOAST_LIFETIME_MS + TOAST_ACTION_EXTRA_MS);
    expect(TOAST_LIFETIME_MS).toBe(4200);
    expect(TOAST_ACTION_EXTRA_MS).toBe(2500);
  });
});

describe("createToastTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs done once after the time and starts at once", () => {
    const done = vi.fn();
    createToastTimer(1000, done);
    vi.advanceTimersByTime(999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("keeps the time left while paused", () => {
    const done = vi.fn();
    const timer = createToastTimer(1000, done);
    vi.advanceTimersByTime(400);
    timer.pause();
    expect(timer.remaining()).toBe(600);
    vi.advanceTimersByTime(10_000);
    expect(done).not.toHaveBeenCalled();
    expect(timer.remaining()).toBe(600);
    timer.resume();
    vi.advanceTimersByTime(599);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("survives repeated pause and resume without losing time", () => {
    const done = vi.fn();
    const timer = createToastTimer(1000, done);
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(100);
      timer.pause();
      timer.pause();
      vi.advanceTimersByTime(300);
      timer.resume();
      timer.resume();
    }
    expect(timer.remaining()).toBe(500);
    vi.advanceTimersByTime(500);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("cancel stops it for good, even after a resume", () => {
    const done = vi.fn();
    const timer = createToastTimer(1000, done);
    vi.advanceTimersByTime(200);
    timer.cancel();
    timer.resume();
    vi.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });

  it("resume after it finished does not run done again", () => {
    const done = vi.fn();
    const timer = createToastTimer(100, done);
    vi.advanceTimersByTime(100);
    timer.resume();
    vi.advanceTimersByTime(1000);
    expect(done).toHaveBeenCalledTimes(1);
    expect(timer.remaining()).toBe(0);
  });

  it("counts down in remaining while running", () => {
    const timer = createToastTimer(1000, () => undefined);
    vi.advanceTimersByTime(250);
    expect(timer.remaining()).toBe(750);
    timer.cancel();
  });
});
