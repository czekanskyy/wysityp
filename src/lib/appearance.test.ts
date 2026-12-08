import { describe, expect, it } from "vitest";

import {
  applyDocumentAccent,
  applyDocumentAutohide,
  applyDocumentTheme,
  applyDocumentUiSize,
  applyDocumentUiStyle,
  asAccent,
  asPageColor,
  asTheme,
  asUiSize,
  asUiStyle,
  resolvedDark,
  shownPageColor,
} from "./appearance";

type Root = {
  dataset: Record<string, string | undefined>;
  attrs: Set<string>;
  toggleAttribute(name: string, force?: boolean): boolean;
};

function withDocument(run: (root: Root) => void) {
  const attrs = new Set<string>();
  const root: Root = {
    dataset: {},
    attrs,
    toggleAttribute(name: string, force?: boolean) {
      const next = force === undefined ? !attrs.has(name) : force;
      if (next) attrs.add(name);
      else attrs.delete(name);
      return next;
    },
  };
  const previous = globalThis.document;
  globalThis.document = { documentElement: root } as unknown as Document;
  try {
    run(root);
  } finally {
    globalThis.document = previous;
  }
}

describe("asTheme", () => {
  // covers: AC-8
  it("reads light, dark, and system as themselves", () => {
    expect(asTheme("light")).toBe("light");
    expect(asTheme("dark")).toBe("dark");
    expect(asTheme("system")).toBe("system");
  });

  // covers: AC-8
  it("reads an empty word, a wrong case, or an unknown word as system", () => {
    expect(asTheme("")).toBe("system");
    expect(asTheme("Dark")).toBe("system");
    expect(asTheme(" light")).toBe("system");
    expect(asTheme("blue")).toBe("system");
  });
});

describe("asPageColor", () => {
  // covers: AC-9
  it("reads white, beige, graphite, and oled as themselves", () => {
    expect(asPageColor("white")).toBe("white");
    expect(asPageColor("beige")).toBe("beige");
    expect(asPageColor("graphite")).toBe("graphite");
    expect(asPageColor("oled")).toBe("oled");
  });

  // covers: AC-9
  it("reads an empty word, a wrong case, or an unknown word as white", () => {
    expect(asPageColor("")).toBe("white");
    expect(asPageColor("OLED")).toBe("white");
    expect(asPageColor(" beige")).toBe("white");
    expect(asPageColor("navy")).toBe("white");
  });
});

describe("applyDocumentTheme", () => {
  // covers: AC-8
  it("sets data-theme when the choice is light or dark", () => {
    withDocument((root) => {
      applyDocumentTheme("light");
      expect(root.dataset.theme).toBe("light");
      applyDocumentTheme("dark");
      expect(root.dataset.theme).toBe("dark");
    });
  });

  // covers: AC-8
  it("removes data-theme when the choice follows Windows or is not a forced theme", () => {
    withDocument((root) => {
      applyDocumentTheme("dark");
      applyDocumentTheme("system");
      expect(root.dataset.theme).toBeUndefined();

      applyDocumentTheme("light");
      applyDocumentTheme("");
      expect(root.dataset.theme).toBeUndefined();

      applyDocumentTheme("dark");
      applyDocumentTheme("blue");
      expect(root.dataset.theme).toBeUndefined();
    });
  });
});

describe("accent and UI size (spec 0010)", () => {
  // covers: AC-12
  it("leaves data-accent off for blue and sets it for the others", () => {
    withDocument((root) => {
      applyDocumentAccent("teal");
      expect(root.dataset.accent).toBe("teal");
      applyDocumentAccent("green");
      expect(root.dataset.accent).toBe("green");
      applyDocumentAccent("blue");
      expect(root.dataset.accent).toBeUndefined();
    });
  });

  // covers: AC-13
  it("leaves data-ui-size off for medium and sets it for small and large", () => {
    withDocument((root) => {
      applyDocumentUiSize("s");
      expect(root.dataset.uiSize).toBe("s");
      applyDocumentUiSize("l");
      expect(root.dataset.uiSize).toBe("l");
      applyDocumentUiSize("m");
      expect(root.dataset.uiSize).toBeUndefined();
    });
  });

  it("reads an unknown accent as blue and an unknown size as medium", () => {
    expect(asAccent("violet")).toBe("violet");
    expect(asAccent("pink")).toBe("blue");
    expect(asAccent("")).toBe("blue");
    expect(asUiSize("l")).toBe("l");
    expect(asUiSize("xl")).toBe("m");
    expect(asUiSize("S")).toBe("m");
  });
});

describe("page_follow (spec 0010)", () => {
  // covers: AC-14
  it("resolves the theme, with system following Windows", () => {
    expect(resolvedDark("dark", false)).toBe(true);
    expect(resolvedDark("light", true)).toBe(false);
    expect(resolvedDark("system", true)).toBe(true);
    expect(resolvedDark("system", false)).toBe(false);
  });

  // covers: AC-14
  it("shows white on light and graphite on dark while following, else the stored colour", () => {
    expect(shownPageColor("beige", true, false)).toBe("white");
    expect(shownPageColor("beige", true, true)).toBe("graphite");
    expect(shownPageColor("oled", true, false)).toBe("white");
    expect(shownPageColor("beige", false, true)).toBe("beige");
    expect(shownPageColor("oled", false, false)).toBe("oled");
  });
});

describe("ui_style and autohide DOM reflection (spec 0020)", () => {
  // covers: spec 0020 AC-1
  it("mirrors ui_style to data-ui='float' and removes it for fixed", () => {
    withDocument((root) => {
      applyDocumentUiStyle("float");
      expect(root.dataset.ui).toBe("float");
      applyDocumentUiStyle("fixed");
      expect(root.dataset.ui).toBeUndefined();
    });
    expect(asUiStyle("float")).toBe("float");
    expect(asUiStyle("fixed")).toBe("fixed");
    expect(asUiStyle("unknown")).toBe("fixed");
    expect(asUiStyle(undefined)).toBe("fixed");
  });

  // covers: spec 0020 AC-1
  it("mirrors all four autohide booleans to data-*-auto attributes on html", () => {
    withDocument((root) => {
      applyDocumentAutohide({
        top: true,
        sb: false,
        status: true,
        vtb: true,
      });
      expect(root.attrs.has("data-top-auto")).toBe(true);
      expect(root.attrs.has("data-sb-auto")).toBe(false);
      expect(root.attrs.has("data-status-auto")).toBe(true);
      expect(root.attrs.has("data-vtb-auto")).toBe(true);

      applyDocumentAutohide({
        top: false,
        sb: true,
        status: false,
        vtb: false,
      });
      expect(root.attrs.has("data-top-auto")).toBe(false);
      expect(root.attrs.has("data-sb-auto")).toBe(true);
      expect(root.attrs.has("data-status-auto")).toBe(false);
      expect(root.attrs.has("data-vtb-auto")).toBe(false);
    });
  });
});
