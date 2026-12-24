import { describe, expect, it } from "vitest";

import {
  ACTION_SPECS,
  BINDABLE_ACTIONS,
  DEFAULT_BINDINGS,
  bindingsFor,
  editorKeyTable,
  folderNotes,
  formatOf,
  goToItems,
  paletteCommands,
  shortcutRows,
  windowActionId,
  type ActionGroup,
  type LabelKey,
} from "./actions";
import { fuzzyScore, rankByFuzzy } from "./ui/fold";
import { formatShortcut } from "./toolbarActions";
import { checkCombo } from "./shortcuts";

const key = (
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

describe("action registry", () => {
  it("gives every real action one id and keeps editor chords off the window", () => {
    const ids = ACTION_SPECS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(windowActionId(key({ ctrlKey: true, code: "KeyB", key: "b" }))).toBe(
      null,
    );
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "Digit1", key: "1" }),
      ),
    ).toBe(null);
    expect(windowActionId(key({ key: "F1", code: "F1" }))).toBe("show-palette");
    expect(
      windowActionId(
        key({ ctrlKey: true, shiftKey: true, code: "KeyP", key: "P" }),
      ),
    ).toBe("show-palette");
    expect(windowActionId(key({ ctrlKey: true, code: "KeyP", key: "p" }))).toBe(
      "go-to-note",
    );
    expect(
      windowActionId(key({ ctrlKey: true, code: "Slash", key: "/" })),
    ).toBe("show-shortcuts");
    expect(
      windowActionId(key({ ctrlKey: true, shiftKey: true, key: "/" })),
    ).toBe("show-shortcuts");
    expect(
      windowActionId(key({ ctrlKey: true, code: "Backslash", key: "\\" })),
    ).toBe(null);
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyB", key: "b" }),
      ),
    ).toBe("toggle-sidebar");
    expect(windowActionId(key({ ctrlKey: true, code: "KeyJ", key: "j" }))).toBe(
      "toggle-problems",
    );
  });

  // covers: AC-27 (spec 0010)
  it("follows the default shortcut table", () => {
    expect(DEFAULT_BINDINGS).toMatchObject({
      settings: "Ctrl+,",
      "toggle-sidebar": "Ctrl+Alt+B",
      "export-pdf": "Ctrl+Shift+E",
      "search-notes": "Ctrl+Shift+F",
      "view-split": "Ctrl+Alt+D",
      "view-page": "Ctrl+Alt+R",
      "format:bullet": "Ctrl+Shift+8",
      "format:numbered": "Ctrl+Shift+7",
      "save-as": "Ctrl+Shift+S",
    });
    const combos = Object.values(DEFAULT_BINDINGS).filter(Boolean);
    expect(new Set(combos).size).toBe(combos.length);
    for (const spec of BINDABLE_ACTIONS) {
      expect(DEFAULT_BINDINGS[spec.id]).toBe(spec.key ?? "");
    }
  });

  // covers: spec 0011 AC-25, AC-27, AC-42
  it("gives the new format actions editor owned defaults off reserved chords", () => {
    const table = editorKeyTable(bindingsFor({}));
    expect(table.get("Ctrl+.")).toBe("super");
    expect(table.get("Ctrl+=")).toBe("sub");
    expect(table.get("Ctrl+Shift+H")).toBe("highlight");
    expect(table.get("Ctrl+Shift+C")).toBe("color");
    expect(table.get("Ctrl+\\")).toBe("clear");
    expect(table.get("Ctrl+Alt+F")).toBe("footnote");
    expect(DEFAULT_BINDINGS.settings).toBe("Ctrl+,");
    for (const combo of [
      "Ctrl+.",
      "Ctrl+=",
      "Ctrl+Shift+H",
      "Ctrl+Shift+C",
      "Ctrl+\\",
      "Ctrl+Alt+F",
    ]) {
      expect(
        windowActionId(
          key({
            ctrlKey: true,
            shiftKey: combo.includes("Shift"),
            altKey: combo.includes("Alt"),
            code:
              {
                ".": "Period",
                "=": "Equal",
                "\\": "Backslash",
                H: "KeyH",
                C: "KeyC",
                F: "KeyF",
              }[combo.slice(-1)] ?? "",
          }),
        ),
      ).toBe(null);
    }
  });

  // covers: AC-25 (spec 0010)
  it("matches window keys against the effective bindings", () => {
    const bindings = bindingsFor({
      "toggle-sidebar": "Ctrl+Alt+J",
      "export-pdf": "",
    });
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyJ", key: "j" }),
        bindings,
      ),
    ).toBe("toggle-sidebar");
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyB", key: "b" }),
        bindings,
      ),
    ).toBe(null);
    expect(
      windowActionId(
        key({ ctrlKey: true, shiftKey: true, code: "KeyE", key: "E" }),
        bindings,
      ),
    ).toBe(null);
    // A layout that types another letter on the same key still matches.
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyJ", key: "x" }),
        bindings,
      ),
    ).toBe("toggle-sidebar");
  });

  // covers: AC-25 (spec 0010)
  it("hands editor owned shortcuts to the editor keymap only", () => {
    const bindings = bindingsFor({ "format:bold": "Ctrl+Alt+B" });
    const table = editorKeyTable(bindings);
    expect(table.get("Ctrl+Alt+B")).toBe("bold");
    expect(table.has("Ctrl+B")).toBe(false);
    expect(table.get("Ctrl+Z")).toBe("undo");
    expect(bindings["toggle-sidebar"]).toBe("");
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyB", key: "b" }),
        bindings,
      ),
    ).toBe(null);
  });

  // covers: AC-1, AC-27 (spec 0010)
  it("opens settings on Ctrl+, and has no appearance action", () => {
    expect(
      windowActionId(key({ ctrlKey: true, code: "Comma", key: "," })),
    ).toBe("settings");
    expect(windowActionId(key({ code: "Comma", key: "," }))).toBe(null);
    expect(
      windowActionId(
        key({ ctrlKey: true, shiftKey: true, code: "Comma", key: "<" }),
      ),
    ).toBe(null);
    const ids = ACTION_SPECS.map((spec) => spec.id);
    expect(ids).toContain("settings");
    expect(ids).not.toContain("appearance");
    const settings = ACTION_SPECS.find((spec) => spec.id === "settings");
    expect(settings?.key).toBe("Ctrl+,");
  });

  // covers: spec 0027 criterion 1
  it("offers only the Page and Split views and leaves Ctrl+Alt+K free", () => {
    const labels = new Proxy({} as Record<LabelKey, string>, {
      get: (_, name) => String(name),
    });
    const groups = new Proxy({} as Record<ActionGroup, string>, {
      get: (_, name) => String(name),
    });
    const views = (ids: string[]) => ids.filter((id) => id.startsWith("view-"));
    expect(views(ACTION_SPECS.map((spec) => spec.id))).toEqual([
      "view-page",
      "view-split",
    ]);
    expect(
      views(paletteCommands(labels, groups).map((entry) => entry.id)),
    ).toEqual(["view-page", "view-split"]);
    expect(views(shortcutRows().map((entry) => entry.id))).toEqual([
      "view-page",
      "view-split",
    ]);
    expect(
      windowActionId(
        key({ ctrlKey: true, altKey: true, code: "KeyK", key: "k" }),
      ),
    ).toBe(null);
  });

  it("puts the same shortcuts on the sheet and the formatting toolbar", () => {
    const rows = shortcutRows();
    expect(rows.some((row) => row.shortcut.join("+") === "F1")).toBe(true);
    expect(rows.some((row) => row.shortcut.join("+") === "Ctrl+Shift+P")).toBe(
      true,
    );
    for (const spec of ACTION_SPECS) {
      if (!spec.format) continue;
      expect(spec.key).toBe(formatShortcut[spec.format]);
      expect(formatOf(spec.id)).toBe(spec.format);
    }
    const labels = Object.fromEntries(
      ACTION_SPECS.map((spec) => [spec.labelKey, spec.labelKey]),
    ) as Record<LabelKey, string>;
    const groups = {
      file: "File",
      edit: "Edit",
      view: "View",
      format: "Format",
      settings: "Settings",
    } as Record<ActionGroup, string>;
    const commands = paletteCommands(labels, groups);
    const moved = paletteCommands(
      labels,
      groups,
      bindingsFor({ "format:bold": "Ctrl+Alt+J" }),
    );
    expect(
      moved.find((command) => command.id === "format:bold")?.shortcut,
    ).toEqual(["Ctrl", "Alt", "J"]);
    expect(
      shortcutRows(bindingsFor({ "format:bold": "" })).some(
        (row) => row.id === "format:bold",
      ),
    ).toBe(false);
    expect(commands.some((command) => command.id === "show-palette")).toBe(
      false,
    );
    expect(commands.some((command) => command.id === "format:bold")).toBe(true);
    expect(commands.map((command) => command.id)).not.toContain(
      "format:missing",
    );
  });
});

