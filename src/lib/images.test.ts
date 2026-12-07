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
    expect(parseTypstWidthCss("0.5in")).toBe("calc(48px * var(--pz, 1))");
    expect(parseTypstWidthCss(".5em")).toBe("calc(8px * var(--pz, 1))");
    expect(parseTypstWidthCss(" 12.5mm ")).toBe("calc(47.24px * var(--pz, 1))");
    expect(parseTypstWidthCss("0%")).toBeNull();
    expect(parseTypstWidthCss("-10%")).toBeNull();
    expect(parseTypstWidthCss("12px")).toBeNull();
    expect(parseTypstWidthCss("1fr")).toBeNull();
    expect(parseTypstWidthCss("bad")).toBeNull();
    expect(parseTypstWidthCss("")).toBeNull();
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
    // Backslashes in relative paths normalize to forward slashes and quotes escape.
    expect(formatImageMarkup('lec.assets\\a"b.png', "invalid", "  ")).toBe(
      '#image("lec.assets/a\\"b.png")',
    );
    // Polish diacritics, nested/unmatched brackets, and XSS text escape cleanly.
    expect(
      formatImageMarkup(
        "lec.assets/wykres.webp",
        "50%",
        "Zażółć [[a]] ] <script>alert(1)</script> \\\\\\",
      ),
    ).toBe(
      '#figure(image("lec.assets/wykres.webp", width: 50%), caption: [Zażółć \\[\\[a\\]\\] \\] <script>alert(1)</script> \\\\\\\\])',
    );
  });

  it("formats byte sizes using localized templates", () => {
    const labels = {
      b: (value: string) => `${value} B`,
      kb: (value: string) => `${value} KB`,
      mb: (value: string) => `${value} MB`,
    };
    expect(formatByteSize(0, labels)).toBe("0 B");
    expect(formatByteSize(-10, labels)).toBe("0 B");
    expect(formatByteSize(Number.NaN, labels)).toBe("0 B");
    expect(formatByteSize(512, labels)).toBe("512 B");
    expect(formatByteSize(1023, labels)).toBe("1023 B");
    expect(formatByteSize(1024, labels)).toBe("1 KB");
    expect(formatByteSize(184 * 1024, labels)).toBe("184 KB");
    expect(formatByteSize(1024 * 1024, labels)).toBe("1.0 MB");
    expect(formatByteSize(Math.round(2.1 * 1024 * 1024), labels)).toBe(
      "2.1 MB",
    );
  });
});
