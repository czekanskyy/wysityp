// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import StartPage from "./StartPage.svelte";
import Welcome from "./Welcome.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

function fake(over: Record<string, unknown> = {}) {
  const session = reactive({
    tabs: [{ id: 1 }, { id: 2 }, { id: 3 }] as { id: number }[],
    startCopy: {
      eyebrow: "wtorek, 15 czerwca · Notes",
      greeting: "Dzień dobry. Co dziś notujemy?",
      newNote: "Nowa notatka",
      openOther: "Otwórz inny folder",
      openFile: "Otwórz plik…",
      templates: "Zacznij od szablonu",
      recent: "Ostatnio otwierane",
      recentEmpty: "Nic tu jeszcze nie ma.",
      more: "Więcej",
      back: "Wróć do kart",
      backTitle: "Wróć do otwartych kart",
      loading: "Wczytuję",
    },
    welcomeCopy: {
      appName: "WYSITyp",
      line: "Piszesz na stronie.",
      newNote: "Nowa notatka",
      openNote: "Otwórz notatkę",
      openFolder: "Otwórz folder",
      recent: "Ostatnie",
      empty: "Brak ostatnich.",
      loading: "Wczytuję",
      back: "Wróć do kart",
      backTitle: "Wróć do otwartych kart",
    },
    welcomeKeys: [
      { keys: ["Ctrl", "K"] },
      { text: " paleta · " },
      { keys: ["Ctrl", "/"] },
      { text: " skróty" },
    ] as ({ text: string } | { keys: string[] })[],
    welcomeItems: [] as string[],
    recentFolders: [] as {
      index: number;
      name: string;
      path: string;
      active: boolean;
    }[],
    startTemplates: [
      {
        choice: { kind: "shipped", label: "Wykład", stem: "lecture" },
        title: "Wykład",
        meta: "Z aplikacji",
        description: "Notatki z wykładu.",
      },
    ],
    startRecents: [
      { path: "a.typ", name: "a.typ", where: "Notes\\a.typ" },
      { path: "b.typ", name: "b.typ", where: "Notes\\b.typ" },
    ],
    recentError: "",
    recentPending: false,
    shortcutFor: (id: string) => (id === "new-note" ? ["Ctrl", "N"] : []),
    requestNewNote: vi.fn(),
    openFolder: vi.fn(),
    openRecentFolder: vi.fn(),
    openLoose: vi.fn(),
    openNote: vi.fn(),
    startFromTemplate: vi.fn(),
    refreshStart: vi.fn(),
    backToTabs: vi.fn(),
    startCardMenu: vi.fn(() => []),
    ...over,
  });
  return session;
}

const asSession = (value: object) => value as unknown as Session;

describe("StartPage", () => {
  // covers: AC-35
  it("draws the eyebrow, the greeting, and the three buttons", async () => {
    const session = fake();
    mounted = render(StartPage, { session: asSession(session) });
    const root = mounted.host;
    expect(root.querySelector(".eyebrow")?.textContent).toBe(
      "wtorek, 15 czerwca · Notes",
    );
    expect(root.querySelector("h1")?.textContent).toBe(
      "Dzień dobry. Co dziś notujemy?",
    );
    const buttons = [...root.querySelectorAll(".btns button")];
    expect(
      buttons.map((b) => b.textContent?.replace(/\s+/g, " ").trim()),
    ).toEqual(["Nowa notatka CtrlN", "Otwórz inny folder", "Otwórz plik…"]);
    (buttons[0] as HTMLButtonElement).click();
    (buttons[1] as HTMLButtonElement).click();
    (buttons[2] as HTMLButtonElement).click();
    expect(session.requestNewNote).toHaveBeenCalledTimes(1);
    expect(session.openFolder).toHaveBeenCalledTimes(1);
    expect(session.openLoose).toHaveBeenCalledTimes(1);
    await settle();
    expect(session.refreshStart).toHaveBeenCalledTimes(1);
  });

  // covers: AC-35
  it("makes a note from a template card and opens a recent card", () => {
    const session = fake();
    mounted = render(StartPage, { session: asSession(session) });
    const template =
      mounted.host.querySelector<HTMLButtonElement>(".grid3 button.card");
    expect(template?.textContent).toContain("Z aplikacji");
    expect(template?.textContent).toContain("Notatki z wykładu.");
    template?.click();
    expect(session.startFromTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ stem: "lecture" }),
    );

    const cards = mounted.host.querySelectorAll(".grid2 .card");
    expect(cards).toHaveLength(2);
    cards[1]
      ?.querySelector<HTMLButtonElement>("button.card-title-btn")
      ?.click();
    expect(session.openNote).toHaveBeenCalledWith("b.typ");
    expect(
      cards[0]?.querySelector(".card-actions button[aria-label='Więcej']"),
    ).not.toBeNull();
  });

  // covers: AC-34
  it("shows Wróć do kart with the tab count, and hides it with no tab", async () => {
    const session = fake();
    mounted = render(StartPage, { session: asSession(session) });
    const back = mounted.host.querySelector<HTMLButtonElement>(".home-back");
    expect(back?.textContent).toContain("Wróć do kart");
    expect(back?.querySelector(".cnt")?.textContent).toBe("3");
    expect(back?.title).toBe("Wróć do otwartych kart");
    back?.click();
    expect(session.backToTabs).toHaveBeenCalledTimes(1);

    session.tabs = [];
    await settle();
    expect(mounted.host.querySelector(".home-back")).toBeNull();
  });

  // covers: AC-35
  it("says so when there are no recent notes, or when reading them failed", async () => {
    const session = fake({ startRecents: [] });
    mounted = render(StartPage, { session: asSession(session) });
    expect(mounted.host.querySelector(".empty")?.textContent).toBe(
      "Nic tu jeszcze nie ma.",
    );
    session.recentError = "Nie udało się";
    await settle();
    expect(mounted.host.querySelector(".empty")?.textContent).toBe(
      "Nie udało się",
    );
  });
});

