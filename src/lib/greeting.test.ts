import { describe, expect, it } from "vitest";
import {
  formatNoteDate,
  formatTodayText,
  greetingIndex,
  greetingPart,
} from "./greeting";

describe("greeting part of the day (AC-35)", () => {
  it("runs the day greeting from 5:00 to 17:59", () => {
    expect(greetingPart(new Date(2026, 5, 15, 4, 59))).toBe("evening");
    expect(greetingPart(new Date(2026, 5, 15, 5, 0))).toBe("day");
    expect(greetingPart(new Date(2026, 5, 15, 12, 0))).toBe("day");
    expect(greetingPart(new Date(2026, 5, 15, 17, 59))).toBe("day");
  });

  it("runs the evening greeting from 18:00 to 4:59", () => {
    expect(greetingPart(new Date(2026, 5, 15, 18, 0))).toBe("evening");
    expect(greetingPart(new Date(2026, 5, 15, 23, 59))).toBe("evening");
    expect(greetingPart(new Date(2026, 5, 16, 0, 0))).toBe("evening");
  });
});

describe("greeting day index", () => {
  it("gives 1 January index 0", () => {
    expect(greetingIndex(new Date(2026, 0, 1, 23, 30))).toBe(0);
    expect(greetingIndex(new Date(2026, 0, 2, 0, 30))).toBe(1);
    expect(greetingIndex(new Date(2026, 0, 8, 12))).toBe(0);
  });

  it("counts 29 February and ignores a daylight saving shift", () => {
    expect(greetingIndex(new Date(2024, 1, 29, 12))).toBe(59 % 7);
    const before = new Date(2026, 2, 7, 12);
    const after = new Date(2026, 2, 8, 12);
    expect(greetingIndex(after)).toBe((greetingIndex(before) + 1) % 7);
  });

  it("keeps the same index for the whole local day", () => {
    const morning = greetingIndex(new Date(2026, 5, 15, 0, 30));
    const evening = greetingIndex(new Date(2026, 5, 15, 23, 30));
    expect(evening).toBe(morning);
  });

  it("formats the date in the active language", () => {
    const date = new Date(2026, 0, 5, 12);
    expect(formatNoteDate(date, "en")).toMatch(/January/);
    expect(formatNoteDate(date, "en")).toMatch(/Monday/);
    expect(formatNoteDate(date, "pl")).toMatch(/stycznia|styczeń/i);
  });

  // covers: spec 0011 AC-25 (Data inserts plain text, not a Typst call)
  it("gives today as plain day, month, and year text", () => {
    const date = new Date(2026, 11, 3, 12);
    expect(formatTodayText(date, "pl")).toBe("3 grudnia 2026");
    expect(formatTodayText(date, "en")).toMatch(/December 3, 2026/);
    expect(formatTodayText(date, "pl")).not.toMatch(/[#(]/);
  });
});
