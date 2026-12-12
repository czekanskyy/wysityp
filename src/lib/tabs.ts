import {
  EDITOR_PLACE_START,
  type EditorPlace,
  type SavePhase,
} from "./noteSafety";

export type TabKind = "note" | "draft" | "template";

export type TabModel = {
  id: number;
  kind: TabKind;
  key: string;
  title: string;
  dirty: boolean;
  text: string;
  /** Original line ending on disk, used to map external UTF-8 byte offsets accurately. */
  eol: "\r\n" | "\n";
  /** Text the draft was created with. Empty when a restored draft already had writing. */
  origin: string;
  place: EditorPlace;
  revision: number;
  epoch: number;
  savePhase: SavePhase;
  conflict: boolean;
  reloadArmed: boolean;
  saveFailed: boolean;
  /** A preview tab (spec 0011, AC-19): the next single click in the tree replaces it. */
  preview: boolean;
};

const BLANK_DRAFTS = ["= Tytuł\n", "= Title\n"];

/**
 * A new note is `= Tytuł` or `= Title`. Select that word so the first
 * keystroke replaces it. A caret at 0 types in front of `=` and the
 * heading disappears.
 */
export function blankTitleSelection(
  text: string,
): { anchor: number; head: number } | null {
  const match = /^= (Tytuł|Title)\n?$/.exec(text);
  const word = match?.[1];
  if (!word) return null;
  const anchor = 2;
  return { anchor, head: anchor + word.length };
}

/** A draft still has only the blank heading, or no text at all. */
export function isBlankDraft(text: string): boolean {
  return text.trim() === "" || BLANK_DRAFTS.includes(text);
}

export function fileName(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut === -1 ? path : path.slice(cut + 1);
}

export function tabTitle(kind: TabKind, key: string, untitled: string): string {
  if (kind === "draft") return untitled;
  return fileName(key);
}

/**
 * The text as the editor holds it. CodeMirror reads `\r\n` and a lone `\r`
 * as a line break and gives `\n` back, so a tab keeps its text the same way.
 * Otherwise a clean CRLF note looks edited and is written on leave or close.
 * Rust puts the file's own line breaks back when it saves.
 */
export function editorText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

export function createTab(
  id: number,
  kind: TabKind,
  key: string,
  raw: string,
  untitled: string,
): TabModel {
  const eol: "\r\n" | "\n" = raw.includes("\r\n") ? "\r\n" : "\n";
  const text = editorText(raw);
  return {
    id,
    kind,
    key,
    title: tabTitle(kind, key, untitled),
    dirty: false,
    text,
    eol,
    origin: kind === "draft" && !isBlankDraft(text) ? "" : text,
    place: { ...EDITOR_PLACE_START },
    revision: 0,
    epoch: 1,
    savePhase: "saved",
    conflict: false,
    reloadArmed: false,
    saveFailed: false,
    preview: false,
  };
}

export function findTabByKey(
  tabs: readonly Pick<TabModel, "kind" | "key">[],
  kind: TabKind,
  key: string,
): number {
  return tabs.findIndex(
    (tab) => tab.kind === kind && tab.key.toLowerCase() === key.toLowerCase(),
  );
}

export function cycleIndex(
  length: number,
  index: number,
  backward: boolean,
): number {
  if (length <= 0) return -1;
  const current = index < 0 ? 0 : index;
  const step = backward ? -1 : 1;
  return (current + step + length) % length;
}

export function moveItem<T>(
  items: readonly T[],
  from: number,
  to: number,
): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item === undefined) return [...items];
  next.splice(to, 0, item);
  return next;
}

export function retargetKey(key: string, from: string, to: string): string {
  if (key.toLowerCase() === from.toLowerCase()) return to;
  const prefix = `${from}/`;
  if (key.toLowerCase().startsWith(prefix.toLowerCase())) {
    return to + key.slice(from.length);
  }
  return key;
}

export function keyWasRemoved(key: string, removed: string): boolean {
  const path = key.toLowerCase();
  const target = removed.toLowerCase();
  return path === target || path.startsWith(`${target}/`);
}

/**
 * An empty draft can be deleted on close. A draft that holds the student's
 * text stays. Conflict and a failed save are decided by the caller.
 */
export function draftIsDisposable(
  tab: Pick<TabModel, "kind" | "text" | "origin">,
): boolean {
  if (tab.kind !== "draft") return false;
  if (tab.text.trim() === "") return true;
  if (isBlankDraft(tab.text)) return true;
  return tab.origin !== "" && tab.text === tab.origin;
}

export function sessionToken(tab: Pick<TabModel, "kind" | "key">): string {
  return tab.kind === "template" ? `template:${tab.key}` : tab.key;
}

/**
 * Undo history is put back only when it is still that tab's document.
 * The state captured when the editor first mounted must not hide later text.
 */
