import type { Settings } from "../bindings";
import type { EditorPrefs } from "./editorPrefs";
import type { PdfPaper } from "./editorSettings";
import type { NoteView } from "./noteSafety";
import type { NotePageColor } from "./ui/types";

export type AppTheme = "system" | "light" | "dark";
export type AppAccent = "blue" | "teal" | "violet" | "amber" | "green";
export type UiSize = "s" | "m" | "l";
export type UiStyle = "fixed" | "float";
export type AutohidePrefs = {
  top: boolean;
  sb: boolean;
  status: boolean;
  vtb: boolean;
};

export const ACCENTS: readonly AppAccent[] = [
  "blue",
  "teal",
  "violet",
  "amber",
  "green",
];

/** Chrome scale per UI size. The note text keeps its own size. */
export const UI_ZOOM: Readonly<Record<UiSize, number>> = {
  s: 0.92,
  m: 1,
  l: 1.15,
};

export type StartupAppearance = {
  theme: AppTheme;
  pageColor: NotePageColor;
  pageFollow: boolean;
  accent: AppAccent;
  uiSize: UiSize;
  uiStyle?: UiStyle;
  autohide?: AutohidePrefs;
  restoreTabs: boolean;
  sourceFont: string;
  renderFont: string;
  /** The whole saved settings, or null when they could not be read. */
  settings: Settings | null;
  error: string;
};

/** What the settings modal shows. `shownPage` is the colour after `page_follow`. */
export type SettingsView = {
  locale: "pl" | "en";
  theme: AppTheme;
  accent: AppAccent;
  uiSize: UiSize;
  uiStyle: UiStyle;
  topAutohide: boolean;
  sbAutohide: boolean;
  statusAutohide: boolean;
  vtbAutohide: boolean;
  pageColor: NotePageColor;
  pageFollow: boolean;
  shownPage: NotePageColor;
  restoreTabs: boolean;
  sourceFont: string;
  renderFont: string;
  systemDark: boolean;
  /** Every editor setting, resolved. */
  prefs: EditorPrefs;
  /** The saved startup view as a note view. */
  startView: NoteView;
  autosave: boolean;
  /** Seconds of quiet before a note is written. */
  autosaveDelay: number;
  /** `packages_online`: may a note's first import fetch a Typst package. */
  packagesOnline: boolean;
  /** PDF page defaults and the open switch, as Rust saved them. */
  pdf: {
    paper: PdfPaper;
    marginCm: number;
    numbers: boolean;
    open: boolean;
  };
  /** The drafts folder in use right now, as Rust resolved it. */
  draftsDir: string;
  /** The Typst engine version Rust was built with. */
  typstVersion: string;
  /** `preview_tabs`: a single click in the tree opens a preview tab. */
  previewTabs: boolean;
  /** `toolbar`: compact hides the rarer tools under ⋯. */
  toolbar: ToolbarMode;
  /** `status_bar`: draw the bar at the foot of the note. */
  statusBar: boolean;
};

export type ToolbarMode = "compact" | "full";

/** A missing or unknown `toolbar` value reads as compact. */
export function asToolbar(value: string | null | undefined): ToolbarMode {
  return value === "full" ? "full" : "compact";
}

/** What the live preview draws with. Missing settings fall back to the defaults. */
export type PreviewLook = {
  sourceFont: string;
  sourceSize: number;
  ligatures: boolean;
  lineNumbers: boolean;
  renderFont: string;
  renderSize: number;
  lineHeight: number;
  align: "left" | "justify";
};

export function applyDocumentTheme(theme: string) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.dataset.theme = theme;
    return;
  }
  delete root.dataset.theme;
}

/** Blue is the token default, so it leaves `data-accent` off `html`. */
export function applyDocumentAccent(accent: AppAccent) {
  const root = document.documentElement;
  if (accent === "blue") delete root.dataset.accent;
  else root.dataset.accent = accent;
}

/** Medium is the token default, so it leaves `data-ui-size` off `html`. */
export function applyDocumentUiSize(size: UiSize) {
  const root = document.documentElement;
  if (size === "m") delete root.dataset.uiSize;
  else root.dataset.uiSize = size;
}

/** Fixed is the default style, leaving `data-ui` off `html`; float sets `data-ui="float"`. */
export function applyDocumentUiStyle(style: UiStyle) {
  const root = document.documentElement;
  if (style === "float") root.dataset.ui = "float";
  else delete root.dataset.ui;
}

/** Mirror the four autohide booleans to `data-*-auto` attributes on `html` (spec 0020). */
export function applyDocumentAutohide(prefs: AutohidePrefs) {
  const root = document.documentElement;
  root.toggleAttribute("data-top-auto", prefs.top);
  root.toggleAttribute("data-sb-auto", prefs.sb);
  root.toggleAttribute("data-status-auto", prefs.status);
  root.toggleAttribute("data-vtb-auto", prefs.vtb);
}

export function asUiStyle(value: string | null | undefined): UiStyle {
  return value === "float" ? "float" : "fixed";
}

export function asTheme(value: string): AppTheme {
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}

export function asAccent(value: string): AppAccent {
  return ACCENTS.find((accent) => accent === value) ?? "blue";
}

export function asUiSize(value: string): UiSize {
  if (value === "s" || value === "m" || value === "l") return value;
  return "m";
}

export function asPageColor(value: string): NotePageColor {
  if (
    value === "white" ||
    value === "beige" ||
    value === "graphite" ||
    value === "oled"
  ) {
    return value;
  }
  return "white";
}

export function resolvedDark(theme: AppTheme, systemDark: boolean): boolean {
  return theme === "dark" || (theme === "system" && systemDark);
}

/** With `page_follow` on, a light window gets a white page and a dark one graphite. */
export function shownPageColor(
  stored: NotePageColor,
  follow: boolean,
  dark: boolean,
): NotePageColor {
  if (!follow) return stored;
  return dark ? "graphite" : "white";
}
