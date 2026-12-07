/**
 * Shortcut combinations as spec 0010 stores them in the `keys` setting.
 *
 * A combination is canonical text: modifiers in the order `Ctrl`, `Alt`,
 * `Shift`, then one key, joined by `+`. `""` means no shortcut. Each key
 * maps to a `KeyboardEvent.code`, so matching does not depend on the
 * keyboard layout. Rust checks the same rules in `settings/keys.rs`.
 */

export type KeySnapshot = {
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
};

const PUNCTUATION_CODES: Readonly<Record<string, string>> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Equal: "=",
  Minus: "-",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
};

const PUNCTUATION = new Set(Object.values(PUNCTUATION_CODES));

/** The combination key a physical key stands for, or null when it is not allowed. */
export function keyOfCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code === "Tab") return "Tab";
  if (code === "Space") return "Space";
  if (code === "Enter") return "Enter";
  return PUNCTUATION_CODES[code] ?? null;
}

function isShortcutKey(key: string): boolean {
  if (key.length === 1) return /^[A-Z0-9]$/.test(key) || PUNCTUATION.has(key);
  if (key === "Tab" || key === "Space" || key === "Enter") return true;
  return /^F([1-9]|1[0-2])$/.test(key);
}

/**
 * The canonical combination of a key press, or null when the key is not
 * one a shortcut may use. The Windows key never makes a shortcut.
 */
export function comboFromEvent(event: KeySnapshot): string | null {
  if (event.metaKey) return null;
  const key = keyOfCode(event.code);
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

/** The pieces a `Kbd` shows. `Ctrl+,` gives `["Ctrl", ","]`. */
export function comboParts(combo: string): string[] {
  if (!combo) return [];
  return combo.split(/\+(?=.)/);
}

export type ComboCheck = "ok" | "invalid" | "needs-modifier" | "reserved";

/**
 * Why a combination may not be stored, or `ok`. `needs-modifier` and
 * `reserved` are the two refusals the recorder names to the student.
 */
export function checkCombo(combo: string): ComboCheck {
  const parts = comboParts(combo);
  const key = parts.pop();
  if (!key || !isShortcutKey(key)) return "invalid";
  const order = ["Ctrl", "Alt", "Shift"];
  let last = -1;
  for (const modifier of parts) {
    const index = order.indexOf(modifier);
    if (index <= last) return "invalid";
    last = index;
  }
  const ctrl = parts.includes("Ctrl");
  const alt = parts.includes("Alt");
  const shift = parts.includes("Shift");
  if (!ctrl && !alt) return "needs-modifier";
  if (isReserved(ctrl, alt, shift, key)) return "reserved";
  return "ok";
}

/**
 * Clipboard and select all, `Alt+F4`, `Alt+Tab`, `Alt+Space` (Windows
 * window menu), and `Ctrl+Alt` (with or without `Shift`) on the letters
 * AltGr types in Polish.
 */
function isReserved(
  ctrl: boolean,
  alt: boolean,
  shift: boolean,
  key: string,
): boolean {
  if (ctrl && !alt && !shift && ["C", "V", "X", "A"].includes(key)) return true;
  if (
    alt &&
    !ctrl &&
    !shift &&
    (key === "F4" || key === "Tab" || key === "Space")
  )
    return true;
  return (
    ctrl && alt && ["A", "C", "E", "L", "N", "O", "S", "X", "Z"].includes(key)
  );
}

/** An action id as Rust accepts it. */
export function isActionId(id: string): boolean {
  return /^[a-z0-9:-]{1,64}$/.test(id);
}

/** One `keys` entry as the reader accepts it. `""` removes the shortcut. */
export function isValidBinding(id: string, combo: string): boolean {
  return isActionId(id) && (combo === "" || checkCombo(combo) === "ok");
}

/** What the shortcut table needs to know about an action. */
export type BindableAction = { id: string; key?: string };

export type Bindings = Readonly<Record<string, string>>;

/**
 * The shortcut each action has now: its valid override, else its default.
 * A combination belongs to one action only. An override wins over a
 * default, and among equals the earlier action in the list keeps it. The
 * loser is left with none.
 */
export function effectiveBindings(
  actions: readonly BindableAction[],
  overrides: Bindings,
): Record<string, string> {
  const result: Record<string, string> = {};
  const taken = new Set<string>();
  const overridden = (id: string) =>
    Object.hasOwn(overrides, id) &&
    isValidBinding(id, overrides[id] ?? "invalid");
  const claim = (id: string, combo: string) => {
    if (combo && !taken.has(combo)) {
      taken.add(combo);
      result[id] = combo;
    } else {
      result[id] = "";
    }
  };
  for (const action of actions) {
    if (overridden(action.id)) claim(action.id, overrides[action.id] ?? "");
  }
  for (const action of actions) {
    if (!overridden(action.id)) claim(action.id, action.key ?? "");
  }
  return result;
}

/**
 * Drops overrides that only repeat an action's default. Ids this list does
 * not know stay as they are, so Rust keeps them in the file.
 */
function withoutDefaults(
  actions: readonly BindableAction[],
  overrides: Record<string, string>,
): Record<string, string> {
  for (const action of actions) {
    if (overrides[action.id] === (action.key ?? ""))
      delete overrides[action.id];
  }
  return overrides;
}

export type Assignment = {
  /** The full override map to send to `set_keys`. */
  keys: Record<string, string>;
  /** The action that lost the combination, if one had it. */
  movedFrom: string | null;
};

/**
 * Gives `id` the combination (or none for `""`). An action that had the
 * same combination is left with none.
 */
export function assignShortcut(
  actions: readonly BindableAction[],
  overrides: Bindings,
  id: string,
  combo: string,
): Assignment {
  const current = effectiveBindings(actions, overrides);
  const next: Record<string, string> = { ...overrides };
  let movedFrom: string | null = null;
  if (combo) {
    for (const action of actions) {
      if (action.id !== id && current[action.id] === combo) {
        next[action.id] = "";
        movedFrom = action.id;
      }
    }
  }
  next[id] = combo;
  return { keys: withoutDefaults(actions, next), movedFrom };
}

/** Puts one action back on its default, taking it from whoever holds it. */
export function restoreShortcut(
  actions: readonly BindableAction[],
  overrides: Bindings,
  id: string,
): Assignment {
  const action = actions.find((entry) => entry.id === id);
  return assignShortcut(actions, overrides, id, action?.key ?? "");
}

/** Every listed action back on its default. Unknown ids stay. */
export function restoreAll(
  actions: readonly BindableAction[],
  overrides: Bindings,
): Record<string, string> {
  const known = new Set(actions.map((action) => action.id));
  const next: Record<string, string> = {};
  for (const [id, combo] of Object.entries(overrides)) {
    if (!known.has(id)) next[id] = combo;
  }
  return next;
}

/** How many listed actions have an override. */
export function changedCount(
  actions: readonly BindableAction[],
  overrides: Bindings,
): number {
  return actions.filter((action) => Object.hasOwn(overrides, action.id)).length;
}
