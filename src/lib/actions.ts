/** One list of real actions. The palette and the shortcut sheet both read it. */

import {
  comboFromEvent,
  comboParts,
  effectiveBindings,
  type Bindings,
  type KeySnapshot,
} from "./shortcuts";
import { fileName, pathsMatch } from "./tabs";
import type { FormatAction } from "./toolbarActions";
import { formatShortcut } from "./toolbarActions";
import type { IconId } from "./ui/icons";
import type { CommandItem } from "./ui/types";

export type ActionGroup = "file" | "edit" | "view" | "format" | "settings";

export type LabelKey =
  | "new_note"
  | "open_note"
  | "open_folder"
  | "menu_close_folder"
  | "save_note"
  | "save_as"
  | "tab_close"
  | "tabs_reopen"
  | "export_pdf"
  | "action_manage_tags"
  | "action_go_to_line"
  | "undo"
  | "redo"
  | "trigger_suggest"
  | "spell_fix"
  | "next_tab"
  | "previous_tab"
  | "toggle_sidebar"
  | "toggle_problems"
  | "toggle_ui_style"
  | "sb_start"
  | "view_page"
  | "view_source_mode"
  | "view_split_mode"
  | "search_label"
  | "show_shortcuts"
  | "palette_label"
  | "go_note_label"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "inline_code"
  | "bullet_list"
  | "numbered_list"
  | "quote"
  | "inline_math"
  | "block_math"
  | "code_block"
  | "insert_link"
  | "insert_table"
  | "insert_image"
  | "insert_symbol"
  | "body_text"
  | "heading_1"
  | "heading_2"
  | "heading_3"
  | "fmt_super"
  | "fmt_sub"
  | "fmt_highlight"
  | "fmt_color"
  | "fmt_clear"
  | "fmt_term"
  | "fmt_indent"
  | "fmt_outdent"
  | "fmt_align_left"
  | "fmt_align_center"
  | "fmt_align_right"
  | "fmt_align_justify"
  | "fmt_footnote"
  | "fmt_pagebreak"
  | "fmt_outline"
  | "fmt_date"
  | "settings_label"
  | "theme_system"
  | "theme_light"
  | "theme_dark"
  | "cycle_theme"
  | "page_white"
  | "page_beige"
  | "page_graphite"
  | "page_oled"
  | "language_pl"
  | "language_en";

export type { KeySnapshot } from "./shortcuts";

export type ActionSpec = {
  id: string;
  labelKey: LabelKey;
  group: ActionGroup;
  icon?: IconId;
  /** The default shortcut, canonical (`Ctrl+Shift+E`). The `keys` setting overrides it. */
  key?: string;
  /** A fixed second way to press the same action, shown on the sheet. */
  extraKey?: string;
  /** On the sheet, not in the command list. */
  sheetOnly?: boolean;
  /** A settings choice for the palette. It never takes a shortcut. */
  keyless?: boolean;
  /** The editor keymap owns this action's shortcut. The window leaves it alone. */
  editor?: boolean;
  format?: FormatAction;
  mark?: string;
};

const formatSpec = (
  action: FormatAction,
  labelKey: LabelKey,
  icon: IconId,
  mark: string,
): ActionSpec => ({
  id: `format:${action}`,
  labelKey,
  group: "format",
  icon,
  key: formatShortcut[action],
  editor: true,
  format: action,
  mark,
});

