import { EditorState } from "@codemirror/state";
import type { Transaction, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { EDITOR_PREF_DEFAULTS } from "./editorPrefs";
import {
  applyEditorDiagnostics,
  createEditorState,
  editorSnapshot,
  structureResult,
} from "./editor";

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

  it("opens math inside the chip when an arrow would skip it", () => {
    const source = "Przed $x$ po\n";
    const mathFrom = source.indexOf("$");
    const mathTo = source.indexOf("$", mathFrom + 1) + 1;
    const state = createEditorState(source, { rendered: true });
    const next = state.update({ selection: { anchor: mathTo } }).state;
    expect(next.selection.main.head).toBe(mathFrom + 1);
    expect(next.selection.main.anchor).toBe(mathFrom + 1);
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
