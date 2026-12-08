// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { RenderDiagnostic } from "../../bindings";
import type { EditorSelectionRect } from "../editor";
import { initLocale } from "../locale";
import type { NoteView } from "../noteSafety";
import {
  clampSplitRatio,
  defaultPageView,
  type PageViewState,
  type ViewZoomState,
} from "../pageView";
import type { Session, TabDiagnostics } from "../state/session.svelte";
import type { TabModel } from "../tabs";
import type { NotePageColor } from "../ui/types";
import {
  installBrowserGaps,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import NoteStage from "./NoteStage.svelte";

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
});

function makeTab(id: number, key: string, text: string): TabModel {
  return {
    id,
    kind: "note",
    key,
    title: key.split("/").pop() ?? key,
    dirty: false,
    text,
    eol: "\n",
    origin: "",
    place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
    revision: 0,
    epoch: 1,
    savePhase: "saved",
    conflict: false,
    reloadArmed: false,
    saveFailed: false,
    preview: false,
  };
}

function fakeSession(over: Record<string, unknown> = {}) {
  const tab = makeTab(1, "notes/wyklad.typ", "= Wykład\nTreść notatki.\n");
  const editor = {
    requestMeasure: vi.fn(),
    focus: vi.fn(),
    focusAtEnd: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
  };
  const attachEditor = vi.fn((node: HTMLDivElement) => {
    const cm = document.createElement("div");
    cm.className = "cm-editor";
    const content = document.createElement("div");
    content.className = "cm-content";
    content.setAttribute("tabindex", "0");
    cm.append(content);
    node.append(cm);
    return () => {
      cm.remove();
    };
  });

  const pageView = reactive<PageViewState>(defaultPageView());

  const session = reactive({
    locale: "pl",
    uiSize: "m",
    uiStyle: "fixed" as "fixed" | "float",
    topAutohide: false,
    sbAutohide: false,
    statusAutohide: false,
    vtbAutohide: true,
    floatShowTop: false,
    floatShowSb: false,
    floatShowDock: false,
    floatShowVtb: false,
    pinInfo(panel: "top" | "sb" | "status" | "vtb") {
      const autohide =
        panel === "top"
          ? this.topAutohide
          : panel === "sb"
            ? this.sbAutohide
            : panel === "status"
              ? this.statusAutohide
              : this.vtbAutohide;
      return {
        pinned: !autohide,
        label: `Przypnij ${panel}`,
        tip: autohide ? `Przypnij ${panel}` : `Odepnij ${panel}`,
      };
    },
    togglePanelPin: vi.fn(),
    setFloatShow: vi.fn(),
    rootName: "Semestr 3",
    tabs: [tab] as TabModel[],
    closedTabs: [] as unknown[],
    active: tab as TabModel | null,
    activeId: tab.id,
    viewMode: "split" as NoteView,
    pageColor: "white" as NotePageColor,
    splitRatio: 0.5,
    pageView,
    get activePageView(): ViewZoomState {
      return this.viewMode === "rendered"
        ? this.pageView.page
        : this.pageView.split;
    },
    pageUrls: [] as string[],
    diagnostics: [] as RenderDiagnostic[],
    tabDiagnostics: {} as Record<number, TabDiagnostics>,
    diagnosticCounts: { errors: 0, warnings: 0 },
    problemsOpen: false,
    problemsHeight: 200,
    selectionToolbar: null as EditorSelectionRect | null,
    spellMenu: null as {
      id: number;
      from: number;
      to: number;
      word: string;
      at: { x: number; y: number };
      suggestions: string[];
      loading: boolean;
    } | null,
    spellMenuCopy: {
      label: "Poprawki pisowni",
      loading: "Szukam poprawek…",
      noSuggestions: "Brak podpowiedzi",
      addToDictionary: "Dodaj do słownika",
      ignoreInSession: "Ignoruj w tej sesji",
    },
    toolbarMode: "compact" as "compact" | "full",
    statusBarOn: true,
    previewTabsOn: true,
    exporting: false,
    looseNotice: false,
    caret: { line: 1, column: 1 },
    lineText: "= Wykład",
    statusSave: "saved",
    statusPath: "notes/wyklad.typ",
    settings: { typst_version: "0.13.1" },
    editor,
    attachEditor,
    labels: {
      editor: "Źródło Typst",
      preview: "Podgląd strony",
      reloadWarning: "Uwaga",
      reloadConfirm: "Wczytaj",
      cancel: "Anuluj",
      saveFailedBody: "Błąd zapisu",
      leaveWithoutSaving: "Opuść",
    },
    tabsCopy: {
      none: "Brak otwartych kart",
      more: "Więcej",
      close: "Zamknij",
      closeTitle: () => "Zamknij",
      closeOthers: "Zamknij inne",
      closeRight: "Zamknij po prawej",
      closeAll: "Zamknij wszystkie",
      closeAllTabs: "Zamknij wszystkie karty",
      closeSaved: "Zamknij zapisane",
      reopen: "Otwórz ponownie",
      pin: "Przypnij",
      previewTabs: "Karty podglądu",
      previewSuffix: "(podgląd)",
      crumbs: "Ścieżka",
      drafts: "Szkice",
      loose: "Luźny",
      looseTitle: "Luźny plik",
      pdf: "Eksportuj PDF",
      conflictTitle: "Konflikt",
      reload: "Wczytaj",
      overwrite: "Nadpisz",
      failedTitle: "Nie udało się",
      saveAs: "Zapisz jako",
      retry: "Ponów",
      looseNoticeTitle: "Luźny plik",
      looseOk: "Rozumiem",
      copyPath: "Kopiuj ścieżkę",
      reveal: "Pokaż w drzewie",
    },
    pageViewCopy: {
      splitResizeLabel: "Proporcje kodu i podglądu",
      splitResizeTitle:
        "Przeciągnij, aby zmienić proporcje. Podwójne kliknięcie przywraca pół na pół.",
      toolbarLabel: "Widok strony",
      fitWidth: "Strona na pełną szerokość",
      fitPage: "Pokaż całą stronę",
      zoomIn: "Powiększ (Ctrl+kółko)",
      zoomOut: "Pomniejsz (Ctrl+kółko)",
      zoomMenu: "Powiększenie",
      outside: "Tło wokół strony w kolorze strony",
      round: "Zaokrąglone rogi strony",
      pageOf: (current: number, total: number) =>
        `Strona ${current} z ${total}`,
    },
    selectionToolbarCopy: {
      label: "Formatuj zaznaczenie",
      editSource: "Edytuj źródło",
      bold: "Pogrubienie",
      italic: "Kursywa",
      underline: "Podkreślenie",
      highlight: "Wyróżnienie",
      code: "Kod w linii",
      inlineMath: "Wzór w linii",
      link: "Odnośnik",
    },
    problemsCopy: {
      title: "Problemy",
      close: "Zamknij panel problemów",
      resizeLabel: "Wysokość panelu problemów",
      resizeTitle: "Przeciągnij, aby zmienić wysokość",
      scope: (count: number) => `w otwartych notatkach (${count})`,
      emptyOpen: "Brak problemów w otwartych notatkach.",
      emptyNone: "Brak otwartych notatek.",
      caret: (line: number, column: number) => `Wr ${line}, kol ${column}`,
    },
    errorBoxCopy: {
      location: (line: number, column: number) =>
        `Wiersz ${line}, kolumna ${column}`,
      reassurance:
        "Strona pokazuje resztę notatki. Źródło na dysku zostaje bez zmian.",
      go: "Przejdź",
    },
    statusCopy: {
      saved: "Zapisano",
      unsaved: "Nie zapisano",
      saving: "Zapisuję…",
      conflict: "Konflikt z dyskiem",
      failed: "Błąd zapisu",
      saveNow: "Zapisz teraz",
      copyPath: "Kopiuj ścieżkę",
      clean: "Bez błędów",
      pbExpand: "Rozwiń panel problemów",
      pbCollapse: "Zwiń panel problemów",
      caret: (line: number, column: number) => `Wr ${line}, kol ${column}`,
      words: (count: number) => `${count} słów`,
      typst: (version: string) => `Typst ${version}`,
      errors: (count: number) => `${count} błędów`,
      warnings: (count: number) => `${count} ostrzeżeń`,
    },
    tabLabel: (t: TabModel) => t.title,
    tabIsPreview: () => false,
    tabHasError: () => false,
    shortcutFor: vi.fn((id: string) =>
      id === "toggle-problems" ? ["Ctrl", "J"] : [],
    ),
    conflictText: (name: string) => `Konflikt: ${name}`,
    looseText: (path: string) => `Luźny: ${path}`,
    setSplitRatio: vi.fn((ratio: number, widthPx: number) => {
      session.splitRatio = clampSplitRatio(ratio, widthPx);
    }),
    setView: vi.fn((next: NoteView) => {
      session.viewMode = next;
    }),
    setPageFit: vi.fn((fit: "width" | "page", currentZoom: number) => {
      const entry = session.activePageView;
      if (entry.fit === fit) {
        entry.fit = null;
        entry.zoom = Math.max(0.25, Math.min(3, currentZoom));
      } else {
        entry.fit = fit;
      }
    }),
    setPageZoom: vi.fn((zoom: number) => {
      const entry = session.activePageView;
      entry.fit = null;
      entry.zoom = Math.max(0.25, Math.min(3, zoom));
    }),
    stepPageZoom: vi.fn(),
    togglePageOutside: vi.fn(() => {
      session.pageView.outside =
        session.pageView.outside === "page" ? "theme" : "page";
    }),
    togglePageRound: vi.fn(() => {
      session.pageView.round = !session.pageView.round;
    }),
    toggleProblems: vi.fn(() => {
      session.problemsOpen = !session.problemsOpen;
    }),
    setProblemsHeight: vi.fn((height: number) => {
      session.problemsHeight = height;
    }),
    dismissSelectionToolbar: vi.fn(() => {
      session.selectionToolbar = null;
    }),
    closeSpellMenu: vi.fn(() => {
      session.spellMenu = null;
    }),
    applySpellSuggestion: vi.fn(),
    addSpellWord: vi.fn(async () => {}),
    ignoreSpellWord: vi.fn(),
    runEditorFormat: vi.fn(),
    editSelectionInSource: vi.fn(async () => {}),
    jumpToTabDiagnostic: vi.fn(async () => {}),
    focusTab: vi.fn(async () => {}),
    closeTab: vi.fn(async () => {}),
    closeTabs: vi.fn(async () => {}),
    reopenTab: vi.fn(async () => {}),
    pinTab: vi.fn(),
    moveTab: vi.fn(),
    revealFolder: vi.fn(),
    revealTab: vi.fn(),
    exportPdf: vi.fn(async () => {}),
    saveFromStatus: vi.fn(async () => {}),
    copyPath: vi.fn(async () => {}),
    setSetting: vi.fn(async () => {}),
    notify: vi.fn(),
    ...over,
  });

  mounted = render(NoteStage, { session: session as unknown as Session });
  return { session, editor, attachEditor };
}

