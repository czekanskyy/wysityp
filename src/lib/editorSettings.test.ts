import { describe, expect, it } from "vitest";

import {
  LINE_HEIGHT_RANGE,
  PDF_MARGIN_RANGE,
  RENDER_SIZE_RANGE,
  SOURCE_SIZE_RANGE,
  atMax,
  atMin,
  formatDecimal,
  formatLineHeight,
  formatSeconds,
  pdfPaper,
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
    expect(viewFromSetting("split")).toBe("split");
    expect(viewFromSetting("page")).toBe("rendered");
  });

  it("falls back to split", () => {
    expect(viewFromSetting(undefined)).toBe("split");
    expect(viewFromSetting("rendered")).toBe("split");
    // The removed source only view (spec 0027 criterion 2).
    expect(viewFromSetting("source")).toBe("split");
    expect(viewFromSetting("")).toBe("split");
  });

  it("writes a note view back as the saved word", () => {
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

describe("PDF defaults", () => {
  // covers: spec 0010 AC-28, the margin stepper keeps the 0.5 cm grid Rust checks
  it("steps the margin by half a centimetre between 1 and 4", () => {
    expect(stepValue(2.5, 1, PDF_MARGIN_RANGE)).toBe(3);
    expect(stepValue(2.5, -1, PDF_MARGIN_RANGE)).toBe(2);
    expect(stepValue(4, 1, PDF_MARGIN_RANGE)).toBe(4);
    expect(stepValue(1, -1, PDF_MARGIN_RANGE)).toBe(1);
    expect(atMin(1, PDF_MARGIN_RANGE)).toBe(true);
    expect(atMax(4, PDF_MARGIN_RANGE)).toBe(true);
  });

  it("writes the margin with a Polish comma", () => {
    expect(formatDecimal(2.5, "pl")).toBe("2,5");
    expect(formatDecimal(2.5, "en")).toBe("2.5");
    expect(formatDecimal(3, "pl")).toBe("3");
  });

  it("reads a known paper and falls back to A4", () => {
    expect(pdfPaper("A5")).toBe("A5");
    expect(pdfPaper("Letter")).toBe("Letter");
    expect(pdfPaper("a5")).toBe("A4");
    expect(pdfPaper(undefined)).toBe("A4");
  });
});
