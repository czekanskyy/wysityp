import type { Settings } from "../bindings";

/** How the editor looks and types. Each field is one saved setting. */
export type EditorPrefs = {
  sourceSize: number;
  ligatures: boolean;
  renderSize: number;
  lineHeight: number;
  align: "left" | "justify";
  lineNumbers: boolean;
  wrap: boolean;
  autopair: boolean;
  listContinue: boolean;
  autocomplete: boolean;
  spellcheck: boolean;
};

export const EDITOR_PREF_DEFAULTS: EditorPrefs = {
  sourceSize: 13,
  ligatures: false,
  renderSize: 17,
  lineHeight: 1.65,
  align: "left",
  lineNumbers: true,
  wrap: true,
  autopair: true,
  listContinue: true,
  autocomplete: true,
  spellcheck: true,
};

/** The rendered page was drawn for 17px body type. Other sizes scale from it. */
export const BASE_RENDER_SIZE = 17;

/** The resolved prefs of a saved `Settings`. No settings reads as the defaults. */
export function prefsFromSettings(saved: Settings | null): EditorPrefs {
  if (!saved) return { ...EDITOR_PREF_DEFAULTS };
  return {
    sourceSize: saved.source_size,
    ligatures: saved.ligatures,
    renderSize: saved.render_size,
    lineHeight: saved.line_height,
    align: saved.align === "justify" ? "justify" : "left",
    lineNumbers: saved.line_numbers,
    wrap: saved.wrap,
    autopair: saved.autopair,
    listContinue: saved.list_continue,
    autocomplete: saved.autocomplete ?? true,
    spellcheck: saved.spellcheck ?? true,
  };
}

export function samePrefs(a: EditorPrefs, b: EditorPrefs): boolean {
  return (
    a.sourceSize === b.sourceSize &&
    a.ligatures === b.ligatures &&
    a.renderSize === b.renderSize &&
    a.lineHeight === b.lineHeight &&
    a.align === b.align &&
    a.lineNumbers === b.lineNumbers &&
    a.wrap === b.wrap &&
    a.autopair === b.autopair &&
    a.listContinue === b.listContinue &&
    a.autocomplete === b.autocomplete &&
    a.spellcheck === b.spellcheck
  );
}

/** Classes the prefs put on `.cm-editor`. The CSS reads them. */
export function prefsClass(prefs: EditorPrefs): string {
  const names: string[] = [];
  if (!prefs.lineNumbers) names.push("cm-no-numbers");
  if (!prefs.wrap) names.push("cm-no-wrap");
  if (prefs.align === "justify") names.push("cm-justify");
  return names.join(" ");
}

/** CSS custom properties the prefs put on `.cm-editor`. Sizes are px. */
export function prefsStyle(prefs: EditorPrefs): string {
  const scale = prefs.renderSize / BASE_RENDER_SIZE;
  return [
    `--editor-source-size: ${prefs.sourceSize}px`,
    `--editor-ligatures: ${prefs.ligatures ? "normal" : "none"}`,
    `--editor-render-size: ${prefs.renderSize}px`,
    `--editor-render-scale: ${Number(scale.toFixed(4))}`,
    `--editor-line-height: ${prefs.lineHeight}`,
  ].join("; ");
}

/** The pairs `autopair` closes, and none when it is off. */
export function pairedBrackets(autopair: boolean): string[] {
  return autopair ? ["(", "[", '"'] : [];
}
