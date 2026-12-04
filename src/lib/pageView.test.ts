import { describe, expect, it } from "vitest";

import {
  FIT_PAD,
  PAGE_H,
  PAGE_W,
  PG_PAD,
  PROBLEMS_DEFAULT,
  PROBLEMS_MIN,
  SPLIT_DEFAULT,
  ZOOM_PRESETS,
  ZOOMS,
  clampManualZoom,
  clampProblemsHeight,
  clampSplitRatio,
  closestPageIndex,
  computePageZoom,
  defaultPageView,
  nextZoomStep,
  pageCountForHeight,
  pageIndexForScroll,
  problemsHeightForKey,
  problemsMaxHeight,
  splitBounds,
  splitRatioForKey,
} from "./pageView";

describe("pageView constants and defaults", () => {
  it("exports A4 dimensions, presets, and defaults from spec 0012", () => {
    expect(PAGE_W).toBe(794);
    expect(PAGE_H).toBe(1123);
    expect(PG_PAD).toBe(20);
    expect(FIT_PAD).toBe(14);
    expect(ZOOM_PRESETS).toEqual([50, 75, 100, 125, 150, 200]);
    expect(ZOOMS[0]).toBe(0.25);
    expect(ZOOMS[ZOOMS.length - 1]).toBe(3);
    expect(defaultPageView()).toEqual({
      split: { fit: "width", zoom: 1 },
      page: { fit: null, zoom: 1 },
      outside: "theme",
      round: true,
    });
  });
});

describe("split ratio clamping and keyboard stepping", () => {
  it("clamps to at least 240 px per pane and rounds to 3 decimals", () => {
    expect(clampSplitRatio(0.1, 1200)).toBe(0.2);
    expect(clampSplitRatio(0.95, 1200)).toBe(0.8);
    expect(clampSplitRatio(0.33333, 1200)).toBe(0.333);
    expect(clampSplitRatio(Number.NaN, 1200)).toBe(SPLIT_DEFAULT);
    expect(clampSplitRatio(Number.POSITIVE_INFINITY, 1200)).toBe(SPLIT_DEFAULT);
  });

  it("caps minimum ratio at 45% on narrow containers (< 534 px)", () => {
    expect(splitBounds(400)).toEqual({ min: 0.45, max: 0.55 });
    expect(clampSplitRatio(0.1, 400)).toBe(0.45);
    expect(clampSplitRatio(0.9, 400)).toBe(0.55);
    expect(clampSplitRatio(0.1, 0)).toBe(0.45);
  });

  it("handles ArrowLeft, ArrowRight, Home, End, and Enter", () => {
    expect(splitRatioForKey("ArrowLeft", 0.5, 1200)).toBe(0.45);
    expect(splitRatioForKey("ArrowRight", 0.5, 1200)).toBe(0.55);
    expect(splitRatioForKey("Home", 0.5, 1200)).toBe(0.2);
    expect(splitRatioForKey("End", 0.5, 1200)).toBe(0.8);
    expect(splitRatioForKey("Enter", 0.72, 1200)).toBe(0.5);
    expect(splitRatioForKey("Tab", 0.5, 1200)).toBeNull();
  });
});

describe("page zoom and fit calculations", () => {
  it("computes fit width with 40 px horizontal margin and 25%..300% clamp", () => {
    expect(computePageZoom({ fit: "width", zoom: 1 }, 834, 900)).toBeCloseTo(
      1,
      4,
    );
    expect(computePageZoom({ fit: "width", zoom: 1 }, 100, 900)).toBe(0.25);
    expect(computePageZoom({ fit: "width", zoom: 1 }, 4000, 900)).toBe(3);
  });

  it("computes fit page with 28 px margin and skips the 25% manual floor", () => {
    expect(computePageZoom({ fit: "page", zoom: 1 }, 822, 1151)).toBeCloseTo(
      1,
      4,
    );
    // Tiny pane: below 0.25 manual floor, clamped at 0.05 floor.
    const tiny = computePageZoom({ fit: "page", zoom: 1 }, 200, 200);
    expect(tiny).toBeLessThan(0.25);
    expect(tiny).toBeCloseTo((200 - 28) / PAGE_H, 4);
    expect(computePageZoom({ fit: "page", zoom: 1 }, 40, 40)).toBe(0.05);
  });

  it("falls back to clamped manual zoom on non-positive pane dimensions", () => {
    expect(computePageZoom({ fit: "width", zoom: 1.25 }, 0, 900)).toBe(1.25);
    expect(computePageZoom({ fit: "page", zoom: 0.1 }, 800, 0)).toBe(0.25);
    expect(computePageZoom({ fit: null, zoom: 5 }, 800, 800)).toBe(3);
    expect(clampManualZoom(Number.NaN)).toBe(1);
  });

  it("steps through ZOOMS presets without wrapping", () => {
    expect(nextZoomStep(1, 1)).toBe(1.1);
    expect(nextZoomStep(1, -1)).toBe(0.9);
    expect(nextZoomStep(0.999, 1)).toBe(1.1);
    expect(nextZoomStep(1.002, -1)).toBe(0.9);
    expect(nextZoomStep(3, 1)).toBeNull();
    expect(nextZoomStep(0.25, -1)).toBeNull();
    expect(nextZoomStep(0.15, 1)).toBe(0.25);
  });
});

