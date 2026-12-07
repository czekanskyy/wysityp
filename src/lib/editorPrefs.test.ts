import { describe, expect, it } from "vitest";

import type { Settings } from "../bindings";
import {
  EDITOR_PREF_DEFAULTS,
  pairedBrackets,
  prefsClass,
  prefsFromSettings,
  prefsStyle,
  samePrefs,
} from "./editorPrefs";

function saved(over: Partial<Settings>): Settings {
  return { ...({} as Settings), ...over };
}

describe("prefsFromSettings", () => {
  it("reads no settings as the defaults", () => {
    expect(prefsFromSettings(null)).toEqual(EDITOR_PREF_DEFAULTS);
  });

  it("maps every saved editor key", () => {
    const prefs = prefsFromSettings(
      saved({
        source_size: 16,
        ligatures: true,
        render_size: 20,
        line_height: 1.8,
        align: "justify",
        line_numbers: false,
        wrap: false,
        autopair: false,
        list_continue: false,
        autocomplete: false,
        spellcheck: false,
      }),
    );
    expect(prefs).toEqual({
      sourceSize: 16,
      ligatures: true,
      renderSize: 20,
      lineHeight: 1.8,
      align: "justify",
      lineNumbers: false,
      wrap: false,
      autopair: false,
      listContinue: false,
      autocomplete: false,
      spellcheck: false,
    });
  });

  it("defaults autocomplete and spellcheck to true when missing on saved settings", () => {
    const prefs = prefsFromSettings(saved({}));
    expect(prefs.autocomplete).toBe(true);
    expect(prefs.spellcheck).toBe(true);
  });

  it("reads an unknown alignment as left", () => {
    expect(prefsFromSettings(saved({ align: "center" })).align).toBe("left");
  });
});

describe("samePrefs", () => {
  it("compares every field", () => {
    expect(samePrefs(EDITOR_PREF_DEFAULTS, { ...EDITOR_PREF_DEFAULTS })).toBe(
      true,
    );
    expect(
      samePrefs(EDITOR_PREF_DEFAULTS, {
        ...EDITOR_PREF_DEFAULTS,
        lineHeight: 1.7,
      }),
    ).toBe(false);
    expect(
      samePrefs(EDITOR_PREF_DEFAULTS, {
        ...EDITOR_PREF_DEFAULTS,
        autocomplete: false,
      }),
    ).toBe(false);
    expect(
      samePrefs(EDITOR_PREF_DEFAULTS, {
        ...EDITOR_PREF_DEFAULTS,
        spellcheck: false,
      }),
    ).toBe(false);
  });
});

describe("prefsClass", () => {
  // covers: AC-19, line numbers and wrapping are classes the CSS reads
  it("is empty for the defaults", () => {
    expect(prefsClass(EDITOR_PREF_DEFAULTS)).toBe("");
  });

  it("names each switched off or changed pref", () => {
    expect(
      prefsClass({
        ...EDITOR_PREF_DEFAULTS,
        lineNumbers: false,
        wrap: false,
        align: "justify",
      }),
    ).toBe("cm-no-numbers cm-no-wrap cm-justify");
  });
});

describe("prefsStyle", () => {
  // covers: AC-16, AC-17 sizes reach the editor as custom properties
  it("writes sizes, ligatures, scale, and line height", () => {
    const style = prefsStyle({
      ...EDITOR_PREF_DEFAULTS,
      sourceSize: 15,
      ligatures: true,
      renderSize: 20,
      lineHeight: 1.8,
    });
    expect(style).toContain("--editor-source-size: 15px");
    expect(style).toContain("--editor-ligatures: normal");
    expect(style).toContain("--editor-render-size: 20px");
    expect(style).toContain("--editor-render-scale: 1.1765");
    expect(style).toContain("--editor-line-height: 1.8");
  });

  it("turns ligatures off and keeps the base scale at one", () => {
    const style = prefsStyle(EDITOR_PREF_DEFAULTS);
    expect(style).toContain("--editor-ligatures: none");
    expect(style).toContain("--editor-render-scale: 1;");
  });
});

describe("pairedBrackets", () => {
  // covers: AC-20, autopair closes ( [ and " and nothing when off
  it("lists the closers autopair adds", () => {
    expect(pairedBrackets(true)).toEqual(["(", "[", '"']);
    expect(pairedBrackets(false)).toEqual([]);
  });
});
