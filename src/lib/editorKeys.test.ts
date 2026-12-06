// @vitest-environment jsdom
import { completionStatus } from "@codemirror/autocomplete";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  ACTION_SPECS,
  DEFAULT_BINDINGS,
  bindingsFor,
  windowActionId,
} from "./actions";
import {
  createEditor,
  type EditorHandle,
  type EditorSuggestBridge,
} from "./editor";
import { checkCombo, comboFromEvent } from "./shortcuts";
import { formatShortcut, type FormatAction } from "./toolbarActions";

// CodeMirror measures with Range rects, which jsdom does not draw.
beforeAll(() => {
  const empty = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    toJSON: () => ({}),
  } as DOMRect;
  Range.prototype.getBoundingClientRect = () => empty;
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: [][Symbol.iterator],
    }) as unknown as DOMRectList;
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const CODES: Record<string, string> = {
  ".": "Period",
  "=": "Equal",
  "\\": "Backslash",
  ",": "Comma",
  "/": "Slash",
  "-": "Minus",
};

function codeOf(key: string): string {
  if (CODES[key]) return CODES[key];
  if (/^[A-Z]$/.test(key)) return `Key${key}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return key;
}

function chordEvent(chord: string, type = "keydown"): KeyboardEvent {
  const parts = chord.split(/\+(?=.)/);
  const key = parts[parts.length - 1] ?? "";
  return new KeyboardEvent(type, {
    key: key === "Space" ? " " : key.length === 1 ? key.toLowerCase() : key,
    code: codeOf(key),
    ctrlKey: parts.includes("Ctrl"),
    altKey: parts.includes("Alt"),
    shiftKey: parts.includes("Shift"),
    bubbles: true,
    cancelable: true,
  });
}

let parent: HTMLElement | null = null;
let handle: EditorHandle | null = null;
const windowSaw: KeyboardEvent[] = [];
const onWindowKey = (event: KeyboardEvent) => windowSaw.push(event);

function mount(
  doc: string,
  options: {
    keys?: Record<string, string>;
    onFormat?: (action: FormatAction) => boolean;
    suggest?: EditorSuggestBridge;
  } = {},
) {
  parent = document.createElement("div");
  document.body.append(parent);
  const changes: string[] = [];
  handle = createEditor(parent, doc, (text) => changes.push(text), {
    keys: bindingsFor(options.keys ?? {}),
    shared: {
      notePath: "",
      pageColor: "white",
      onFormat: options.onFormat,
      suggest: options.suggest,
    },
  });
  window.addEventListener("keydown", onWindowKey);
  return { handle, changes };
}

function press(chord: string): KeyboardEvent {
  const target = parent?.querySelector(".cm-content");
  if (!target) throw new Error("editor not mounted");
  const event = chordEvent(chord);
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  window.removeEventListener("keydown", onWindowKey);
  windowSaw.length = 0;
  handle?.destroy();
  handle = null;
  parent?.remove();
  parent = null;
});

// covers: AC-25, AC-42
describe("editor owned format chords in a real editor", () => {
  const cases: [string, FormatAction, string][] = [
    ["Ctrl+.", "super", "x #super[a] y"],
    ["Ctrl+=", "sub", "x #sub[a] y"],
    ["Ctrl+Shift+H", "highlight", "x #highlight[a] y"],
    ["Ctrl+Alt+F", "footnote", "x #footnote[a] y"],
    ["Ctrl+B", "bold", "x *a* y"],
    ["Ctrl+I", "italic", "x _a_ y"],
  ];

  for (const [chord, action, expected] of cases) {
    it(`${chord} runs ${action} on the selection and keeps it selected`, () => {
      const { handle: editor, changes } = mount("x a y");
      editor.setSelection(2, 3);
      const event = press(chord);
      expect(editor.getText()).toBe(expected);
      expect(changes).toEqual([expected]);
      expect(event.defaultPrevented).toBe(true);
      const place = editor.getPlace();
      expect(editor.getText().slice(place.anchor, place.head)).toBe("a");
    });
  }

  it("takes the wrap off again with a second press of the same chord", () => {
    const { handle: editor } = mount("a");
    editor.setSelection(0, 1);
    press("Ctrl+.");
    expect(editor.getText()).toBe("#super[a]");
    press("Ctrl+.");
    expect(editor.getText()).toBe("a");
    press("Ctrl+.");
    expect(editor.getText()).toBe("#super[a]");
  });

  it("clears formatting on the selection with Ctrl+\\ and changes nothing without one", () => {
    const { handle: editor } = mount("p *a* #sub[2] k");
    editor.setSelection(2, 14);
    press("Ctrl+\\");
    expect(editor.getText()).toBe("p a 2 k");
    editor.setSelection(1, 1);
    press("Ctrl+\\");
    expect(editor.getText()).toBe("p a 2 k");
  });

  it("asks the owner first, and a handled chord makes no edit", () => {
    const onFormat = vi.fn(() => true);
    const { handle: editor, changes } = mount("x a y", { onFormat });
    editor.setSelection(2, 3);
    const event = press("Ctrl+Shift+C");
    expect(onFormat).toHaveBeenCalledWith("color");
    expect(changes).toEqual([]);
    expect(editor.getText()).toBe("x a y");
    // The WebView2 default (the inspector in a dev build) must not run.
    expect(event.defaultPrevented).toBe(true);
  });

  it("falls back to its own edit when the owner declines", () => {
    const onFormat = vi.fn(() => false);
    const { handle: editor } = mount("x a y", { onFormat });
    editor.setSelection(2, 3);
    press("Ctrl+.");
    expect(onFormat).toHaveBeenCalledWith("super");
    expect(editor.getText()).toBe("x #super[a] y");
  });

  it("stops the WebView2 zoom default on Ctrl+=", () => {
    mount("a");
    const event = press("Ctrl+=");
    expect(event.defaultPrevented).toBe(true);
  });

  it("works on a backwards selection", () => {
    const { handle: editor } = mount("x a y");
    editor.setSelection(3, 2);
    press("Ctrl+.");
    expect(editor.getText()).toBe("x #super[a] y");
  });

  it("inserts an empty wrap with the caret inside at a bare caret", () => {
    const { handle: editor } = mount("ab");
    editor.setSelection(1, 1);
    press("Ctrl+.");
    expect(editor.getText()).toBe("a#super[]b");
    expect(editor.getPlace().anchor).toBe(8);
  });

  it("ignores a chord with the Windows key and keys with no combination", () => {
    const { handle: editor } = mount("a");
    editor.setSelection(0, 1);
    const meta = new KeyboardEvent("keydown", {
      key: ".",
      code: "Period",
      ctrlKey: true,
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    parent?.querySelector(".cm-content")?.dispatchEvent(meta);
    expect(editor.getText()).toBe("a");
    const arrow = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      code: "ArrowLeft",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    parent?.querySelector(".cm-content")?.dispatchEvent(arrow);
    expect(editor.getText()).toBe("a");
  });
});

// covers: AC-25 (rebinding), spec 0010 AC-25
describe("rebinding the new chords", () => {
  it("runs the new chord and leaves the old one alone after setKeys", () => {
    const { handle: editor } = mount("x a y");
    editor.setKeys(bindingsFor({ "format:super": "Ctrl+Alt+J" }));
    editor.setSelection(2, 3);
    const old = press("Ctrl+.");
    expect(editor.getText()).toBe("x a y");
    expect(old.defaultPrevented).toBe(false);
    const moved = press("Ctrl+Alt+J");
    expect(editor.getText()).toBe("x #super[a] y");
    expect(moved.defaultPrevented).toBe(true);
  });

  it("stops a removed chord from doing anything", () => {
    const { handle: editor } = mount("x a y");
    editor.setKeys(bindingsFor({ "format:sub": "" }));
    editor.setSelection(2, 3);
    press("Ctrl+=");
    expect(editor.getText()).toBe("x a y");
  });

  it("hands a default chord to another action when a rebind takes it", () => {
    const { handle: editor } = mount("x a y");
    // Subscript takes Ctrl+. from superscript, which is left with none.
    editor.setKeys(bindingsFor({ "format:sub": "Ctrl+." }));
    editor.setSelection(2, 3);
    press("Ctrl+.");
    expect(editor.getText()).toBe("x #sub[a] y");
    // Subscript's old chord is free now and does nothing.
    editor.setSelection(0, 1);
    press("Ctrl+=");
    expect(editor.getText()).toBe("x #sub[a] y");
  });

  it("swallows Ctrl+Z when undo gave the chord up", () => {
    const { handle: editor } = mount("a");
    editor.setSelection(0, 1);
    press("Ctrl+B");
    expect(editor.getText()).toBe("*a*");
    editor.setKeys(bindingsFor({ undo: "" }));
    const event = press("Ctrl+Z");
    expect(event.defaultPrevented).toBe(true);
    expect(editor.getText()).toBe("*a*");
    // The chord that took its place still undoes.
    editor.setKeys(bindingsFor({ undo: "Ctrl+Alt+J" }));
    press("Ctrl+Alt+J");
    expect(editor.getText()).toBe("a");
  });

  // covers: spec 0014 AC-14
  it("opens suggestions on Ctrl+Space and swallows Ctrl+Space when trigger-suggest is cleared or rebound", async () => {
    const suggest: EditorSuggestBridge = {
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
    const waitStatus = async (editor: EditorHandle, want: "active" | null) => {
      const deadline = Date.now() + 1500;
      while (completionStatus(editor.getState()) !== want) {
        if (Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };

    const { handle: editor } = mount("#em", { suggest });
    editor.setSelection(3);
    const defaultPress = press("Ctrl+Space");
    expect(defaultPress.defaultPrevented).toBe(true);
    await waitStatus(editor, "active");
    expect(completionStatus(editor.getState())).toBe("active");
    editor.closeSuggest();
    expect(completionStatus(editor.getState())).toBeNull();

    // Clearing trigger-suggest swallows Ctrl+Space so basicSetup cannot open it.
    editor.setKeys(bindingsFor({ "trigger-suggest": "" }));
    const clearedPress = press("Ctrl+Space");
    expect(clearedPress.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(completionStatus(editor.getState())).toBeNull();

    // Rebinding trigger-suggest swallows Ctrl+Space and opens on the new chord.
    editor.setKeys(bindingsFor({ "trigger-suggest": "Ctrl+Alt+Space" }));
    const oldPress = press("Ctrl+Space");
    expect(oldPress.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(completionStatus(editor.getState())).toBeNull();

    const reboundPress = press("Ctrl+Alt+Space");
    expect(reboundPress.defaultPrevented).toBe(true);
    await waitStatus(editor, "active");
    expect(completionStatus(editor.getState())).toBe("active");
  });
});

// covers: AC-42, AC-25
describe("editor chords never reach the window handler", () => {
  const editorSpecs = ACTION_SPECS.filter((spec) => spec.editor && spec.key);

  it("has an editor owned spec for every chord in the format table", () => {
    const ids = new Set(editorSpecs.map((spec) => spec.id));
    for (const action of Object.keys(formatShortcut)) {
      expect(ids.has(`format:${action}`), action).toBe(true);
    }
  });

  it("matches no window action for any editor owned default", () => {
    for (const spec of editorSpecs) {
      const event = chordEvent(spec.key ?? "");
      expect(comboFromEvent(event), spec.id).toBe(spec.key);
      expect(windowActionId(event), spec.id).toBeNull();
    }
  });

  it("still matches none after the student rebinds an editor action", () => {
    const bindings = bindingsFor({
      "format:super": "Ctrl+Alt+J",
      "format:color": "Ctrl+Shift+Y",
    });
    for (const chord of ["Ctrl+Alt+J", "Ctrl+Shift+Y", "Ctrl+B"]) {
      expect(windowActionId(chordEvent(chord), bindings), chord).toBeNull();
    }
  });

  it("keeps Ctrl+Shift+W with the window, and nothing else shares it", () => {
    expect(windowActionId(chordEvent("Ctrl+Shift+W"))).toBe("reopen-tab");
    const owners = Object.entries(DEFAULT_BINDINGS)
      .filter(([, combo]) => combo === "Ctrl+Shift+W")
      .map(([id]) => id);
    expect(owners).toEqual(["reopen-tab"]);
    // The editor leaves it alone, so the window can run it.
    const { handle: editor } = mount("a");
    editor.setSelection(0, 1);
    const event = press("Ctrl+Shift+W");
    expect(editor.getText()).toBe("a");
    expect(event.defaultPrevented).toBe(false);
  });

  it("keeps Ctrl+, for settings with the window", () => {
    expect(windowActionId(chordEvent("Ctrl+,"))).toBe("settings");
  });

  it("lets every default chord pass the recorder's own check", () => {
    for (const [action, chord] of Object.entries(formatShortcut)) {
      expect(checkCombo(chord), `${action} ${chord}`).toBe("ok");
    }
  });

  it("gives every editor owned chord to exactly one action", () => {
    const seen = new Map<string, string>();
    for (const [id, combo] of Object.entries(DEFAULT_BINDINGS)) {
      if (!combo) continue;
      expect(seen.get(combo), `${combo} for ${id}`).toBeUndefined();
      seen.set(combo, id);
    }
  });
});
