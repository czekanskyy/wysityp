// Spec 0002 AC-12: shipped editor fonts. The app carries Inter and JetBrains
// Mono itself, falls back through the system font and a generic family, and
// never lets a saved name break out of its one CSS family.
// The app does not depend on Node types. Vitest runs this file in Node.
// @ts-expect-error node:fs is available at test time and is not a project dependency.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_FONTS,
  DEFAULT_RENDER_FONT,
  DEFAULT_SOURCE_FONT,
  RENDER_FONT_CHOICES,
  SOURCE_FONT_CHOICES,
  fontFamilyStack,
  quoteFontFamily,
} from "./fonts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

describe("font stacks", () => {
  // covers: AC-12, the chosen family first, then the shipped font, the system font, a generic one
  it("puts the chosen source family first, then JetBrains Mono, Consolas, and monospace", () => {
    expect(fontFamilyStack("source", "Consolas")).toBe(
      '"Consolas", "JetBrains Mono", Consolas, monospace',
    );
    expect(fontFamilyStack("source", DEFAULT_SOURCE_FONT)).toBe(
      '"JetBrains Mono", "JetBrains Mono", Consolas, monospace',
    );
  });

  it("puts the chosen render family first, then Inter, Segoe UI, and sans-serif", () => {
    expect(fontFamilyStack("render", "Segoe UI")).toBe(
      '"Segoe UI", Inter, "Segoe UI", sans-serif',
    );
    expect(fontFamilyStack("render", DEFAULT_RENDER_FONT)).toBe(
      '"Inter", Inter, "Segoe UI", sans-serif',
    );
  });

  // covers: AC-12, a family that is not installed still lands on a shipped font
  it("keeps the shipped fallbacks after a family the machine does not have", () => {
    const stack = fontFamilyStack("render", "Lato Ćwiczeniowa");
    expect(stack.startsWith('"Lato Ćwiczeniowa", ')).toBe(true);
    expect(stack.endsWith('Inter, "Segoe UI", sans-serif')).toBe(true);
  });

  // covers: error states, a stored name cannot close its quote and add families or rules
  it("drops a double quote and escapes a backslash so the name stays one family", () => {
    expect(quoteFontFamily('Evil", monospace; x: "')).toBe(
      '"Evil, monospace; x: "',
    );
    expect(quoteFontFamily("Trailing\\")).toBe('"Trailing\\\\"');
    expect(quoteFontFamily("Źródłowy Mono")).toBe('"Źródłowy Mono"');
    const stack = fontFamilyStack("source", 'A"B');
    expect(stack.match(/"/g)?.length).toBe(4);
  });
});

describe("defaults and choices", () => {
  // covers: AC-12, the page and Rust agree on the default names
  it("uses the same default families as the Rust settings reader", () => {
    const rust = read("../../src-tauri/src/settings.rs");
    expect(rust).toContain(
      `pub const DEFAULT_SOURCE_FONT: &str = "${DEFAULT_SOURCE_FONT}";`,
    );
    expect(rust).toContain(
      `pub const DEFAULT_RENDER_FONT: &str = "${DEFAULT_RENDER_FONT}";`,
    );
    expect(DEFAULT_EDITOR_FONTS).toEqual({
      source: "JetBrains Mono",
      render: "Inter",
    });
  });

  it("offers the shipped font first and the Windows font second in each list", () => {
    expect(SOURCE_FONT_CHOICES).toEqual(["JetBrains Mono", "Consolas"]);
    expect(RENDER_FONT_CHOICES).toEqual(["Inter", "Segoe UI"]);
  });
});

describe("shipped font files", () => {
  const css = read("../styles/fonts.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(
    (match) => match[1]!,
  );

  function prop(face: string, name: string): string {
    return new RegExp(`${name}:\\s*([^;]+);`).exec(face)?.[1]?.trim() ?? "";
  }

  // covers: AC-12, Inter upright and italic plus JetBrains Mono ship with the app
  it("declares Inter upright and italic across 400 to 700 and JetBrains Mono at 400", () => {
    expect(
      faces.map((face) => [
        prop(face, "font-family"),
        prop(face, "font-style"),
        prop(face, "font-weight"),
      ]),
    ).toEqual([
      ["Inter", "normal", "400 700"],
      ["Inter", "italic", "400 700"],
      ['"JetBrains Mono"', "normal", "400"],
    ]);
  });

  // covers: AC-12, offline: no machine font can replace them and no network URL is used
  it("loads every face from a bundled woff2 file, never local() and never the network", () => {
    expect(css).not.toContain("local(");
    for (const face of faces) {
      const url = /url\("([^"]+)"\)/.exec(prop(face, "src"))?.[1] ?? "";
      expect(url).toMatch(/^\.\.\/fonts\/[\w-]+\.woff2$/);
      expect(
        existsSync(new URL(`../styles/${url}`, import.meta.url)),
        url,
      ).toBe(true);
    }
  });

  it("ships the font licences beside the font files", () => {
    expect(read("../fonts/Inter-LICENSE.txt")).toMatch(
      /SIL Open Font License/i,
    );
    expect(read("../fonts/JetBrainsMono-OFL.txt")).toMatch(
      /SIL Open Font License/i,
    );
  });

  it("is loaded by main.ts so the faces exist before the editor mounts", () => {
    expect(read("../main.ts")).toContain('"./styles/fonts.css"');
  });

  it("lets the app content policy load the bundled fonts", () => {
    const conf = read("../../src-tauri/tauri.conf.json");
    expect(conf).toMatch(/font-src 'self'/);
  });
});
