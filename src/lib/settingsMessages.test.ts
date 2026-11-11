import { describe, expect, it } from "vitest";

import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import labels from "./settingsLabels.ts?raw";

const keysOf = (messages: Record<string, string>) =>
  Object.keys(messages).filter((key) => key !== "$schema");

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("settings modal copy", () => {
  it("has the same keys and placeholders in Polish and English", () => {
    expect(keysOf(en).sort()).toEqual(keysOf(pl).sort());
    for (const key of keysOf(pl)) {
      const polish = (pl as Record<string, string>)[key];
      const english = (en as Record<string, string>)[key];
      expect(placeholders(english), key).toEqual(placeholders(polish));
    }
  });

  it("leaves no settings key unused", () => {
    const used = new Set(
      [...labels.matchAll(/\bm\.(\w+)\(/g)].map((match) => match[1]),
    );
    const settingsKeys = keysOf(pl).filter((key) =>
      key.startsWith("settings_"),
    );
    // The sample page sentences are drawn by the preview, not by the labels.
    expect(settingsKeys.filter((key) => !used.has(key))).toEqual([]);
  });

  it("names no assistant anywhere in the settings copy", () => {
    const words = /asystent|assistant|\bAI\b/i;
    for (const key of keysOf(pl).filter((name) =>
      name.startsWith("settings_"),
    )) {
      expect((pl as Record<string, string>)[key], key).not.toMatch(words);
      expect((en as Record<string, string>)[key], key).not.toMatch(words);
    }
  });
});
