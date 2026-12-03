import { describe, expect, it } from "vitest";

import {
  LAYER_RANKS,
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

  // covers: AC-41
  it("lists the ranks in the order the spec gives", () => {
    expect([...LAYER_RANKS]).toEqual([
      "menu",
      "dialog",
      "palette",
      "settings",
      "rename",
      "sidebar",
      "start",
    ]);
  });

  it("closes every rank in order whatever order they opened in", () => {
    const orders = [
      [...LAYER_RANKS],
      [...LAYER_RANKS].reverse(),
      ["palette", "start", "menu", "sidebar", "dialog", "rename", "settings"],
    ] as LayerRank[][];
    for (const order of orders) {
      const closed: string[] = [];
      for (const rank of order) open(rank, rank, closed);
      while (closeTopLayer()) {
        // each call closes one layer
      }
      expect(closed).toEqual([...LAYER_RANKS]);
      expect(openLayerCount()).toBe(0);
    }
  });

  it("closes only one layer per call", () => {
    const closed: string[] = [];
    open("start", "start", closed);
    open("sidebar", "sidebar", closed);
    expect(closeTopLayer()).toBe(true);
    expect(closed).toEqual(["sidebar"]);
    expect(openLayerCount()).toBe(1);
    expect(closeTopLayer()).toBe(true);
    expect(openLayerCount()).toBe(0);
  });

  it("lets a lower layer close while a higher one stays open", () => {
    const closed: string[] = [];
    open("menu", "menu", closed);
    const offStart = open("start", "start", closed);
    offStart();
    expect(openLayerCount()).toBe(1);
    expect(closeTopLayer()).toBe(true);
    expect(closed).toEqual(["menu"]);
  });

  it("calls a layer that does not unregister on the next call too", () => {
    let calls = 0;
    const off = registerLayer("menu", () => {
      calls += 1;
    });
    closeTopLayer();
    closeTopLayer();
    expect(calls).toBe(2);
    off();
    expect(openLayerCount()).toBe(0);
  });
});