describe("fuzzy filter", () => {
  it("folds Polish and ranks a prefix above a subsequence", () => {
    expect(fuzzyScore("Całka", "calka")).toBeGreaterThan(0);
    expect(fuzzyScore("Pogrubienie", "pog")).toBeGreaterThan(
      fuzzyScore("Pogrubienie", "prg"),
    );
    expect(fuzzyScore("Notatka", "xyz")).toBe(0);
    const ranked = rankByFuzzy(
      ["Nowa notatka", "Otwórz notatkę", "Pogrubienie"],
      "not",
      (label) => label,
    );
    expect(ranked[0]).toBe("Nowa notatka");
    expect(ranked).toContain("Otwórz notatkę");
    expect(ranked).not.toContain("Pogrubienie");
  });

  it("keeps the registry order when the query is empty", () => {
    const labels = ["Zapisz", "Otwórz", "Zamknij"];
    expect(rankByFuzzy(labels, "  ", (label) => label)).toEqual(labels);
  });
});

describe("go to note", () => {
  it("lists open tabs, then recents and folder notes that are not already open", () => {
    const items = goToItems(
      [{ id: 4, title: "Wykład", key: "C:/Notes/week/a.typ" }],
      ["C:/Notes/week/a.typ", "C:/Desk/loose.typ"],
      folderNotes([
        {
          kind: "folder",
          path: "week",
          name: "week",
          children: [
            { kind: "note", path: "week/a.typ", name: "a.typ", children: [] },
          ],
        },
        { kind: "note", path: "b.typ", name: "b.typ", children: [] },
      ]),
      { tabs: "Open", recent: "Recent", folder: "Folder" },
    );
    expect(items.map((item) => item.label)).toEqual([
      "Wykład",
      "loose.typ",
      "b.typ",
    ]);
    expect(items.map((item) => item.group)).toEqual([
      "Open",
      "Recent",
      "Folder",
    ]);
    expect(items[1]?.id).toBe(
      `path:${encodeURIComponent("C:/Desk/loose.typ")}`,
    );
  });
});

