import { describe, expect, it } from "vitest";

import {
  closeTopLayer,
  openLayerCount,
  registerLayer,
  type LayerRank,
} from "./layers";

// A layer closes by unregistering itself, as the components do.
function open(rank: LayerRank, name: string, closed: string[]) {
  const off = registerLayer(rank, () => {
    closed.push(name);
    off();
  });
  return off;
}

describe("Esc layers", () => {
  it("closes the highest rank first, and the latest within a rank", () => {
    const closed: string[] = [];
    open("settings", "settings", closed);
    open("dialog", "dialog a", closed);
    open("menu", "menu", closed);
    open("dialog", "dialog b", closed);
    for (let i = 0; i < 4; i += 1) expect(closeTopLayer()).toBe(true);
    expect(closed).toEqual(["menu", "dialog b", "dialog a", "settings"]);
    expect(openLayerCount()).toBe(0);
    expect(closeTopLayer()).toBe(false);
  });

  it("forgets a layer once it unregisters", () => {
    const closed: string[] = [];
    const off = open("palette", "palette", closed);
    off();
    off();
    expect(closeTopLayer()).toBe(false);
    expect(closed).toEqual([]);
  });
});