describe("Welcome", () => {
  // covers: AC-36
  it("draws the brand, the three actions with their shortcuts, and the footer keys", () => {
    const session = fake();
    mounted = render(Welcome, { session: asSession(session) });
    const root = mounted.host;
    expect(root.querySelector(".brand h1")?.textContent).toBe("WYSITyp");
    expect(root.querySelector(".brand .sub")?.textContent).toBe(
      "Piszesz na stronie.",
    );
    const rows = [...root.querySelectorAll<HTMLButtonElement>(".act-row")];
    expect(rows.map((row) => row.querySelector(".l")?.textContent)).toEqual([
      "Nowa notatka",
      "Otwórz notatkę",
      "Otwórz folder",
    ]);
    expect(rows[0]?.querySelector("kbd")?.textContent).toBe("Ctrl");
    rows[0]?.click();
    rows[1]?.click();
    rows[2]?.click();
    expect(session.requestNewNote).toHaveBeenCalledTimes(1);
    expect(session.openLoose).toHaveBeenCalledTimes(1);
    expect(session.openFolder).toHaveBeenCalledTimes(1);

    const foot = root.querySelector(".welcome-foot");
    expect(foot?.querySelectorAll(".kbd")).toHaveLength(2);
    expect(foot?.textContent?.replace(/\s+/g, " ")).toContain("paleta");
  });

  // covers: AC-36
  it("lists recent notes with their paths, or says there are none", async () => {
    const session = fake({ welcomeItems: [] });
    mounted = render(Welcome, { session: asSession(session) });
    expect(
      mounted.host.querySelector(".welcome-recent .muted")?.textContent,
    ).toBe("Brak ostatnich.");
    session.welcomeItems = ["C:\\Notes\\a.typ"];
    await settle();
    const row = mounted.host.querySelector<HTMLButtonElement>(".recent-row");
    expect(row?.querySelector(".n")?.textContent).toBe("a.typ");
    expect(row?.querySelector(".p")?.textContent).toBe("C:\\Notes\\a.typ");
    row?.click();
    expect(session.openNote).toHaveBeenCalledWith("C:\\Notes\\a.typ");
  });

  // covers: AC-34
  it("shows Wróć do kart only while tabs are open", async () => {
    const session = fake();
    mounted = render(Welcome, { session: asSession(session) });
    const back = mounted.host.querySelector<HTMLButtonElement>(".welcome-back");
    expect(back?.querySelector(".cnt")?.textContent).toBe("3");
    back?.click();
    expect(session.backToTabs).toHaveBeenCalledTimes(1);
    session.tabs = [];
    await settle();
    expect(mounted.host.querySelector(".welcome-back")).toBeNull();
  });

  // covers: spec 0018 AC-1, AC-3
  it("lists recent folders before recent notes and opens by index", async () => {
    const session = fake({
      recentFolders: [
        { index: 0, name: "Semestr 3", path: "C:\\Semestr 3", active: false },
      ],
      welcomeItems: ["C:\\Notes\\a.typ"],
    });
    mounted = render(Welcome, { session: asSession(session) });
    const rows = [
      ...mounted.host.querySelectorAll<HTMLButtonElement>(".recent-row"),
    ];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector(".n")?.textContent).toBe("Semestr 3");
    expect(rows[0]?.querySelector(".p")?.textContent).toBe("C:\\Semestr 3");
    rows[0]?.click();
    expect(session.openRecentFolder).toHaveBeenCalledWith(0, "Semestr 3");
  });
});
