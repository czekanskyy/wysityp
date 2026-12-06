import type { AppLocale } from "./locale";
import rawSnippets from "./suggestSnippets.json";

export type SnippetScope = "markup" | "math";

export type LocalizedText = {
  pl: string;
  en: string;
};

export type RawSnippet = {
  id: string;
  scope: SnippetScope;
  trigger: string;
  aliases: string[];
  latex?: string;
  label: LocalizedText;
  docs: LocalizedText;
  template: LocalizedText;
};

export type RawLatexAlias = {
  latex: string;
  target: string;
  kind: "operator" | "spacing" | "func" | "template";
  template?: LocalizedText;
};

export type CuratedSnippet = {
  id: string;
  scope: SnippetScope;
  trigger: string;
  aliases: readonly string[];
  latex: string | null;
  label: string;
  docs: string;
  template: string;
};

export type LatexCommandAlias = {
  latex: string;
  target: string;
  kind: "operator" | "spacing" | "func" | "template";
  template: string | null;
};

const DATA = rawSnippets as {
  snippets: RawSnippet[];
  latexAliases: RawLatexAlias[];
};

/**
 * Escapes literal braces outside CodeMirror's `${...}` placeholders so
 * CodeMirror's `snippet()` parser (which also treats `#{...}` as a field)
 * never misreads literal Typst code braces.
 */
export function escapeSnippetBraces(template: string): string {
  let out = "";
  let i = 0;
  while (i < template.length) {
    if (template[i] === "$" && template[i + 1] === "{") {
      const close = template.indexOf("}", i + 2);
      if (close !== -1) {
        out += template.slice(i, close + 1);
        i = close + 1;
        continue;
      }
    }
    const ch = template[i]!;
    if (ch === "{" || ch === "}") {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
    i += 1;
  }
  return out;
}

export function snippetsForLocale(locale: AppLocale): CuratedSnippet[] {
  return DATA.snippets.map((item) => ({
    id: item.id,
    scope: item.scope,
    trigger: item.trigger,
    aliases: item.aliases,
    latex: item.latex ?? null,
    label: item.label[locale],
    docs: item.docs[locale],
    template: escapeSnippetBraces(item.template[locale]),
  }));
}

export function latexAliasesForLocale(locale: AppLocale): LatexCommandAlias[] {
  return DATA.latexAliases.map((item) => ({
    latex: item.latex,
    target: item.target,
    kind: item.kind,
    template: item.template ? escapeSnippetBraces(item.template[locale]) : null,
  }));
}
