import { describe, expect, it } from "vitest";

import { packageLabel, sizeParts } from "./packages";

describe("packageLabel", () => {
  it("writes a package the way a note imports it", () => {
    expect(
      packageLabel({ namespace: "preview", name: "cetz", version: "0.3.4" }),
    ).toBe("@preview/cetz:0.3.4");
  });
});

describe("sizeParts", () => {
  it("uses megabytes with a Polish decimal comma from 1 MB", () => {
    expect(sizeParts(2.7 * 1024 * 1024, "pl")).toEqual({
      unit: "mb",
      value: "2,7",
    });
    expect(sizeParts(1024 * 1024, "pl")).toEqual({ unit: "mb", value: "1" });
  });

  it("uses a decimal point in English", () => {
    expect(sizeParts(1.8 * 1024 * 1024, "en")).toEqual({
      unit: "mb",
      value: "1.8",
    });
  });

  it("uses whole kilobytes below 1 MB and bytes below 1 KB", () => {
    expect(sizeParts(640 * 1024, "pl")).toEqual({ unit: "kb", value: "640" });
    expect(sizeParts(96 * 1024 + 100, "pl")).toEqual({
      unit: "kb",
      value: "96",
    });
    expect(sizeParts(300, "pl")).toEqual({ unit: "b", value: "300" });
  });

  it("reads a missing size as zero bytes", () => {
    expect(sizeParts(null, "pl")).toEqual({ unit: "b", value: "0" });
    expect(sizeParts(undefined, "en")).toEqual({ unit: "b", value: "0" });
  });
});