describe("page counting and scroll tracking", () => {
  it("picks the sheet closest to the viewport vertical centre", () => {
    expect(closestPageIndex([], 400)).toBe(1);
    const rects = [
      { top: 20, bottom: 520 },
      { top: 540, bottom: 1040 },
      { top: 1060, bottom: 1560 },
    ];
    expect(closestPageIndex(rects, 200)).toBe(1);
    expect(closestPageIndex(rects, 700)).toBe(2);
    expect(closestPageIndex(rects, 535)).toBe(2);
    expect(closestPageIndex(rects, 2000)).toBe(3);
  });

  it("applies 2 px subpixel tolerance in pageCountForHeight", () => {
    expect(pageCountForHeight(0, 1)).toBe(1);
    expect(pageCountForHeight(PAGE_H, 1)).toBe(1);
    // Fractional zoom rounding can add 1-2 px beyond PAGE_H * zoom.
    expect(pageCountForHeight(PAGE_H * 0.77 + 1.5, 0.77)).toBe(1);
    expect(pageCountForHeight(PAGE_H * 0.77 + 2, 0.77)).toBe(1);
    expect(pageCountForHeight(PAGE_H * 0.77 + 3, 0.77)).toBe(2);
    expect(pageCountForHeight(PAGE_H * 2 + 1, 1)).toBe(2);
    expect(pageCountForHeight(PAGE_H * 2 + 3, 1)).toBe(3);
    expect(pageCountForHeight(-10, 1)).toBe(1);
    expect(pageCountForHeight(2000, 0)).toBe(1);
  });

  it("computes the 1-based page index at the vertical centre of continuous scroll", () => {
    expect(pageIndexForScroll(0, 800, 20, 1, 3)).toBe(1);
    expect(pageIndexForScroll(900, 800, 20, 1, 3)).toBe(2);
    expect(pageIndexForScroll(2500, 800, 20, 1, 3)).toBe(3);
  });
});

describe("problems panel height clamping and keys", () => {
  it("clamps to [90, max] respecting uiZoom", () => {
    expect(problemsMaxHeight(900, 1)).toBe(740);
    expect(problemsMaxHeight(900, 1.15)).toBe(Math.floor((900 - 160) / 1.15));
    expect(problemsMaxHeight(200, 1)).toBe(120);
    expect(clampProblemsHeight(50, 900, 1)).toBe(PROBLEMS_MIN);
    expect(clampProblemsHeight(900, 900, 1)).toBe(740);
    expect(clampProblemsHeight(Number.NaN, 900, 1)).toBe(PROBLEMS_DEFAULT);
    expect(clampProblemsHeight(200, 900, 0)).toBe(200);
  });

  it("handles ArrowUp, ArrowDown, Home, End, and Enter", () => {
    expect(problemsHeightForKey("ArrowUp", 200, 900, 1)).toBe(216);
    expect(problemsHeightForKey("ArrowDown", 200, 900, 1)).toBe(184);
    expect(problemsHeightForKey("Home", 200, 900, 1)).toBe(90);
    expect(problemsHeightForKey("End", 200, 900, 1)).toBe(740);
    expect(problemsHeightForKey("Enter", 340, 900, 1)).toBe(200);
    expect(problemsHeightForKey("ArrowLeft", 200, 900, 1)).toBeNull();
  });
});
