// Pure helpers for the start page and the welcome page (spec 0011, AC-35,
// AC-36). No DOM, no session.

/** One piece of a line that mixes words with shortcuts. */
export type KeysPart = { text: string } | { keys: readonly string[] };

/**
 * Splits a translated line into text and shortcut pieces. The line holds
 * `<0>`, `<1>`, and so on where a shortcut belongs. The translator keeps the
 * order of the words, and the page draws each shortcut as keys.
 */
export function keysLine(
  template: string,
  slots: readonly (readonly string[])[],
): KeysPart[] {
  const parts: KeysPart[] = [];
  let last = 0;
  for (const found of template.matchAll(/<(\d+)>/g)) {
    const at = found.index ?? 0;
    if (at > last) parts.push({ text: template.slice(last, at) });
    parts.push({ keys: slots[Number(found[1])] ?? [] });
    last = at + found[0].length;
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}
