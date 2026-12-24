import { describe, expect, it } from "vitest";

import {
  assignShortcut,
  changedCount,
  checkCombo,
  comboFromEvent,
  comboParts,
  effectiveBindings,
  isValidBinding,
  keyOfCode,
  restoreAll,
  restoreShortcut,
  type BindableAction,
} from "./shortcuts";
import { BINDABLE_ACTIONS, bindingsFor } from "./actions";

const press = (
  extra: Partial<{
    key: string;
    code: string;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
  }>,
) => ({
  key: "",
  code: "",
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...extra,
});

const ACTIONS: readonly BindableAction[] = [
  { id: "save", key: "Ctrl+S" },
  { id: "toggle-sidebar", key: "Ctrl+Alt+B" },
  { id: "format:bold", key: "Ctrl+B" },
  { id: "export-pdf", key: "Ctrl+Shift+E" },
  { id: "symbol" },
];

describe("combo from a key press", () => {
  it("builds the canonical text from the physical key", () => {
    expect(
      comboFromEvent(
        press({ ctrlKey: true, altKey: true, code: "KeyB", key: "b" }),
      ),
    ).toBe("Ctrl+Alt+B");
    expect(
      comboFromEvent(
        press({ ctrlKey: true, shiftKey: true, code: "Digit8", key: "*" }),
      ),
    ).toBe("Ctrl+Shift+8");
    expect(
      comboFromEvent(press({ ctrlKey: true, code: "Comma", key: "," })),
    ).toBe("Ctrl+,");
    expect(comboFromEvent(press({ altKey: true, code: "F4", key: "F4" }))).toBe(
      "Alt+F4",
    );
    expect(
      comboFromEvent(press({ ctrlKey: true, code: "Space", key: " " })),
    ).toBe("Ctrl+Space");
    expect(
      comboFromEvent(press({ altKey: true, code: "Enter", key: "Enter" })),
    ).toBe("Alt+Enter");
    expect(
      comboFromEvent(press({ ctrlKey: true, code: "Enter", key: "Enter" })),
    ).toBe("Ctrl+Enter");
  });

  it("refuses keys a shortcut may not use and the Windows key", () => {
    expect(comboFromEvent(press({ ctrlKey: true, code: "ArrowUp" }))).toBe(
      null,
    );
    expect(
      comboFromEvent(press({ ctrlKey: true, metaKey: true, code: "KeyB" })),
    ).toBe(null);
    expect(keyOfCode("F13")).toBe(null);
    expect(keyOfCode("Backquote")).toBe("`");
    expect(keyOfCode("Space")).toBe("Space");
    expect(keyOfCode("Enter")).toBe("Enter");
  });

  it("splits a combo for the key caps, keeping a plus key whole", () => {
    expect(comboParts("Ctrl+Shift+E")).toEqual(["Ctrl", "Shift", "E"]);
    expect(comboParts("Ctrl+,")).toEqual(["Ctrl", ","]);
    expect(comboParts("Ctrl+Space")).toEqual(["Ctrl", "Space"]);
    expect(comboParts("Alt+Enter")).toEqual(["Alt", "Enter"]);
    expect(comboParts("")).toEqual([]);
  });
});

// covers: AC-24 (spec 0010), AC-14 (spec 0015)
describe("combo rules", () => {
  it("needs Ctrl or Alt and the modifiers in order", () => {
    expect(checkCombo("Ctrl+Alt+B")).toBe("ok");
    expect(checkCombo("Ctrl+Space")).toBe("ok");
    expect(checkCombo("Ctrl+Shift+Space")).toBe("ok");
    expect(checkCombo("Ctrl+Alt+Space")).toBe("ok");
    expect(checkCombo("Alt+Enter")).toBe("ok");
    expect(checkCombo("Ctrl+Enter")).toBe("ok");
    expect(checkCombo("Ctrl+Shift+Enter")).toBe("ok");
    expect(checkCombo("Alt+Shift+Enter")).toBe("ok");
    expect(checkCombo("Ctrl+Alt+Enter")).toBe("ok");
    expect(checkCombo("Shift+B")).toBe("needs-modifier");
    expect(checkCombo("B")).toBe("needs-modifier");
    expect(checkCombo("Space")).toBe("needs-modifier");
    expect(checkCombo("Shift+Space")).toBe("needs-modifier");
    expect(checkCombo("Enter")).toBe("needs-modifier");
    expect(checkCombo("Shift+Enter")).toBe("needs-modifier");
    expect(checkCombo("Alt+Ctrl+B")).toBe("invalid");
    expect(checkCombo("Ctrl+Ctrl+B")).toBe("invalid");
    expect(checkCombo("Ctrl+b")).toBe("invalid");
  });

  it("refuses the reserved combinations", () => {
    for (const combo of [
      "Ctrl+C",
      "Ctrl+V",
      "Ctrl+X",
      "Ctrl+A",
      "Alt+F4",
      "Alt+Tab",
      "Alt+Space",
      "Ctrl+Alt+S",
      "Ctrl+Alt+Shift+Z",
      "Ctrl+Alt+L",
    ]) {
      expect(checkCombo(combo), combo).toBe("reserved");
    }
    expect(checkCombo("Ctrl+Shift+C")).toBe("ok");
    expect(checkCombo("Ctrl+Alt+K")).toBe("ok");
    expect(checkCombo("Alt+Shift+Space")).toBe("ok");
  });

  it("accepts an empty value and a well formed id only", () => {
    expect(isValidBinding("save", "")).toBe(true);
    expect(isValidBinding("format:bold", "Ctrl+B")).toBe(true);
    expect(isValidBinding("Save", "Ctrl+B")).toBe(false);
    expect(isValidBinding("save", "S")).toBe(false);
  });
});

