import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_WIDTH,
  IMAGE_WIDTH_PRESETS,
  formatByteSize,
  formatImageMarkup,
  isValidTypstWidth,
  parseTypstWidthCss,
} from "./images";

// covers: spec 0016 AC-8, AC-9, AC-19
describe("image helpers", () => {
  it("exports presets with 70% default", () => {
    expect(IMAGE_WIDTH_PRESETS).toEqual(["100%", "70%", "50%", "8cm"]);
    expect(DEFAULT_IMAGE_WIDTH).toBe("70%");
  });

  it("validates positive Typst widths with supported units", () => {
    for (const valid of [
      "100%",
      "65%",
      "12cm",
      "12.5mm",
      "80pt",
      "2.5in",
      "18em",
      " .5in ",
    ]) {
      expect(isValidTypstWidth(valid), valid).toBe(true);
    }
    for (const invalid of [
      "",
      "   ",
      "0%",
      "0cm",
      "-5cm",
      "foo",
      "12px",
      "12 cm",
      "10rem",
    ]) {
      expect(isValidTypstWidth(invalid), invalid).toBe(false);
    }
  });

  it("converts physical Typst widths to 96 DPI CSS px * --pz and preserves percentages", () => {
    expect(parseTypstWidthCss("70%")).toBe("70%");
    expect(parseTypstWidthCss("140%")).toBe("100%");
    expect(parseTypstWidthCss("1in")).toBe("calc(96px * var(--pz, 1))");
    expect(parseTypstWidthCss("72pt")).toBe("calc(96px * var(--pz, 1))");
    expect(parseTypstWidthCss("25.4mm")).toBe("calc(96px * var(--pz, 1))");
    expect(parseTypstWidthCss("8cm")).toBe("calc(302.36px * var(--pz, 1))");
    expect(parseTypstWidthCss("10em")).toBe("calc(160px * var(--pz, 1))");
    expect(parseTypstWidthCss("bad")).toBeNull();
    expect(parseTypstWidthCss(null)).toBeNull();
  });

  it("formats #image without caption and #figure with escaped caption", () => {
    expect(formatImageMarkup("lec.assets/a.png", "70%", "")).toBe(
      '#image("lec.assets/a.png", width: 70%)',
    );
    expect(formatImageMarkup("/img/plot.png", "8cm", "Wykres [1]\\")).toBe(
      '#figure(image("/img/plot.png", width: 8cm), caption: [Wykres \\[1\\]\\\\])',
    );
    expect(formatImageMarkup("a.png", "", "")).toBe('#image("a.png")');
  });

  it("formats byte sizes using localized templates", () => {
    const labels = {
      b: (value: string) => `${value} B`,
      kb: (value: string) => `${value} KB`,
      mb: (value: string) => `${value} MB`,
    };
    expect(formatByteSize(512, labels)).toBe("512 B");
    expect(formatByteSize(184 * 1024, labels)).toBe("184 KB");
    expect(formatByteSize(Math.round(2.1 * 1024 * 1024), labels)).toBe(
      "2.1 MB",
    );
  });
});
