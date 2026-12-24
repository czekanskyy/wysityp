// @vitest-environment jsdom
// @ts-expect-error node:fs is available at test time and is not a project dependency.
import { readFileSync } from "node:fs";
import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineEnd,
  cursorLineStart,
  selectAll,
  undoDepth,
} from "@codemirror/commands";
import {
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
  pickedCompletion,
  snippet,
} from "@codemirror/autocomplete";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NoteRefs } from "../bindings";
import type { MathFormula } from "./math";
import { EDITOR_PREF_DEFAULTS } from "./editorPrefs";
import { DEFAULT_BINDINGS } from "./actions";
import {
  applyEditorDiagnostics,
  createEditor,
  createEditorState,
  editorSnapshot,
  spellSnapshot,
  structureResult,
  suggestTooltipSpace,
  type EditorHandle,
  type EditorSelectionRect,
  type EditorShared,
  type EditorSuggestBridge,
} from "./editor";
import { applyLocale, initLocale } from "./locale";
import { registerLayer } from "./layers";
import { m } from "../paraglide/messages.js";

describe("rendered editor state", () => {
  it("draws a Polish heading in rendered mode and hides it in source mode", () => {
    const source = "= Zażółć gęślą jaźń\n";
    const rendered = editorSnapshot(
      createEditorState(source, { rendered: true }),
    );
    const sourceMode = editorSnapshot(
      createEditorState(source, { rendered: false }),
    );
    expect(rendered.rendered).toBe(true);
    expect(rendered.inline).toBeGreaterThan(0);
    expect(sourceMode.rendered).toBe(false);
    expect(sourceMode.inline).toBe(0);
  });

  it("keeps the caret when diagnostics are applied and clears them on the next edit", () => {
    const source = "łódź = x\n";
    const state = createEditorState(source, { rendered: true });
    const head = state.selection.main.head;
    const marked = applyEditorDiagnostics(
      state,
      [
        {
          file: "",
          start: 0,
          end: new TextEncoder().encode("łódź").length,
          severity: "error",
          message: "złe równanie",
          hints: ["sprawdź znak"],
        },
        {
          file: "inne.typ",
          start: 0,
          end: 1,
          severity: "error",
          message: "cudze",
          hints: [],
        },
      ],
      source,
      "notatka.typ",
      true,
    );
    expect(editorSnapshot(marked).diagnostics).toBe(1);
    expect(editorSnapshot(marked).head).toBe(head);
    const stale = applyEditorDiagnostics(
      state,
      [
        {
          file: "",
          start: 0,
          end: 1,
          severity: "error",
          message: "stare",
          hints: [],
        },
      ],
      `${source}a`,
      "notatka.typ",
      true,
    );
    expect(editorSnapshot(stale).diagnostics).toBe(0);
    const edited = marked.update({
      changes: { from: 1, to: 1, insert: "a" },
    }).state;
    expect(editorSnapshot(edited).diagnostics).toBe(0);
  });

  it("continues a list with Enter and consumes Tab outside a list", () => {
    const list = createEditorState("- alfa\n", { rendered: true });
    const enter = structureResult(list, "Enter", false, false);
    expect(enter.consume).toBe(true);
    expect(enter.edit?.insert).toBe("\n- ");
    const prose = createEditorState("Zwykły tekst\n", { rendered: true });
    const tab = structureResult(prose, "Tab", false, false);
    expect(tab.consume).toBe(true);
    expect(tab.edit).toBeNull();
    expect(structureResult(prose, "Tab", false, true).consume).toBe(false);
  });

  it("inserts a blank line on Enter in rendered prose and a single newline in the source editor", () => {
    const page = createEditorState("Pierwsza linia", { rendered: true });
    const pageAtEnd = page.update({
      selection: { anchor: page.doc.length },
    }).state;
    const pageEnter = structureResult(pageAtEnd, "Enter", false, false);
    expect(pageEnter.consume).toBe(true);
    expect(pageEnter.edit).toEqual({
      from: page.doc.length,
      to: page.doc.length,
      insert: "\n\n",
      selection: page.doc.length + 2,
    });

    const source = createEditorState("Pierwsza linia", { rendered: false });
    const sourceAtEnd = source.update({
      selection: { anchor: source.doc.length },
    }).state;
    const sourceEnter = structureResult(sourceAtEnd, "Enter", false, false);
    expect(sourceEnter.consume).toBe(false);
    expect(sourceEnter.edit).toBeNull();
  });
});

function wraps(state: EditorState): boolean {
  return state
    .facet(EditorView.contentAttributes)
    .some((attrs) => "class" in attrs && attrs.class === "cm-lineWrapping");
}

/** Types one character through the state's own input handlers, as CodeMirror does. */
function typeChar(state: EditorState, text: string): EditorState {
  let current = state;
  const view = {
    composing: false,
    compositionStarted: false,
    get state() {
      return current;
    },
    dispatch(spec: TransactionSpec | Transaction) {
      current =
        "state" in spec
          ? spec.state
          : current.update(spec as TransactionSpec).state;
    },
  } as unknown as EditorView;
  const at = state.selection.main;
  const plainInsert = () =>
    state.update({
      changes: { from: at.from, to: at.to, insert: text },
      selection: { anchor: at.from + text.length },
    });
  const handled = state
    .facet(EditorView.inputHandler)
    .some((handler) => handler(view, at.from, at.to, text, plainInsert));
  return handled ? current : plainInsert().state;
}

describe("editor prefs", () => {
  // covers: AC-20, autopair decides which brackets CodeMirror closes
  it("closes ( [ and a quote when autopair is on, and nothing when off", () => {
    const on = createEditorState("x\n", {
      rendered: false,
      prefs: { ...EDITOR_PREF_DEFAULTS, autopair: true },
    });
    const off = createEditorState("x\n", {
      rendered: false,
      prefs: { ...EDITOR_PREF_DEFAULTS, autopair: false },
    });
    expect(on.languageDataAt("closeBrackets", 0)[0]).toEqual({
      brackets: ["(", "[", '"'],
    });
    expect(off.languageDataAt("closeBrackets", 0)[0]).toEqual({
      brackets: [],
    });
  });

  // covers: AC-20, typing an opener adds its closer only with autopair on
  it('types the closer for ( [ " and $ only with autopair on', () => {
    for (const [opener, closer] of [
      ["(", ")"],
      ["[", "]"],
      ['"', '"'],
      ["$", "$"],
    ] as const) {
      const on = createEditorState("", {
        rendered: false,
        prefs: { ...EDITOR_PREF_DEFAULTS, autopair: true },
      });
      const off = createEditorState("", {
        rendered: false,
        prefs: { ...EDITOR_PREF_DEFAULTS, autopair: false },
      });
      expect(typeChar(on, opener).doc.toString()).toBe(opener + closer);
      expect(typeChar(off, opener).doc.toString()).toBe(opener);
    }
  });

  // covers: AC-21, off means Enter only breaks the line
  it("leaves Enter in a list to CodeMirror when list continuation is off", () => {
    const off = createEditorState("- alfa\n", {
      rendered: true,
      prefs: { ...EDITOR_PREF_DEFAULTS, listContinue: false },
    });
    const enter = structureResult(off, "Enter", false, false);
    expect(enter.consume).toBe(false);
    expect(enter.edit).toBeNull();
  });

  // covers: AC-19, wrap is a CodeMirror extension that follows the pref
  it("wraps lines only when wrap is on", () => {
    const wrapped = createEditorState("x\n", { rendered: false });
    const plain = createEditorState("x\n", {
      rendered: false,
      prefs: { ...EDITOR_PREF_DEFAULTS, wrap: false },
    });
    expect(wraps(wrapped)).toBe(true);
    expect(wraps(plain)).toBe(false);
  });
});