export const ACTION_SPECS: readonly ActionSpec[] = [
  {
    id: "new-note",
    labelKey: "new_note",
    group: "file",
    icon: "plus",
    key: "Ctrl+N",
  },
  {
    id: "open-note",
    labelKey: "open_note",
    group: "file",
    icon: "note",
    key: "Ctrl+O",
  },
  {
    id: "open-folder",
    labelKey: "open_folder",
    group: "file",
    icon: "openFolder",
    key: "Ctrl+Shift+O",
  },
  {
    id: "close-folder",
    labelKey: "menu_close_folder",
    group: "file",
    icon: "folder",
    keyless: true,
  },
  {
    id: "save",
    labelKey: "save_note",
    group: "file",
    icon: "save",
    key: "Ctrl+S",
  },
  {
    id: "save-as",
    labelKey: "save_as",
    group: "file",
    icon: "save",
    key: "Ctrl+Shift+S",
  },
  {
    id: "close-tab",
    labelKey: "tab_close",
    group: "file",
    icon: "close",
    key: "Ctrl+W",
  },
  {
    id: "reopen-tab",
    labelKey: "tabs_reopen",
    group: "file",
    icon: "note",
    key: "Ctrl+Shift+W",
  },
  {
    id: "export-pdf",
    labelKey: "export_pdf",
    group: "file",
    icon: "export",
    key: "Ctrl+Shift+E",
  },
  {
    id: "manage-tags",
    labelKey: "action_manage_tags",
    group: "file",
    icon: "tag",
  },
  {
    id: "undo",
    labelKey: "undo",
    group: "edit",
    icon: "undo",
    key: "Ctrl+Z",
    editor: true,
  },
  {
    id: "redo",
    labelKey: "redo",
    group: "edit",
    icon: "redo",
    key: "Ctrl+Y",
    editor: true,
  },
  {
    id: "trigger-suggest",
    labelKey: "trigger_suggest",
    group: "edit",
    icon: "code",
    key: "Ctrl+Space",
    editor: true,
  },
  {
    id: "spell-fix",
    labelKey: "spell_fix",
    group: "edit",
    icon: "check",
    key: "Alt+Enter",
    editor: true,
  },
  {
    id: "next-tab",
    labelKey: "next_tab",
    group: "view",
    icon: "chevronRight",
    key: "Ctrl+Tab",
  },
  {
    id: "previous-tab",
    labelKey: "previous_tab",
    group: "view",
    icon: "chevronDown",
    key: "Ctrl+Shift+Tab",
  },
  {
    id: "toggle-sidebar",
    labelKey: "toggle_sidebar",
    group: "view",
    icon: "panel",
    key: "Ctrl+Alt+B",
  },
  {
    id: "toggle-problems",
    labelKey: "toggle_problems",
    group: "view",
    icon: "warning",
    key: "Ctrl+J",
  },
  {
    id: "toggle-ui-style",
    labelKey: "toggle_ui_style",
    group: "view",
    icon: "palette",
    keyless: true,
  },
  {
    // The start page has no chord. The sidebar button and the palette run it.
    id: "show-start",
    labelKey: "sb_start",
    group: "view",
    icon: "home",
    keyless: true,
  },
  {
    id: "view-page",
    labelKey: "view_page",
    group: "view",
    icon: "page",
    key: "Ctrl+Alt+R",
  },
  {
    id: "view-source",
    labelKey: "view_source_mode",
    group: "view",
    icon: "code",
    key: "Ctrl+Alt+K",
  },
  {
    id: "view-split",
    labelKey: "view_split_mode",
    group: "view",
    icon: "split",
    key: "Ctrl+Alt+D",
  },
  {
    id: "search-notes",
    labelKey: "search_label",
    group: "view",
    icon: "search",
    key: "Ctrl+Shift+F",
  },
  {
    id: "go-to-note",
    labelKey: "go_note_label",
    group: "view",
    icon: "note",
    key: "Ctrl+P",
  },
  {
    id: "go-to-line",
    labelKey: "action_go_to_line",
    group: "view",
    icon: "lineNum",
    key: "Ctrl+G",
  },
  {
    id: "show-palette",
    labelKey: "palette_label",
    group: "view",
    icon: "search",
    key: "Ctrl+Shift+P",
    extraKey: "F1",
    sheetOnly: true,
  },
  {
    id: "show-shortcuts",
    labelKey: "show_shortcuts",
    group: "view",
    icon: "settings",
    key: "Ctrl+/",
  },
  formatSpec("bold", "bold", "bold", "*…*"),
  formatSpec("italic", "italic", "italic", "_…_"),
  formatSpec("underline", "underline", "underline", "#underline[…]"),
  formatSpec("strike", "strike", "strike", "#strike[…]"),
  formatSpec("code", "inline_code", "code", "`…`"),
  formatSpec("bullet", "bullet_list", "bulletList", "- "),
  formatSpec("numbered", "numbered_list", "numberedList", "+ "),
  formatSpec("quote", "quote", "quote", "#quote[…]"),
  formatSpec("heading-0", "body_text", "heading", ""),
  formatSpec("heading-1", "heading_1", "heading", "= "),
  formatSpec("heading-2", "heading_2", "heading", "== "),
  formatSpec("heading-3", "heading_3", "heading", "=== "),
  formatSpec("math-inline", "inline_math", "inlineMath", "$…$"),
  formatSpec("math-block", "block_math", "blockMath", "$ … $"),
  formatSpec("code-block", "code_block", "codeBlock", "```"),
  formatSpec("link", "insert_link", "link", "#link(…)"),
  formatSpec("table", "insert_table", "table", "#table"),
  formatSpec("super", "fmt_super", "superscript", "#super[…]"),
  formatSpec("sub", "fmt_sub", "subscript", "#sub[…]"),
  formatSpec("highlight", "fmt_highlight", "highlight", "#highlight[…]"),
  formatSpec("color", "fmt_color", "textColor", "#text(fill: …)"),
  formatSpec("clear", "fmt_clear", "eraser", ""),
  formatSpec("term", "fmt_term", "termList", "/ "),
  formatSpec("indent", "fmt_indent", "indent", ""),
  formatSpec("outdent", "fmt_outdent", "outdent", ""),
  formatSpec("align-left", "fmt_align_left", "align", ""),
  formatSpec(
    "align-center",
    "fmt_align_center",
    "alignCenter",
    "#align(center)",
  ),
  formatSpec("align-right", "fmt_align_right", "alignRight", "#align(right)"),
  formatSpec(
    "justify",
    "fmt_align_justify",
    "alignJustify",
    "#set par(justify: true)",
  ),
  formatSpec("footnote", "fmt_footnote", "footnote", "#footnote[…]"),
  formatSpec("pagebreak", "fmt_pagebreak", "pagebreak", "#pagebreak()"),
  formatSpec("outline", "fmt_outline", "bulletList", "#outline()"),
  formatSpec("date", "fmt_date", "clock", ""),
  {
    id: "insert-image",
    labelKey: "insert_image",
    group: "format",
    icon: "image",
  },
  {
    // Window owned: it opens the symbol dialog (spec 0013, AC-14).
    id: "insert-symbol",
    labelKey: "insert_symbol",
    group: "format",
    icon: "symbol",
    key: "Ctrl+Alt+M",
  },
  {
    id: "settings",
    labelKey: "settings_label",
    group: "settings",
    icon: "settings",
    key: "Ctrl+,",
  },
  {
    id: "theme-system",
    labelKey: "theme_system",
    group: "settings",
    icon: "settings",
    keyless: true,
  },
  {
    id: "theme-light",
    labelKey: "theme_light",
    group: "settings",
    icon: "light",
    keyless: true,
  },
  {
    id: "theme-dark",
    labelKey: "theme_dark",
    group: "settings",
    icon: "dark",
    keyless: true,
  },
  {
    id: "cycle-theme",
    labelKey: "cycle_theme",
    group: "settings",
    icon: "monitor",
    keyless: true,
  },
  {
    id: "page-white",
    labelKey: "page_white",
    group: "settings",
    icon: "page",
    keyless: true,
  },
  {
    id: "page-beige",
    labelKey: "page_beige",
    group: "settings",
    icon: "page",
    keyless: true,
  },
  {
    id: "page-graphite",
    labelKey: "page_graphite",
    group: "settings",
    icon: "page",
    keyless: true,
  },
  {
    id: "page-oled",
    labelKey: "page_oled",
    group: "settings",
    icon: "page",
    keyless: true,
  },
  {
    id: "language-pl",
    labelKey: "language_pl",
    group: "settings",
    icon: "settings",
    keyless: true,
  },
  {
    id: "language-en",
    labelKey: "language_en",
    group: "settings",
    icon: "settings",
    keyless: true,
  },
];

