import { describe, expect, it } from "vitest";

import {
  LINE_HEIGHT_RANGE,
  RENDER_SIZE_RANGE,
  SOURCE_SIZE_RANGE,
  atMax,
  atMin,
  formatLineHeight,
  formatSeconds,
  settingFromView,
  stepValue,
  viewFromSetting,
} from "./editorSettings";

describe("stepValue", () => {
  // covers: AC-17, AC-18 steppers stay inside the grid
  it("steps sizes by one and stops at the ends", () => {
    expect(stepValue(13, 1, SOURCE_SIZE_RANGE)).toBe(14);
    expect(stepValue(13, -1, SOURCE_SIZE_RANGE)).toBe(12);
    expect(stepValue(20, 1, SOURCE_SIZE_RANGE)).toBe(20);
    expect(stepValue(11, -1, SOURCE_SIZE_RANGE)).toBe(11);
    expect(stepValue(24, 1, RENDER_SIZE_RANGE)).toBe(24);
    expect(stepValue(13, -1, RENDER_SIZE_RANGE)).toBe(13);
  });

  it("steps line height by 0.05 without float drift", () => {
    expect(stepValue(1.65, 1, LINE_HEIGHT_RANGE)).toBe(1.7);
    expect(stepValue(1.65, -1, LINE_HEIGHT_RANGE)).toBe(1.6);
    expect(stepValue(1.95, 1, LINE_HEIGHT_RANGE)).toBe(2);
    expect(stepValue(2, 1, LINE_HEIGHT_RANGE)).toBe(2);
    expect(stepValue(1.3, -1, LINE_HEIGHT_RANGE)).toBe(1.3);
    expect(stepValue(1.35, -1, LINE_HEIGHT_RANGE)).toBe(1.3);
  });

  it("reports the ends", () => {
    expect(atMin(11, SOURCE_SIZE_RANGE)).toBe(true);
    expect(atMin(12, SOURCE_SIZE_RANGE)).toBe(false);
    expect(atMax(2, LINE_HEIGHT_RANGE)).toBe(true);
    expect(atMax(1.95, LINE_HEIGHT_RANGE)).toBe(false);
  });
});

describe("view mapping", () => {
  it("reads the saved word as a note view", () => {
    expect(viewFromSetting("source")).toBe("source");
    expect(viewFromSetting("split")).toBe("split");
    expect(viewFromSetting("page")).toBe("rendered");
  });

  it("falls back to split", () => {
    expect(viewFromSetting(undefined)).toBe("split");
    expect(viewFromSetting("rendered")).toBe("split");
    expect(viewFromSetting("")).toBe("split");
  });

  it("writes a note view back as the saved word", () => {
    expect(settingFromView("source")).toBe("source");
    expect(settingFromView("split")).toBe("split");
    expect(settingFromView("rendered")).toBe("page");
  });
});

describe("formatLineHeight", () => {
  it("uses a comma in Polish and a point in English", () => {
    expect(formatLineHeight(1.65, "pl")).toBe("1,65");
    expect(formatLineHeight(1.65, "en")).toBe("1.65");
    expect(formatLineHeight(2, "pl")).toBe("2,00");
  });
});

describe("formatSeconds", () => {
  it("uses a comma in Polish and a point in English", () => {
    expect(formatSeconds(0.5, "pl")).toBe("0,5");
    expect(formatSeconds(0.5, "en")).toBe("0.5");
    expect(formatSeconds(2, "pl")).toBe("2");
  });
});