// covers: spec 0013 AC-14
describe("the insert-symbol action", () => {
  const ctrlAltM = key({ ctrlKey: true, altKey: true, code: "KeyM", key: "m" });

  it("is a window action on Ctrl+Alt+M in the format group", () => {
    const spec = ACTION_SPECS.find((entry) => entry.id === "insert-symbol");
    expect(spec).toMatchObject({
      labelKey: "insert_symbol",
      group: "format",
      icon: "symbol",
      key: "Ctrl+Alt+M",
    });
    expect(spec?.editor).toBeUndefined();
    expect(spec?.keyless).toBeUndefined();
    expect(DEFAULT_BINDINGS["insert-symbol"]).toBe("Ctrl+Alt+M");
    expect(windowActionId(ctrlAltM)).toBe("insert-symbol");
    expect(editorKeyTable().has("Ctrl+Alt+M")).toBe(false);
  });

  it("collides with no default and is not a reserved chord", () => {
    const owners = Object.entries(DEFAULT_BINDINGS).filter(
      ([, combo]) => combo === "Ctrl+Alt+M",
    );
    expect(owners).toEqual([["insert-symbol", "Ctrl+Alt+M"]]);
    expect(checkCombo("Ctrl+Alt+M")).toBe("ok");
    expect(DEFAULT_BINDINGS["save-as"]).toBe("Ctrl+Shift+S");
  });

  it("follows a keys override and stops when cleared", () => {
    const moved = bindingsFor({ "insert-symbol": "Ctrl+Shift+Y" });
    expect(windowActionId(ctrlAltM, moved)).toBe(null);
    expect(
      windowActionId(
        key({ ctrlKey: true, shiftKey: true, code: "KeyY", key: "Y" }),
        moved,
      ),
    ).toBe("insert-symbol");
    const cleared = bindingsFor({ "insert-symbol": "" });
    expect(windowActionId(ctrlAltM, cleared)).toBe(null);
    expect(
      shortcutRows(cleared).some((row) => row.id === "insert-symbol"),
    ).toBe(false);
  });

  it("shows in the palette and on the shortcut sheet", () => {
    const labels = new Proxy({} as Record<LabelKey, string>, {
      get: (_, name) => String(name),
    });
    const groups = new Proxy({} as Record<ActionGroup, string>, {
      get: (_, name) => String(name),
    });
    const item = paletteCommands(labels, groups).find(
      (entry) => entry.id === "insert-symbol",
    );
    expect(item).toMatchObject({
      label: "insert_symbol",
      icon: "symbol",
      group: "format",
      shortcut: ["Ctrl", "Alt", "M"],
    });
    const row = shortcutRows().find((entry) => entry.id === "insert-symbol");
    expect(row?.shortcut).toEqual(["Ctrl", "Alt", "M"]);
  });
});