function editorRoot(): HTMLElement {
  return document.querySelector<HTMLElement>(".editor")!;
}

function gutter(): HTMLElement {
  return document.querySelector<HTMLElement>(".ed-gutter")!;
}

describe("NoteStage split divider (.ed-gutter)", () => {
  // covers: spec 0012 AC-1, AC-2, AC-3, AC-4
  it("exposes integer 0..100 ARIA attributes and supports keyboard stepping and double-click reset", () => {
    const { session } = fakeSession();
    const ed = editorRoot();
    Object.defineProperty(ed, "clientWidth", {
      value: 1000,
      configurable: true,
    });

    const handle = gutter();
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("tabindex")).toBe("0");
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
    expect(Number.isInteger(Number(handle.getAttribute("aria-valuenow")))).toBe(
      true,
    );
    expect(Number.isInteger(Number(handle.getAttribute("aria-valuemin")))).toBe(
      true,
    );
    expect(Number.isInteger(Number(handle.getAttribute("aria-valuemax")))).toBe(
      true,
    );

    // ArrowRight steps by +5 percentage points.
    handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.55);
    expect(handle.getAttribute("aria-valuenow")).toBe("55");

    // ArrowLeft steps by -5 percentage points.
    handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowLeft",
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.5);

    // Home jumps to minimum limit (240 / 1000 = 0.24).
    handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Home",
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.24);
    expect(handle.getAttribute("aria-valuenow")).toBe("24");

    // End jumps to maximum limit (1 - 0.24 = 0.76).
    handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "End",
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.76);
    expect(handle.getAttribute("aria-valuenow")).toBe("76");

    // Enter resets to 50%.
    handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.5);

    // Double-click resets to 50% from an off-center split.
    session.splitRatio = 0.7;
    flushSync();
    handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    flushSync();
    expect(session.splitRatio).toBe(0.5);

    // Non-split views make the divider unfocusable.
    session.viewMode = "rendered";
    flushSync();
    expect(handle.getAttribute("tabindex")).toBe("-1");
  });

  // covers: spec 0012 AC-2
  it("drags .ed-gutter dividing pointer deltas by currentCSSZoom and toggles .editor.resizing", () => {
    const { session } = fakeSession();
    const ed = editorRoot();
    Object.defineProperty(ed, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(ed, "currentCSSZoom", {
      value: 1.25,
      configurable: true,
    });

    const handle = gutter();
    handle.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        clientX: 500,
        pointerId: 1,
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(ed.classList.contains("resizing")).toBe(true);
    expect(handle.classList.contains("drag")).toBe(true);

    // +125 screen px at zoom 1.25 = +100 CSS px on 1000 px width = +0.10 ratio -> 0.6.
    handle.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: 625,
        pointerId: 1,
        bubbles: true,
      }),
    );
    flushSync();
    expect(session.splitRatio).toBe(0.6);

    handle.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 1,
        bubbles: true,
      }),
    );
    flushSync();
    expect(ed.classList.contains("resizing")).toBe(false);
    expect(handle.classList.contains("drag")).toBe(false);
  });

  // covers: spec 0012 AC-2
  it("re-clamps splitRatio via ResizeObserver when .editor shrinks", () => {
    const callbacks: ResizeObserverCallback[] = [];
    const OriginalRO = globalThis.ResizeObserver;
    class FakeResizeObserver {
      callback: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.callback = cb;
        callbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver =
      FakeResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { session } = fakeSession({ splitRatio: 0.25 });
      const ed = editorRoot();
      let width = 1000;
      Object.defineProperty(ed, "clientWidth", {
        get: () => width,
        configurable: true,
      });

      // Shrink .editor to 400 px (narrow: bounds become 0.45..0.55).
      width = 400;
      for (const cb of callbacks) {
        cb([], {} as ResizeObserver);
      }
      flushSync();
      expect(session.splitRatio).toBe(0.45);
      expect(gutter().getAttribute("aria-valuemin")).toBe("45");
      expect(gutter().getAttribute("aria-valuemax")).toBe("55");
    } finally {
      globalThis.ResizeObserver = OriginalRO;
    }
  });
});

