// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { m } from "../../paraglide/messages.js";
import { wordForm } from "../statusbar";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  reactive,
  render,
  type Mounted,
} from "../ui/testSupport.svelte";
import StatusBar from "./StatusBar.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

type FakeTab = { id: number; kind: string; text: string; key: string };

function words(count: number, locale: string): string {
  const form = wordForm(count, locale);
  if (form === "one") return `${count} słowo`;
  if (form === "few") return `${count} słowa`;
  return `${count} słów`;
}

function fake(over: Record<string, unknown> = {}) {
  const tab: FakeTab = {
    id: 1,
    kind: "file",
    text: "Ala ma kota",
    key: "a.typ",
  };
  const session = reactive({
    active: tab as FakeTab | null,
    activeId: 1,
    locale: "pl",
    caret: { line: 1, column: 1 },
    statusSave: "saved" as string,
    statusPath: "a.typ",
    diagnosticCounts: { errors: 0, warnings: 0 },
    problemsOpen: false,
    statusAutohide: false,
    pinInfo() {
      return {
        pinned: !this.statusAutohide,
        label: "Przypnij dolny pasek",
        tip: this.statusAutohide
          ? "Przypnij dolny pasek"
          : "Odepnij dolny pasek",
      };
    },
    togglePanelPin: vi.fn(),
    settings: { typst_version: "0.13.1" } as { typst_version: string } | null,
    statusCopy: {
      saved: "Zapisano",
      unsaved: "Niezapisane",
      saving: "Zapisuję",
      conflict: "Konflikt",
      failed: "Błąd zapisu",
      saveNow: "Zapisz teraz",
      copyPath: "Kopiuj ścieżkę",
      clean: "Bez błędów",
      pbExpand: "Rozwiń panel problemów",
      pbCollapse: "Zwiń panel problemów",
      caret: (line: number, column: number) =>
        `Wiersz ${line}, kolumna ${column}`,
      words: (count: number) => words(count, "pl"),
      typst: (version: string) => `Typst ${version}`,
      errors: (count: number) => `${count} błędów`,
      warnings: (count: number) => `${count} ostrzeżeń`,
    },
    shortcutFor: vi.fn((id: string) =>
      id === "toggle-problems" ? ["Ctrl", "J"] : [],
    ),
    toggleProblems: vi.fn(),
    saveFromStatus: vi.fn(async () => {}),
    copyPath: vi.fn(async () => {}),
    ...over,
  });
  mounted = render(StatusBar, { session: session as unknown as Session });
  return session;
}

function status(): HTMLElement {
  return document.querySelector<HTMLElement>("footer.status")!;
}

