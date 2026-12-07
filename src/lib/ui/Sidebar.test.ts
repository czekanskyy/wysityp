// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import Sidebar from "./Sidebar.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";
import type {
  SidebarItem,
  SidebarRename,
  SidebarRoot,
  SidebarSearch,
} from "./types";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

function folderRoot(expanded = true): SidebarRoot {
  return {
    id: "folder",
    name: "Semestr 3",
    title: "Semestr 3",
    count: 3,
    expanded,
    onToggle: vi.fn(),
    actions: [
      { label: "New note", icon: "plus", onclick: vi.fn() },
      { label: "New folder", icon: "folderPlus", onclick: vi.fn() },
      { label: "Collapse all", icon: "chevronUp", onclick: vi.fn() },
    ],
    menu: {
      label: "More",
      entries: [{ label: "Open folder…", onclick: vi.fn() }],
    },
    empty: "This folder is empty.",
  };
}

const rows: SidebarItem[] = [
  {
    id: "lectures",
    sectionId: "folder",
    label: "lectures",
    level: 1,
    kind: "folder",
    expanded: true,
    count: 2,
    renamable: true,
  },
  {
    id: "lectures/one.typ",
    sectionId: "folder",
    label: "one.typ",
    level: 2,
    kind: "note",
    current: true,
    unsaved: true,
  },
  {
    id: "lectures/empty",
    sectionId: "folder",
    label: "empty",
    level: 2,
    kind: "folder",
    expanded: true,
    count: 0,
  },
  {
    id: "top.typ",
    sectionId: "folder",
    label: "top.typ",
    level: 1,
    kind: "note",
    conflict: true,
  },
];

function show(
  overrides: Partial<{
    roots: SidebarRoot[];
    items: SidebarItem[];
    search: SidebarSearch | null;
    noFolder: { text: string; openLabel: string; onOpen: () => void } | null;
    settingsPressed: boolean;
    rename: SidebarRename | null;
  }> = {},
) {
  const props = reactive({
    navLabel: "WYSITyp",
    brandName: "WYSITyp",
    mark: "W",
    startLabel: "Start page",
    startPressed: false,
    onStart: vi.fn(),
    newLabel: "New note",
    onNew: vi.fn(),
    searchLabel: "Search notes",
    searchClearLabel: "Clear search (Esc)",
    searchValue: "",
    onSearch: vi.fn(),
    onSearchClear: vi.fn(),
    onSearchStep: vi.fn(),
    search: null as SidebarSearch | null,
    onHit: vi.fn(),
    roots: [folderRoot()],
    items: rows,
    noFolder: null as {
      text: string;
      openLabel: string;
      onOpen: () => void;
    } | null,
    onOpen: vi.fn(),
    onToggle: vi.fn(),
    onChoose: vi.fn(),
    onRename: vi.fn(),
    rename: null as SidebarRename | null,
    expandLabel: "Expand",
    collapseLabel: "Collapse",
    unsavedLabel: "Unsaved changes",
    conflictLabel: "Changed on disk",
    emptyFolderLabel: "Empty folder",
    settingsLabel: "Settings",
    settingsPressed: false,
    onSettings: vi.fn(),
    themeLabel: "Theme: system. Click to switch to light.",
    themeIcon: "monitor" as const,
    onTheme: vi.fn(),
    ...overrides,
  });
  mounted = render(Sidebar, props);
  return props;
}