/** Every action that has or may have a shortcut, in list order. */
export const BINDABLE_ACTIONS: readonly ActionSpec[] = ACTION_SPECS.filter(
  (spec) => !spec.keyless,
);

/** The default table, with no `keys` overrides. */
export const DEFAULT_BINDINGS: Bindings = effectiveBindings(
  BINDABLE_ACTIONS,
  {},
);

/** The shortcuts in force: the valid `keys` overrides over the default table. */
export function bindingsFor(overrides: Bindings | undefined): Bindings {
  return effectiveBindings(BINDABLE_ACTIONS, overrides ?? {});
}

/** What a `Kbd` shows for an action now. Empty when it has none. */
export function shortcutOf(
  id: string,
  bindings: Bindings = DEFAULT_BINDINGS,
): string[] {
  return comboParts(bindings[id] ?? "");
}

/** The window owned action a key press runs, or null. */
export function windowActionId(
  event: KeySnapshot,
  bindings: Bindings = DEFAULT_BINDINGS,
): string | null {
  if (event.metaKey) return null;
  const plain = !event.ctrlKey && !event.altKey && !event.shiftKey;
  if (plain && event.key === "F1") return "show-palette";
  const combo = comboFromEvent(event);
  if (combo) {
    for (const spec of BINDABLE_ACTIONS) {
      if (!spec.editor && bindings[spec.id] === combo) return spec.id;
    }
  }
  // A layout that types `/` with Shift still opens the sheet on Ctrl+/.
  if (
    event.ctrlKey &&
    !event.altKey &&
    event.key === "/" &&
    bindings["show-shortcuts"] === "Ctrl+/"
  ) {
    return "show-shortcuts";
  }
  return null;
}

