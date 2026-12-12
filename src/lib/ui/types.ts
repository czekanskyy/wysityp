import type { SearchFileGroup, SearchHitItem } from "../search";
import type { IconId } from "./icons";

export type MenuItem = {
  separator?: false;
  header?: undefined;
  label: string;
  onclick: () => void;
  icon?: IconId;
  shortcut?: readonly string[];
  danger?: boolean;
  disabled?: boolean;
  /** Draws a check column. True shows the check, false leaves it empty. */
  check?: boolean;
};

export type MenuSeparator = {
  separator: true;
  header?: undefined;
};

/** A small uppercase line that names the group of items under it. */
export type MenuHeader = {
  separator?: false;
  header: string;
};

export type MenuEntry = MenuItem | MenuSeparator | MenuHeader;

export type SegmentOption = {
  value: string;
  label: string;
  icon?: IconId;
  iconOnly?: boolean;
};

export type SegmentOptions =
  | readonly [SegmentOption, SegmentOption]
  | readonly [SegmentOption, SegmentOption, SegmentOption]
  | readonly [SegmentOption, SegmentOption, SegmentOption, SegmentOption];

export type TagColor =
  "gray" | "blue" | "green" | "amber" | "red" | "violet" | "teal";

export type NotePageColor = "white" | "beige" | "graphite" | "oled";

export type CommandItem = {
  id: string;
  label: string;
  icon?: IconId;
  shortcut?: readonly string[];
  group?: string;
};

/** A small icon button on a root row, shown on hover or keyboard focus. */
export type SidebarAction = {
  label: string;
  icon: IconId;
  onclick: () => void;
  disabled?: boolean;
};

/** A root section of the sidebar body: the open folder, loose files, drafts. */
export type SidebarRoot = {
  id: string;
  name: string;
  /** The tooltip of the root row. */
  title: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  actions?: readonly SidebarAction[];
  /** The last hover action: a menu button. */
  menu?: { label: string; entries: readonly MenuEntry[] };
  /** Shown inside the open root when it has no rows. */
  empty?: string;
};

export type SidebarItem = {
  id: string;
  /** Explicit metadata key (workspace-relative or canonical path), separate from UI row id. */
  metaPath?: string;
  /** The root this row belongs to. */
  sectionId: string;
  label: string;
  level: number;
  kind: "folder" | "note";
  /** Custom or default icon for the row. */
  icon?: IconId;
  /** Optional item colour token suffix (e.g. "blue"), or "" for default. */
  iconColor?: string;
  expanded?: boolean;
  /** A folder chosen as the place for new notes. */
  selected?: boolean;
  unsaved?: boolean;
  conflict?: boolean;
  title?: string;
  count?: number;
  /** The row of the note open in the active tab. */
  current?: boolean;
  menu?: readonly MenuEntry[];
  menuLabel?: string;
  /** F2 renames this row in place. Only rows of the opened folder (AC-13). */
  renamable?: boolean;
};

/** The inline rename of one tree row (spec 0011, AC-13). */
export type SidebarRename = {
  id: string;
  value: string;
  /** Shown under the input, for example when the name is taken. */
  error: string;
  label: string;
  onInput: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
};

/** Grouped note text hits shown in the sidebar body while the search box holds text (spec 0017). */
export type SidebarHit = SearchHitItem;

export type SidebarSearch = {
  pending: boolean;
  groups: readonly SearchFileGroup[];
  total: number;
  activeIndex: number;
  collapsed: readonly string[];
  allCollapsed: boolean;
  /** Localized count summary, searching state, or empty message. */
  status: string;
  prevLabel: string;
  nextLabel: string;
  toggleAllLabel: string;
  onPrev: () => void;
  onNext: () => void;
  onToggleGroup: (path: string) => void;
  onToggleAll: () => void;
};

export type ToolbarItem = {
  id: string;
  label: string;
  icon: IconId;
  pressed?: boolean;
  disabled?: boolean;
};