describe("NoteStage single .editor-host reparenting and view attributes", () => {
  // covers: spec 0012 AC-5
  it("keeps one persistent .editor-host across source, split, and page without re-invoking attachEditor", () => {
    const { session, editor, attachEditor } = fakeSession({
      viewMode: "source",
    });

    expect(attachEditor).toHaveBeenCalledTimes(1);
    const host = document.querySelector<HTMLDivElement>(".editor-host")!;
    expect(host).not.toBeNull();
    expect(host.closest(".pane-src")).not.toBeNull();

    // Focus the editor before switching to page (rendered) view.
    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    cmContent.focus();
    expect(document.activeElement).toBe(cmContent);

    // Switch source -> split (stays in .pane-src).
    session.viewMode = "split";
    flushSync();
    expect(attachEditor).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".editor-host")).toBe(host);
    expect(host.closest(".pane-src")).not.toBeNull();

    // Switch split -> rendered (reparented into .pg-sheet-live, requestMeasure + focus restored).
    session.viewMode = "rendered";
    flushSync();
    expect(attachEditor).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".editor-host")).toHaveLength(1);
    expect(document.querySelector(".editor-host")).toBe(host);
    expect(host.closest(".pg-sheet-live")).not.toBeNull();
    expect(editor.requestMeasure).toHaveBeenCalled();
    expect(editor.focus).toHaveBeenCalled();

    // Switch rendered -> split (reparented back into .pane-src without re-mounting).
    const measureCount = editor.requestMeasure.mock.calls.length;
    session.viewMode = "split";
    flushSync();
    expect(attachEditor).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".editor-host")).toBe(host);
    expect(host.closest(".pane-src")).not.toBeNull();
    expect(editor.requestMeasure.mock.calls.length).toBeGreaterThan(
      measureCount,
    );
  });

  // covers: spec 0012 AC-6, AC-8, AC-10, AC-12
  it("sets data-page, data-pages, data-out, data-round, split-only data-slide, and hides .rail in source", () => {
    const { session } = fakeSession({
      viewMode: "split",
      pageColor: "graphite",
      pageUrls: [],
    });

    const ed = editorRoot();
    expect(ed.dataset.page).toBe("graphite");
    expect(ed.dataset.out).toBe("theme");
    expect(ed.dataset.round).toBe("1");
    expect(ed.dataset.pages).toBe("one");
    expect(ed.dataset.slide).toBe("0");
    // Empty placeholder sheet renders when no compiled SVGs exist yet.
    expect(document.querySelectorAll(".pg-sheet-empty")).toHaveLength(1);
    expect(document.querySelector(".rail")).not.toBeNull();

    // Multiple compiled SVG pages -> data-pages="many", img cards rendered.
    session.pageUrls = ["blob:p1", "blob:p2"];
    flushSync();
    expect(ed.dataset.pages).toBe("many");
    const imgs = document.querySelectorAll<HTMLImageElement>(
      ".pg-sheet-svg > img",
    );
    expect(imgs).toHaveLength(2);
    expect(imgs[0]!.getAttribute("src")).toBe("blob:p1");
    expect(imgs[1]!.getAttribute("src")).toBe("blob:p2");

    // Fit page in split sets data-slide="1".
    session.pageView.split.fit = "page";
    flushSync();
    expect(ed.dataset.slide).toBe("1");

    // Fit page in page (rendered) view MUST NOT set data-slide="1".
    session.viewMode = "rendered";
    session.pageView.page.fit = "page";
    flushSync();
    expect(ed.dataset.view).toBe("page");
    expect(ed.dataset.slide).toBe("0");
    expect(ed.dataset.fitOne).toBe("1");

    // Outside & round attributes follow session.pageView.
    session.pageView.outside = "page";
    session.pageView.round = false;
    session.pageColor = "oled";
    flushSync();
    expect(ed.dataset.out).toBe("page");
    expect(ed.dataset.round).toBe("0");
    expect(ed.dataset.page).toBe("oled");

    // Source view hides the right rail.
    session.viewMode = "source";
    flushSync();
    expect(document.querySelector(".rail")).toBeNull();
  });
});

