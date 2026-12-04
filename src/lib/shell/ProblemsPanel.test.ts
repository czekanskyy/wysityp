// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { RenderDiagnostic } from "../../bindings";
import type { Session, TabDiagnostics } from "../state/session.svelte";
import type { TabModel } from "../tabs";
import {
  installBrowserGaps,
  reactive,
  render,
  type Mounted,
} from "../ui/testSupport.svelte";
import ProblemsPanel from "./ProblemsPanel.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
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

function diag(over: Partial<RenderDiagnostic> = {}): RenderDiagnostic {
  return {
    severity: "error",
    file: "a.typ",
    start: 0,
    end: 3,
    message: "unclosed delimiter",
    hints: [],
    ...over,
  };
}

function fake(over: Record<string, unknown> = {}) {
  const tabs: TabModel[] = [makeTab(1, "notes/a.typ", "= A\n#foo\n")];
  const session = reactive({
    tabs,
    activeId: 1,
    uiSize: "m",
    problemsOpen: true,
    problemsHeight: 200,
    diagnostics: [] as RenderDiagnostic[],
    tabDiagnostics: {} as Record<number, TabDiagnostics>,
    diagnosticCounts: { errors: 0, warnings: 0 },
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
    tabLabel: (tab: TabModel) => tab.title,
    shortcutFor: vi.fn((id: string) =>
      id === "toggle-problems" ? ["Ctrl", "J"] : [],
    ),
    toggleProblems: vi.fn(),
    setProblemsHeight: vi.fn((height: number) => {
      session.problemsHeight = height;
    }),
    jumpToTabDiagnostic: vi.fn(async () => {}),
    ...over,
  });
  mounted = render(ProblemsPanel, { session: session as unknown as Session });
  return session;
}

function panel(): HTMLElement {
  return document.querySelector<HTMLElement>("#problems-panel")!;
}

