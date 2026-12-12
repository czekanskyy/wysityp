// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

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

describe("StartPage tag filter (spec 0021)", () => {
  const tagCopy = {
    tagAll: "Wszystkie",
    tagsLabel: "Filtruj po tagu",
    tagFiltered: (name: string) => `Notatki z tagiem #${name}`,
    tagEmpty: (name: string) => `Brak notatek z tagiem #${name}`,
  };
  type TagSession = ReturnType<typeof fake> & {
    startTagFilter: string | null;
    setStartTagFilter: Mock<(name: string | null) => void>;
  };
  function tagged(over: Record<string, unknown> = {}) {
    const session: TagSession = fake({
      startTags: [
        { name: "Analiza", color: "blue", count: 2 },
        { name: "Egzamin", color: "red", count: 1 },
      ],
      startTagFilter: null as string | null,
      setStartTagFilter: vi.fn((name: string | null) => {
        session.startTagFilter = name;
      }),
      ...over,
    }) as TagSession;
    session.startCopy = { ...session.startCopy, ...tagCopy };
    mounted = render(StartPage, { session: asSession(session) });
    return session;
  }
  const chips = () => [
    ...document.querySelectorAll<HTMLButtonElement>(".home-tags button"),
  ];
  const pressed = () =>
    chips()
      .filter((el) => el.getAttribute("aria-pressed") === "true")
      .map((el) => el.textContent?.trim());

  // covers: AC-16
  it("draws All plus one chip per used tag, with All pressed", () => {
    tagged();
    const group = document.querySelector(".home-tags");
    expect(group?.getAttribute("role")).toBe("group");
    expect(group?.getAttribute("aria-label")).toBe("Filtruj po tagu");
    expect(chips().map((el) => el.textContent?.trim())).toEqual([
      "Wszystkie",
      "Analiza",
      "Egzamin",
    ]);
    expect(chips()[1]?.classList.contains("blue")).toBe(true);
    expect(pressed()).toEqual(["Wszystkie"]);
    expect(document.querySelector("#home-recent")?.textContent?.trim()).toBe(
      "Ostatnio otwierane",
    );
  });

  // covers: AC-16
  it("filters by a chip, toggles it off again, and goes back through All", async () => {
    const session = tagged();
    chips()[2]!.click();
    await settle();
    expect(session.setStartTagFilter).toHaveBeenLastCalledWith("Egzamin");
    expect(pressed()).toEqual(["Egzamin"]);
    expect(document.querySelector("#home-recent")?.textContent?.trim()).toBe(
      "Notatki z tagiem #Egzamin",
    );
    chips()[2]!.click();
    await settle();
    expect(session.setStartTagFilter).toHaveBeenLastCalledWith(null);

    chips()[1]!.click();
    await settle();
    chips()[0]!.click();
    await settle();
    expect(session.setStartTagFilter).toHaveBeenLastCalledWith(null);
    expect(pressed()).toEqual(["Wszystkie"]);
  });

  // covers: AC-16
  it("says so when no note carries the chosen tag, and hides a recent error while filtering", () => {
    tagged({
      startTagFilter: "Analiza",
      startRecents: [],
      recentError: "Nie udało się wczytać ostatnich",
    });
    expect(document.querySelector(".empty")?.textContent).toBe(
      "Brak notatek z tagiem #Analiza",
    );
  });

  // covers: AC-13, AC-16
  it("shows a note's own icon colour on a filtered card", () => {
    tagged({
      startTagFilter: "Analiza",
      startRecents: [
        {
          path: "w2.typ",
          name: "w2.typ",
          where: "Notes\\w2.typ",
          icon: "flask",
          iconColor: "green",
        },
      ],
    });
    const card = document.querySelector(".grid2 .card");
    expect(card).not.toBeNull();
    expect(card?.outerHTML).toContain("--ic-green");
  });

  // covers: AC-16, review finding: a filter whose tag lost its last note can still be cleared
  it("keeps All on screen while a filter is set even with no tag in use", async () => {
    const session = tagged({ startTags: [], startTagFilter: "Analiza" });
    expect(chips().map((el) => el.textContent?.trim())).toEqual(["Wszystkie"]);
    chips()[0]!.click();
    await settle();
    expect(session.setStartTagFilter).toHaveBeenLastCalledWith(null);
    expect(document.querySelector(".home-tags")).toBeNull();
  });

  // covers: AC-16
  it("hides the chip row when no workspace tag is in use", () => {
    tagged({ startTags: [] });
    expect(document.querySelector(".home-tags")).toBeNull();
  });
});
