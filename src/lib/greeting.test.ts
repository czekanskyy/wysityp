import { describe, expect, it } from "vitest";
import { formatNoteDate, formatTodayText, greetingPart } from "./greeting";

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

describe("greeting dates", () => {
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
