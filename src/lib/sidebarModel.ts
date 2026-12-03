import type { TreeNode } from "../bindings";
import type { AppTheme } from "./appearance";

/** The sidebar width limits and start value, in CSS pixels (spec 0011, AC-2). */
export const SIDEBAR_MIN = 240;
export const SIDEBAR_MAX = 440;
export const SIDEBAR_START = 264;

/** Keeps a dragged width inside the limits. A broken value goes back to the start. */
export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_START;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));
}

/** How far one arrow key press moves the sidebar edge. */
export const SIDEBAR_STEP = 16;

/**
 * The width a key on the resize separator asks for, or null for a key it
 * does not use: arrows move the edge, Home and End go to the limits, and
 * Enter restores the start width (as a double click does).
 */
export function sidebarWidthForKey(key: string, width: number): number | null {
  switch (key) {
    case "ArrowLeft":
      return clampSidebarWidth(width - SIDEBAR_STEP);
    case "ArrowRight":
      return clampSidebarWidth(width + SIDEBAR_STEP);
    case "Home":
      return SIDEBAR_MIN;
    case "End":
      return SIDEBAR_MAX;
    case "Enter":
      return SIDEBAR_START;
    default:
      return null;
  }
}

/** The notes under these nodes, at every depth. */
export function countNotes(nodes: readonly TreeNode[]): number {
  let total = 0;
  for (const node of nodes)
    total += node.kind === "folder" ? countNotes(node.children) : 1;
  return total;
}

/** The theme the foot button switches to: system, light, dark, then system (AC-11). */
export function nextTheme(theme: AppTheme): AppTheme {
  if (theme === "system") return "light";
  if (theme === "light") return "dark";
  return "system";
}

/**
 * The first folder name in "base", "base 2", "base 3"… that no sibling uses,
 * compared without case (spec 0011, AC-13). Rust never numbers a name.
 */
export function freeFolderName(
  siblings: readonly string[],
  base: string,
): string {
  const taken = new Set(siblings.map((name) => name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
  return name;
}

/** The children of `parent` in the tree ("" is the top), or [] when it is gone. */
export function childrenOf(
  nodes: readonly TreeNode[],
  parent: string,
): readonly TreeNode[] {
  if (parent === "") return nodes;
  for (const node of nodes) {
    if (node.kind !== "folder") continue;
    if (node.path === parent) return node.children;
    if (parent.startsWith(`${node.path}/`)) {
      return childrenOf(node.children, parent);
    }
  }
  return [];
}

/** The folder a relative path sits in, "" for the top of the opened folder. */
export function parentOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** The name the inline rename starts with: a note loses its `.typ`. */
export function renameStem(path: string, kind: "folder" | "note"): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return kind === "note" && /\.typ$/i.test(name) ? name.slice(0, -4) : name;
}

/**
 * The relative path an inline rename asks for. The rename is name only: the
 * row stays in its folder, and a note keeps its `.typ`.
 */
export function renameTarget(
  path: string,
  kind: "folder" | "note",
  name: string,
): string {
  let base = name.trim();
  if (kind === "note" && !/\.typ$/i.test(base)) base = `${base}.typ`;
  const parent = parentOf(path);
  return parent === "" ? base : `${parent}/${base}`;
}
