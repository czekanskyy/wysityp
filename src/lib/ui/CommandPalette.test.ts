// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { actionCopy } from "../actionLabels";
import { paletteCommands } from "../actions";
import { applyLocale, initLocale } from "../locale";
import { m } from "../../paraglide/messages.js";
import CommandPalette from "./CommandPalette.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

type Props = Parameters<typeof CommandPalette>[1];

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView ??= () => {};
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

// covers: spec 0014 AC-14
describe("CommandPalette with trigger-suggest", () => {
  it("lists trigger-suggest with Ctrl+Space, filters it, and runs it without double-closing when onRun returns true", async () => {
    const copy = actionCopy();
    const commands = paletteCommands(copy.labels, copy.groups);
    const onOpenChange = vi.fn();
    const onRun = vi.fn((id: string) => id === "trigger-suggest");

    const props = reactive<Props>({
      commands,
      label: "Paleta poleceń",
      placeholder: "Szukaj poleceń…",
      emptyText: "Brak wyników",
      hints: [],
      open: true,
      onOpenChange,
      onRun,
    });
    mounted = render(CommandPalette, props);
    await settle();

    const input = document.querySelector<HTMLInputElement>(".palette-input")!;
    expect(input.getAttribute("role")).toBe("combobox");

    input.value = "podpowiedzi";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();

    const options = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ];
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain("Pokaż podpowiedzi");
    const kbds = [...options[0]!.querySelectorAll("kbd")].map(
      (node) => node.textContent,
    );
    expect(kbds).toEqual(["Ctrl", "Space"]);

    // Enter runs `trigger-suggest`; because onRun returns true (Session closes palette before rAF),
    // CommandPalette does not redundantly invoke onOpenChange(false).
    const dialog = document.querySelector<HTMLDialogElement>("dialog.palette")!;
    key(dialog, "Enter");
    expect(onRun).toHaveBeenCalledWith("trigger-suggest");
    expect(onOpenChange).not.toHaveBeenCalled();

    // Filtering by another action whose onRun returns false still calls onOpenChange(false).
    input.value = "Ustawienia";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    key(dialog, "Enter");
    expect(onRun).toHaveBeenCalledWith("settings");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

// covers: spec 0021 AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12
describe("CommandPalette universal five modes (> ? @ # :)", () => {
  it("supports prefix switching, Backspace step-back, universal quick-create, headings, tags, line jump, and debounced search", async () => {
    const copy = actionCopy();
    const commands = paletteCommands(copy.labels, copy.groups);
    const onOpenChange = vi.fn();
    const onRun = vi.fn(() => false);
    const onOpenNote = vi.fn();
    const onJumpHeading = vi.fn();
    const onJumpLine = vi.fn();
    const onCreateTitledNote = vi.fn();
    const onShowTagOnStart = vi.fn();
    const onJumpSearchHit = vi.fn();
    const onSearchFiles = vi.fn(async (q: string) => [
      { path: "a.typ", line: 4, col: 2, snippet: `Wynik dla ${q}` },
    ]);

    const sampleNotes = [
      {
        id: "path:a.typ",
        path: "a.typ",
        label: "Analiza.typ",
        dir: "Matematyka",
        icon: "sigma" as const,
        iconColor: "blue",
        recent: true,
      },
    ];

    const props: Props = reactive<Props>({
      commands,
      label: "Paleta poleceń",
      placeholder: "Szukaj…",
      emptyText: "Brak wyników",
      hints: [],
      open: true,
      onOpenChange,
      onRun,
      universal: {
        mode: "",
        tagFilter: null,
        onModeChange: (nextMode, nextTag = null) => {
          props.universal = {
            ...props.universal!,
            mode: nextMode,
            tagFilter: nextTag,
          };
        },
        notes: sampleNotes,
        headings: [
          { level: 1, text: "Wstęp", line: 1, offset: 0 },
          { level: 2, text: "Całki oznaczone", line: 14, offset: 120 },
        ],
        tags: [{ name: "egzamin", color: "red", count: 1, workspaceCount: 1 }],
        notesForTag: (tag: string) => (tag === "egzamin" ? sampleNotes : []),
        hasActiveNote: true,
        hasWorkspace: true,
        hasSearchScope: true,
        totalLines: 50,
        onOpenNote,
        onJumpHeading,
        onJumpLine,
        onSearchFiles,
        onJumpSearchHit,
        onCreateTitledNote,
        onShowTagOnStart,
      },
    });

    mounted = render(CommandPalette, props);
    await settle();

    const input = document.querySelector<HTMLInputElement>(".palette-input")!;
    const dialog = document.querySelector<HTMLDialogElement>("dialog.palette")!;

    // Empty universal mode shows recent notes and all 5 mode switchers.
    expect(
      document.querySelectorAll('[role="option"]').length,
    ).toBeGreaterThanOrEqual(6);

    // Typing `:` switches to Go to line mode in place and renders the removable mode chip.
    input.value = ":12:4";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(props.universal?.mode).toBe(":");
    expect(document.querySelector(".pal-chip")?.textContent).toContain(":");
    key(dialog, "Enter");
    expect(onJumpLine).toHaveBeenCalledWith(12, 4);

    // Backspace at caret 0 clears mode chip back to universal.
    input.value = "";
    input.setSelectionRange(0, 0);
    key(dialog, "Backspace");
    await settle();
    expect(props.universal?.mode).toBe("");

    // Typing `@` switches to Headings mode and jumps on Enter.
    input.value = "@calki";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(props.universal?.mode).toBe("@");
    key(dialog, "Enter");
    expect(onJumpHeading).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Całki oznaczone", line: 14 }),
    );

    // Switch to `#` Tags two-step browse -> pick tag -> shows notes + Show on Start page.
    props.universal = { ...props.universal!, mode: "#", tagFilter: null };
    input.value = "";
    await settle();
    key(dialog, "Enter");
    await settle();
    expect(props.universal?.tagFilter).toBe("egzamin");
    const tagStepText = document.body.textContent ?? "";
    expect(tagStepText).toContain("Analiza.typ");
    expect(tagStepText).toContain("Pokaż na stronie startowej");

    // Backspace at caret 0 inside `# <tag>` steps back to `#` tag list first.
    input.setSelectionRange(0, 0);
    key(dialog, "Backspace");
    await settle();
    expect(props.universal?.mode).toBe("#");
    expect(props.universal?.tagFilter).toBeNull();

    // Switch to `?` search: debounces 150ms and renders grouped hit.
    props.universal = { ...props.universal!, mode: "?", tagFilter: null };
    input.value = "szereg";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(onSearchFiles).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
    expect(onSearchFiles).toHaveBeenCalledWith("szereg");
    key(dialog, "Enter");
    expect(onJumpSearchHit).toHaveBeenCalledWith("a.typ", 4, 2);

    // Non-empty universal mode offers quick-create note when workspace is open.
    props.universal = { ...props.universal!, mode: "", tagFilter: null };
    await settle();
    input.value = "Nowy Wykład";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    const createOpt = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find(
      (el) =>
        el.textContent?.includes("Nowy Wykład") &&
        el.textContent?.includes("Utwórz"),
    );
    expect(createOpt).toBeTruthy();
    createOpt?.click();
    expect(onCreateTitledNote).toHaveBeenCalledWith("Nowy Wykład");

    // Hides `@` and `:` mode switchers when no active tab is open.
    props.universal = {
      ...props.universal!,
      mode: "",
      tagFilter: null,
      hasActiveNote: false,
    };
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    const badges = [...document.querySelectorAll(".pal-badge")].map(
      (el) => el.textContent,
    );
    expect(badges).toContain(">");
    expect(badges).toContain("?");
    expect(badges).toContain("#");
    expect(badges).not.toContain("@");
    expect(badges).not.toContain(":");
  });
});

describe("CommandPalette universal edges (spec 0021)", () => {
  type Universal = NonNullable<Props["universal"]>;
  type Hit = { path: string; line: number; col: number; snippet: string };

  function setup(over: Partial<Universal> = {}) {
    const copy = actionCopy();
    const notes = [
      {
        id: "path:a.typ",
        path: "a.typ",
        label: "Analiza.typ",
        dir: "Matematyka",
        icon: "sigma" as const,
        iconColor: "blue",
        recent: true,
      },
    ];
    const universal: Universal = {
      mode: "",
      tagFilter: null,
      onModeChange: (nextMode, nextTag = null) => {
        props.universal = {
          ...props.universal!,
          mode: nextMode,
          tagFilter: nextTag,
        };
      },
      notes,
      headings: [{ level: 1, text: "Wstęp", line: 1, offset: 0 }],
      tags: [
        { name: "egzamin", color: "red", count: 1, workspaceCount: 1 },
        { name: "szkic", color: "gray", count: 1, workspaceCount: 0 },
      ],
      notesForTag: () => notes,
      hasActiveNote: true,
      hasWorkspace: true,
      hasSearchScope: true,
      totalLines: 50,
      onOpenNote: vi.fn(),
      onJumpHeading: vi.fn(),
      onJumpLine: vi.fn(),
      onSearchFiles: vi.fn(async (): Promise<Hit[]> => []),
      onJumpSearchHit: vi.fn(),
      onCreateTitledNote: vi.fn(),
      onShowTagOnStart: vi.fn(),
      ...over,
    };
    const props: Props = reactive<Props>({
      commands: paletteCommands(copy.labels, copy.groups),
      label: "Paleta poleceń",
      placeholder: "Szukaj…",
      emptyText: "Brak wyników",
      hints: [],
      open: true,
      onOpenChange: vi.fn(),
      onRun: vi.fn(() => false),
      universal,
    });
    mounted = render(CommandPalette, props);
    return props;
  }

  const input = () =>
    document.querySelector<HTMLInputElement>(".palette-input")!;
  const dialog = () =>
    document.querySelector<HTMLDialogElement>("dialog.palette")!;
  const options = () => [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ];
  const optionText = () =>
    options().map((el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "");
  async function type(value: string) {
    input().value = value;
    input().dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  }
  const wait = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  // covers: AC-7, verify finding D1: only opened notes count as recent
  it("lists only opened or recent notes for an empty query, never the rest of the folder", async () => {
    const note = (path: string, recent: boolean) => ({
      id: `path:${path}`,
      path,
      label: path,
      dir: "",
      icon: "note" as const,
      iconColor: "",
      recent,
    });
    setup({
      notes: [
        note("otwarta.typ", true),
        note("lista-2.typ", false),
        note("untitled.typ", false),
      ],
    });
    await settle();
    const texts = optionText().join(" ");
    expect(texts).toContain("otwarta.typ");
    expect(texts).not.toContain("lista-2.typ");
    expect(texts).not.toContain("untitled.typ");
  });

  // covers: AC-9, verify finding D2
  it("asks for two characters on an empty ? query and says it is searching during the pause", async () => {
    setup({
      mode: "?",
      onSearchFiles: vi.fn(() => new Promise<Hit[]>(() => {})),
    });
    await settle();
    expect(document.body.textContent).toContain(m.pal_find_min());
    expect(document.body.textContent).not.toContain(
      m.pal_find_empty({ query: "" }),
    );
    await type("całka");
    expect(document.body.textContent).toContain(m.pal_find_searching());
    expect(document.body.textContent).not.toContain(
      m.pal_find_empty({ query: "całka" }),
    );
  });

  // covers: AC-10, AC-17, verify finding D5
  it("says one note, not one notes, for a tag used once", async () => {
    // Polish says "1 not." either way; English is where "1 notes" showed.
    applyLocale("en");
    try {
      setup({ mode: "#" });
      await settle();
      const texts = optionText().join(" ");
      expect(texts).toContain("1 note");
      expect(texts).not.toContain("1 notes");
    } finally {
      applyLocale("pl");
    }
  });

  // covers: AC-6, AC-8
  it("lists only commands in > mode, reached by typing the prefix", async () => {
    const props = setup();
    await settle();
    await type(">");
    expect(props.universal?.mode).toBe(">");
    const texts = optionText();
    expect(texts.length).toBeGreaterThan(5);
    expect(texts.some((t) => t.includes("Analiza.typ"))).toBe(false);
    expect(document.querySelectorAll(".pal-badge")).toHaveLength(0);
  });

  // covers: AC-6
  it("clears a typed prefix from the field so the next letters filter", async () => {
    setup();
    await settle();
    await type(">");
    expect(input().value).toBe("");
    await type(`${input().value}zapisz`);
    expect(optionText().some((t) => t.includes("Zapisz notatkę"))).toBe(true);
  });

  // covers: AC-6
  it("keeps the dialog open when the mode changes", async () => {
    const props = setup();
    await settle();
    expect(dialog().open).toBe(true);
    await type(">");
    expect(props.universal?.mode).toBe(">");
    expect(dialog().open).toBe(true);
    props.universal!.onModeChange("#", null);
    await settle();
    expect(props.universal?.mode).toBe("#");
    expect(dialog().open).toBe(true);
    expect(props.onOpenChange).not.toHaveBeenCalledWith(false);
  });

  // covers: AC-11
  it("clamps a line past the end to the last line and keeps the column", async () => {
    const props = setup({ mode: ":" });
    await settle();
    await type("999:7");
    expect(optionText()).toHaveLength(1);
    key(dialog(), "Enter");
    expect(props.universal!.onJumpLine).toHaveBeenCalledWith(50, 7);
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  // covers: AC-11
  it("offers nothing for a malformed line and explains : mode without a note", async () => {
    const props = setup({ mode: ":" });
    await settle();
    await type("abc");
    expect(options()).toHaveLength(0);
    key(dialog(), "Enter");
    expect(props.universal!.onJumpLine).not.toHaveBeenCalled();

    props.universal = { ...props.universal!, hasActiveNote: false };
    await type("5");
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain(m.pal_line_no_note());
  });

  // covers: AC-9
  it("waits for two characters, then searches once after the pause", async () => {
    const props = setup({ mode: "?" });
    await settle();
    await type("s");
    await wait(200);
    expect(props.universal!.onSearchFiles).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(m.pal_find_min());

    await type("sz");
    await type("sze");
    await wait(200);
    await settle();
    expect(props.universal!.onSearchFiles).toHaveBeenCalledTimes(1);
    expect(props.universal!.onSearchFiles).toHaveBeenCalledWith("sze");
  });

  // covers: AC-9
  it("searches a single character at once on Enter", async () => {
    const props = setup({ mode: "?" });
    await settle();
    await type("x");
    key(dialog(), "Enter");
    await settle();
    expect(props.universal!.onSearchFiles).toHaveBeenCalledWith("x");
  });

  // covers: AC-9
  it("drops a slow reply that an newer query has replaced", async () => {
    const slow = deferred<Hit[]>();
    const fast = deferred<Hit[]>();
    const onSearchFiles = vi
      .fn<(q: string) => Promise<Hit[]>>()
      .mockReturnValueOnce(slow.promise)
      .mockReturnValueOnce(fast.promise);
    setup({ mode: "?", onSearchFiles });
    await settle();
    await type("stare");
    await wait(200);
    await type("nowe");
    await wait(200);
    expect(onSearchFiles).toHaveBeenCalledTimes(2);
    fast.resolve([{ path: "a.typ", line: 2, col: 1, snippet: "nowe zdanie" }]);
    await settle();
    slow.resolve([{ path: "a.typ", line: 9, col: 1, snippet: "stare zdanie" }]);
    await settle();
    const texts = optionText().join(" ");
    expect(texts).toContain("nowe zdanie");
    expect(texts).not.toContain("stare zdanie");
  });

  // covers: AC-9, review finding: an old reply never lands while a newer query waits
  it("drops an old reply that lands while the newer query waits out the pause", async () => {
    const slow = deferred<Hit[]>();
    const onSearchFiles = vi
      .fn<(q: string) => Promise<Hit[]>>()
      .mockReturnValueOnce(slow.promise)
      .mockReturnValue(new Promise<Hit[]>(() => {}));
    setup({ mode: "?", onSearchFiles });
    await settle();
    await type("stare");
    await wait(200);
    expect(onSearchFiles).toHaveBeenCalledTimes(1);
    await type("starex");
    slow.resolve([{ path: "a.typ", line: 9, col: 1, snippet: "stare zdanie" }]);
    await settle();
    expect(optionText().join(" ")).not.toContain("stare zdanie");
  });

  // covers: AC-9
  it("shows the empty message after a failed search and says when there is no scope", async () => {
    const props = setup({
      mode: "?",
      onSearchFiles: vi.fn(async () => {
        throw new Error("io");
      }),
    });
    await settle();
    await type("całka");
    await wait(200);
    await settle();
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain(
      m.pal_find_empty({ query: "całka" }),
    );

    props.universal = { ...props.universal!, hasSearchScope: false };
    await type("całki");
    await wait(200);
    expect(document.body.textContent).toContain(m.pal_find_no_scope());
  });

  // covers: AC-7, AC-9
  it("hides quick create without a folder but keeps the quick search row", async () => {
    const props = setup({ hasWorkspace: false });
    await settle();
    await type("Całka");
    const texts = optionText();
    expect(
      texts.some((t) => t.includes(m.pal_quick_create({ title: "Całka" }))),
    ).toBe(false);
    const find = options().find((el) =>
      el.textContent?.includes(m.pal_quick_find({ query: "Całka" })),
    );
    expect(find).toBeDefined();
    find!.click();
    await settle();
    expect(props.universal?.mode).toBe("?");
    expect(props.universal!.onSearchFiles).toHaveBeenCalledWith("Całka");
  });

  // covers: AC-12, AC-16
  it("offers Show on Start page only for a tag used in the folder", async () => {
    const props = setup({ mode: "#", tagFilter: "szkic" });
    await settle();
    expect(document.body.textContent).not.toContain(m.pal_tag_show_start());

    props.universal = { ...props.universal!, tagFilter: "egzamin" };
    await settle();
    const start = options().find((el) =>
      el.textContent?.includes(m.pal_tag_show_start()),
    );
    expect(start).toBeDefined();
    start!.click();
    expect(props.universal!.onShowTagOnStart).toHaveBeenCalledWith("egzamin");
    expect(props.onOpenChange).toHaveBeenCalledWith(false);

    props.universal = { ...props.universal!, hasWorkspace: false };
    await settle();
    expect(document.body.textContent).not.toContain(m.pal_tag_show_start());
  });

  // covers: AC-12
  it("lists tags with their counts and opens a tag from universal mode", async () => {
    const props = setup();
    await settle();
    await type("egz");
    const tag = options().find((el) => el.textContent?.includes("egzamin"));
    expect(tag?.textContent).toContain(m.pal_tag_count({ count: 1 }));
    tag!.click();
    await settle();
    expect([props.universal?.mode, props.universal?.tagFilter]).toEqual([
      "#",
      "egzamin",
    ]);
    expect(input().value).toBe("");
  });

  // covers: AC-6
  it("closes on Escape through onOpenChange", async () => {
    const props = setup();
    await settle();
    dialog().dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });
});

// Spec 0004: the palette is a native dialog the caller opens. Each open starts
// with an empty query on the first command, arrows move the active row, Enter
// runs it, and a closed palette listens for nothing.
describe("CommandPalette basics", () => {
  const commands = [
    { id: "new", label: "Nowa notatka", group: "Plik" },
    { id: "open", label: "Otwórz folder", group: "Plik" },
    { id: "export", label: "Eksportuj do PDF", group: "Eksport" },
    { id: "source", label: "Źródło", group: "Widok" },
  ];

  function mountPalette(open: boolean) {
    const onOpenChange = vi.fn();
    const onRun = vi.fn();
    const props = reactive<Props>({
      commands,
      label: "Paleta poleceń",
      placeholder: "Szukaj…",
      emptyText: "Brak wyników",
      hints: ["↑↓ wybierz", "Enter uruchom"],
      open,
      onOpenChange,
      onRun,
    });
    mounted = render(CommandPalette, props);
    return { props, onOpenChange, onRun };
  }

  function input(): HTMLInputElement {
    return document.querySelector<HTMLInputElement>(".palette-input")!;
  }

  function dialog(): HTMLDialogElement {
    return document.querySelector<HTMLDialogElement>("dialog.palette")!;
  }

  function typeQuery(text: string) {
    input().value = text;
    input().dispatchEvent(new Event("input", { bubbles: true }));
  }

  function options(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  }

  function activeLabel(): string {
    const id = input().getAttribute("aria-activedescendant") ?? "";
    return document.getElementById(id)?.textContent?.trim() ?? "";
  }

  // covers: AC-5 API table, an empty query shows every command in array order with group headings
  it("lists every command in order with a heading each time the group changes", async () => {
    mountPalette(true);
    await settle();
    expect(dialog().open).toBe(true);
    expect(options().map((option) => option.textContent?.trim())).toEqual([
      "Nowa notatka",
      "Otwórz folder",
      "Eksportuj do PDF",
      "Źródło",
    ]);
    const headings = [...document.querySelectorAll(".palette-group")].map(
      (node) => node.textContent?.trim(),
    );
    expect(headings).toEqual(["Plik", "Eksport", "Widok"]);
    expect(activeLabel()).toBe("Nowa notatka");
    expect(
      [...document.querySelectorAll(".palette-foot span")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["↑↓ wybierz", "Enter uruchom"]);
  });

  // covers: fold rule, Polish marks fold both ways in the query
  it("finds a command with or without Polish marks and shows the empty text otherwise", async () => {
    mountPalette(true);
    await settle();
    typeQuery("zrodlo");
    await settle();
    expect(options().map((option) => option.textContent?.trim())).toEqual([
      "Źródło",
    ]);
    typeQuery("OTWÓRZ");
    await settle();
    expect(options()[0]?.textContent?.trim()).toBe("Otwórz folder");
    typeQuery("qqqq");
    await settle();
    expect(options()).toHaveLength(0);
    expect(document.querySelector(".palette-empty")?.textContent).toBe(
      "Brak wyników",
    );
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
  });

  // covers: keyboard, Up and Down move the active command, Enter runs it and closes
  it("moves the active command with the arrows, wrapping, and runs it on Enter", async () => {
    const { onRun, onOpenChange } = mountPalette(true);
    await settle();
    key(dialog(), "ArrowDown");
    await settle();
    expect(activeLabel()).toBe("Otwórz folder");
    key(dialog(), "ArrowUp");
    key(dialog(), "ArrowUp");
    await settle();
    expect(activeLabel()).toBe("Źródło");
    key(dialog(), "Enter");
    expect(onRun).toHaveBeenCalledExactlyOnceWith("source");
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  // covers: state transitions, a query change moves the active row to the first match
  it("puts the active row back on the first match when the query changes", async () => {
    mountPalette(true);
    await settle();
    key(dialog(), "ArrowDown");
    key(dialog(), "ArrowDown");
    await settle();
    typeQuery("o");
    await settle();
    expect(activeLabel()).toBe(options()[0]?.textContent?.trim());
  });

  // covers: state transitions, each open starts with an empty query on the first command
  it("clears the query and the active row each time it opens again", async () => {
    const { props } = mountPalette(true);
    await settle();
    typeQuery("pdf");
    await settle();
    key(dialog(), "ArrowDown");
    props.open = false;
    await settle();
    expect(dialog().open).toBe(false);
    props.open = true;
    await settle();
    expect(input().value).toBe("");
    expect(options()).toHaveLength(commands.length);
    expect(activeLabel()).toBe("Nowa notatka");
  });

  // covers: keyboard, Escape closes through the caller
  it("asks the caller to close on Escape", async () => {
    const { onOpenChange, onRun } = mountPalette(true);
    await settle();
    key(window, "Escape");
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(onRun).not.toHaveBeenCalled();
  });

  // covers: auth stand in, a closed palette registers no shortcut and writes no storage
  it("stays closed, ignores Ctrl+K and Escape, and writes nothing to localStorage while open is false", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { onOpenChange, onRun } = mountPalette(false);
    await settle();
    key(window, "k", { ctrlKey: true });
    key(window, "Escape");
    await settle();
    expect(dialog().open).toBe(false);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
