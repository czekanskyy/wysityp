import { describe, expect, it } from "vitest";

import {
  isNearBottomEdge,
  isNearLeftEdge,
  isNearRightEdge,
  isNearTopEdge,
  isOverNoteColumn,
  panelOffset,
  type Rect,
} from "./floatLayout";

const shell: Rect = {
  left: 0,
  right: 1440,
  top: 0,
  bottom: 900,
  width: 1440,
  height: 900,
};

const noteWithPinnedSb: Rect = {
  left: 280,
  right: 1432,
  top: 8,
  bottom: 892,
  width: 1152,
  height: 884,
};

describe("floatLayout edge proximity (spec 0020)", () => {
  // covers: spec 0020 AC-6
  it("computes panel offsets only when a panel has positive height", () => {
    expect(panelOffset(0)).toBe(0);
    expect(panelOffset(-4)).toBe(0);
    expect(panelOffset(96.4)).toBe(104);
  });

  // covers: spec 0020 AC-6
  it("keeps floating top and bottom panels strictly within the note column", () => {
    expect(isOverNoteColumn(100, noteWithPinnedSb)).toBe(false);
    expect(isOverNoteColumn(400, noteWithPinnedSb)).toBe(true);

    // Over pinned sidebar (x=100) does NOT trigger top or bottom floating panels.
    expect(isNearTopEdge(100, 10, shell, noteWithPinnedSb, 90, false)).toBe(
      false,
    );
    expect(isNearBottomEdge(100, 890, shell, noteWithPinnedSb, 40, false)).toBe(
      false,
    );

    // Over note column triggers within 28 px (top) / 36 px (bottom), and stays open until past height + margin.
    expect(isNearTopEdge(500, 20, shell, noteWithPinnedSb, 90, false)).toBe(
      true,
    );
    expect(isNearTopEdge(500, 60, shell, noteWithPinnedSb, 90, false)).toBe(
      false,
    );
    expect(isNearTopEdge(500, 100, shell, noteWithPinnedSb, 90, true)).toBe(
      true,
    );

    expect(isNearBottomEdge(500, 870, shell, noteWithPinnedSb, 40, false)).toBe(
      true,
    );
    expect(isNearBottomEdge(500, 845, shell, noteWithPinnedSb, 40, false)).toBe(
      false,
    );
    expect(isNearBottomEdge(500, 845, shell, noteWithPinnedSb, 40, true)).toBe(
      true,
    );
  });

  // covers: spec 0020 AC-6
  it("keeps floating left sidebar clear of top and bottom corners", () => {
    const topOff = panelOffset(100); // 108
    const dockOff = panelOffset(36); // 44

    // Top-left and bottom-left corners do NOT trigger sidebar.
    expect(isNearLeftEdge(10, 50, shell, 264, topOff, dockOff, false)).toBe(
      false,
    );
    expect(isNearLeftEdge(10, 880, shell, 264, topOff, dockOff, false)).toBe(
      false,
    );

    // Middle-left edge triggers and holds open across sidebar width + 24 px.
    expect(isNearLeftEdge(16, 450, shell, 264, topOff, dockOff, false)).toBe(
      true,
    );
    expect(isNearLeftEdge(200, 450, shell, 264, topOff, dockOff, false)).toBe(
      false,
    );
    expect(isNearLeftEdge(280, 450, shell, 264, topOff, dockOff, true)).toBe(
      true,
    );
  });

  // covers: spec 0020 AC-6
  it("triggers floating page view bar within 96 px of the page pane right edge", () => {
    expect(isNearRightEdge(1300, noteWithPinnedSb)).toBe(false);
    expect(isNearRightEdge(1380, noteWithPinnedSb)).toBe(true);
  });
});