/** What the editor keymap runs for one action. */
export type EditorCommand =
  FormatAction | "undo" | "redo" | "trigger-suggest" | "spell-fix";

/** Each editor owned combination and what it runs. */
export function editorKeyTable(
  bindings: Bindings = DEFAULT_BINDINGS,
): Map<string, EditorCommand> {
  const table = new Map<string, EditorCommand>();
  for (const spec of BINDABLE_ACTIONS) {
    const combo = bindings[spec.id];
    if (!spec.editor || !combo) continue;
    if (spec.format) table.set(combo, spec.format);
    else if (
      spec.id === "undo" ||
      spec.id === "redo" ||
      spec.id === "trigger-suggest" ||
      spec.id === "spell-fix"
    )
      table.set(combo, spec.id);
  }
  return table;
}

/**
 * Combinations CodeMirror's own history and autocomplete keymaps answer.
 * When undo, redo, or trigger-suggest no longer owns one of them, the
 * editor swallows it, so a removed or rebound shortcut really stops working.
 */
export const HISTORY_DEFAULTS: readonly string[] = [
  "Ctrl+Z",
  "Ctrl+Y",
  "Ctrl+Space",
];

export function formatOf(id: string): FormatAction | null {
  return ACTION_SPECS.find((spec) => spec.id === id)?.format ?? null;
}

export function paletteCommands(
  labels: Record<LabelKey, string>,
  groups: Record<ActionGroup, string>,
  bindings: Bindings = DEFAULT_BINDINGS,
): CommandItem[] {
  return ACTION_SPECS.filter((spec) => !spec.sheetOnly).map((spec) => {
    const shortcut = shortcutOf(spec.id, bindings);
    return {
      id: spec.id,
      label: labels[spec.labelKey],
      icon: spec.icon,
      shortcut: shortcut.length > 0 ? shortcut : undefined,
      group: groups[spec.group],
    };
  });
}

export type ShortcutRow = {
  id: string;
  labelKey: LabelKey;
  group: ActionGroup;
  shortcut: readonly string[];
  mark?: string;
};

export function shortcutRows(
  bindings: Bindings = DEFAULT_BINDINGS,
): ShortcutRow[] {
  const rows: ShortcutRow[] = [];
  for (const spec of ACTION_SPECS) {
    const shortcut = shortcutOf(spec.id, bindings);
    if (shortcut.length > 0) {
      rows.push({
        id: spec.id,
        labelKey: spec.labelKey,
        group: spec.group,
        shortcut,
        mark: spec.mark,
      });
    }
    if (spec.extraKey) {
      rows.push({
        id: `${spec.id}:extra`,
        labelKey: spec.labelKey,
        group: spec.group,
        shortcut: comboParts(spec.extraKey),
        mark: spec.mark,
      });
    }
  }
  return rows;
}

export type NoteNode = {
  kind: string;
  path: string;
  name: string;
  children?: readonly NoteNode[];
};

export function folderNotes(
  nodes: readonly NoteNode[],
): { path: string; name: string }[] {
  const notes: { path: string; name: string }[] = [];
  const walk = (list: readonly NoteNode[]) => {
    for (const node of list) {
      if (node.kind === "note")
        notes.push({ path: node.path, name: node.name });
      if (node.children && node.children.length > 0) walk(node.children);
    }
  };
  walk(nodes);
  return notes;
}

export function goToItems(
  tabs: readonly { id: number; title: string; key: string }[],
  recents: readonly string[],
  notes: readonly { path: string; name: string }[],
  groups: { tabs: string; recent: string; folder: string },
): CommandItem[] {
  const items: CommandItem[] = [];
  const seen = new Set<string>();
  const remember = (path: string) => {
    if (!path) return;
    seen.add(path.replaceAll("\\", "/").toLowerCase());
  };
  const covered = (path: string) => {
    const folded = path.replaceAll("\\", "/").toLowerCase();
    if (seen.has(folded)) return true;
    return tabs.some((tab) => tab.key !== "" && pathsMatch(tab.key, path));
  };

  for (const tab of tabs) {
    items.push({
      id: `tab:${tab.id}`,
      label: tab.title,
      icon: "note",
      group: groups.tabs,
    });
    remember(tab.key);
  }
  for (const path of recents) {
    if (covered(path)) continue;
    remember(path);
    items.push({
      id: `path:${encodeURIComponent(path)}`,
      label: fileName(path),
      icon: "note",
      group: groups.recent,
    });
  }
  for (const note of notes) {
    if (covered(note.path)) continue;
    remember(note.path);
    items.push({
      id: `path:${encodeURIComponent(note.path)}`,
      label: note.name || fileName(note.path),
      icon: "page",
      group: groups.folder,
    });
  }
  return items;
}