// covers: spec 0012 AC-21, AC-22, AC-23, AC-24
describe("ProblemsPanel", () => {
  it("sets inert when closed and renders header, count pill, scope, and keyless-safe close tooltip", () => {
    const session = fake({ problemsOpen: false });
    expect(panel().inert).toBe(true);

    session.problemsOpen = true;
    session.diagnosticCounts = { errors: 2, warnings: 1 };
    flushSync();
    expect(panel().inert).toBe(false);
    expect(panel().querySelector(".pb-h .t")?.textContent).toBe("Problemy");
    const pill = panel().querySelector(".pb-h .cnt")!;
    expect(pill.textContent).toBe("3");
    expect(pill.classList.contains("on")).toBe(true);
    expect(panel().querySelector(".pb-h .sc")?.textContent).toBe(
      "w otwartych notatkach (1)",
    );

    const closeBtn = panel().querySelector<HTMLButtonElement>(".pb-h button")!;
    expect(closeBtn.title).toBe("Zamknij panel problemów (Ctrl+J)");
    closeBtn.click();
    expect(session.toggleProblems).toHaveBeenCalledTimes(1);

    session.diagnosticCounts = { errors: 0, warnings: 2 };
    session.shortcutFor = vi.fn(() => []);
    flushSync();
    expect(pill.classList.contains("on")).toBe(false);
    expect(pill.classList.contains("warn")).toBe(true);
    expect(closeBtn.title).toBe("Zamknij panel problemów");
    expect(closeBtn.getAttribute("aria-keyshortcuts")).toBeNull();
  });

  // covers: spec 0012 AC-23
  it("matches .wysityp-buffer.typ templates and loose/draft paths via diagnosticApplies using UTF-8 byte offsets", () => {
    const templateTab: TabModel = {
      ...makeTab(10, "lecture", "= Zażółć\n#err\n"),
      kind: "template",
      title: "Wykład",
    };
    const draftTab: TabModel = {
      ...makeTab(11, "C:\\Data\\drafts\\szkic.typ", "= Łódź\n#bad\n"),
      kind: "draft",
      title: "szkic.typ",
    };
    const tplSource = "= Zażółć\n#err\n";
    const draftSource = "= Łódź\n#bad\n";
    const tplStart = new TextEncoder().encode("= Zażółć\n").length;
    const draftStart = new TextEncoder().encode("= Łódź\n").length;
    fake({
      tabs: [templateTab, draftTab],
      activeId: 10,
      diagnosticCounts: { errors: 2, warnings: 0 },
      tabDiagnostics: {
        10: {
          diagnostics: [
            diag({
              file: ".wysityp-buffer.typ",
              start: tplStart,
              end: tplStart + 4,
              message: "tpl error",
            }),
          ],
          sentSource: tplSource,
        },
        11: {
          diagnostics: [
            diag({
              file: "szkic.typ",
              start: draftStart,
              end: draftStart + 4,
              message: "draft error",
            }),
          ],
          sentSource: draftSource,
        },
      },
    });

    const rows = panel().querySelectorAll<HTMLButtonElement>(".pb-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector(".loc")?.textContent).toBe("Wr 2, kol 1");
    expect(rows[1]!.querySelector(".loc")?.textContent).toBe("Wr 2, kol 1");
  });

  it("shows empty states for open notes and for zero open notes", () => {
    const session = fake();
    expect(panel().querySelector(".pb-none")?.textContent).toContain(
      "Brak problemów w otwartych notatkach.",
    );

    session.tabs = [];
    flushSync();
    expect(panel().querySelector(".pb-none")?.textContent).toContain(
      "Brak otwartych notatek.",
    );
  });

  it("groups errors and warnings by tab, formats locations against sentSource, collapses groups, and jumps on click", () => {
    const tabs = [
      makeTab(1, "notes/a.typ", "= A\n#foo\n"),
      makeTab(2, "notes/b.typ", "= B\n$x$\n"),
    ];
    const d1 = diag({
      file: "notes/a.typ",
      start: 4,
      end: 8,
      message: "unknown variable: foo",
      hints: ["did you mean bar?"],
    });
    const d2 = diag({
      severity: "warning",
      file: "shared/defs.typ",
      start: 0,
      end: 2,
      message: "deprecated syntax",
    });
    const session = fake({
      tabs,
      diagnosticCounts: { errors: 1, warnings: 1 },
      tabDiagnostics: {
        1: { diagnostics: [d1, d2], sentSource: "= A\n#foo\n" },
        2: { diagnostics: [], sentSource: "= B\n$x$\n" },
      },
    });

    const groups = panel().querySelectorAll(".pb-grp");
    expect(groups).toHaveLength(1);

    const fileBtn = panel().querySelector<HTMLButtonElement>(".pb-file")!;
    expect(fileBtn.getAttribute("aria-expanded")).toBe("true");
    expect(fileBtn.querySelector(".nm")?.textContent).toBe("a.typ");
    expect(fileBtn.querySelector(".p")?.textContent).toBe("notes/a.typ");
    expect(fileBtn.querySelector(".pb-n")?.textContent).toBe("2");

    const rows = panel().querySelectorAll<HTMLButtonElement>(".pb-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.classList.contains("error")).toBe(true);
    expect(rows[0]!.querySelector(".loc")?.textContent).toBe("Wr 2, kol 1");
    expect(rows[0]!.title).toBe("unknown variable: foo\ndid you mean bar?");
    expect(rows[1]!.classList.contains("warning")).toBe(true);
    expect(rows[1]!.querySelector(".loc")?.textContent).toBe("shared/defs.typ");

    rows[0]!.click();
    expect(session.jumpToTabDiagnostic).toHaveBeenCalledWith(1, d1);

    // Collapsing hides the rows and sets aria-expanded="false".
    fileBtn.click();
    flushSync();
    expect(fileBtn.getAttribute("aria-expanded")).toBe("false");
    expect(panel().querySelectorAll(".pb-row")).toHaveLength(0);
  });

  it("supports keyboard resizing and double-click reset on .pb-resize", () => {
    const session = fake({ problemsHeight: 200 });
    const handle = panel().querySelector<HTMLElement>(".pb-resize")!;
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-orientation")).toBe("horizontal");

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      216,
      expect.any(Number),
      1,
    );

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      90,
      expect.any(Number),
      1,
    );

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      90,
      expect.any(Number),
      1,
    );

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      expect.any(Number),
      expect.any(Number),
      1,
    );

    handle.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      200,
      expect.any(Number),
      1,
    );

    handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(
      200,
      expect.any(Number),
      1,
    );
  });

  // covers: spec 0012 AC-22
  it("drags .pb-resize dividing pointer deltas by currentCSSZoom and reports dragging state", () => {
    const stage = document.createElement("div");
    Object.defineProperty(stage, "clientHeight", {
      value: 900,
      configurable: true,
    });
    const onDraggingChange = vi.fn();
    const session = reactive({
      tabs: [makeTab(1, "notes/a.typ", "= A\n")],
      activeId: 1,
      uiSize: "l",
      problemsOpen: true,
      problemsHeight: 200,
      diagnostics: [] as RenderDiagnostic[],
      tabDiagnostics: {} as Record<number, TabDiagnostics>,
      diagnosticCounts: { errors: 0, warnings: 0 },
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
      tabLabel: (tab: TabModel) => tab.title,
      shortcutFor: vi.fn(() => ["Ctrl", "J"]),
      toggleProblems: vi.fn(),
      setProblemsHeight: vi.fn((height: number) => {
        session.problemsHeight = height;
      }),
      jumpToTabDiagnostic: vi.fn(async () => {}),
    });
    mounted = render(ProblemsPanel, {
      session: session as unknown as Session,
      stageEl: stage,
      onDraggingChange,
    });

    const el = panel();
    Object.defineProperty(el, "currentCSSZoom", {
      value: 1.25,
      configurable: true,
    });
    const handle = el.querySelector<HTMLElement>(".pb-resize")!;

    handle.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        clientY: 500,
        pointerId: 1,
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(onDraggingChange).toHaveBeenCalledWith(true);
    expect(handle.classList.contains("drag")).toBe(true);

    // Drag up by 125 screen px at zoom 1.25 -> +100 CSS px -> 300.
    handle.dispatchEvent(
      new PointerEvent("pointermove", {
        clientY: 375,
        pointerId: 1,
        bubbles: true,
      }),
    );
    expect(session.setProblemsHeight).toHaveBeenLastCalledWith(300, 900, 1.25);

    handle.dispatchEvent(
      new PointerEvent("pointerup", { pointerId: 1, bubbles: true }),
    );
    flushSync();
    expect(onDraggingChange).toHaveBeenLastCalledWith(false);
    expect(handle.classList.contains("drag")).toBe(false);
  });
});