describe("NoteStage page-view break guides, click-at-end, and Ctrl+Wheel zoom", () => {
  // covers: spec 0012 AC-7, AC-8
  it("renders .pg-break guides with exact top offsets for multi-page notes in page view", async () => {
    const { session } = fakeSession({ viewMode: "rendered" });
    const sheet = document.querySelector<HTMLElement>(".pg-sheet-live")!;
    // Simulate a 3-page tall sheet at zoom 1 (3 * 1123 = 3369 > 2 * 1123 + 2).
    Object.defineProperty(sheet, "scrollHeight", {
      value: 2500,
      configurable: true,
    });

    // Trigger the rAF recompute effect by toggling viewMode or zoom.
    session.pageView.page.zoom = 1.0001;
    flushSync();
    session.pageView.page.zoom = 1;
    flushSync();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    flushSync();

    expect(editorRoot().dataset.pages).toBe("many");
    const breaks = [...sheet.querySelectorAll<HTMLElement>(".pg-break")];
    expect(breaks).toHaveLength(2);
    expect(breaks[0]!.style.top).toBe("calc(1123px * var(--pz) * 1)");
    expect(breaks[1]!.style.top).toBe("calc(1123px * var(--pz) * 2)");
    expect(breaks[0]!.getAttribute("aria-hidden")).toBe("true");

    // In page view with fit="page" and totalPages > 1, data-fit-one is omitted.
    session.pageView.page.fit = "page";
    flushSync();
    expect(editorRoot().dataset.fitOne).toBeUndefined();
    expect(editorRoot().dataset.slide).toBe("0");
  });

  // covers: spec 0012 AC-7
  it("focuses at end only when clicking strictly below .cm-content, not in left/right padding", () => {
    const { editor } = fakeSession({ viewMode: "rendered" });
    const sheet = document.querySelector<HTMLElement>(".pg-sheet-live")!;
    const content = sheet.querySelector<HTMLElement>(".cm-content")!;

    vi.spyOn(content, "getBoundingClientRect").mockReturnValue({
      x: 76,
      y: 72,
      left: 76,
      right: 718,
      top: 72,
      bottom: 300,
      width: 642,
      height: 228,
      toJSON: () => ({}),
    });

    // Click in left 76 px padding beside existing text (clientY <= 300): no focusAtEnd.
    sheet.dispatchEvent(
      new MouseEvent("click", {
        button: 0,
        clientX: 20,
        clientY: 150,
        bubbles: true,
      }),
    );
    expect(editor.focusAtEnd).not.toHaveBeenCalled();

    // Click in right 76 px padding beside existing text (clientY === 300): no focusAtEnd.
    sheet.dispatchEvent(
      new MouseEvent("click", {
        button: 0,
        clientX: 750,
        clientY: 300,
        bubbles: true,
      }),
    );
    expect(editor.focusAtEnd).not.toHaveBeenCalled();

    // Click strictly below .cm-content (clientY > 300): focuses at end.
    sheet.dispatchEvent(
      new MouseEvent("click", {
        button: 0,
        clientX: 200,
        clientY: 301,
        bubbles: true,
      }),
    );
    expect(editor.focusAtEnd).toHaveBeenCalledTimes(1);
  });

  // covers: spec 0012 AC-9, AC-18
  it("steps page zoom on Ctrl+Wheel with preventDefault and dismisses selection toolbar on scroll", async () => {
    const { session } = fakeSession({
      viewMode: "rendered",
      selectionToolbar: {
        anchor: 0,
        head: 4,
        from: 0,
        to: 4,
        rect: { top: 100, bottom: 120, left: 100, right: 200 },
      },
    });
    const scroll = document.querySelector<HTMLElement>(".pg-scroll")!;

    const wheelUp = new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    scroll.dispatchEvent(wheelUp);
    expect(wheelUp.defaultPrevented).toBe(true);
    expect(session.stepPageZoom).toHaveBeenCalledWith(1, 1);

    const plainWheel = new WheelEvent("wheel", {
      ctrlKey: false,
      deltaY: 100,
      bubbles: true,
      cancelable: true,
    });
    scroll.dispatchEvent(plainWheel);
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(session.stepPageZoom).toHaveBeenCalledTimes(1);

    scroll.dispatchEvent(new Event("scroll"));
    await settle();
    expect(session.dismissSelectionToolbar).toHaveBeenCalledTimes(1);
  });

  // covers: spec 0014 AC-16
  it("requests editor measurement on page scroll in rendered view so fixed completion tooltips stay aligned", async () => {
    const { session, editor } = fakeSession({ viewMode: "rendered" });
    const scroll = document.querySelector<HTMLElement>(".pg-scroll")!;
    editor.requestMeasure.mockClear();

    scroll.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(editor.requestMeasure).toHaveBeenCalledTimes(1);

    // In split view, scrolling the SVG preview pane does not re-measure the separate source editor.
    session.viewMode = "split";
    flushSync();
    editor.requestMeasure.mockClear();
    scroll.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(editor.requestMeasure).not.toHaveBeenCalled();
  });

  // covers: spec 0012 AC-20, AC-21
  it("keeps ProblemsPanel mounted inside .dock even when status_bar is off", () => {
    const { session } = fakeSession({ statusBarOn: false, problemsOpen: true });
    const dock = document.querySelector<HTMLElement>(".dock")!;
    expect(dock).not.toBeNull();
    expect(dock.classList.contains("pb-open")).toBe(true);
    expect(dock.querySelector("#problems-panel")).not.toBeNull();
    expect(dock.querySelector("footer.status")).toBeNull();

    session.problemsOpen = false;
    flushSync();
    expect(dock.classList.contains("pb-open")).toBe(false);
  });

  // covers: spec 0015 AC-10, AC-15
  it("re-mounts spell Menu via {#key} when re-opening directly on a second misspelled word and closes on .pg-scroll", async () => {
    const { session } = fakeSession({
      viewMode: "rendered",
      spellMenu: {
        id: 1,
        from: 0,
        to: 5,
        word: "Typoo",
        at: { x: 90, y: 110 },
        suggestions: ["typo"],
        loading: false,
      },
    });
    await settle();

    const firstMenu = document.querySelector<HTMLElement>(".menu.spell-menu")!;
    expect(firstMenu).not.toBeNull();
    // Mounted outside .pg-sheet so it never inherits --pz zoom.
    expect(firstMenu.closest(".pg-sheet")).toBeNull();
    expect(
      [...firstMenu.querySelectorAll("button.menu-item")].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["Typo", "Dodaj do słownika", "Ignoruj w tej sesji"]);

    // Directly re-open on a second misspelled word with a new open ID -> {#key} mounts a fresh DOM node.
    session.spellMenu = {
      id: 2,
      from: 10,
      to: 16,
      word: "drugii",
      at: { x: 220, y: 160 },
      suggestions: [],
      loading: false,
    };
    await settle();

    const secondMenu = document.querySelector<HTMLElement>(".menu.spell-menu")!;
    expect(secondMenu).not.toBeNull();
    expect(secondMenu).not.toBe(firstMenu);
    const items = [
      ...secondMenu.querySelectorAll<HTMLButtonElement>("button.menu-item"),
    ];
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      "Brak podpowiedzi",
      "Dodaj do słownika",
      "Ignoruj w tej sesji",
    ]);
    expect(items[0]!.disabled).toBe(true);

    // Scrolling .pg-scroll closes the spell menu without stealing focus.
    const scroll = document.querySelector<HTMLElement>(".pg-scroll")!;
    scroll.dispatchEvent(new Event("scroll"));
    await settle();
    expect(session.closeSpellMenu).toHaveBeenCalledWith(false);
    expect(document.querySelector(".menu.spell-menu")).toBeNull();

    // Even when spellMenu is null (e.g. during the 80 ms pre-display loading window),
    // scrolling .pg-scroll still invokes closeSpellMenu(false) to cancel pending opens.
    session.closeSpellMenu.mockClear();
    expect(session.spellMenu).toBeNull();
    scroll.dispatchEvent(new Event("scroll"));
    await settle();
    expect(session.closeSpellMenu).toHaveBeenCalledWith(false);
  });

  // covers: spec 0020 AC-4, AC-5, AC-6
  it("renders float-mode header, note-frame, edge hints, and pin buttons for top, view bar, and status bar", async () => {
    const { session } = fakeSession({
      uiStyle: "float",
      topAutohide: false,
      statusAutohide: true,
      vtbAutohide: true,
    });
    mounted = render(NoteStage, { session: session as unknown as Session });
    await settle();

    expect(document.querySelector("header.top")).not.toBeNull();
    expect(document.querySelector(".note-frame > .editor")).not.toBeNull();
    expect(document.querySelector(".edge-hint.eh-top")).not.toBeNull();
    expect(document.querySelector(".dock-hint")).not.toBeNull();

    const topPin = document.querySelector<HTMLButtonElement>(
      ".tab-act button.pin.float-only",
    )!;
    const vtbPin = document.querySelector<HTMLButtonElement>(
      ".vtb button.pin.float-only",
    )!;
    const statusPin = document.querySelector<HTMLButtonElement>(
      ".status button.st-pin.float-only",
    )!;
    expect(topPin).not.toBeNull();
    expect(vtbPin).not.toBeNull();
    expect(statusPin).not.toBeNull();

    expect(topPin.getAttribute("aria-pressed")).toBe("true");
    expect(vtbPin.getAttribute("aria-pressed")).toBe("false");
    expect(statusPin.getAttribute("aria-pressed")).toBe("false");

    topPin.click();
    vtbPin.click();
    statusPin.click();
    expect(session.togglePanelPin).toHaveBeenCalledWith("top");
    expect(session.togglePanelPin).toHaveBeenCalledWith("vtb");
    expect(session.togglePanelPin).toHaveBeenCalledWith("status");
  });
});
