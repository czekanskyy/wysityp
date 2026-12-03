import { describe, expect, it } from "vitest";

import en from "../../messages/en.json";
import pl from "../../messages/pl.json";

const polish = pl as Record<string, string>;
const english = en as Record<string, string>;

// Every source file of the page that can call `m.some_key(`, tests excluded.
const sources = import.meta.glob(
  ["./**/*.svelte", "./**/*.ts", "!./**/*.test.ts", "../App.svelte"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const used = new Map<string, string[]>();
for (const [file, text] of Object.entries(sources)) {
  for (const match of text.matchAll(/\bm\.([a-z0-9_]+)\(/g)) {
    const name = match[1]!;
    used.set(name, [...(used.get(name) ?? []), file]);
  }
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

// covers: AC-38
describe("shell copy", () => {
  it("finds the page sources it checks", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(used.size).toBeGreaterThan(100);
    expect([...used.keys()]).toContain("tb_more");
    expect([...used.keys()]).toContain("st_words_few");
  });

  it("defines every key the page calls in Polish and in English", () => {
    const missing: string[] = [];
    for (const [name, files] of used) {
      if (!(name in polish)) missing.push(`pl ${name} (${files[0]})`);
      if (!(name in english)) missing.push(`en ${name} (${files[0]})`);
    }
    expect(missing).toEqual([]);
  });

  it("gives every call the same placeholders in both languages", () => {
    for (const name of used.keys()) {
      if (!(name in polish) || !(name in english)) continue;
      expect(placeholders(english[name]!), name).toEqual(
        placeholders(polish[name]!),
      );
    }
  });

  it("has no empty string in either language", () => {
    for (const [name, text] of Object.entries(polish)) {
      if (name === "$schema") continue;
      expect(text.trim(), `pl ${name}`).not.toBe("");
    }
    for (const [name, text] of Object.entries(english)) {
      if (name === "$schema") continue;
      expect(text.trim(), `en ${name}`).not.toBe("");
    }
  });

  it("has the same key set in both files", () => {
    const keys = (messages: Record<string, string>) =>
      Object.keys(messages)
        .filter((name) => name !== "$schema")
        .sort();
    expect(keys(english)).toEqual(keys(polish));
  });

  it("draws the toolbar section names and the status words from real keys", () => {
    for (const name of [
      "tb_sec_para",
      "tb_sec_chars",
      "tb_sec_lists",
      "tb_sec_math",
      "tb_sec_insert",
      "tb_more",
      "tb_rest",
      "tb_full",
      "st_saved",
      "st_unsaved",
      "st_saving",
      "st_conflict",
      "st_failed",
      "st_words_one",
      "st_words_few",
      "st_words_many",
    ]) {
      expect(polish[name], `pl ${name}`).toBeTruthy();
      expect(english[name], `en ${name}`).toBeTruthy();
    }
  });

  it("uses the Polish word forms with a count placeholder", () => {
    for (const name of ["st_words_one", "st_words_few", "st_words_many"]) {
      expect(polish[name]).toContain("{count}");
      expect(english[name]).toContain("{count}");
    }
  });
});