// covers: spec 0014 AC-13, AC-14
describe("the trigger-suggest action", () => {
  const ctrlSpace = key({ ctrlKey: true, code: "Space", key: " " });

  it("is an editor action on Ctrl+Space in the edit group", () => {
    const spec = ACTION_SPECS.find((entry) => entry.id === "trigger-suggest");
    expect(spec).toMatchObject({
      labelKey: "trigger_suggest",
      group: "edit",
      icon: "code",
      key: "Ctrl+Space",
      editor: true,
    });
    expect(DEFAULT_BINDINGS["trigger-suggest"]).toBe("Ctrl+Space");
    expect(windowActionId(ctrlSpace)).toBeNull();
    expect(editorKeyTable().get("Ctrl+Space")).toBe("trigger-suggest");
  });

  it("shows in the palette and on the shortcut sheet and follows rebinding", () => {
    const labels = new Proxy({} as Record<LabelKey, string>, {
      get: (_, name) => String(name),
    });
    const groups = new Proxy({} as Record<ActionGroup, string>, {
      get: (_, name) => String(name),
    });
    const item = paletteCommands(labels, groups).find(
      (entry) => entry.id === "trigger-suggest",
    );
    expect(item).toMatchObject({
      label: "trigger_suggest",
      icon: "code",
      group: "edit",
      shortcut: ["Ctrl", "Space"],
    });
    expect(
      shortcutRows().find((entry) => entry.id === "trigger-suggest")?.shortcut,
    ).toEqual(["Ctrl", "Space"]);

    const moved = bindingsFor({ "trigger-suggest": "Ctrl+Alt+Space" });
    expect(editorKeyTable(moved).has("Ctrl+Space")).toBe(false);
    expect(editorKeyTable(moved).get("Ctrl+Alt+Space")).toBe("trigger-suggest");

    const cleared = bindingsFor({ "trigger-suggest": "" });
    expect(editorKeyTable(cleared).has("Ctrl+Space")).toBe(false);
    expect(
      shortcutRows(cleared).some((entry) => entry.id === "trigger-suggest"),
    ).toBe(false);
  });
});

// covers: spec 0015 AC-11, AC-14
describe("the spell-fix action", () => {
  const altEnter = key({ altKey: true, code: "Enter", key: "Enter" });

  it("is an editor action on Alt+Enter in the edit group", () => {
    const spec = ACTION_SPECS.find((entry) => entry.id === "spell-fix");
    expect(spec).toMatchObject({
      labelKey: "spell_fix",
      group: "edit",
      icon: "check",
      key: "Alt+Enter",
      editor: true,
    });
    expect(DEFAULT_BINDINGS["spell-fix"]).toBe("Alt+Enter");
    expect(windowActionId(altEnter)).toBeNull();
    expect(editorKeyTable().get("Alt+Enter")).toBe("spell-fix");
  });

  it("shows in the palette and on the shortcut sheet and follows rebinding", () => {
    const labels = new Proxy({} as Record<LabelKey, string>, {
      get: (_, name) => String(name),
    });
    const groups = new Proxy({} as Record<ActionGroup, string>, {
      get: (_, name) => String(name),
    });
    const item = paletteCommands(labels, groups).find(
      (entry) => entry.id === "spell-fix",
    );
    expect(item).toMatchObject({
      label: "spell_fix",
      icon: "check",
      group: "edit",
      shortcut: ["Alt", "Enter"],
    });
    expect(
      shortcutRows().find((entry) => entry.id === "spell-fix")?.shortcut,
    ).toEqual(["Alt", "Enter"]);

    const moved = bindingsFor({ "spell-fix": "Ctrl+Enter" });
    expect(editorKeyTable(moved).has("Alt+Enter")).toBe(false);
    expect(editorKeyTable(moved).get("Ctrl+Enter")).toBe("spell-fix");

    const cleared = bindingsFor({ "spell-fix": "" });
    expect(editorKeyTable(cleared).has("Alt+Enter")).toBe(false);
    expect(
      shortcutRows(cleared).some((entry) => entry.id === "spell-fix"),
    ).toBe(false);
  });
});