function stat(): string {
  return status().textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function tick(ms: number) {
  vi.advanceTimersByTime(ms);
  flushSync();
}

// covers: AC-29
describe("save state", () => {
  it("shows the word for each state and mirrors it in data-save", () => {
    const session = fake();
    const word = () => status().querySelector('[role="status"]')?.textContent;
    const cases: [string, string][] = [
      ["saved", "Zapisano"],
      ["unsaved", "Niezapisane"],
      ["saving", "Zapisuję"],
      ["failed", "Błąd zapisu"],
      ["conflict", "Konflikt"],
    ];
    for (const [state, text] of cases) {
      session.statusSave = state;
      flushSync();
      expect(word(), state).toBe(text);
      expect(status().getAttribute("data-save")).toBe(state);
    }
  });

  it("saves on a click of the save button, which is named and titled", () => {
    const session = fake();
    const save = status().querySelector<HTMLButtonElement>("button.save")!;
    expect(save.title).toBe("Zapisz teraz");
    expect(save.type).toBe("button");
    save.click();
    expect(session.saveFromStatus).toHaveBeenCalledTimes(1);
  });

  it("keeps the save dot out of the accessibility tree", () => {
    fake();
    const dot = status().querySelector(".save-dot");
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("path", () => {
  it("copies the path of the open note on a click", () => {
    const session = fake();
    const path = status().querySelector<HTMLButtonElement>("button.path")!;
    expect(path.textContent?.trim()).toBe("a.typ");
    expect(path.title).toBe("Kopiuj ścieżkę");
    path.click();
    expect(session.copyPath).toHaveBeenCalledWith(1);
  });

  it("shows a template's name as plain text, not a button", () => {
    const session = fake({
      active: { id: 7, kind: "template", text: "", key: "" },
      activeId: 7,
      statusPath: "Wykład",
    });
    expect(status().querySelector("button.path")).toBeNull();
    expect(status().querySelector(".path")?.textContent).toBe("Wykład");
    expect(session.copyPath).not.toHaveBeenCalled();
  });

  it("shows no path with no note open", () => {
    fake({ active: null, activeId: -1, statusPath: "" });
    expect(status().querySelector(".path")).toBeNull();
    // The rest of the bar still draws.
    expect(status().textContent).toContain("Wiersz 1, kolumna 1");
  });

  it("follows the active note when the tab changes", () => {
    const session = fake();
    session.statusPath = "b.typ";
    flushSync();
    expect(status().querySelector(".path")?.textContent?.trim()).toBe("b.typ");
  });
});

// covers: AC-29
describe("caret, version, and counts", () => {
  it("shows the caret line and column and follows them", () => {
    const session = fake();
    expect(stat()).toContain("Wiersz 1, kolumna 1");
    session.caret = { line: 12, column: 40 };
    flushSync();
    expect(stat()).toContain("Wiersz 12, kolumna 40");
  });

  it("shows the Typst version, and an empty one when settings are missing", () => {
    const session = fake();
    expect(stat()).toContain("Typst 0.13.1");
    session.settings = null;
    flushSync();
    expect(stat()).toContain("Typst");
    expect(stat()).not.toContain("0.13.1");
  });

  it("shows a clean mark when there is nothing to report", () => {
    fake();
    expect(status().querySelector(".ok-cnt")?.textContent).toContain(
      "Bez błędów",
    );
    expect(status().querySelector(".err-cnt")).toBeNull();
    expect(status().querySelector(".warn-cnt")).toBeNull();
  });

  it("shows errors and warnings and hides the clean mark", () => {
    const session = fake({ diagnosticCounts: { errors: 2, warnings: 3 } });
    expect(status().querySelector(".err-cnt")?.textContent).toContain(
      "2 błędów",
    );
    expect(status().querySelector(".warn-cnt")?.textContent).toContain(
      "3 ostrzeżeń",
    );
    expect(status().querySelector(".ok-cnt")).toBeNull();
    session.diagnosticCounts = { errors: 0, warnings: 1 };
    flushSync();
    expect(status().querySelector(".err-cnt")).toBeNull();
    expect(status().querySelector(".warn-cnt")).not.toBeNull();
    expect(status().querySelector(".ok-cnt")).toBeNull();
  });

  // covers: spec 0012 AC-19, AC-20
  it("toggles the problems panel from .pb-btn with aria state and keyless-safe tooltip", () => {
    const session = fake();
    const btn = status().querySelector<HTMLButtonElement>("button.pb-btn")!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute("aria-controls")).toBe("problems-panel");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.title).toBe("Rozwiń panel problemów (Ctrl+J)");

    btn.click();
    expect(session.toggleProblems).toHaveBeenCalledTimes(1);

    session.problemsOpen = true;
    flushSync();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.title).toBe("Zwiń panel problemów (Ctrl+J)");

    const openChevronPath = btn.querySelectorAll("svg")[1]?.innerHTML;

    // Keyless fallback omits " (...)" in both expanded and collapsed states.
    session.shortcutFor = vi.fn(() => []);
    flushSync();
    expect(btn.title).toBe("Zwiń panel problemów");

    session.problemsOpen = false;
    flushSync();
    expect(btn.title).toBe("Rozwiń panel problemów");
    const closedChevronPath = btn.querySelectorAll("svg")[1]?.innerHTML;
    expect(closedChevronPath).toBeTruthy();
    expect(closedChevronPath).not.toBe(openChevronPath);
  });
});

// covers: AC-29
describe("word count timing", () => {
  it("counts the first note at once, with no idle wait", () => {
    vi.useFakeTimers();
    fake();
    tick(0);
    expect(stat()).toContain("3 słowa");
  });

  it("waits for a pause in typing before it counts again", () => {
    vi.useFakeTimers();
    const session = fake();
    tick(0);
    session.active!.text = "Ala ma kota i psa";
    flushSync();
    tick(299);
    expect(stat()).toContain("3 słowa");
    tick(1);
    expect(stat()).toContain("5 słów");
  });

  it("restarts the wait at every key, so a long burst counts once at the end", () => {
    vi.useFakeTimers();
    const session = fake();
    tick(0);
    for (const text of ["a", "a b", "a b c", "a b c d"]) {
      session.active!.text = text;
      flushSync();
      tick(200);
      expect(stat()).toContain("3 słowa");
    }
    tick(100);
    expect(stat()).toContain("4 słowa");
  });

  it("counts a switch to another tab at once", () => {
    vi.useFakeTimers();
    const session = fake();
    tick(0);
    session.active = { id: 2, kind: "file", text: "jeden", key: "b.typ" };
    session.activeId = 2;
    flushSync();
    tick(0);
    expect(stat()).toContain("1 słowo");
  });

  it("shows zero words with no note open", () => {
    vi.useFakeTimers();
    fake({ active: null, activeId: -1 });
    tick(0);
    expect(stat()).toContain("0 słów");
  });

  it("counts again after a language change and keeps the same total", () => {
    vi.useFakeTimers();
    const session = fake();
    tick(0);
    session.locale = "en";
    flushSync();
    tick(300);
    expect(stat()).toContain("3 słowa");
  });

  it("leaves no timer behind after the bar goes away", () => {
    vi.useFakeTimers();
    const session = fake();
    session.active!.text = "zmiana";
    flushSync();
    mounted?.unmount();
    mounted = null;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("StatusBar go to line (spec 0021)", () => {
  const caretButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>("button.si-btn")].find(
      (el) => el.textContent?.includes("Wiersz"),
    )!;

  // covers: AC-11
  it("opens : mode from the caret readout and names the shortcut in its tip", () => {
    const openPaletteMode = vi.fn();
    fake({
      caret: { line: 12, column: 4 },
      openPaletteMode,
      shortcutFor: vi.fn((id: string) =>
        id === "go-to-line" ? ["Ctrl", "G"] : [],
      ),
    });
    const button = caretButton();
    expect(button.textContent?.trim()).toBe("Wiersz 12, kolumna 4");
    expect(button.title).toBe(m.sb_caret_goto_tip({ shortcut: "Ctrl+G" }));
    button.click();
    expect(openPaletteMode).toHaveBeenCalledWith(":");
  });

  // covers: AC-11
  it("falls back to the action name with no shortcut and is disabled with no tab", () => {
    const session = fake({
      openPaletteMode: vi.fn(),
      shortcutFor: vi.fn(() => []),
    });
    expect(caretButton().title).toBe(m.action_go_to_line());
    session.active = null;
    flushSync();
    expect(caretButton().disabled).toBe(true);
  });
});