describe("page view editor handle and selection toolbar bridge (spec 0012)", () => {
  let handle: EditorHandle | null = null;
  let host: HTMLDivElement | null = null;

  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
  }

  afterEach(() => {
    handle?.destroy();
    handle = null;
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  function mountEditor(
    doc: string,
    options: {
      rendered?: boolean;
      prefs?: typeof EDITOR_PREF_DEFAULTS;
      onSelection?: (sel: EditorSelectionRect | null) => void;
      onSpellMenu?: EditorShared["onSpellMenu"];
      onSpellScroll?: EditorShared["onSpellScroll"];
      services?: EditorShared["services"];
      suggest?: EditorSuggestBridge;
    } = {},
  ) {
    host = document.createElement("div");
    document.body.append(host);
    const shared: EditorShared = {
      notePath: "notes/a.typ",
      pageColor: "white",
      services: options.services,
      suggest: options.suggest,
      onSelection: options.onSelection,
      onSpellMenu: options.onSpellMenu,
      onSpellScroll: options.onSpellScroll,
    };
    handle = createEditor(host, doc, () => {}, {
      rendered: options.rendered ?? true,
      prefs: options.prefs,
      shared,
    });
    return { handle, host, shared };
  }

  function flushRaf(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  function stubRangeRect(box: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  }) {
    const original = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () =>
      ({
        x: box.left,
        y: box.top,
        ...box,
        toJSON: () => ({}),
      }) as DOMRect;
    return () => {
      Range.prototype.getBoundingClientRect = original;
    };
  }

  // covers: spec 0012 AC-15, AC-18
  it("emits selection rects on user selection in rendered mode and suppresses docChanged and programmatic selections", async () => {
    const onSelection = vi.fn<(sel: EditorSelectionRect | null) => void>();
    const { handle: ed, host: el } = mountEditor("Hello world\n", {
      rendered: true,
      onSelection,
    });

    // Stub empty DOM Range box so selectionRectOf exercises coordsAtPos union fallback.
    const restoreRange = stubRangeRect({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
    });
    try {
      vi.spyOn(EditorView.prototype, "coordsAtPos").mockImplementation(
        (pos) => ({
          top: 100,
          bottom: 120,
          left: 50 + pos * 8,
          right: 58 + pos * 8,
        }),
      );

      ed.focus();
      const view = EditorView.findFromDOM(
        el.querySelector<HTMLElement>(".cm-editor")!,
      )!;
      // Simulate a non-empty user selection in rendered mode.
      view.dispatch({ selection: { anchor: 0, head: 5 } });
      await flushRaf();
      expect(onSelection).toHaveBeenLastCalledWith({
        anchor: 0,
        head: 5,
        from: 0,
        to: 5,
        rect: { top: 100, bottom: 120, left: 50, right: 98 },
      });

      // Programmatic setSelection suppresses emission and clears the toolbar.
      onSelection.mockClear();
      ed.setSelection(2, 7);
      await flushRaf();
      expect(onSelection).toHaveBeenCalledWith(null);
      expect(onSelection.mock.calls.every(([arg]) => arg === null)).toBe(true);

      // Programmatic restorePlace suppresses emission.
      onSelection.mockClear();
      ed.restorePlace({ anchor: 1, head: 6, scrollTop: 0, scrollLeft: 0 });
      await flushRaf();
      expect(onSelection).toHaveBeenCalledWith(null);
      expect(onSelection.mock.calls.every(([arg]) => arg === null)).toBe(true);

      // Programmatic setState suppresses emission.
      onSelection.mockClear();
      const nextState = createEditorState("Other text\n", {
        rendered: true,
      }).update({ selection: { anchor: 0, head: 5 } }).state;
      ed.setState(nextState);
      await flushRaf();
      expect(onSelection).toHaveBeenCalledWith(null);
      expect(onSelection.mock.calls.every(([arg]) => arg === null)).toBe(true);

      // docChanged transaction (e.g. wrapSelection) suppresses emission.
      onSelection.mockClear();
      ed.wrapSelection("*", "*");
      await flushRaf();
      expect(onSelection).toHaveBeenCalledWith(null);
      expect(onSelection.mock.calls.every(([arg]) => arg === null)).toBe(true);
    } finally {
      restoreRange();
    }
  });

  // covers: spec 0012 AC-18
  it("clears selection toolbar on pointerdown and defers mouse-drag emission until pointerup", async () => {
    const onSelection = vi.fn<(sel: EditorSelectionRect | null) => void>();
    const { handle: ed, host: el } = mountEditor("Drag selection text\n", {
      rendered: true,
      onSelection,
    });

    const restoreRange = stubRangeRect({
      top: 140,
      bottom: 160,
      left: 40,
      right: 75,
      width: 35,
      height: 20,
    });
    try {
      ed.focus();
      const cmDom = el.querySelector<HTMLElement>(".cm-editor")!;
      const view = EditorView.findFromDOM(cmDom)!;

      // Begin mouse drag: clears any active notice and defers updates.
      cmDom.dispatchEvent(
        new PointerEvent("pointerdown", { button: 0, bubbles: true }),
      );
      expect(onSelection).toHaveBeenLastCalledWith(null);

      onSelection.mockClear();
      view.dispatch({ selection: { anchor: 0, head: 4 } });
      await flushRaf();
      // Still dragging: must not emit selection rect yet.
      expect(onSelection).not.toHaveBeenCalled();

      // Release mouse button: emits on next animation frame using DOM Range rect.
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      await flushRaf();
      expect(onSelection).toHaveBeenCalledTimes(1);
      expect(onSelection).toHaveBeenLastCalledWith({
        from: 0,
        to: 4,
        anchor: 0,
        head: 4,
        rect: { top: 140, bottom: 160, left: 40, right: 75 },
      });
    } finally {
      restoreRange();
    }
  });

  // covers: spec 0012 AC-5, AC-7
  it("moves caret to end and focuses on focusAtEnd and delegates requestMeasure to EditorView", () => {
    const { handle: ed, host: el } = mountEditor("Pierwsza\nDruga", {
      rendered: true,
    });
    const measureSpy = vi.spyOn(EditorView.prototype, "requestMeasure");

    ed.requestMeasure();
    expect(measureSpy).toHaveBeenCalledTimes(1);

    ed.setSelection(2);
    expect(ed.getPlace().head).toBe(2);
    ed.focusAtEnd();
    expect(ed.getPlace().anchor).toBe("Pierwsza\nDruga".length);
    expect(ed.getPlace().head).toBe("Pierwsza\nDruga".length);
    const content = el.querySelector<HTMLElement>(".cm-content")!;
    expect(document.activeElement).toBe(content);
  });

  // covers: spec 0013 AC-8, AC-9, AC-10
  it("inserts a symbol name in math and its glyph in prose as one undo step", () => {
    const doc = "Kąt $x$ i ";
    const { handle: ed, host: el } = mountEditor(doc, { rendered: false });
    const arrow = { name: "arrow.r", glyph: "→" };

    ed.setSelection(doc.indexOf("x") + 1);
    ed.insertSymbol(arrow);
    expect(ed.getText()).toBe("Kąt $x arrow.r$ i ");
    expect(ed.getPlace().head).toBe("Kąt $x arrow.r".length);
    const content = el.querySelector<HTMLElement>(".cm-content")!;
    expect(document.activeElement).toBe(content);

    ed.setSelection(ed.getText().length);
    ed.insertSymbol(arrow);
    expect(ed.getText()).toBe("Kąt $x arrow.r$ i →");

    ed.undo();
    expect(ed.getText()).toBe("Kąt $x arrow.r$ i ");
    ed.undo();
    expect(ed.getText()).toBe(doc);
  });

  // covers: spec 0013 AC-10
  it("keeps a symbol its own undo step when typing follows at once", () => {
    const doc = "Kąt ";
    const { handle: ed, host: el } = mountEditor(doc, { rendered: false });
    const view = EditorView.findFromDOM(
      el.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    ed.setSelection(doc.length);
    view.dispatch({
      changes: { from: doc.length, insert: "a" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input.type",
    });
    ed.insertSymbol({ name: "arrow.r", glyph: "→" });
    const end = ed.getText().length;
    view.dispatch({
      changes: { from: end, insert: "b" },
      selection: { anchor: end + 1 },
      userEvent: "input.type",
    });
    expect(ed.getText()).toBe("Kąt a→b");

    ed.undo();
    expect(ed.getText()).toBe("Kąt a→");
    ed.undo();
    expect(ed.getText()).toBe("Kąt a");
  });

  // covers: spec 0013 AC-8, AC-10
  it("replaces a selection in block math of a CRLF note with one undo step", () => {
    const doc = "Wzór:\r\n$\r\n  x + y\r\n$\r\n";
    const { handle: ed } = mountEditor(doc, { rendered: true });
    const text = ed.getText();
    const from = text.indexOf("y");
    ed.setSelection(from, from + 1);
    ed.insertSymbol({ name: "lt.eq", glyph: "≤" });
    expect(ed.getText()).toBe(text.replace("x + y", "x + lt.eq"));
    expect(ed.getPlace().head).toBe(from + "lt.eq".length);
    expect(ed.getText().split("\n")).toHaveLength(text.split("\n").length);
    ed.undo();
    expect(ed.getText()).toBe(text);
  });

  // covers: spec 0012 AC-7
  it("scales rendered typography and math widgets linearly via --pz with no CSS zoom on .cm-math-formula", async () => {
    const editorCss = readFileSync("src/styles/editor.css", "utf8");
    // Verify CSS contract: no CSS `zoom` anywhere in editor.css, linear var(--pz, 1) scaling present.
    expect(editorCss).not.toMatch(/\bzoom\s*:/);
    expect(editorCss).toContain("var(--pz, 1)");
    expect(editorCss).toMatch(
      /\.pg-sheet \.editor-host \.cm-editor,\r?\n\.pg-sheet \.editor-host \.cm-scroller/,
    );

    const createObjectURL = vi.fn(() => "blob:math-svg");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });

    try {
      const { handle: ed, host: el } = mountEditor("Przed $x^2$ po\n", {
        rendered: true,
        services: {
          renderMath: vi.fn(
            async (_path: string, _preamble: string, formulas: MathFormula[]) =>
              formulas.map((f) => ({
                id: f.id,
                svg: "<svg></svg>",
                width_px: 24,
                height_px: 14,
                baseline_px: 11,
                error: "",
              })),
          ),
          saveImage: vi.fn(async () => ({ error: "unused" })),
          loadImage: vi.fn(async () => ({ error: "unused" })),
          openLink: vi.fn(async () => {}),
        },
      });

      // Wait for MathBatcher debounce + promise resolution.
      await new Promise((resolve) => setTimeout(resolve, 180));

      const formulaImg = el.querySelector<HTMLImageElement>(
        ".cm-math-formula img",
      );
      expect(formulaImg).not.toBeNull();
      expect(formulaImg?.style.width).toBe(
        "calc(24px * var(--editor-render-scale, 1) * var(--pz, 1))",
      );
      expect(formulaImg?.style.height).toBe(
        "calc(14px * var(--editor-render-scale, 1) * var(--pz, 1))",
      );
      expect(formulaImg?.style.verticalAlign).toBe(
        "calc(-3px * var(--editor-render-scale, 1) * var(--pz, 1))",
      );

      // Put caret inside the math span to inspect MathPreviewWidget linear scaling.
      ed.setSelection(8);
      const previewImg = el.querySelector<HTMLImageElement>(
        ".cm-math-preview img",
      );
      expect(previewImg).not.toBeNull();
      expect(previewImg?.style.width).toBe(
        "calc(24px * var(--editor-render-scale, 1) * var(--pz, 1))",
      );
      expect(previewImg?.style.height).toBe(
        "calc(14px * var(--editor-render-scale, 1) * var(--pz, 1))",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // covers: spec 0002 AC-3, AC-5, desktop verify finding D1
  it("opens a typeset formula where the student clicks it, inline and block", async () => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:math-svg"),
      revokeObjectURL: vi.fn(),
    });
    const text = "Przed $x^2$ po\n\n$ a / b $\n";
    try {
      const { handle: ed, host: el } = mountEditor(text, {
        rendered: true,
        services: {
          renderMath: vi.fn(
            async (_path: string, _preamble: string, formulas: MathFormula[]) =>
              formulas.map((f) => ({
                id: f.id,
                svg: "<svg></svg>",
                width_px: 24,
                height_px: 14,
                baseline_px: 11,
                error: "",
              })),
          ),
          saveImage: vi.fn(async () => ({ error: "unused" })),
          loadImage: vi.fn(async () => ({ error: "unused" })),
          openLink: vi.fn(async () => {}),
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 180));
      const press = (target: Element) =>
        target.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );

      const inline = el.querySelector(
        ".cm-math-formula:not(.cm-math-formula-block) img",
      );
      expect(inline).not.toBeNull();
      press(inline!);
      expect(ed.getPlace().head).toBe(text.indexOf("$") + 1);
      expect(el.textContent).toContain("$x^2$");

      const block = el.querySelector(".cm-math-formula-block img");
      expect(block).not.toBeNull();
      press(block!);
      expect(ed.getPlace().head).toBe(text.indexOf("$ a") + 1);
      expect(el.textContent).toContain("$ a / b $");
      expect(ed.getText()).toBe(text);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // covers: spec 0014 AC-1, AC-2, AC-3, AC-5, AC-17, AC-18
  it("accepts completions immediately on Tab/Enter, navigates snippet stops, and suppresses SelectionToolbar", async () => {
    const recorded: string[] = [];
    const selections: (EditorSelectionRect | null)[] = [];
    const bridge: EditorSuggestBridge = {
      getCompletions: () => [
        {
          name: "emph",
          scope: "global",
          kind: "func",
          signature: "(body)",
          docs: "Emphasizes content.",
        },
        {
          name: "calc",
          scope: "global",
          kind: "module",
          signature: "",
          docs: "",
        },
        {
          name: "calc.pi",
          scope: "global",
          kind: "constant",
          signature: "",
          docs: "",
        },
        {
          name: "frac",
          scope: "math",
          kind: "func",
          signature: "(num, denom)",
          docs: "Fraction.",
        },
      ],
      getSymbols: () => [
        {
          name: "alpha",
          glyph: "α",
          category: "greek",
          pl: ["alfa"],
          en: ["alpha"],
          latex: "alpha",
        },
      ],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
      onSymbolAccepted: (name) => recorded.push(name),
    };

    async function waitForActive(editor: EditorHandle): Promise<void> {
      const deadline = Date.now() + 500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    }

    const { handle: ed, host } = mountEditor("#em", {
      rendered: true,
      suggest: bridge,
      onSelection: (sel) => selections.push(sel),
    });
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);

    expect(completionStatus(ed.getState())).toBe("active");
    const listbox = host.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    expect(listbox?.getAttribute("aria-label")).toBeTruthy();

    // Press Tab immediately (interactionDelay: 0) -> inserts emph() with caret inside.
    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(ed.getText()).toBe("#emph()");
    expect(ed.getPlace().head).toBe(6);
    expect(completionStatus(ed.getState())).toBeNull();

    // Accept a curated math snippet (`frac`), step through placeholders with Tab/Shift+Tab,
    // verify SelectionToolbar stays suppressed while stepping, and exit on Esc.
    ed.setText("$fr$");
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    selections.length = 0;

    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(ed.getText()).toBe("$frac(a, b)$");
    expect(hasNextSnippetField(ed.getState())).toBe(true);
    // Placeholder "a" is selected, yet SelectionToolbar receives null (suppressed).
    expect(ed.getPlace().anchor).not.toBe(ed.getPlace().head);
    expect(selections.every((sel) => sel === null)).toBe(true);

    // Tab advances to placeholder "b"
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(hasPrevSnippetField(ed.getState())).toBe(true);

    // Shift+Tab moves back to placeholder "a"
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(hasNextSnippetField(ed.getState())).toBe(true);

    // Esc clears snippet mode
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(hasNextSnippetField(ed.getState())).toBe(false);
    expect(hasPrevSnippetField(ed.getState())).toBe(false);

    // Space dismisses active completion synchronously and does not break later triggerSuggest.
    ed.setText("#em");
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    ed.replaceRange(3, 3, " ", 4, 4);
    expect(completionStatus(ed.getState())).toBeNull();

    // Accepting a math symbol records it via onSymbolAccepted.
    ed.setText("$\\al$");
    ed.setSelection(4);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(ed.getText()).toBe("$alpha$");
    expect(recorded).toEqual(["alpha"]);
  });

  // covers: spec 0014 AC-10, AC-11
  it("applies local auto-label <slug> and @slug in one atomic undo step and refreshes refs on demand", async () => {
    const initial = "= Twierdzenie o całce\n\nZobacz @";
    const insertByte = new TextEncoder().encode("= Twierdzenie o całce").length;
    const refreshNoteRefs = vi.fn(async () => ({
      targets: [
        {
          kind: "heading",
          label: null,
          title: "Twierdzenie o całce",
          file: "notes/a.typ",
          line: 1,
          start_byte: 0,
          end_byte: insertByte,
          insert_byte: insertByte,
        },
      ],
      linked_files: [],
    }));
    const bridge: EditorSuggestBridge = {
      getCompletions: () => [],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
      getNoteRefs: () => null,
      getWorkspaceRefs: () => [],
      refreshNoteRefs,
    };

    async function waitForActive(editor: EditorHandle): Promise<void> {
      const deadline = Date.now() + 500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    }

    const { handle: ed, host } = mountEditor(initial, {
      rendered: true,
      suggest: bridge,
    });
    ed.setSelection(initial.length);
    ed.triggerSuggest();
    await waitForActive(ed);

    expect(refreshNoteRefs).toHaveBeenCalledWith(initial);
    expect(completionStatus(ed.getState())).toBe("active");

    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(ed.getText()).toBe(
      "= Twierdzenie o całce <twierdzenie-o-calce>\n\nZobacz @twierdzenie-o-calce",
    );

    // ONE undo reverts BOTH `<twierdzenie-o-calce>` and `@twierdzenie-o-calce`.
    ed.undo();
    expect(ed.getText()).toBe(initial);
  });

  // covers: spec 0014 AC-12
  it("stops automatic popups when autocomplete is false while keeping manual triggerSuggest active", async () => {
    const bridge: EditorSuggestBridge = {
      getCompletions: () => [
        {
          name: "emph",
          scope: "global",
          kind: "func",
          signature: "(body)",
          docs: "Emphasizes content.",
        },
      ],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
    };

    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    const { handle: ed } = mountEditor("#", {
      rendered: false,
      prefs: { ...EDITOR_PREF_DEFAULTS, autocomplete: false },
      suggest: bridge,
    });
    // Simulate typing with autocomplete off: must NOT auto-open.
    ed.replaceRange(1, 1, "e", 2, 2);
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(completionStatus(ed.getState())).toBeNull();

    // Refreshing locale must keep autocomplete off.
    ed.refreshSuggestLocale();
    ed.replaceRange(2, 2, "m", 3, 3);
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(completionStatus(ed.getState())).toBeNull();

    // Manual trigger still opens suggestions on demand.
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");

    // Turning autocomplete off while a popup is open closes it cleanly.
    ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, autocomplete: false });
    expect(completionStatus(ed.getState())).toBeNull();
  });

  // covers: spec 0014 AC-16, AC-17, AC-18
  it("clamps suggestTooltipSpace to .editor with 8px inset and falls back to viewport", () => {
    const editorBox = document.createElement("div");
    editorBox.className = "editor";
    document.body.append(editorBox);
    const inner = document.createElement("div");
    editorBox.append(inner);
    editorBox.getBoundingClientRect = () =>
      ({
        top: 64,
        left: 220,
        right: 740,
        bottom: 580,
        width: 520,
        height: 516,
        x: 220,
        y: 64,
        toJSON: () => ({}),
      }) as DOMRect;
    const ed = createEditor(inner, "hello", () => {}, { rendered: false });
    const view = EditorView.findFromDOM(
      inner.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    try {
      expect(suggestTooltipSpace(view)).toEqual({
        top: 72,
        left: 228,
        right: 732,
        bottom: 572,
      });

      // When .editor is collapsed or absent, falls back to viewport inset by 8px.
      editorBox.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
      expect(suggestTooltipSpace(view)).toEqual({
        top: 8,
        left: 8,
        right: Math.max(9, window.innerWidth - 8),
        bottom: Math.max(9, window.innerHeight - 8),
      });
    } finally {
      ed.destroy();
      editorBox.remove();
    }
  });

  // covers: spec 0014 AC-17, AC-18
  it("clears visible SelectionToolbar when completion opens, renders ARIA listbox with text nodes only, and switches locale live", async () => {
    initLocale("pl");
    const selections: (EditorSelectionRect | null)[] = [];
    const xssPayload = "<img src=x onerror=alert(1)>";
    const bridge: EditorSuggestBridge = {
      getCompletions: () => [
        {
          name: "emph",
          scope: "global",
          kind: "func",
          signature: xssPayload,
          docs: `Doc ${xssPayload}`,
        },
      ],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
    };

    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    const { handle: ed, host } = mountEditor("abc #em", {
      rendered: true,
      suggest: bridge,
      onSelection: (sel) => selections.push(sel),
    });

    // Establish a visible SelectionToolbar on a non-empty user selection.
    stubRangeRect({
      top: 100,
      bottom: 120,
      left: 20,
      right: 60,
      width: 40,
      height: 20,
    });
    const content = host.querySelector<HTMLElement>(".cm-content")!;
    content.focus();
    const view = EditorView.findFromDOM(
      host.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    const textNode = content.firstChild?.firstChild ?? content;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 0);
    vi.spyOn(window, "getSelection").mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      getRangeAt: () => range,
    } as unknown as Selection);
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    await flushRaf();
    expect(selections.some((sel) => sel !== null)).toBe(true);

    // Move to #em and open completion: SelectionToolbar clears to null.
    selections.length = 0;
    ed.setSelection(7);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    expect(selections[selections.length - 1]).toBeNull();

    // WAI-ARIA listbox attributes and localized Polish aria-label.
    const listbox = host.querySelector<HTMLElement>(
      '.cm-tooltip-autocomplete ul[role="listbox"]',
    );
    expect(listbox).not.toBeNull();
    expect(listbox?.getAttribute("aria-label")).toBe("Podpowiedzi");
    const selectedOption = listbox?.querySelector<HTMLElement>(
      'li[role="option"][aria-selected="true"]',
    );
    expect(selectedOption).not.toBeNull();

    // Info card renders HTML-like payloads strictly as text nodes, never innerHTML.
    const tooltipRoot = host.querySelector<HTMLElement>(".cm-tooltip");
    expect(tooltipRoot?.querySelector("img")).toBeNull();
    expect(tooltipRoot?.querySelector("script")).toBeNull();
    const infoCard = host.querySelector<HTMLElement>(".cm-completionInfo");
    if (infoCard) {
      expect(infoCard.querySelector("img")).toBeNull();
      expect(infoCard.textContent).toContain(xssPayload);
    }

    // Live locale switch updates the listbox aria-label to English.
    applyLocale("en");
    ed.refreshSuggestLocale();
    ed.triggerSuggest();
    await waitForActive(ed);
    const enListbox = host.querySelector<HTMLElement>(
      '.cm-tooltip-autocomplete ul[role="listbox"]',
    );
    expect(enListbox?.getAttribute("aria-label")).toBe("Suggestions");
    applyLocale("pl");

    // Tab switch (setState) closes any open completion popup cleanly.
    ed.setState(createEditorState("other tab"));
    expect(completionStatus(ed.getState())).toBeNull();
  });

  // covers: spec 0014 AC-1, AC-4, AC-5
  it("retriggers dotted completion on module accept, accepts on mouse click, keeps literal snippet braces, preserves list continuation, and handles Esc/punctuation/multi-selection", async () => {
    const bridge: EditorSuggestBridge = {
      getCompletions: () => [
        {
          name: "emph",
          scope: "global",
          kind: "func",
          signature: "(body)",
          docs: "Emphasizes content.",
        },
        {
          name: "calc",
          scope: "global",
          kind: "module",
          signature: "",
          docs: "",
        },
        {
          name: "calc.pi",
          scope: "global",
          kind: "constant",
          signature: "",
          docs: "",
        },
      ],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
    };

    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    const { handle: ed, host } = mountEditor("#cal", {
      rendered: false,
      suggest: bridge,
    });
    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    const view = EditorView.findFromDOM(
      host.querySelector<HTMLElement>(".cm-editor")!,
    )!;

    // 1. Accepting module `calc` inserts `calc.` and re-opens dotted `#calc.*` completion.
    ed.setSelection(4);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");

    const seenTransactions: Transaction[] = [];
    const origDispatch = view.dispatch.bind(view);
    view.dispatch = ((...specs: readonly TransactionSpec[]) => {
      const tr = view.state.update(...specs);
      seenTransactions.push(tr);
      origDispatch(tr);
    }) as typeof view.dispatch;

    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(ed.getText()).toBe("#calc.");
    expect(ed.getPlace().head).toBe(6);
    expect(
      seenTransactions.some(
        (tr) =>
          tr.annotation(pickedCompletion) !== undefined &&
          tr.isUserEvent("input.complete"),
      ),
    ).toBe(true);
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    expect(host.querySelector(".cm-completionLabel")?.textContent).toBe(
      "calc.pi",
    );

    // 2. Mouse click on a completion row accepts it without stealing editor focus.
    cmContent.focus();
    const row = host.querySelector<HTMLElement>('li[role="option"]')!;
    row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(ed.getText()).toBe("#calc.pi");
    expect(completionStatus(ed.getState())).toBeNull();
    expect(document.activeElement).toBe(cmContent);

    // 3. Esc, punctuation, and zero-match dismiss synchronously without breaking immediate triggerSuggest.
    ed.setText("#em");
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(ed.getText()).toBe("#em");
    expect(completionStatus(ed.getState())).toBeNull();

    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    ed.replaceRange(3, 3, ",", 4, 4);
    expect(completionStatus(ed.getState())).toBeNull();

    ed.setText("#em");
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);
    ed.replaceRange(3, 3, "zzz", 6, 6);
    expect(completionStatus(ed.getState())).toBeNull();

    // Immediate manual re-open after synchronous dismissal works with no 50 ms lockout.
    ed.setText("#em");
    ed.setSelection(3);
    ed.triggerSuggest();
    await waitForActive(ed);
    expect(completionStatus(ed.getState())).toBe("active");
    ed.closeSuggest();

    // 4. Multiple selections suppress both manual triggerSuggest and active completion update.
    ed.setText("#em #em");
    view.dispatch({
      selection: EditorSelection.create([
        EditorSelection.cursor(3),
        EditorSelection.cursor(7),
      ]),
    });
    ed.triggerSuggest();
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(completionStatus(ed.getState())).toBeNull();

    // 5. Snippet with escaped literal braces preserves `{` / `}` while stepping placeholders,
    // and moving caret outside exits snippet mode.
    ed.setText("prefix ");
    ed.setSelection(7);
    snippet("#\\{ let ${1:x} = ${2:1} \\}${0}")(view, { label: "block" }, 7, 7);
    expect(ed.getText()).toBe("prefix #{ let x = 1 }");
    expect(hasNextSnippetField(ed.getState())).toBe(true);
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(hasPrevSnippetField(ed.getState())).toBe(true);
    // Moving caret outside the snippet clears snippet mode.
    ed.setSelection(0);
    expect(hasNextSnippetField(ed.getState())).toBe(false);
    expect(hasPrevSnippetField(ed.getState())).toBe(false);

    // 6. Normal list continuation and Tab/Shift+Tab still work when no completion or snippet is active.
    ed.setText("- item");
    ed.setSelection(6);
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(ed.getText()).toBe("- item\n- ");
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    expect(ed.getText()).toBe("- item\n  - ");
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(ed.getText()).toBe("- item\n- ");
  });

  // covers: spec 0014 AC-10
  it("auto-labels an unlabelled #figure above or below the caret with emoji in one undo step", async () => {
    const enc = new TextEncoder();
    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    // Case A: figure BELOW caret with emoji + Polish caption
    const below =
      "🚀 Zobacz @\n\n#figure(\n  rect(),\n  caption: [Wykres całki],\n)\n";
    const figStart = enc.encode("🚀 Zobacz @\n\n").length;
    const figEnd = enc.encode(
      "🚀 Zobacz @\n\n#figure(\n  rect(),\n  caption: [Wykres całki],\n)",
    ).length;
    const bridgeBelow: EditorSuggestBridge = {
      getCompletions: () => [],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
      getNoteRefs: () => ({
        source: below,
        refs: {
          targets: [
            {
              kind: "figure",
              label: null,
              title: "Wykres całki",
              file: "notes/a.typ",
              line: 3,
              start_byte: figStart,
              end_byte: figEnd,
              insert_byte: figEnd,
            },
          ],
          linked_files: [],
        },
      }),
      getWorkspaceRefs: () => [],
    };

    const { handle: ed, host } = mountEditor(below, {
      rendered: false,
      suggest: bridgeBelow,
    });
    const atCaret = below.indexOf("@") + 1;
    ed.setSelection(atCaret);
    ed.triggerSuggest();
    await waitForActive(ed);

    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(ed.getText()).toBe(
      "🚀 Zobacz @fig-wykres-calki\n\n#figure(\n  rect(),\n  caption: [Wykres całki],\n) <fig-wykres-calki>\n",
    );
    // Single Ctrl+Z reverts BOTH `@fig-wykres-calki` and `<fig-wykres-calki>`.
    ed.undo();
    expect(ed.getText()).toBe(below);
  });

  // covers: spec 0014 AC-9, AC-10, AC-11
  it("remaps stale noteRefs offsets while typing @prefix before debounce flush and keeps heading self-exclusion", async () => {
    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    // Case 1: typing `@hea` above an unlabelled heading while getNoteRefs still holds pre-edit bytes
    const initial = "Zobacz @\n\n= Heading\n";
    const headingStart = initial.indexOf("= Heading");
    const headingEnd = initial.indexOf("\n", headingStart);
    const cachedSnapshot: NoteRefs = {
      targets: [
        {
          kind: "heading",
          label: null,
          title: "Heading",
          file: "a.typ",
          line: 3,
          start_byte: headingStart,
          end_byte: headingEnd,
          insert_byte: headingEnd,
        },
      ],
      linked_files: [],
    };
    const { handle: ed, host } = mountEditor(initial, {
      rendered: false,
      suggest: {
        getCompletions: () => [],
        getSymbols: () => [],
        getRecentSymbols: () => [],
        getLocale: () => "pl",
        getNoteRefs: () => ({ source: initial, refs: cachedSnapshot }),
        getWorkspaceRefs: () => [],
      },
    });
    const atCaret = initial.indexOf("@") + 1;
    ed.setSelection(atCaret);
    ed.triggerSuggest();
    await waitForActive(ed);

    const view = EditorView.findFromDOM(
      host.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    view.dispatch({
      changes: { from: atCaret, to: atCaret, insert: "hea" },
      selection: { anchor: atCaret + 3 },
      userEvent: "input.type",
    });
    await waitForActive(ed);

    const cmContent = host.querySelector<HTMLElement>(".cm-content")!;
    cmContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(ed.getText()).toBe("Zobacz @heading\n\n= Heading <heading>\n");
    ed.undo();
    expect(ed.getText()).toBe("Zobacz @hea\n\n= Heading\n");

    // Case 2: typing `@h` inside `= Heading @` still excludes `= Heading` itself
    const selfSrc = "= Heading @";
    const selfRefs: NoteRefs = {
      targets: [
        {
          kind: "heading",
          label: null,
          title: "Heading @",
          file: "a.typ",
          line: 1,
          start_byte: 0,
          end_byte: selfSrc.length,
          insert_byte: selfSrc.length,
        },
      ],
      linked_files: [],
    };
    const { handle: selfEd, host: selfHost } = mountEditor(selfSrc, {
      rendered: false,
      suggest: {
        getCompletions: () => [],
        getSymbols: () => [],
        getRecentSymbols: () => [],
        getLocale: () => "pl",
        getNoteRefs: () => ({ source: selfSrc, refs: selfRefs }),
        getWorkspaceRefs: () => [],
      },
    });
    selfEd.setSelection(selfSrc.length);
    selfEd.triggerSuggest();
    await new Promise((resolve) => setTimeout(resolve, 40));
    const selfView = EditorView.findFromDOM(
      selfHost.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    selfView.dispatch({
      changes: {
        from: selfSrc.length,
        to: selfSrc.length,
        insert: "h",
      },
      selection: { anchor: selfSrc.length + 1 },
      userEvent: "input.type",
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(completionStatus(selfEd.getState())).toBeNull();
  });

  // covers: spec 0014 AC-6
  it("retries ensureLoaded on partial startup failure when either completions or symbols are missing", async () => {
    const waitForActive = async (editor: EditorHandle): Promise<void> => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== "active") {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    // 1. Symbols loaded, completions empty -> `#em` retries ensureLoaded
    let completionsLoaded = false;
    const ensureCompletions = vi.fn(async () => {
      completionsLoaded = true;
    });
    const { handle: hashEd } = mountEditor("#em", {
      rendered: false,
      suggest: {
        getCompletions: () =>
          completionsLoaded
            ? [
                {
                  name: "emph",
                  scope: "global",
                  kind: "func",
                  signature: "(body)",
                  docs: "Emphasis.",
                },
              ]
            : [],
        getSymbols: () => [
          {
            name: "alpha",
            glyph: "α",
            category: "greek",
            pl: [],
            en: [],
            latex: "alpha",
          },
        ],
        getRecentSymbols: () => [],
        getLocale: () => "pl",
        ensureLoaded: ensureCompletions,
      },
    });
    hashEd.setSelection(3);
    hashEd.triggerSuggest();
    await waitForActive(hashEd);
    expect(ensureCompletions).toHaveBeenCalledTimes(1);
    expect(completionStatus(hashEd.getState())).toBe("active");

    // 2. Completions loaded, symbols empty -> `$al$` retries ensureLoaded
    let symbolsLoaded = false;
    const ensureSymbols = vi.fn(async () => {
      symbolsLoaded = true;
    });
    const { handle: mathEd } = mountEditor("$al$", {
      rendered: false,
      suggest: {
        getCompletions: () => [
          {
            name: "emph",
            scope: "global",
            kind: "func",
            signature: "(body)",
            docs: "Emphasis.",
          },
        ],
        getSymbols: () =>
          symbolsLoaded
            ? [
                {
                  name: "alpha",
                  glyph: "α",
                  category: "greek",
                  pl: [],
                  en: [],
                  latex: "alpha",
                },
              ]
            : [],
        getRecentSymbols: () => [],
        getLocale: () => "pl",
        ensureLoaded: ensureSymbols,
      },
    });
    mathEd.setSelection(3);
    mathEd.triggerSuggest();
    await waitForActive(mathEd);
    expect(ensureSymbols).toHaveBeenCalledTimes(1);
    expect(completionStatus(mathEd.getState())).toBe("active");
  });

  // covers: spec 0014 AC-16, AC-18
  it("clamps suggestTooltipSpace for null .editor and overflowing viewports, exposes aria-activedescendant, and escapes HTML in ref titles/paths", async () => {
    // 1. Null `.editor` ancestor falls back to viewport inset by 8px
    const { handle: bare, host: bareHost } = mountEditor("hello", {
      rendered: false,
    });
    const bareView = EditorView.findFromDOM(
      bareHost.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    expect(bareView.dom.closest(".editor")).toBeNull();
    expect(suggestTooltipSpace(bareView)).toEqual({
      top: 8,
      left: 8,
      right: Math.max(9, window.innerWidth - 8),
      bottom: Math.max(9, window.innerHeight - 8),
    });
    bare.destroy();

    // 2. Narrow/short viewport clamps overflowing `.editor` bounds to 8px viewport inset
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, "innerWidth", {
      value: 760,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 500,
      configurable: true,
    });
    const editorBox = document.createElement("div");
    editorBox.className = "editor";
    document.body.append(editorBox);
    const inner = document.createElement("div");
    editorBox.append(inner);
    editorBox.getBoundingClientRect = () =>
      ({
        top: -20,
        left: -10,
        right: 900,
        bottom: 700,
        width: 910,
        height: 720,
        x: -10,
        y: -20,
        toJSON: () => ({}),
      }) as DOMRect;
    const clampedEd = createEditor(inner, "hi", () => {}, { rendered: false });
    const clampedView = EditorView.findFromDOM(
      inner.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    try {
      expect(suggestTooltipSpace(clampedView)).toEqual({
        top: 8,
        left: 8,
        right: 752,
        bottom: 492,
      });
    } finally {
      clampedEd.destroy();
      editorBox.remove();
      Object.defineProperty(window, "innerWidth", {
        value: origW,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: origH,
        configurable: true,
      });
    }

    // 3. ARIA activedescendant + text-node-only rendering of HTML/script strings in ref heading titles and file paths
    const xss = "<script>alert(1)</script><img src=x onerror=alert(1)>";
    const refSource = "Zobacz @";
    const refBridge: EditorSuggestBridge = {
      getCompletions: () => [],
      getSymbols: () => [],
      getRecentSymbols: () => [],
      getLocale: () => "pl",
      getNoteRefs: () => ({
        source: refSource,
        refs: { targets: [], linked_files: [] },
      }),
      getWorkspaceRefs: () => [
        {
          path: `notes/${xss}.typ`,
          targets: [
            {
              kind: "heading",
              label: "sec-xss",
              title: `Tytuł ${xss}`,
              file: `notes/${xss}.typ`,
              line: 4,
              start_byte: null,
              end_byte: null,
              insert_byte: null,
            },
          ],
        },
      ],
    };
    const { handle: refEd, host: refHost } = mountEditor(refSource, {
      rendered: false,
      suggest: refBridge,
    });
    refEd.setSelection(refSource.length);
    refEd.triggerSuggest();
    const deadline = Date.now() + 1500;
    while (completionStatus(refEd.getState()) !== "active") {
      if (Date.now() > deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    const content = refHost.querySelector<HTMLElement>(".cm-content")!;
    const activeOpt = refHost.querySelector<HTMLElement>(
      'li[role="option"][aria-selected="true"]',
    )!;
    expect(activeOpt).not.toBeNull();
    expect(activeOpt.id).toBeTruthy();
    expect(content.getAttribute("aria-activedescendant")).toBe(activeOpt.id);

    const tooltip = refHost.querySelector<HTMLElement>(".cm-tooltip")!;
    expect(tooltip.querySelector("script")).toBeNull();
    expect(tooltip.querySelector("img")).toBeNull();
    expect(
      tooltip.querySelector(".cm-completionDetail")?.textContent,
    ).toContain(xss);
    expect(tooltip.querySelector(".cm-sg-src")?.textContent).toContain(xss);
  });

  describe("spellcheck decorations and active-word suppression (spec 0015 M2)", () => {
    // covers: AC-8, AC-9
    it("sets spellcheck=false on .cm-content and renders .cm-spell-err in rendered and source modes", () => {
      const source = "Poprawny typoo i drugii";
      const { handle: renderedEd, host: renderedHost } = mountEditor(source, {
        rendered: true,
      });
      expect(
        renderedHost.querySelector(".cm-content")?.getAttribute("spellcheck"),
      ).toBe("false");

      const typoFrom = source.indexOf("typoo");
      const drugiFrom = source.indexOf("drugii");
      renderedEd.setSpellIssues(
        [
          { from: typoFrom, to: typoFrom + 5, word: "typoo" },
          { from: drugiFrom, to: drugiFrom + 6, word: "drugii" },
        ],
        source,
      );
      expect(renderedHost.querySelectorAll(".cm-spell-err")).toHaveLength(2);
      expect(spellSnapshot(renderedEd.getState()).decorations).toBe(2);

      // Switching to source mode keeps the underlines visible.
      renderedEd.setRendered(false);
      expect(renderedHost.querySelectorAll(".cm-spell-err")).toHaveLength(2);

      // Stale sentSource is ignored without touching existing decorations.
      renderedEd.setSpellIssues([], `${source} changed`);
      expect(spellSnapshot(renderedEd.getState()).issues).toHaveLength(2);

      // removeSpellWord strips case-insensitive matches right away.
      renderedEd.removeSpellWord("TYPOO");
      expect(spellSnapshot(renderedEd.getState()).issues).toHaveLength(1);
      expect(renderedHost.querySelectorAll(".cm-spell-err")).toHaveLength(1);
    });

    // covers: AC-9
    it("maps untouched underlines across edits in another paragraph and drops touched ones", () => {
      const source = "Pierwszy typoo\n\nDrugi drugii";
      const { handle: ed, host } = mountEditor(source, { rendered: false });
      const firstFrom = source.indexOf("typoo");
      const secondFrom = source.indexOf("drugii");
      ed.setSpellIssues(
        [
          { from: firstFrom, to: firstFrom + 5, word: "typoo" },
          { from: secondFrom, to: secondFrom + 6, word: "drugii" },
        ],
        source,
      );

      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
      // Edit inside the first paragraph (touching "typoo").
      view.dispatch({
        changes: { from: firstFrom + 5, to: firstFrom + 5, insert: "x" },
        selection: { anchor: firstFrom + 6 },
        userEvent: "input.type",
      });

      const snap = spellSnapshot(ed.getState());
      expect(snap.issues).toEqual([
        { from: secondFrom + 1, to: secondFrom + 7, word: "drugii" },
      ]);
      expect(snap.decorations).toBe(1);
      expect(snap.activeSuppressPos).toBe(firstFrom + 6);
    });

    // covers: AC-9
    it("suppresses only the active word on input/delete (not input.spell) and restores on caret leave or blur", () => {
      const source = "typoo koniec";
      const { handle: ed, host } = mountEditor(source, { rendered: false });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;

      // User types 'o' at the end of "typo" -> activeSuppressPos = 5.
      view.dispatch({
        changes: { from: 4, to: 5, insert: "o" },
        selection: { anchor: 5 },
        userEvent: "input.type",
      });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(5);

      // Debounced result arrives while caret is still inside [0, 5]: underline stays hidden.
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(1);
      expect(spellSnapshot(ed.getState()).decorations).toBe(0);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Moving caret inside [0, 5] keeps suppression active.
      view.dispatch({ selection: { anchor: 2 } });
      expect(spellSnapshot(ed.getState()).decorations).toBe(0);

      // Moving caret outside [0, 5] reveals the underline immediately with zero IPC.
      view.dispatch({ selection: { anchor: 8 } });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
      expect(spellSnapshot(ed.getState()).decorations).toBe(1);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(1);

      // Editor blur clears active word suppression too.
      view.dispatch({
        changes: { from: 4, to: 5, insert: "o" },
        selection: { anchor: 5 },
        userEvent: "delete.backward",
      });
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(spellSnapshot(ed.getState()).decorations).toBe(0);
      view.contentDOM.dispatchEvent(new FocusEvent("blur"));
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
      expect(spellSnapshot(ed.getState()).decorations).toBe(1);

      // input.spell and non-user docChanged must NOT arm activeSuppressPos.
      view.dispatch({
        changes: { from: 0, to: 5, insert: "typoo" },
        selection: { anchor: 5 },
        userEvent: "input.spell",
      });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
    });

    // covers: AC-9, AC-12
    it("clears spellField in setPrefs when spellcheck turns off and in setText", () => {
      const source = "typoo";
      const { handle: ed, host } = mountEditor(source, { rendered: true });
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(1);

      ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, spellcheck: false });
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(0);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // While spellcheck is off, setSpellIssues is ignored.
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(0);

      ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, spellcheck: true });
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(1);

      ed.setText("nowy typoo");
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(0);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(0);
    });
  });

  describe("spell corrections menu, Alt+Enter, single-undo replace, and scroll close (spec 0015 M3)", () => {
    // covers: AC-10, AC-15
    it("opens spell menu on .cm-spell-err contextmenu (with posAtDOM fallback) and leaves normal text untouched", () => {
      const source = "Poprawny typoo koniec";
      const onSpellMenu = vi.fn();
      const onSelection = vi.fn();
      const { handle: ed, host } = mountEditor(source, {
        rendered: false,
        onSpellMenu,
        onSelection,
      });

      const from = source.indexOf("typoo");
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);

      const spellSpan = host.querySelector<HTMLElement>(".cm-spell-err")!;
      expect(spellSpan).not.toBeNull();
      const rightClickSpell = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 85,
      });
      spellSpan.dispatchEvent(rightClickSpell);
      expect(rightClickSpell.defaultPrevented).toBe(true);
      expect(onSelection).toHaveBeenLastCalledWith(null);
      expect(onSpellMenu).toHaveBeenCalledTimes(1);
      expect(onSpellMenu).toHaveBeenLastCalledWith({
        issue: { from, to: from + 5, word: "typoo" },
        at: { x: 120, y: 85 },
      });

      // Right clicking plain text outside .cm-spell-err leaves default menu alone.
      onSpellMenu.mockClear();
      const line = host.querySelector<HTMLElement>(".cm-line")!;
      const rightClickPlain = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
      });
      line.dispatchEvent(rightClickPlain);
      expect(rightClickPlain.defaultPrevented).toBe(false);
      expect(onSpellMenu).not.toHaveBeenCalled();

      // Right clicking while spellcheck is off leaves default menu alone.
      ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, spellcheck: false });
      const rightClickOff = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 85,
      });
      line.dispatchEvent(rightClickOff);
      expect(rightClickOff.defaultPrevented).toBe(false);
      expect(onSpellMenu).not.toHaveBeenCalled();
    });

    // covers: AC-11
    it("opens spell fix on Alt+Enter at caret with bounding-rect fallback and ignores valid words", () => {
      const source = "Poprawny typoo koniec";
      const onSpellMenu = vi.fn();
      const { handle: ed, host } = mountEditor(source, {
        rendered: false,
        onSpellMenu,
      });

      const from = source.indexOf("typoo");
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);

      // Caret on valid word -> does nothing.
      ed.setSelection(2);
      expect(ed.openSpellFixAtCaret()).toBe(false);
      expect(onSpellMenu).not.toHaveBeenCalled();

      // Caret touching misspelled word -> opens menu via Alt+Enter keymap.
      ed.setSelection(from + 2);
      const content = host.querySelector<HTMLElement>(".cm-content")!;
      const altEnter = new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      content.dispatchEvent(altEnter);
      expect(altEnter.defaultPrevented).toBe(true);
      expect(onSpellMenu).toHaveBeenCalledTimes(1);
      expect(onSpellMenu.mock.calls[0]?.[0]).toMatchObject({
        issue: { from, to: from + 5, word: "typoo" },
      });
      // Coordinates came from coordsAtPos or view.dom.getBoundingClientRect() fallback.
      expect(typeof onSpellMenu.mock.calls[0]?.[0]?.at.x).toBe("number");
      expect(typeof onSpellMenu.mock.calls[0]?.[0]?.at.y).toBe("number");
      // Document was not modified by Alt+Enter (no stray newline).
      expect(ed.getText()).toBe(source);
    });

    // covers: AC-11, AC-9
    it("replaces a misspelled word in one isolated undo step without arming active-word suppression", () => {
      const source = "Poprawny typoo koniec";
      const { handle: ed, host } = mountEditor(source, { rendered: false });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
      // Prior typing right before the correction must stay separate in undo history.
      view.dispatch({
        changes: { from: source.length, to: source.length, insert: "!" },
        selection: { anchor: source.length + 1 },
        userEvent: "input.type",
      });
      const from = source.indexOf("typoo");
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], `${source}!`);

      expect(ed.replaceSpellWord(from, from + 5, "typo")).toBe(true);
      expect(ed.getText()).toBe("Poprawny typo koniec!");
      expect(ed.getPlace().head).toBe(from + 4);
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(0);

      // Single undo reverts ONLY the spelling replacement, keeping the prior "!".
      ed.undo();
      expect(ed.getText()).toBe("Poprawny typoo koniec!");
    });

    // covers: AC-15
    it("emits onSpellScroll when .cm-scroller scrolls and detaches on destroy", () => {
      const onSpellScroll = vi.fn();
      const host = document.createElement("div");
      document.body.append(host);
      const ed = createEditor(host, "Tekst", () => {}, {
        rendered: false,
        shared: {
          notePath: "",
          pageColor: "white",
          onSpellScroll,
        },
      });
      const scroller = host.querySelector<HTMLElement>(".cm-scroller")!;
      scroller.dispatchEvent(new Event("scroll"));
      expect(onSpellScroll).toHaveBeenCalledTimes(1);

      ed.destroy();
      scroller.dispatchEvent(new Event("scroll"));
      expect(onSpellScroll).toHaveBeenCalledTimes(1);
      host.remove();
    });

    // covers: spec 0015 AC-10
    it("falls back to posAtDOM when posAtCoords returns null and handles text-node contextmenu targets", () => {
      const source = "Poprawny typoo koniec";
      const onSpellMenu = vi.fn();
      const { handle: ed, host } = mountEditor(source, {
        rendered: false,
        onSpellMenu,
      });
      const from = source.indexOf("typoo");
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);

      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
      vi.spyOn(view, "posAtCoords").mockReturnValue(null);

      const spellSpan = host.querySelector<HTMLElement>(".cm-spell-err")!;
      const textNode = spellSpan.firstChild!;
      expect(textNode.nodeType).toBe(Node.TEXT_NODE);
      const evt = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 77,
        clientY: 88,
      });
      textNode.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(true);
      expect(onSpellMenu).toHaveBeenCalledWith({
        issue: { from, to: from + 5, word: "typoo" },
        at: { x: 77, y: 88 },
      });

      // Right clicking empty .cm-content margin leaves default menu alone.
      onSpellMenu.mockClear();
      const content = host.querySelector<HTMLElement>(".cm-content")!;
      const marginEvt = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 400,
        clientY: 400,
      });
      content.dispatchEvent(marginEvt);
      expect(marginEvt.defaultPrevented).toBe(false);
      expect(onSpellMenu).not.toHaveBeenCalled();
    });

    // covers: spec 0015 AC-9, AC-11, AC-14
    it("opens spell fix even on a suppressed active word, obeys rebound keys, rejects invalid ranges, and isolates history both sides", () => {
      const source = "Poprawny typoo koniec";
      const onSpellMenu = vi.fn();
      const { handle: ed, host } = mountEditor(source, {
        rendered: false,
        onSpellMenu,
      });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
      const from = source.indexOf("typoo");

      // Active-word typing suppresses the decoration, yet Alt+Enter still opens the menu.
      view.dispatch({
        changes: { from: from + 4, to: from + 5, insert: "o" },
        selection: { anchor: from + 5 },
        userEvent: "input.type",
      });
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);
      expect(spellSnapshot(ed.getState()).decorations).toBe(0);
      expect(ed.openSpellFixAtCaret()).toBe(true);
      expect(onSpellMenu).toHaveBeenCalledTimes(1);

      // Rebinding spell-fix to Ctrl+Enter makes Alt+Enter a no-op and Ctrl+Enter open the menu.
      onSpellMenu.mockClear();
      ed.setKeys({ ...DEFAULT_BINDINGS, "spell-fix": "Ctrl+Enter" });
      const content = host.querySelector<HTMLElement>(".cm-content")!;
      content.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(onSpellMenu).not.toHaveBeenCalled();
      content.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(onSpellMenu).toHaveBeenCalledTimes(1);

      // spellcheck off makes openSpellFixAtCaret return false.
      ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, spellcheck: false });
      expect(ed.openSpellFixAtCaret()).toBe(false);
      ed.setPrefs({ ...EDITOR_PREF_DEFAULTS, spellcheck: true });
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);

      // Out-of-bounds or inverted replaceSpellWord returns false cleanly.
      expect(ed.replaceSpellWord(-1, 2, "x")).toBe(false);
      expect(ed.replaceSpellWord(5, 5, "x")).toBe(false);
      expect(ed.replaceSpellWord(5, 2, "x")).toBe(false);
      expect(ed.replaceSpellWord(0, source.length + 10, "x")).toBe(false);

      // Typing after replaceSpellWord stays in its own undo step (isolated both before and after).
      expect(ed.replaceSpellWord(from, from + 5, "typo")).toBe(true);
      view.dispatch({
        changes: {
          from: ed.getText().length,
          to: ed.getText().length,
          insert: "?",
        },
        selection: { anchor: ed.getText().length + 1 },
        userEvent: "input.type",
      });
      expect(ed.getText()).toBe("Poprawny typo koniec?");
      // 1st undo reverts only the trailing "?".
      ed.undo();
      expect(ed.getText()).toBe("Poprawny typo koniec");
      // 2nd undo reverts only the spelling replacement.
      ed.undo();
      expect(ed.getText()).toBe(source);
    });

    // covers: spec 0015 AC-9
    it("does not arm active-word suppression for non-collapsed selection edits and clears it on undo", () => {
      const source = "typoo koniec";
      const { handle: ed, host } = mountEditor(source, { rendered: false });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;

      // Non-collapsed selection after user edit must not arm suppression.
      view.dispatch({
        changes: { from: 4, to: 5, insert: "o" },
        selection: { anchor: 0, head: 5 },
        userEvent: "input.type",
      });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();

      // Arm suppression via normal collapsed input, then undo -> non-input/delete docChanged clears it.
      view.dispatch({
        changes: { from: 5, to: 5, insert: "x" },
        selection: { anchor: 6 },
        userEvent: "input.type",
      });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(6);
      ed.undo();
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
    });

    // covers: spec 0015 AC-9 (review Minor 2)
    it("keeps activeSuppressPos across caret moves inside a newly typed word before setSpellIssues arrives", () => {
      const source = "typoo koniec";
      const { handle: ed, host } = mountEditor("typo koniec", {
        rendered: false,
      });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;

      // User finishes typing "typoo" while issues is still empty (within 350 ms debounce).
      view.dispatch({
        changes: { from: 4, to: 4, insert: "o" },
        selection: { anchor: 5 },
        userEvent: "input.type",
      });
      expect(ed.getText()).toBe(source);
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(5);

      // Caret moves left inside "typoo" before setSpellIssues returns.
      view.dispatch({ selection: { anchor: 4 } });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(4);
      view.dispatch({ selection: { anchor: 2 } });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(2);

      // Now the debounced check returns: "typoo" stays suppressed because caret never left it.
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], source);
      expect(spellSnapshot(ed.getState()).issues).toHaveLength(1);
      expect(spellSnapshot(ed.getState()).decorations).toBe(0);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Crossing whitespace out of "typoo" reveals the underline immediately.
      view.dispatch({ selection: { anchor: 6 } });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
      expect(spellSnapshot(ed.getState()).decorations).toBe(1);
      expect(host.querySelectorAll(".cm-spell-err")).toHaveLength(1);

      // Crossing punctuation before setSpellIssues arrives clears suppression right away.
      ed.setText("typoo. koniec");
      view.dispatch({
        changes: { from: 4, to: 5, insert: "o" },
        selection: { anchor: 5 },
        userEvent: "input.type",
      });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBe(5);
      view.dispatch({ selection: { anchor: 6 } });
      expect(spellSnapshot(ed.getState()).activeSuppressPos).toBeNull();
      ed.setSpellIssues([{ from: 0, to: 5, word: "typoo" }], "typoo. koniec");
      expect(spellSnapshot(ed.getState()).decorations).toBe(1);
    });

    // covers: spec 0015 AC-11 (review Minor 1)
    it("refuses replaceSpellWord when expectedWord no longer matches the document slice", () => {
      const source = "Poprawny typoo koniec";
      const { handle: ed } = mountEditor(source, { rendered: false });
      const from = source.indexOf("typoo");
      ed.setSelection(2);

      expect(ed.replaceSpellWord(from, from + 5, "typo", "inny")).toBe(false);
      expect(ed.getText()).toBe(source);
      expect(ed.getPlace().head).toBe(2);

      expect(ed.replaceSpellWord(from, from + 5, "typo", "typoo")).toBe(true);
      expect(ed.getText()).toBe("Poprawny typo koniec");
      expect(ed.getPlace().head).toBe(from + 4);
    });

    // covers: spec 0015 AC-11, AC-15 (review Major 2)
    it("defers off-screen Alt+Enter across scrollIntoView + programmatic scroll, opens with post-scroll coords, and closes on subsequent manual scroll", async () => {
      const source = "Poprawny typoo koniec";
      let menuOpen = false;
      const opened: {
        issue: { from: number; to: number; word: string };
        at: { x: number; y: number };
      }[] = [];
      const onSpellMenu = vi.fn((req) => {
        menuOpen = true;
        opened.push(req);
      });
      const onSpellScroll = vi.fn(() => {
        menuOpen = false;
      });
      const { handle: ed, host } = mountEditor(source, {
        rendered: false,
        onSpellMenu,
        onSpellScroll,
      });
      const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
      const from = source.indexOf("typoo");
      ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);
      ed.setSelection(from + 2);

      const rectOf = (
        top: number,
        bottom: number,
        left = 40,
        right = 240,
      ): DOMRect =>
        ({
          top,
          bottom,
          left,
          right,
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
          toJSON: () => ({}),
        }) as DOMRect;

      // Simulate a laid-out scroll container (y: 50..300) and a word initially scrolled below it (y: 900..920).
      vi.spyOn(view.scrollDOM, "getBoundingClientRect").mockReturnValue(
        rectOf(50, 300, 0, 500),
      );
      let scrolled = false;
      vi.spyOn(view, "coordsAtPos").mockImplementation(() =>
        scrolled ? rectOf(180, 200, 72, 112) : rectOf(900, 920, 72, 112),
      );

      // Capture requestMeasure so we can simulate CodeMirror committing scrollIntoView + firing programmatic scroll.
      let measureWrite: (() => void) | undefined;
      const origRequestMeasure = view.requestMeasure.bind(view);
      vi.spyOn(view, "requestMeasure").mockImplementation((req) => {
        if (req && typeof req.write === "function") {
          measureWrite = () => req.write?.(req.read(view), view);
          return;
        }
        origRequestMeasure(req);
      });

      const content = host.querySelector<HTMLElement>(".cm-content")!;
      const altEnter = new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      content.dispatchEvent(altEnter);
      expect(altEnter.defaultPrevented).toBe(true);

      // Off-screen Alt+Enter must NOT emit pre-scroll coordinates synchronously.
      expect(onSpellMenu).not.toHaveBeenCalled();
      expect(measureWrite).toBeDefined();

      // CodeMirror commits scrollIntoView, updating layout coords and triggering the programmatic scroll event.
      scrolled = true;
      measureWrite!();
      view.scrollDOM.dispatchEvent(new Event("scroll"));
      expect(onSpellScroll).toHaveBeenCalledTimes(1);
      expect(onSpellMenu).not.toHaveBeenCalled();

      // Next animation frame opens the menu with fresh post-scroll coordinates and keeps it open.
      await flushRaf();
      expect(onSpellMenu).toHaveBeenCalledTimes(1);
      expect(opened[0]).toEqual({
        issue: { from, to: from + 5, word: "typoo" },
        at: { x: 72, y: 204 },
      });
      expect(menuOpen).toBe(true);

      // A subsequent manual scroll closes the now-open menu.
      view.scrollDOM.dispatchEvent(new Event("scroll"));
      expect(onSpellScroll).toHaveBeenCalledTimes(2);
      expect(menuOpen).toBe(false);
    });

    // covers: spec 0015 AC-11 (review Major 2)
    it("opens visible Alt+Enter synchronously without scrollIntoView and cancels pending off-screen open on edit, caret move, blur, clear, or destroy", async () => {
      const source = "Poprawny typoo koniec";
      const from = source.indexOf("typoo");
      const rectOf = (
        top: number,
        bottom: number,
        left = 40,
        right = 240,
      ): DOMRect =>
        ({
          top,
          bottom,
          left,
          right,
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
          toJSON: () => ({}),
        }) as DOMRect;

      // 1. Visible word opens synchronously without dispatching scrollIntoView.
      const visibleMenu = vi.fn();
      const { handle: visEd, host: visHost } = mountEditor(source, {
        rendered: false,
        onSpellMenu: visibleMenu,
      });
      const visView = EditorView.findFromDOM(
        visHost.querySelector(".cm-editor")!,
      )!;
      visEd.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);
      visEd.setSelection(from + 2);
      vi.spyOn(visView.scrollDOM, "getBoundingClientRect").mockReturnValue(
        rectOf(50, 300, 0, 500),
      );
      vi.spyOn(visView, "coordsAtPos").mockReturnValue(
        rectOf(120, 140, 64, 100),
      );
      const dispatchSpy = vi.spyOn(visView, "dispatch");
      expect(visEd.openSpellFixAtCaret()).toBe(true);
      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(visibleMenu).toHaveBeenCalledTimes(1);
      expect(visibleMenu).toHaveBeenLastCalledWith({
        issue: { from, to: from + 5, word: "typoo" },
        at: { x: 64, y: 144 },
      });
      visEd.destroy();
      visHost.remove();

      // 2. Pending off-screen open is cancelled by doc edit, caret move, blur, clearSpellIssues, and destroy.
      const cancelCases: Array<(ed: EditorHandle, view: EditorView) => void> = [
        (ed) => ed.replaceRange(0, 0, "!", 1, 1),
        (ed) => ed.setSelection(0),
        (_ed, view) => view.contentDOM.dispatchEvent(new FocusEvent("blur")),
        (ed) => ed.clearSpellIssues(),
        (ed) => ed.destroy(),
      ];

      for (const cancel of cancelCases) {
        const onSpellMenu = vi.fn();
        const { handle: ed, host } = mountEditor(source, {
          rendered: false,
          onSpellMenu,
        });
        const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
        ed.setSpellIssues([{ from, to: from + 5, word: "typoo" }], source);
        ed.setSelection(from + 2);
        vi.spyOn(view.scrollDOM, "getBoundingClientRect").mockReturnValue(
          rectOf(50, 300, 0, 500),
        );
        vi.spyOn(view, "coordsAtPos").mockReturnValue(
          rectOf(900, 920, 64, 100),
        );

        let measureWrite: (() => void) | undefined;
        const origRequestMeasure = view.requestMeasure.bind(view);
        vi.spyOn(view, "requestMeasure").mockImplementation((req) => {
          if (req && typeof req.write === "function") {
            measureWrite = () => req.write?.(req.read(view), view);
            return;
          }
          origRequestMeasure(req);
        });

        expect(ed.openSpellFixAtCaret()).toBe(true);
        expect(measureWrite).toBeDefined();
        cancel(ed, view);
        measureWrite!();
        await flushRaf();
        expect(onSpellMenu).not.toHaveBeenCalled();
        ed.destroy();
        host.remove();
      }
    });
  });

  // covers: spec 0016 AC-3, AC-4
  describe("link dialog helpers and label-free link rendering", () => {
    it("detects link context and applies edits in a single isolated undo step", () => {
      const { handle, host } = mountEditor(
        'Zobacz #link("https://typst.app") i tekst.',
        { rendered: true },
      );
      try {
        const view = EditorView.findFromDOM(host.querySelector(".cm-editor")!)!;
        // Prior typing before the link edit must remain in its own undo step.
        view.dispatch({
          changes: { from: 0, to: 0, insert: ">> " },
          selection: { anchor: 3 },
          userEvent: "input.type",
        });
        const linkPos = handle.getText().indexOf("typst");
        handle.setSelection(linkPos);
        const ctx = handle.getLinkContext();
        expect(ctx).toEqual({
          mode: "edit",
          replaceFrom: 10,
          replaceTo: 36,
          initialUrl: "https://typst.app",
          initialText: "",
        });

        handle.applyLinkEdit(
          ctx.replaceFrom,
          ctx.replaceTo,
          '#link("https://typst.app/docs")[Docs]',
        );
        expect(handle.getText()).toBe(
          '>> Zobacz #link("https://typst.app/docs")[Docs] i tekst.',
        );
        // Single undo reverts ONLY the link edit, preserving ">> ".
        handle.undo();
        expect(handle.getText()).toBe(
          '>> Zobacz #link("https://typst.app") i tekst.',
        );
      } finally {
        handle.destroy();
        host.remove();
      }
    });

    it('renders label-free #link("url") with .cm-link and reveals source when caret enters', () => {
      const { handle, host } = mountEditor(
        'Zobacz #link("https://typst.app") tu.',
        { rendered: true },
      );
      try {
        handle.setSelection(0);
        const linkEl = host.querySelector(".cm-link");
        expect(linkEl?.textContent).toBe("https://typst.app");
        handle.setSelection(12);
        expect(host.textContent).toContain('#link("https://typst.app")');
      } finally {
        handle.destroy();
        host.remove();
      }
    });
  });

  // covers: spec 0016 AC-8, AC-9, AC-19
  describe("image width, figure rendering, and insertImageMarkup", () => {
    it("renders #image width and #figure caption as text nodes, and reveals source on click", async () => {
      const origImage = globalThis.Image;
      const origCreate = URL.createObjectURL;
      const origRevoke = URL.revokeObjectURL;
      URL.createObjectURL = () => "blob:pic-1";
      URL.revokeObjectURL = () => {};
      class FakeImage {
        naturalWidth = 400;
        naturalHeight = 200;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
      globalThis.Image = FakeImage as unknown as typeof Image;

      const source = [
        "Wstęp",
        '#image("a.png", width: 8cm)',
        '#figure(image("b.png", width: 70%), caption: [<b>Wykres</b>])',
      ].join("\n");
      const { handle, host } = mountEditor(source, {
        rendered: true,
        services: {
          renderMath: async () => [],
          saveImage: async () => ({ path: "lec.assets/x.png" }),
          loadImage: async () => ({
            bytes: new Uint8Array([1, 2, 3]),
            mime: "image/png",
          }),
          openLink: async () => {},
        },
      });
      try {
        handle.setNotePath("lec.typ");
        handle.setSelection(0);
        await new Promise((resolve) => setTimeout(resolve, 20));
        const frames = [
          ...host.querySelectorAll<HTMLElement>(".cm-image-frame"),
        ];
        expect(frames).toHaveLength(2);
        const img1 = frames[0]!.querySelector("img")!;
        expect(img1.style.width).toBe("calc(302.36px * var(--pz, 1))");

        const fig = host.querySelector<HTMLElement>("figure.cm-figure-frame")!;
        expect(fig).not.toBeNull();
        expect(fig.querySelector("img")!.style.width).toBe("70%");
        const cap = fig.querySelector<HTMLElement>(
          "figcaption.cm-image-caption",
        )!;
        expect(cap.querySelector("b")).toBeNull();
        expect(cap.textContent).toBe("<b>Wykres</b>");

        // Clicking caption reveals the figure's raw Typst source.
        cap.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
        );
        expect(host.textContent).toContain('#figure(image("b.png"');

        // Moving caret back to 0 restores the figure, and clicking the <img> itself also reveals source.
        handle.setSelection(0);
        const restoredImg = host.querySelector<HTMLImageElement>(
          "figure.cm-figure-frame img",
        )!;
        expect(restoredImg).not.toBeNull();
        restoredImg.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
        );
        expect(host.textContent).toContain('#figure(image("b.png"');
      } finally {
        handle.destroy();
        host.remove();
        globalThis.Image = origImage;
        URL.createObjectURL = origCreate;
        URL.revokeObjectURL = origRevoke;
      }
    });

    it("inserts image markup on its own line in a single undo step", () => {
      const { handle, host } = mountEditor("Tekst", { rendered: false });
      try {
        handle.setSelection(5);
        handle.insertImageMarkup('#image("lec.assets/a.png", width: 70%)');
        expect(handle.getText()).toBe(
          'Tekst\n#image("lec.assets/a.png", width: 70%)',
        );
        handle.undo();
        expect(handle.getText()).toBe("Tekst");
      } finally {
        handle.destroy();
        host.remove();
      }
    });

    it("inserts table markup as a paragraph block in a single undo step and places caret at firstCellOffset", () => {
      const { handle, host } = mountEditor("Wstęp", { rendered: false });
      try {
        handle.setSelection(5);
        const markup = "#table(\n  columns: 2,\n  [], [],\n)";
        const offset = markup.indexOf("[]") + 1;
        handle.insertTableMarkup(markup, offset);
        expect(handle.getText()).toBe(`Wstęp\n\n${markup}`);
        expect(handle.getPlace().anchor).toBe("Wstęp\n\n".length + offset);
        handle.undo();
        expect(handle.getText()).toBe("Wstęp");
      } finally {
        handle.destroy();
        host.remove();
      }
    });
  });

  // covers: spec 0016 AC-14, AC-15, AC-16, AC-17, AC-20
  describe("interactive on-page table grid editor (spec 0016 M4)", () => {
    it("replaces indented #table(...) line-aligned without an empty line above and supports cell edit, 250ms debounce, flushActiveWidget, and single undo", () => {
      vi.useFakeTimers();
      initLocale("pl");
      const source = [
        "Wstęp",
        "  #table(",
        "    columns: 2,",
        "    table.header([*A*], [*B*]),",
        "    [1], [2],",
        "  )",
        "Koniec",
      ].join("\n");
      const { handle, host } = mountEditor(source, { rendered: true });
      try {
        handle.setSelection(0);
        const wrap = host.querySelector<HTMLElement>(".cm-tbl-wrap");
        expect(wrap).not.toBeNull();
        // Zero empty .cm-line above the table: lines are only "Wstęp" and "Koniec".
        const lines = [...host.querySelectorAll<HTMLElement>(".cm-line")].map(
          (el) => el.textContent,
        );
        expect(lines).toEqual(["Wstęp", "Koniec"]);

        const cells = [
          ...wrap!.querySelectorAll<HTMLInputElement>("input.cm-tbl-cell"),
        ];
        expect(cells).toHaveLength(4);
        expect(cells.map((c) => c.value)).toEqual(["*A*", "*B*", "1", "2"]);

        // Type into cell (1, 0): dirty before 250ms, commits on debounce.
        cells[2]!.focus();
        cells[2]!.value = "42";
        cells[2]!.dispatchEvent(new Event("input", { bubbles: true }));
        expect(handle.getText()).toContain("[1], [2],");
        vi.advanceTimersByTime(250);
        expect(handle.getText()).toContain("    [42], [2],");

        // Synchronous flushActiveWidget commits immediately before 250ms elapses.
        cells[3]!.focus();
        cells[3]!.value = "99";
        cells[3]!.dispatchEvent(new Event("input", { bubbles: true }));
        expect(handle.getText()).toContain("[42], [2],");
        handle.flushActiveWidget();
        expect(handle.getText()).toContain("    [42], [99],");

        // Single undo reverts [99] -> [2] and updates the focused input in place (!dirty).
        cells[3]!.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "z",
            code: "KeyZ",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(handle.getText()).toContain("    [42], [2],");
        expect(cells[3]!.value).toBe("2");
      } finally {
        handle.destroy();
        host.remove();
        vi.useRealTimers();
      }
    });

    it("handles IME composition guard, rebound undo/redo inside cell inputs, keyboard navigation, Tab row auto-append, toolbar controls, Esc layer priority, error reveal, and live locale refresh", () => {
      vi.useFakeTimers();
      initLocale("pl");
      const source = [
        "Wstęp",
        "#table(",
        "  columns: 2,",
        "  table.header([*K1*], [*K2*]),",
        "  [a], [b],",
        ")",
        "Koniec",
      ].join("\n");
      const selections: (EditorSelectionRect | null)[] = [];
      const { handle, host } = mountEditor(source, {
        rendered: true,
        onSelection: (sel) => selections.push(sel),
      });
      const unregisterSidebar = registerLayer("sidebar", () => {
        sidebarClosed += 1;
      });
      let sidebarClosed = 0;
      try {
        handle.setSelection(0);
        const wrap = () => host.querySelector<HTMLElement>(".cm-tbl-wrap")!;
        const cellAt = (r: number, c: number) =>
          wrap().querySelector<HTMLInputElement>(
            `input.cm-tbl-cell[data-row="${r}"][data-col="${c}"]`,
          )!;
        const barBtn = (label: string) =>
          wrap().querySelector<HTMLButtonElement>(
            `.cm-tbl-bar button[aria-label="${label}"]`,
          )!;

        // Rebind undo to Ctrl+Alt+U and redo to Ctrl+Alt+R.
        handle.setKeys({
          ...DEFAULT_BINDINGS,
          undo: "Ctrl+Alt+U",
          redo: "Ctrl+Alt+R",
        });

        // IME composition defers 250ms commit and Esc reveal, then flushes on compositionend.
        const c10 = cellAt(1, 0);
        c10.focus();
        c10.dispatchEvent(new Event("compositionstart", { bubbles: true }));
        c10.value = "łódź";
        c10.dispatchEvent(new Event("input", { bubbles: true }));
        vi.advanceTimersByTime(300);
        expect(handle.getText()).toContain("[a], [b],");

        const imeEsc = new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        });
        c10.dispatchEvent(imeEsc);
        expect(host.querySelector(".cm-tbl-wrap")).not.toBeNull();

        c10.dispatchEvent(new Event("compositionend", { bubbles: true }));
        expect(handle.getText()).toContain("[łódź], [b],");

        // Rebound undo & redo inside the focused cell update value in place and stop propagation.
        const undoEv = new KeyboardEvent("keydown", {
          key: "u",
          code: "KeyU",
          ctrlKey: true,
          altKey: true,
          bubbles: true,
          cancelable: true,
        });
        c10.dispatchEvent(undoEv);
        expect(undoEv.defaultPrevented).toBe(true);
        expect(handle.getText()).toContain("[a], [b],");
        expect(c10.value).toBe("a");

        const redoEv = new KeyboardEvent("keydown", {
          key: "r",
          code: "KeyR",
          ctrlKey: true,
          altKey: true,
          bubbles: true,
          cancelable: true,
        });
        c10.dispatchEvent(redoEv);
        expect(redoEv.defaultPrevented).toBe(true);
        expect(handle.getText()).toContain("[łódź], [b],");
        expect(c10.value).toBe("łódź");

        // Pointerdown inside .cm-tbl-wrap clears selection notice without enabling drag emit.
        c10.dispatchEvent(
          new MouseEvent("pointerdown", {
            button: 0,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(selections.at(-1)).toBeNull();

        // Tab moves across cells and auto-appends a row on the last cell.
        c10.focus();
        c10.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(1, 1));
        cellAt(1, 1).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(2, 0));
        expect(wrap().querySelectorAll("tbody tr")).toHaveLength(2);

        // Shift+Tab, ArrowUp, ArrowDown, Enter navigation.
        cellAt(2, 0).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(1, 1));
        cellAt(1, 1).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowUp",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(0, 1));
        cellAt(0, 1).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(1, 1));

        // Toolbar controls: toggle header (zero lost text), switch border, add/remove col & row.
        barBtn(m.tbl_toggle_header()).click();
        expect(handle.getText()).not.toContain("table.header(");
        expect(handle.getText()).toContain("[*K1*], [*K2*],");
        barBtn(m.tbl_toggle_header()).click();
        expect(handle.getText()).toContain("table.header([*K1*], [*K2*]),");

        barBtn(m.tbl_border_horizontal()).click();
        expect(handle.getText()).toContain("stroke: (x: none),");
        expect(
          wrap()
            .querySelector(".cm-tbl-grid")
            ?.classList.contains("cm-tbl-b-horizontal"),
        ).toBe(true);

        barBtn(m.tbl_add_col()).click();
        expect(handle.getText()).toContain("columns: 3,");
        barBtn(m.tbl_remove_col()).click();
        barBtn(m.tbl_remove_col()).click();
        expect(handle.getText()).toContain("columns: 1,");
        expect(barBtn(m.tbl_remove_col()).disabled).toBe(true);

        // Live locale switch updates toolbar labels and cell aria-labels via StateEffect.
        applyLocale("en");
        handle.refreshTableLocale();
        expect(barBtn("Add row")).not.toBeNull();
        expect(cellAt(0, 0).getAttribute("aria-label")).toBe("Row 1, column 1");

        // Esc inside a cell reveals raw source BEFORE sidebar page layer closes.
        cellAt(0, 0).focus();
        cellAt(0, 0).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(sidebarClosed).toBe(0);
        expect(host.querySelector(".cm-tbl-wrap")).toBeNull();
        expect(host.textContent).toContain("#table(");

        // Moving caret back outside restores the interactive table widget.
        handle.setSelection(0);
        expect(host.querySelector(".cm-tbl-wrap")).not.toBeNull();

        // Error diagnostic overlapping the table reveals raw source automatically.
        const current = handle.getText();
        const tblStart = current.indexOf("#table(");
        handle.setDiagnostics(
          [
            {
              file: "note.typ",
              start: tblStart + 8,
              end: tblStart + 14,
              severity: "error",
              message: "table error",
              hints: [],
            },
          ],
          current,
          "note.typ",
          true,
        );
        expect(host.querySelector(".cm-tbl-wrap")).toBeNull();
      } finally {
        unregisterSidebar();
        applyLocale("pl");
        handle.destroy();
        host.remove();
        vi.useRealTimers();
      }
    });

    // covers: spec 0016 AC-14, AC-15, AC-16, AC-17, AC-19
    it("preserves focused cell while dirty, clamps caret on !dirty undo, flushes on blur/Esc/Źródło, enforces 1..40 and 1..12 bounds, and lets Esc fall through to sidebar after leaving cell", () => {
      vi.useFakeTimers();
      initLocale("pl");
      const source = [
        "Wstęp",
        "#table(",
        "  columns: 2,",
        "  [ab], [cd],",
        ")",
        "Koniec",
      ].join("\n");
      const { handle, host } = mountEditor(source, { rendered: true });
      let sidebarClosed = 0;
      const unregisterSidebar = registerLayer("sidebar", () => {
        sidebarClosed += 1;
        unregisterSidebar();
      });
      try {
        handle.setSelection(0);
        const wrap = () => host.querySelector<HTMLElement>(".cm-tbl-wrap")!;
        const cellAt = (r: number, c: number) =>
          wrap().querySelector<HTMLInputElement>(
            `input.cm-tbl-cell[data-row="${r}"][data-col="${c}"]`,
          )!;
        const barBtn = (label: string) =>
          wrap().querySelector<HTMLButtonElement>(
            `.cm-tbl-bar button[aria-label="${label}"]`,
          )!;

        // At 1 total row, remove row is disabled.
        expect(barBtn(m.tbl_remove_row()).disabled).toBe(true);

        // Dirty preservation: while user has uncommitted text in focused cell, updateDOM (e.g. locale refresh) keeps it intact.
        const c00 = cellAt(0, 0);
        c00.focus();
        c00.value = "abcdefgh";
        c00.setSelectionRange(8, 8);
        c00.dispatchEvent(new Event("input", { bubbles: true }));
        applyLocale("en");
        handle.refreshTableLocale();
        expect(cellAt(0, 0).value).toBe("abcdefgh");
        applyLocale("pl");
        handle.refreshTableLocale();
        expect(cellAt(0, 0).value).toBe("abcdefgh");

        // Blur flushes synchronously before 250 ms timer elapses.
        c00.dispatchEvent(new FocusEvent("blur"));
        expect(handle.getText()).toContain("[abcdefgh], [cd],");

        // Undo while !dirty overwrites focused input ("abcdefgh" -> "ab") and clamps caret from 8 to 2.
        c00.focus();
        c00.setSelectionRange(8, 8);
        c00.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "z",
            code: "KeyZ",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(c00.value).toBe("ab");
        expect(c00.selectionStart).toBe(2);
        expect(c00.selectionEnd).toBe(2);

        // XSS payload typed into a cell stays plain input text with zero injected DOM tags.
        c00.value = "<img src=x onerror=alert(1)>";
        c00.dispatchEvent(new Event("input", { bubbles: true }));
        c00.dispatchEvent(new FocusEvent("blur"));
        expect(wrap().querySelector("img")).toBeNull();
        expect(handle.getText()).toContain("[<img src=x onerror=alert(1)>]");

        // Border none & grid buttons toggle aria-pressed and stroke:.
        barBtn(m.tbl_border_none()).click();
        expect(handle.getText()).toContain("stroke: none,");
        expect(barBtn(m.tbl_border_none()).getAttribute("aria-pressed")).toBe(
          "true",
        );
        barBtn(m.tbl_border_grid()).click();
        expect(handle.getText()).not.toContain("stroke:");
        expect(barBtn(m.tbl_border_grid()).getAttribute("aria-pressed")).toBe(
          "true",
        );

        // Add columns up to 12 -> addCol button becomes disabled.
        for (let i = 0; i < 12; i += 1) {
          if (!barBtn(m.tbl_add_col()).disabled)
            barBtn(m.tbl_add_col()).click();
        }
        expect(handle.getText()).toContain("columns: 12,");
        expect(barBtn(m.tbl_add_col()).disabled).toBe(true);

        // Shift+Tab at (0, 0) stays safely at (0, 0); ArrowDown moves down once a second row exists.
        barBtn(m.tbl_add_row()).click();
        expect(barBtn(m.tbl_remove_row()).disabled).toBe(false);
        cellAt(0, 0).focus();
        cellAt(0, 0).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(0, 0));
        cellAt(0, 0).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowDown",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(1, 0));
        // Enter on last row does not throw or leave cell.
        cellAt(1, 0).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(cellAt(1, 0));

        // Źródło button flushes dirty cell edit before revealing raw source.
        const c10 = cellAt(1, 0);
        c10.focus();
        c10.value = "src-flush";
        c10.dispatchEvent(new Event("input", { bubbles: true }));
        barBtn(m.tbl_show_source()).click();
        expect(host.querySelector(".cm-tbl-wrap")).toBeNull();
        expect(handle.getText()).toContain("[src-flush]");

        // Restore widget, fill to 40 rows, verify addRow disables and Tab on last cell stops at 40.
        handle.setSelection(0);
        while (!barBtn(m.tbl_add_row()).disabled) {
          barBtn(m.tbl_add_row()).click();
        }
        expect(wrap().querySelectorAll("tbody tr")).toHaveLength(40);
        expect(barBtn(m.tbl_add_row()).disabled).toBe(true);
        const lastCell = cellAt(39, 11);
        lastCell.focus();
        lastCell.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(wrap().querySelectorAll("tbody tr")).toHaveLength(40);

        // Esc inside cell flushes dirty edit and reveals source without closing sidebar layer;
        // a second Esc on the editor (no open tooltip/cell) closes the sidebar layer.
        lastCell.value = "esc-flush";
        lastCell.dispatchEvent(new Event("input", { bubbles: true }));
        lastCell.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(sidebarClosed).toBe(0);
        expect(host.querySelector(".cm-tbl-wrap")).toBeNull();
        expect(handle.getText()).toContain("[esc-flush]");

        const content = host.querySelector<HTMLElement>(".cm-content")!;
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(sidebarClosed).toBe(1);
      } finally {
        unregisterSidebar();
        applyLocale("pl");
        handle.destroy();
        host.remove();
        vi.useRealTimers();
      }
    });
  });

  describe("math $$ space/enter autopairing and source syntax highlighting", () => {
    it("pads $$ with spaces on Space, collapses on Backspace, and expands to 3 indented lines on Enter", () => {
      const { handle, host } = mountEditor("", {
        rendered: false,
        prefs: { ...EDITOR_PREF_DEFAULTS, autopair: true },
      });
      try {
        // Use createEditorState + typeChar for $ then Space
        let state = createEditorState("", {
          rendered: false,
          prefs: { ...EDITOR_PREF_DEFAULTS, autopair: true },
        });
        state = typeChar(state, "$");
        expect(state.doc.toString()).toBe("$$");
        expect(state.selection.main.head).toBe(1);

        state = typeChar(state, " ");
        expect(state.doc.toString()).toBe("$  $");
        expect(state.selection.main.head).toBe(2);

        // With autopair off, Space inside $$ only inserts one space
        let offState = createEditorState("$$", {
          rendered: false,
          prefs: { ...EDITOR_PREF_DEFAULTS, autopair: false },
        });
        offState = offState.update({ selection: { anchor: 1 } }).state;
        offState = typeChar(offState, " ");
        expect(offState.doc.toString()).toBe("$ $");

        // Real EditorView Enter and Backspace keymap behavior
        const content = host.querySelector<HTMLElement>(".cm-content")!;
        handle.setText("$  $");
        handle.setSelection(2);
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Backspace",
            code: "Backspace",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(handle.getText()).toBe("$$");
        expect(handle.getState().selection.main.head).toBe(1);

        // Enter inside $$ expands into $\n\t\n$ with caret right after \t
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(handle.getText()).toBe("$\n\t\n$");
        expect(handle.getState().selection.main.head).toBe(3);

        // Enter inside indented '$  $' also expands cleanly preserving indent
        handle.setText("  $  $");
        handle.setSelection(4);
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(handle.getText()).toBe("  $\n  \t\n  $");
        expect(handle.getState().selection.main.head).toBe(7);
      } finally {
        handle.destroy();
        host.remove();
      }
    });

    it("highlights Typst syntax tokens in source mode and clears them in rendered mode", () => {
      const sample = [
        "= Wykład 1",
        "// komentarz",
        '#set text(lang: "pl", size: 11pt)',
        "#let f(x) = x + 1",
        "$ sum_(i=1)^n x_i $",
      ].join("\n");
      const { handle, host } = mountEditor(sample, { rendered: false });
      try {
        expect(host.querySelector(".cm-syn-heading")).not.toBeNull();
        expect(host.querySelector(".cm-syn-com")).not.toBeNull();
        expect(host.querySelector(".cm-syn-kw")).not.toBeNull();
        expect(host.querySelector(".cm-syn-fn")).not.toBeNull();
        expect(host.querySelector(".cm-syn-param")).not.toBeNull();
        expect(host.querySelector(".cm-syn-str")).not.toBeNull();
        expect(host.querySelector(".cm-syn-num")).not.toBeNull();
        expect(host.querySelector(".cm-syn-math-delim")).not.toBeNull();

        // Switching to rendered mode removes source syntax marks cleanly.
        handle.setRendered(true);
        expect(host.querySelector(".cm-syn-kw")).toBeNull();
        expect(host.querySelector(".cm-syn-fn")).toBeNull();
        expect(host.querySelector(".cm-syn-math-delim")).toBeNull();

        // Switching back to source/split restores them immediately.
        handle.setRendered(false);
        expect(host.querySelector(".cm-syn-kw")).not.toBeNull();
        expect(host.querySelector(".cm-syn-fn")).not.toBeNull();
      } finally {
        handle.destroy();
        host.remove();
      }
    });
  });
});

