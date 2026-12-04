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
import ErrorBox from "./ErrorBox.svelte";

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
    start: 4,
    end: 8,
    message: "unknown variable: foo",
    hints: [],
    ...over,
  };
}

function fake(over: Record<string, unknown> = {}) {
  const active = makeTab(1, "a.typ", "= A\n#foo\n");
  const session = reactive({
    active: active as TabModel | null,
    problemsOpen: false,
    diagnostics: [] as RenderDiagnostic[],
    tabDiagnostics: {} as Record<number, TabDiagnostics>,
    errorBoxCopy: {
      location: (line: number, column: number) =>
        `Wiersz ${line}, kolumna ${column}`,
      reassurance:
        "Strona pokazuje resztę notatki. Źródło na dysku zostaje bez zmian.",
      go: "Przejdź",
    },
    jumpToTabDiagnostic: vi.fn(async () => {}),
    ...over,
  });
  mounted = render(ErrorBox, { session: session as unknown as Session });
  return session;
}

function box(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".diag-box");
}

// covers: spec 0012 AC-25
describe("ErrorBox", () => {
  it("stays hidden when there are no errors or only warnings", () => {
    const session = fake({
      tabDiagnostics: {
        1: {
          diagnostics: [
            diag({ severity: "warning", message: "minor warning" }),
          ],
          sentSource: "= A\n#foo\n",
        },
      },
    });
    expect(box()).toBeNull();

    session.tabDiagnostics = {};
    flushSync();
    expect(box()).toBeNull();
  });

  it("shows the first error location, extra error count, message, reassurance, and a single Go to button", () => {
    const first = diag({
      file: "a.typ",
      start: 4,
      end: 8,
      message: "unknown variable: foo",
    });
    const second = diag({
      file: "a.typ",
      start: 0,
      end: 1,
      message: "second error",
    });
    const session = fake({
      tabDiagnostics: {
        1: {
          diagnostics: [
            diag({ severity: "warning", message: "warn" }),
            first,
            second,
          ],
          sentSource: "= A\n#foo\n",
        },
      },
    });

    const el = box();
    expect(el).not.toBeNull();
    expect(el?.getAttribute("role")).toBe("status");
    expect(el?.textContent).toContain("Wiersz 2, kolumna 1 (+1)");
    expect(el?.textContent).toContain("unknown variable: foo");
    expect(el?.textContent).toContain(
      "Strona pokazuje resztę notatki. Źródło na dysku zostaje bez zmian.",
    );

    const buttons = el!.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent?.trim()).toBe("Przejdź");
    expect(el?.textContent).not.toContain("Napraw");

    buttons[0]!.click();
    expect(session.jumpToTabDiagnostic).toHaveBeenCalledWith(1, first);
  });

  it("shows the included filename when the error is outside the main note", () => {
    const included = diag({
      file: "shared/macros.typ",
      start: 0,
      end: 2,
      message: "bad macro",
    });
    fake({
      tabDiagnostics: {
        1: {
          diagnostics: [included],
          sentSource: '#include "shared/macros.typ"\n',
        },
      },
    });

    expect(box()?.querySelector("b")?.textContent).toBe("shared/macros.typ");
  });

  it("hides when the Problems panel is open", () => {
    const session = fake({
      tabDiagnostics: {
        1: { diagnostics: [diag()], sentSource: "= A\n#foo\n" },
      },
    });
    expect(box()).not.toBeNull();

    session.problemsOpen = true;
    flushSync();
    expect(box()).toBeNull();
  });
});