// covers: AC-25, AC-26 (spec 0010)
describe("effective bindings", () => {
  it("lays valid overrides over the defaults and ignores bad entries alone", () => {
    const bindings = effectiveBindings(ACTIONS, {
      save: "S",
      "toggle-sidebar": "Ctrl+Alt+J",
      "export-pdf": "",
      "ai:ask": "Ctrl+Alt+I",
    });
    expect(bindings).toEqual({
      save: "Ctrl+S",
      "toggle-sidebar": "Ctrl+Alt+J",
      "format:bold": "Ctrl+B",
      "export-pdf": "",
      symbol: "",
    });
  });

  it("gives a contested combo to the override, then to the earlier action", () => {
    expect(
      effectiveBindings(ACTIONS, { "format:bold": "Ctrl+S" }),
    ).toMatchObject({ save: "", "format:bold": "Ctrl+S" });
    expect(
      effectiveBindings(ACTIONS, {
        "toggle-sidebar": "Ctrl+Alt+J",
        "export-pdf": "Ctrl+Alt+J",
      }),
    ).toMatchObject({ "toggle-sidebar": "Ctrl+Alt+J", "export-pdf": "" });
  });
});

// covers: AC-23, AC-24, AC-26 (spec 0010)
describe("shortcut edits", () => {
  it("moves a combo from the action that had it and names that action", () => {
    const result = assignShortcut(
      ACTIONS,
      { "ai:ask": "Ctrl+Alt+I" },
      "format:bold",
      "Ctrl+Alt+B",
    );
    expect(result.movedFrom).toBe("toggle-sidebar");
    expect(result.keys).toEqual({
      "ai:ask": "Ctrl+Alt+I",
      "toggle-sidebar": "",
      "format:bold": "Ctrl+Alt+B",
    });
  });

  it("drops an override that only repeats the default", () => {
    const result = assignShortcut(
      ACTIONS,
      { save: "Ctrl+Alt+J" },
      "save",
      "Ctrl+S",
    );
    expect(result).toEqual({ keys: {}, movedFrom: null });
  });

  // covers: spec 0027 criterion 4
  it("binds Ctrl+Alt+K to another action and keeps a stored view-source entry", () => {
    const result = assignShortcut(
      BINDABLE_ACTIONS,
      { "view-source": "Ctrl+Alt+K" },
      "toggle-sidebar",
      "Ctrl+Alt+K",
    );
    expect(result).toEqual({
      keys: {
        "view-source": "Ctrl+Alt+K",
        "toggle-sidebar": "Ctrl+Alt+K",
      },
      movedFrom: null,
    });
    expect(bindingsFor(result.keys)["toggle-sidebar"]).toBe("Ctrl+Alt+K");
  });

  it("removes a shortcut with an empty value", () => {
    const result = assignShortcut(ACTIONS, {}, "save", "");
    expect(result).toEqual({ keys: { save: "" }, movedFrom: null });
    expect(assignShortcut(ACTIONS, {}, "symbol", "").keys).toEqual({});
  });

  it("restores one default and takes it back from whoever holds it", () => {
    const result = restoreShortcut(
      ACTIONS,
      { save: "Ctrl+Alt+J", "format:bold": "Ctrl+S", "ai:x": "Ctrl+Alt+I" },
      "save",
    );
    expect(result.movedFrom).toBe("format:bold");
    expect(result.keys).toEqual({ "format:bold": "", "ai:x": "Ctrl+Alt+I" });
  });

  it("restores everything but keeps ids the app does not know", () => {
    const overrides = {
      save: "Ctrl+Alt+J",
      "export-pdf": "",
      "ai:ask": "Ctrl+Alt+I",
    };
    expect(changedCount(ACTIONS, overrides)).toBe(2);
    expect(restoreAll(ACTIONS, overrides)).toEqual({ "ai:ask": "Ctrl+Alt+I" });
  });
});