export function storedEditorMatches(
  storedText: string | undefined,
  tabText: string,
): boolean {
  return storedText !== undefined && storedText === tabText;
}

export function neighborIndex(length: number, index: number): number {
  if (length <= 1) return -1;
  return index >= length - 1 ? index - 1 : index;
}

/** A key that names a file by its full path, not inside the opened folder. */
export function isAbsoluteKey(key: string): boolean {
  return (
    /^[a-z]:[\\/]/i.test(key) || key.startsWith("/") || key.startsWith("\\")
  );
}

/** A workspace-relative key and the absolute path of the same note. */
export function pathsMatch(a: string, b: string): boolean {
  const left = a.replaceAll("\\", "/").toLowerCase();
  const right = b.replaceAll("\\", "/").toLowerCase();
  if (left === right) return true;
  const leftAbsolute = isAbsoluteKey(left);
  // Two keys of the same kind name one file only when they are equal:
  // `notatka.typ` and `analiza/notatka.typ` are two notes of one folder.
  if (leftAbsolute === isAbsoluteKey(right)) return false;
  const relative = leftAbsolute ? right : left;
  const absolute = leftAbsolute ? left : right;
  return absolute.endsWith(`/${relative}`);
}

/** The closed note stack holds at most this many paths (AC-18). */
export const CLOSED_TABS_MAX = 10;

/** Push a closed note path, newest last. A repeat moves to the top. */
export function pushClosed(
  stack: readonly string[],
  path: string,
  max = CLOSED_TABS_MAX,
): string[] {
  const next = stack.filter((item) => !pathsMatch(item, path));
  next.push(path);
  return next.length > max ? next.slice(next.length - max) : next;
}

/**
 * A preview tab may be replaced only while nothing in it waits for disk:
 * no edit, no save on the way, no conflict, no failed save.
 */
export function previewReplaceable(
  tab: Pick<
    TabModel,
    "preview" | "dirty" | "savePhase" | "conflict" | "saveFailed" | "text"
  >,
  liveText: string,
): boolean {
  return (
    tab.preview &&
    !tab.dirty &&
    tab.savePhase === "saved" &&
    !tab.conflict &&
    !tab.saveFailed &&
    liveText === tab.text
  );
}

/** A tab that Zamknij zapisane karty may close: nothing waits for disk. */
export function tabIsSettled(
  tab: Pick<TabModel, "dirty" | "savePhase" | "conflict" | "saveFailed">,
): boolean {
  return (
    !tab.dirty && tab.savePhase === "saved" && !tab.conflict && !tab.saveFailed
  );
}

export type Crumb =
  | { kind: "root"; label: string }
  | { kind: "folder"; label: string; path: string }
  | { kind: "loose" }
  | { kind: "dir"; label: string; path: string }
  | { kind: "drafts" };

/**
 * The breadcrumb parts before the note name (AC-20). A folder note gives the
 * folder name and each parent folder; a loose note gives the loose mark and
 * its parent folder; a draft gives the drafts mark; a template gives none.
 */
export function crumbParts(
  tab: Pick<TabModel, "kind" | "key">,
  rootName: string,
): Crumb[] {
  if (tab.kind === "draft") return [{ kind: "drafts" }];
  if (tab.kind === "template") return [];
  if (isAbsoluteKey(tab.key)) {
    const cut = Math.max(tab.key.lastIndexOf("/"), tab.key.lastIndexOf("\\"));
    const parent = cut > 0 ? tab.key.slice(0, cut) : "";
    const label = parent ? fileName(parent) || parent : "";
    const parts: Crumb[] = [{ kind: "loose" }];
    if (label) parts.push({ kind: "dir", label, path: parent });
    return parts;
  }
  const parts: Crumb[] = [];
  if (rootName) parts.push({ kind: "root", label: rootName });
  const segments = tab.key.split("/").filter(Boolean);
  segments.pop();
  segments.forEach((label, index) => {
    parts.push({
      kind: "folder",
      label,
      path: segments.slice(0, index + 1).join("/"),
    });
  });
  return parts;
}

/**
 * Where a note sits, as a start page card shows it: an absolute key as it
 * is, a folder key under the folder name. A label only; Kopiuj ścieżkę asks
 * Rust for the real path.
 */
export function notePlace(key: string, rootName: string): string {
  if (isAbsoluteKey(key)) return key;
  const windows = key.replaceAll("/", "\\");
  return rootName ? `${rootName}\\${windows}` : windows;
}

/** The folder paths that hold a key, outermost first: `a/b/c.typ` gives `a`, `a/b`. */
export function ancestorFolders(key: string): string[] {
  const segments = key.split("/").filter(Boolean);
  segments.pop();
  return segments.map((_, index) => segments.slice(0, index + 1).join("/"));
}