describe("Sidebar", () => {
  it("has a start page button before the new note button (AC-5)", async () => {
    const props = show();
    const buttons = [
      ...document.querySelectorAll<HTMLButtonElement>(".sb-head .brand button"),
    ];
    const start = buttons.find(
      (b) => b.getAttribute("aria-label") === "Start page",
    );
    expect(start).toBeDefined();
    expect(buttons.indexOf(start!)).toBeLessThan(
      buttons.findIndex((b) => b.getAttribute("aria-label") === "New note"),
    );
    expect(start!.getAttribute("aria-pressed")).toBe("false");
    start!.click();
    expect(props.onStart).toHaveBeenCalledTimes(1);
    props.startPressed = true;
    await settle();
    expect(start!.getAttribute("aria-pressed")).toBe("true");
  });

  it("draws the brand, the new note button, and the search box", () => {
    show();
    const brand = document.querySelector(".sb-head .brand");
    expect(brand?.querySelector(".mark")?.textContent).toBe("W");
    expect(brand?.querySelector(".name")?.textContent).toBe("WYSITyp");
    expect(
      brand?.querySelector("button[aria-label='New note']"),
    ).not.toBeNull();
    expect(document.querySelector("input.sidebar-search")).not.toBeNull();
  });

  it("nests the rows by level with a guide box per open folder", () => {
    show();
    const tree = document.querySelector("[role='tree']");
    const group = tree?.querySelector(":scope > .grp");
    expect(group?.querySelector(":scope > .tree-row")?.textContent).toContain(
      "lectures",
    );
    const kids = group?.querySelector(":scope > .kids");
    expect(kids?.querySelector("[data-id='lectures/one.typ']")).not.toBeNull();
    // The empty subfolder says so inside its own kids box.
    expect(kids?.querySelector(".kids .empty-tree")?.textContent?.trim()).toBe(
      "Empty folder",
    );
    // The top level note follows the group, outside it.
    expect(tree?.querySelector(":scope > [data-id='top.typ']")).not.toBeNull();
  });

  it("marks the open note, an unsaved note, and a disk conflict", () => {
    show();
    const open = document.querySelector("[data-id='lectures/one.typ']");
    expect(open?.classList.contains("active")).toBe(true);
    expect(open?.getAttribute("aria-current")).toBe("page");
    expect(open?.querySelector(".dirty")).not.toBeNull();
    const conflict = document.querySelector("[data-id='top.typ']");
    expect(conflict?.querySelector(".badge.conflict")).not.toBeNull();
  });

  it("shows the root row with its count and its hover actions", () => {
    const props = show();
    const row = document.querySelector(".root-row");
    expect(row?.querySelector(".root-btn .lbl")?.textContent).toBe("Semestr 3");
    expect(row?.querySelector(".root-btn .badge")?.textContent).toBe("3");
    const actions = [...(row?.querySelectorAll(".root-act button") ?? [])];
    expect(actions.map((button) => button.getAttribute("aria-label"))).toEqual([
      "New note",
      "New folder",
      "Collapse all",
      "More",
    ]);
    (actions[2] as HTMLButtonElement).click();
    expect(props.roots[0].actions?.[2].onclick).toHaveBeenCalledTimes(1);
  });

  it("opens a note on Enter and toggles a folder with the arrows", async () => {
    const props = show();
    const note = document.querySelector<HTMLElement>(
      "[data-id='lectures/one.typ']",
    );
    note?.focus();
    key(note!, "Enter");
    expect(props.onOpen).toHaveBeenCalledWith("lectures/one.typ");
    const folderRow = document.querySelector<HTMLElement>(
      "[data-id='lectures']",
    );
    key(folderRow!, "ArrowLeft");
    expect(props.onToggle).toHaveBeenCalledWith("lectures");
    await settle();
  });

  // covers: spec 0017 AC-1, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9
  it("shows grouped search hits with highlights, controls, and keyboard navigation, and brings back the tree when cleared", async () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onToggleGroup = vi.fn();
    const onToggleAll = vi.fn();
    const firstHit = {
      index: 0,
      id: "lectures/a.typ:3:0",
      path: "lectures/a.typ",
      line: 3,
      snippet: "Twierdzenie o całce",
      segments: [
        { text: "Twierdzenie o ", hit: false },
        { text: "cał", hit: true },
        { text: "ce", hit: false },
      ],
    };
    const props = show({
      search: {
        pending: false,
        status: "1 wynik w 1 notatce",
        total: 1,
        activeIndex: 0,
        collapsed: [],
        allCollapsed: false,
        prevLabel: "Previous match (Shift+Enter)",
        nextLabel: "Next match (Enter)",
        toggleAllLabel: "Collapse all results",
        onPrev,
        onNext,
        onToggleGroup,
        onToggleAll,
        groups: [
          {
            path: "lectures/a.typ",
            name: "a.typ",
            dir: "lectures",
            hits: [firstHit],
          },
        ],
      },
    });
    props.searchValue = "cał";
    await settle();

    // Folder tree is replaced by search results tree, with zero replace inputs.
    expect(document.querySelector(".sb-body .tree")).toBeNull();
    expect(document.querySelector("input#spR")).toBeNull();
    expect(document.querySelector(".sp-sum .grow")?.textContent).toBe(
      "1 wynik w 1 notatce",
    );

    // File group header renders name, parent dir, and count pill.
    const fileh = document.querySelector<HTMLButtonElement>("button.fileh");
    expect(fileh?.querySelector(".name")?.textContent).toBe("a.typ");
    expect(fileh?.querySelector(".p")?.textContent).toBe("lectures");
    expect(fileh?.querySelector(".cnt")?.textContent).toBe("1");
    fileh?.click();
    expect(onToggleGroup).toHaveBeenCalledWith("lectures/a.typ");

    // Summary controls call Prev, Next, and Collapse all.
    document
      .querySelector<HTMLButtonElement>(
        ".sp-sum button[aria-label='Previous match (Shift+Enter)']",
      )
      ?.click();
    document
      .querySelector<HTMLButtonElement>(
        ".sp-sum button[aria-label='Next match (Enter)']",
      )
      ?.click();
    document
      .querySelector<HTMLButtonElement>(
        ".sp-sum button[aria-label='Collapse all results']",
      )
      ?.click();
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onToggleAll).toHaveBeenCalledTimes(1);

    // Hit row renders line number, active state, and highlighted mark without HTML injection.
    const hit = document.querySelector<HTMLButtonElement>("button.res");
    expect(hit?.classList.contains("cur")).toBe(true);
    expect(hit?.querySelector(".ln")?.textContent).toBe("3");
    expect(hit?.querySelector("mark.hit.cur")?.textContent).toBe("cał");
    hit?.click();
    expect(props.onHit).toHaveBeenCalledWith(firstHit, false);

    // Keyboard Enter / Shift+Enter step matches; Esc clears search.
    const input = document.querySelector<HTMLInputElement>(
      "input.sidebar-search",
    )!;
    key(input, "Enter");
    expect(props.onSearchStep).toHaveBeenCalledWith(1, true);
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(props.onSearchStep).toHaveBeenCalledWith(-1, true);
    key(input, "Escape");
    expect(props.onSearchClear).toHaveBeenCalledTimes(1);

    // Clear button in search box also clears search.
    document.querySelector<HTMLButtonElement>("button.sb-clear")?.click();
    expect(props.onSearchClear).toHaveBeenCalledTimes(2);

    // Clearing brings the folder tree back.
    props.search = null;
    props.searchValue = "";
    await settle();
    expect(document.querySelector(".sb-body .tree")).not.toBeNull();
    expect(document.querySelector("button.sb-clear")).toBeNull();
  });

  it("shows the no folder body with an open folder button", () => {
    const onOpen = vi.fn();
    show({
      roots: [],
      items: [],
      noFolder: { text: "No folder open.", openLabel: "Open folder…", onOpen },
    });
    expect(document.querySelector(".sb-body .empty-tree")?.textContent).toBe(
      "No folder open.",
    );
    document
      .querySelector<HTMLButtonElement>(".no-folder-actions button")
      ?.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("starts a rename on F2 and draws the input in the row", async () => {
    const props = show();
    const folderRow = document.querySelector<HTMLElement>(
      "[data-id='lectures']",
    );
    key(folderRow!, "F2");
    expect(props.onRename).toHaveBeenCalledWith("lectures");
    // A row that is not renamable ignores F2.
    key(document.querySelector<HTMLElement>("[data-id='top.typ']")!, "F2");
    expect(props.onRename).toHaveBeenCalledTimes(1);
    // Move the roving tab stop away so Esc must restore it with focus.
    key(folderRow!, "ArrowDown");
    await settle();
    expect(folderRow?.getAttribute("tabindex")).toBe("-1");

    const rename: SidebarRename = {
      id: "lectures",
      value: "lectures",
      error: "",
      label: "Rename",
      onInput: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    };
    props.rename = rename;
    await settle();
    const input = document.querySelector<HTMLInputElement>(
      "[data-id='lectures'] input.rename-input",
    );
    expect(input?.value).toBe("lectures");
    expect(document.activeElement).toBe(input);
    key(input!, "Enter");
    expect(rename.onCommit).toHaveBeenCalled();
    // Enter in the input does not open or toggle the row.
    expect(props.onChoose).not.toHaveBeenCalled();
    // Esc cancels through the rename layer.
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
    );
    expect(rename.onCancel).toHaveBeenCalledTimes(1);
    // The input is gone after the cancel, and the row takes the focus back.
    props.rename = null;
    await settle();
    expect(document.activeElement).toBe(
      document.querySelector("[data-id='lectures']"),
    );
    expect(
      document.querySelector("[data-id='lectures']")?.getAttribute("tabindex"),
    ).toBe("0");

    props.rename = { ...rename, error: "That name is already taken." };
    await settle();
    expect(
      document.querySelector("[data-id='lectures'] .rename-error")?.textContent,
    ).toContain("That name is already taken.");
  });

  it("presses the settings button while the modal is open and cycles the theme", async () => {
    const props = show();
    const foot = document.querySelector(".sb-foot");
    const settings = foot?.querySelector("button[aria-label='Settings']");
    expect(settings?.getAttribute("aria-pressed")).toBe("false");
    props.settingsPressed = true;
    await settle();
    expect(settings?.getAttribute("aria-pressed")).toBe("true");
    const theme = foot?.querySelector<HTMLButtonElement>(
      "button[aria-label^='Theme']",
    );
    theme?.click();
    expect(props.onTheme).toHaveBeenCalledTimes(1);
    expect(foot?.querySelector("select")).toBeNull();
  });
});
