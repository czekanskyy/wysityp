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