// Spec 0002: the rendered page is a view of the source. Moving, copying, and
// redrawing never change the note, and every edit is one undo step.
describe("rendered page editor contract (spec 0002)", () => {
  const note =
    "= Tytuł\n\nTo *mocne* i _ładne_, wzór $x^2$ tu.\n\n- alfa\n+ beta\n\n#quote[Cytat]\n\nKoniec\n";
  let handle: EditorHandle | null = null;
  let host: HTMLDivElement | null = null;

  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
  }

  afterEach(() => {
    handle?.destroy();
    handle = null;
    host?.remove();
    host = null;
    vi.restoreAllMocks();
  });

  function mount(doc = note) {
    host = document.createElement("div");
    document.body.append(host);
    const onChange = vi.fn<(text: string) => void>();
    handle = createEditor(host, doc, onChange, {
      rendered: true,
      shared: { notePath: "notes/a.typ", pageColor: "white" },
    });
    const view = EditorView.findFromDOM(
      host.querySelector<HTMLElement>(".cm-editor")!,
    )!;
    return { handle, view, onChange };
  }

  function clipboardEvent(type: "copy" | "cut") {
    const data: Record<string, string> = {};
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        clearData: () => {},
        setData: (kind: string, value: string) => {
          data[kind] = value;
        },
        getData: () => "",
      },
    });
    return { event, data };
  }

  // covers: AC-6, arrows walk the source one character at a time, hidden markers included
  it("moves the caret through every source offset with Right and back with Left", () => {
    const { view } = mount();
    const right: number[] = [view.state.selection.main.head];
    while (view.state.selection.main.head < note.length && right.length < 200) {
      cursorCharRight(view);
      right.push(view.state.selection.main.head);
    }
    expect(right).toEqual(Array.from({ length: note.length + 1 }, (_, i) => i));
    const left: number[] = [view.state.selection.main.head];
    while (view.state.selection.main.head > 0 && left.length < 200) {
      cursorCharLeft(view);
      left.push(view.state.selection.main.head);
    }
    expect(left).toEqual(
      Array.from({ length: note.length + 1 }, (_, i) => note.length - i),
    );
  });

  // covers: AC-7, copy puts the Typst source on the clipboard, markers and all
  it("copies the selected Typst source, hidden markers included", () => {
    const doc =
      "= Tytuł\n\nTo _ładne_ zdanie.\n\n- alfa\n\n#quote[Cytat]\n\nKoniec\n";
    const { view } = mount(doc);
    const from = doc.indexOf("ładne");
    const to = doc.indexOf("Koniec") + 3;
    view.dispatch({ selection: { anchor: from, head: to } });
    view.focus();
    const { event, data } = clipboardEvent("copy");
    view.contentDOM.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(data["text/plain"]).toBe(
      "ładne_ zdanie.\n\n- alfa\n\n#quote[Cytat]\n\nKon",
    );
    expect(view.state.doc.toString()).toBe(doc);
  });

  // covers: AC-7, cut removes the source range as one undo step
  it("cuts the selected source as one edit that one undo restores", () => {
    const { view, handle: ed, onChange } = mount();
    const from = note.indexOf("*mocne*");
    const to = from + "*mocne*".length;
    view.dispatch({ selection: { anchor: from, head: to } });
    view.focus();
    const { event, data } = clipboardEvent("cut");
    view.contentDOM.dispatchEvent(event);
    expect(data["text/plain"]).toBe("*mocne*");
    expect(ed.getText()).toBe(note.slice(0, from) + note.slice(to));
    expect(onChange).toHaveBeenLastCalledWith(ed.getText());
    expect(undoDepth(view.state)).toBe(1);
    ed.undo();
    expect(ed.getText()).toBe(note);
  });

  // covers: AC-1, AC-7, AC-12, redrawing is never an edit
  it("changes no text, sends no change, and adds no undo step when the view, fonts, page, or errors change", () => {
    const { view, handle: ed, onChange } = mount();
    ed.setRendered(false);
    ed.setRendered(true);
    ed.setFonts({ source: "Consolas", render: "Segoe UI" });
    ed.setPageColor("graphite");
    ed.setDiagnostics(
      [
        {
          file: "",
          start: 0,
          end: 3,
          severity: "error",
          message: "błąd",
          hints: [],
        },
      ],
      note,
      "notes/a.typ",
      true,
    );
    expect(ed.getText()).toBe(note);
    expect(onChange).not.toHaveBeenCalled();
    expect(undoDepth(view.state)).toBe(0);
    ed.undo();
    expect(ed.getText()).toBe(note);
  });

  // covers: AC-7, one typed letter is one undo step back to the saved text
  it("undoes a typed letter in one step and redoes it", () => {
    const { view, handle: ed } = mount();
    const at = note.indexOf("Koniec") + "Koniec".length;
    view.dispatch({
      changes: { from: at, insert: "!" },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    });
    expect(ed.getText()).toContain("Koniec!");
    ed.undo();
    expect(ed.getText()).toBe(note);
    ed.redo();
    expect(ed.getText()).toContain("Koniec!");
  });

  // covers: AC-12, the chosen fonts reach the editor as CSS stacks and never the note
  it("sets the chosen font stacks on the editor without writing a name into the note", () => {
    const { view, handle: ed } = mount();
    ed.setFonts({ source: "Consolas", render: "Segoe UI" });
    const style = view.dom.getAttribute("style") ?? "";
    expect(style).toContain(
      '--editor-source-font: "Consolas", "JetBrains Mono", Consolas, monospace',
    );
    expect(style).toContain(
      '--editor-render-font: "Segoe UI", Inter, "Segoe UI", sans-serif',
    );
    expect(ed.getText()).not.toMatch(/Consolas|Segoe/);
  });

  // covers: AC-3, a caret moved from outside scrolls only as far as needed
  it("scrolls a placed caret into view with the nearest edge", () => {
    const { handle: ed } = mount();
    const scroll = vi.spyOn(EditorView, "scrollIntoView");
    ed.setSelection(note.indexOf("alfa"));
    expect(scroll).toHaveBeenCalledWith(note.indexOf("alfa"), {
      y: "nearest",
    });
  });

  // covers: AC-8, AC-10, new errors neither scroll nor move the caret
  it("leaves the caret and the scroll alone when errors arrive", () => {
    const doc = "= Tytuł\n\n- alfa\n+ #beta\n\nKoniec\n";
    const { view, handle: ed } = mount(doc);
    const at = doc.indexOf("Koniec");
    view.dispatch({ selection: { anchor: at } });
    const scroll = vi.spyOn(EditorView, "scrollIntoView");
    const start = new TextEncoder().encode(doc.slice(0, doc.indexOf("#beta")));
    ed.setDiagnostics(
      [
        {
          file: "",
          start: start.length,
          end: start.length + "#beta".length,
          severity: "error",
          message: "unknown variable: beta",
          hints: [],
        },
      ],
      doc,
      "notes/a.typ",
      true,
    );
    expect(scroll).not.toHaveBeenCalled();
    expect(view.state.selection.main.head).toBe(at);
    expect(host?.querySelector(".cm-error-range")).not.toBeNull();
  });

  // Two bugs were reported with these exact inputs, both in the rendered
  // math handling in editor.ts. The tests below keep them fixed.

  // Bug 1: a `mathSelection` transaction filter once ran on every selection
  // change and pulled any move whose head passed a formula inside it. Arrows
  // never needed it: they step one character, so the filter is gone.
  const formulaLine = "Wzór $x^2$ koniec.\n\nDruga linia.\n";

  // covers: AC-7, Ctrl+A then copy takes the whole note
  it("selects the whole note with Ctrl+A when it holds a formula", () => {
    const { view } = mount(formulaLine);
    selectAll(view);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(formulaLine.length);
  });

  // covers: AC-3, a click puts the caret where the student clicked
  it("puts the caret after a formula when the student clicks there", () => {
    const { view } = mount(formulaLine);
    const after = formulaLine.indexOf("koniec");
    view.dispatch({
      selection: { anchor: after },
      userEvent: "select.pointer",
    });
    expect(view.state.selection.main.head).toBe(after);
  });

  // Arrows run CodeMirror's own one character step (basicSetup), which
  // walks into a formula instead of jumping its widget.
  const press = (view: EditorView, key: string, shiftKey = false) => {
    const event = new KeyboardEvent("keydown", {
      key,
      shiftKey,
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(event);
    return event.defaultPrevented;
  };

  // covers: AC-6, an arrow next to a formula opens it instead of skipping it
  it("opens a formula with Right from before it and Left from after it", () => {
    const source = "Przed $x$ po\n";
    const from = source.indexOf("$");
    const to = source.indexOf("$", from + 1) + 1;
    const { view } = mount(source);
    view.dispatch({ selection: { anchor: from } });
    expect(press(view, "ArrowRight")).toBe(true);
    expect(view.state.selection.main.head).toBe(from + 1);
    view.dispatch({ selection: { anchor: to } });
    expect(press(view, "ArrowLeft")).toBe(true);
    expect(view.state.selection.main.head).toBe(to - 1);
    view.dispatch({ selection: { anchor: from } });
    expect(press(view, "ArrowRight", true)).toBe(true);
    expect(view.state.selection.main.anchor).toBe(from);
    expect(view.state.selection.main.head).toBe(from + 1);
  });

  // covers: AC-3, AC-6, AC-7, review finding: a formula at a line edge
  it("keeps End, Home, Ctrl+A and a click that land on the far edge of a formula", () => {
    const ends = "Wzór $x^2$\nDalej.\n";
    const from = ends.indexOf("$");
    const to = ends.indexOf("$", from + 1) + 1;
    const { view } = mount(ends);
    view.dispatch({ selection: { anchor: from } });
    cursorLineEnd(view);
    expect(view.state.selection.main.head).toBe(to);
    view.dispatch({ selection: { anchor: from } });
    view.dispatch({ selection: { anchor: to }, userEvent: "select.pointer" });
    expect(view.state.selection.main.head).toBe(to);
    handle?.destroy();
    host?.remove();

    const starts = "$x^2$ dalej.\n";
    const close = starts.indexOf("$", 1) + 1;
    const second = mount(starts);
    second.view.dispatch({ selection: { anchor: close } });
    cursorLineStart(second.view);
    expect(second.view.state.selection.main.head).toBe(0);
    handle?.destroy();
    host?.remove();

    const only = "$x^2$";
    const third = mount(only);
    third.view.dispatch({ selection: { anchor: 0 } });
    selectAll(third.view);
    expect(third.view.state.selection.main.from).toBe(0);
    expect(third.view.state.selection.main.to).toBe(only.length);
  });

  // covers: AC-6, End goes to the end of the line, not into the formula
  it("moves the caret to the end of a line that holds a formula with End", () => {
    const { view } = mount(formulaLine);
    cursorLineEnd(view);
    expect(view.state.selection.main.head).toBe(formulaLine.indexOf("\n"));
  });

  // Bug 2: with the caret inside a formula, `addMathPreview` (editor.ts) once
  // added the formula preview after every other point widget. An error chip
  // past the formula's line end made RangeSetBuilder throw, so the caret
  // could not enter the formula and a new error was never shown.
  const formulaThenError = "Wzór $x^2$ tu.\n\n- #foo(1)\n";
  const fooError = (doc: string) => {
    const start = new TextEncoder().encode(doc.slice(0, doc.indexOf("#foo")));
    return [
      {
        file: "",
        start: start.length,
        end: start.length + "#foo".length,
        severity: "error" as const,
        message: "unknown variable: foo",
        hints: [],
      },
    ];
  };

  // covers: AC-5, AC-6, the caret can enter a formula whatever errors the note has
  it("lets the arrow enter a formula while an error sits in a list item below", () => {
    const { view, handle: ed } = mount(formulaThenError);
    ed.setDiagnostics(
      fooError(formulaThenError),
      formulaThenError,
      "notes/a.typ",
      true,
    );
    const dollar = formulaThenError.indexOf("$");
    view.dispatch({ selection: { anchor: dollar } });
    cursorCharRight(view);
    expect(view.state.selection.main.head).toBe(dollar + 1);
  });

  // covers: AC-10, an error arriving while the caret is in a formula is still shown
  it("shows an error that arrives while the caret is inside a formula", () => {
    const { view, handle: ed } = mount(formulaThenError);
    view.dispatch({
      selection: { anchor: formulaThenError.indexOf("$") + 2 },
    });
    ed.setDiagnostics(
      fooError(formulaThenError),
      formulaThenError,
      "notes/a.typ",
      true,
    );
    expect(host?.querySelector(".cm-error-range")).not.toBeNull();
  });
});
