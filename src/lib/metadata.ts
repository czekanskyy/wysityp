import type { ItemDeco, MetadataSnapshot, TreeNode } from "../bindings";
import { icons, type IconId } from "./ui/icons";
import type { TagColor } from "./ui/types";

export const ITEM_COLOR_IDS = [
  "",
  "red",
  "orange",
  "amber",
  "green",
  "teal",
  "blue",
  "violet",
  "pink",
] as const;

export type ItemColorId = (typeof ITEM_COLOR_IDS)[number];

export const TAG_COLOR_IDS: readonly TagColor[] = [
  "gray",
  "blue",
  "green",
  "amber",
  "red",
  "violet",
  "teal",
];

export const NOTE_DECO_ICONS = [
  "file",
  "book",
  "bookmark",
  "sigma",
  "func",
  "grid",
  "atom",
  "flask",
  "chart",
  "code",
  "globe",
  "bulb",
  "star",
  "heart",
  "flag",
  "calendar",
  "cap",
  "edit",
] as const;

export const FOLDER_DECO_ICONS = [
  "folder",
  "book",
  "cap",
  "sigma",
  "func",
  "grid",
  "atom",
  "flask",
  "chart",
  "code",
  "globe",
  "bulb",
  "star",
  "heart",
  "flag",
  "calendar",
  "package",
  "bookmark",
] as const;

export type NoteDecoIconId = (typeof NOTE_DECO_ICONS)[number];
export type FolderDecoIconId = (typeof FOLDER_DECO_ICONS)[number];

export const EMPTY_METADATA: MetadataSnapshot = {
  tag_defs: {},
  global_tag_counts: {},
  deco: {},
  tags: {},
  read_only: false,
  quarantined: false,
};

/** Normalize a workspace-relative or canonical path for case-insensitive lookup. */
export function normalizeMetaKey(path: string): string {
  const slashed = path.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  return slashed.toLowerCase();
}

/** Map a stored deco icon ID (from metadata.json) to a UI IconId. */
export function decoIconToUiIcon(
  decoIcon: string | null | undefined,
  kind: "note" | "folder",
  expanded = false,
): IconId {
  if (!decoIcon) {
    return kind === "folder" ? (expanded ? "openFolder" : "folder") : "note";
  }
  if (decoIcon === "file") return "note";
  if (decoIcon === "edit") return "rename";
  if (decoIcon === "folder") return expanded ? "openFolder" : "folder";
  if (decoIcon in icons) return decoIcon as IconId;
  return kind === "folder" ? (expanded ? "openFolder" : "folder") : "note";
}

function isItemColor(value: string | null | undefined): value is ItemColorId {
  return (
    typeof value === "string" &&
    (ITEM_COLOR_IDS as readonly string[]).includes(value)
  );
}

export function isTagColor(
  value: string | null | undefined,
): value is TagColor {
  return (
    typeof value === "string" &&
    (TAG_COLOR_IDS as readonly string[]).includes(value)
  );
}

/** Case-insensitive lookup for an item's icon and colour decoration. */
export function lookupDeco(
  snapshot: MetadataSnapshot,
  path: string,
): ItemDeco | null {
  if (!path) return null;
  const direct = snapshot.deco[path];
  if (direct) return direct;
  const target = normalizeMetaKey(path);
  for (const [key, value] of Object.entries(snapshot.deco)) {
    if (value && normalizeMetaKey(key) === target) return value;
  }
  return null;
}

/** Resolved icon colour CSS variable suffix (e.g. "blue") or "" for default. */
export function decoColorOf(snapshot: MetadataSnapshot, path: string): string {
  const color = lookupDeco(snapshot, path)?.color;
  return isItemColor(color) ? color : "";
}

/** Resolved UI IconId for an item path. */
export function decoUiIconOf(
  snapshot: MetadataSnapshot,
  path: string,
  kind: "note" | "folder",
  expanded = false,
): IconId {
  const icon = lookupDeco(snapshot, path)?.icon;
  return decoIconToUiIcon(icon, kind, expanded);
}

/** Case-insensitive lookup for a note's tags. */
export function lookupTags(snapshot: MetadataSnapshot, path: string): string[] {
  if (!path) return [];
  const direct = snapshot.tags[path];
  if (direct) return direct;
  const target = normalizeMetaKey(path);
  for (const [key, value] of Object.entries(snapshot.tags)) {
    if (value && normalizeMetaKey(key) === target) return value;
  }
  return [];
}

/** Resolve the canonical tag name stored in tag_defs (case-insensitive). */
export function canonicalTagName(
  snapshot: MetadataSnapshot,
  name: string,
): string | null {
  const target = name.trim().toLowerCase();
  if (!target) return null;
  for (const key of Object.keys(snapshot.tag_defs)) {
    if (key.toLowerCase() === target) return key;
  }
  return null;
}

/** Resolve a tag's colour from tag_defs (default "gray"). */
export function tagColorOf(snapshot: MetadataSnapshot, name: string): TagColor {
  const direct = snapshot.tag_defs[name];
  if (isTagColor(direct)) return direct;
  const target = name.trim().toLowerCase();
  for (const [key, value] of Object.entries(snapshot.tag_defs)) {
    if (key.toLowerCase() === target && isTagColor(value)) return value;
  }
  return "gray";
}

/** Resolve the global usage count of a tag across all items in metadata.json. */
export function globalTagCountOf(
  snapshot: MetadataSnapshot,
  name: string,
): number {
  const direct = snapshot.global_tag_counts[name];
  if (typeof direct === "number") return direct;
  const target = name.trim().toLowerCase();
  for (const [key, value] of Object.entries(snapshot.global_tag_counts)) {
    if (key.toLowerCase() === target && typeof value === "number") return value;
  }
  return 0;
}

/** Pick the first unused non-gray colour from TAG_COLOR_IDS, fallback "blue". */
export function nextUnusedTagColor(
  tagDefs: Partial<Record<string, string>>,
): TagColor {
  const used = new Set(Object.values(tagDefs));
  for (const color of TAG_COLOR_IDS) {
    if (color !== "gray" && !used.has(color)) return color;
  }
  return "blue";
}

/** Collect every workspace note path from the folder tree in order. */
export function allWorkspaceNotePaths(tree: readonly TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (nodes: readonly TreeNode[]) => {
    for (const node of nodes) {
      if (node.kind === "note") out.push(node.path);
      else walk(node.children);
    }
  };
  walk(tree);
  return out;
}

/** Count how many notes in `scopePaths` carry each canonical tag. */
export function scopedTagCounts(
  snapshot: MetadataSnapshot,
  scopePaths: readonly string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const rawPath of scopePaths) {
    const norm = normalizeMetaKey(rawPath);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    for (const tag of lookupTags(snapshot, rawPath)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return counts;
}

/** Return sorted list of all defined tags (locale-aware). */
export function sortedDefinedTags(
  snapshot: MetadataSnapshot,
  locale: string,
): string[] {
  return Object.keys(snapshot.tag_defs).sort((a, b) =>
    a.localeCompare(b, locale, { sensitivity: "base" }),
  );
}

/** Return tags used by at least one note in `scopePaths`, sorted by locale. */
export function usedScopedTags(
  snapshot: MetadataSnapshot,
  scopePaths: readonly string[],
  locale: string,
): { name: string; color: TagColor; count: number }[] {
  const counts = scopedTagCounts(snapshot, scopePaths);
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => a.localeCompare(b, locale, { sensitivity: "base" }))
    .map(([name, count]) => ({
      name,
      color: tagColorOf(snapshot, name),
      count,
    }));
}
