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

export type SidebarSectionAction = {
  label: string;
  disabled?: boolean;
  onclick: () => void;
};

export type SidebarLanguage = {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
};

export type SidebarSection = {
  id: string;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  action?: SidebarSectionAction;
  notice?: string;
  busy?: boolean;
};

export type SidebarItem = {
  id: string;
  sectionId: string;
  label: string;
  level: number;
  kind: "folder" | "note";
  expanded?: boolean;
  selected?: boolean;
  unsaved?: boolean;
  title?: string;
  count?: number;
  current?: boolean;
  menu?: readonly MenuEntry[];
  menuLabel?: string;
};

export type SidebarFooterEntry = {
  label: string;
  onclick: () => void;
};

export type ToolbarItem = {
  id: string;
  label: string;
  icon: IconId;
  pressed?: boolean;
  disabled?: boolean;
};
