// The app does not depend on Node types. Vitest runs this file in Node.
// @ts-expect-error node:fs is available at test time and is not a project dependency.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { commandMatches, foldPolish, matchSegments } from "./fold";
import { icons } from "./icons";

const tokens = readFileSync(
  new URL("../../styles/tokens.css", import.meta.url),
  "utf8",
);
const base = readFileSync(
  new URL("../../styles/base.css", import.meta.url),
  "utf8",
);
const ui = readFileSync(
  new URL("../../styles/ui.css", import.meta.url),
  "utf8",
);
const shell = readFileSync(
  new URL("../../styles/shell.css", import.meta.url),
  "utf8",
);
const editor = readFileSync(
  new URL("../../styles/editor.css", import.meta.url),
  "utf8",
);
const exportTokens = readFileSync(
  new URL("../../../design/claude-design/papier/tokens.css", import.meta.url),
  "utf8",
);

function declarations(css: string): string[] {
  return [...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(
    (match) => `${match[1]}: ${match[2].trim()}`,
  );
}

const iconIds = [
  "search",
  "code",
  "light",
  "bulletList",
  "export",
  "page",
  "split",
  "rename",
  "folder",
  "inlineMath",
  "redo",
  "settings",
  "chevronDown",
  "chevronLeft",
  "chevronUp",
  "folderPlus",
  "delete",
  "dark",
  "save",
  "table",
  "undo",
  "plus",
  "close",
  "italic",
  "keyboard",
  "bold",
  "more",
  "heading",
  "note",
  "panel",
  "quote",
  "image",
  "chevronRight",
  "link",
  "openFolder",
  "blockMath",
  "strike",
  "numberedList",
  "warning",
  "shield",
  "info",
  "package",
  "palette",
  "pdf",
  "monitor",
  "type",
  "underline",
  "superscript",
  "subscript",
  "highlight",
  "textColor",
  "termList",
  "outdent",
  "indent",
  "align",
  "symbol",
  "shape",
  "footnote",
  "mention",
  "blocks",
  "codeBlock",
  "check",
  "error",
  "pilcrow",
  "eraser",
  "alignCenter",
  "alignRight",
  "alignJustify",
  "pagebreak",
  "clock",
  "eye",
  "copy",
  "reveal",
  "home",
  "arrowLeft",
  "minus",
  "fitWidth",
  "fitPage",
  "surround",
  "corner",
  "pin",
  "pinOff",
  "book",
  "bookmark",
  "sigma",
  "func",
  "grid",
  "atom",
  "flask",
  "chart",
  "globe",
  "bulb",
  "star",
  "heart",
  "flag",
  "calendar",
  "cap",
  "tag",
  "command",
  "lineNum",
  "sparkle",
  "terminal",
];

describe("papier tokens", () => {
  it("keeps the export colour names and values, and leaves font families out", () => {
    const exported = declarations(exportTokens).filter(
      (line) => !line.startsWith("--font-"),
    );
    for (const line of exported) {
      expect(tokens).toContain(line);
    }
    expect(tokens).not.toContain("--font-ui");
    expect(tokens).not.toContain("--font-prose");
    expect(tokens).not.toContain("--font-math");
    expect(tokens).not.toContain("--font-mono");
    expect(tokens).not.toContain("font-family");
    expect(tokens).toContain('[data-theme="dark"]');
    expect(tokens).toContain("--page-bg: var(--page-white-bg)");
  });

  it("records the three motion values as text", () => {
    expect(base).toContain("--motion-fast: 120ms");
    expect(base).toContain("--motion-mid: 180ms");
    expect(base).toContain("--motion-pop: 180ms");
    expect(base).toContain("--motion-slow: 240ms");
    expect(base).toContain("--ease-standard:");
    expect(base).toContain("--motion-fast: 0ms");
    expect(base).toContain("--motion-mid: 0ms");
    expect(base).toContain("--motion-pop: 0ms");
    expect(base).toContain("--motion-slow: 0ms");
    expect(base).toContain("prefers-reduced-motion");
    expect(base).toContain("prefers-color-scheme: dark");
    expect(base).toContain("prefers-contrast: more");
    expect(base).toContain("--color-bg: #1a1b1e");
  });
});

describe("menu box", () => {
  // A menu is a manual popover (top layer). The UA popover rules centre it
  // with inset 0 and give it their own colours, so the rule must reset them.
  it("resets the popover defaults that would stretch and recolour the box", () => {
    const rule = /^\.menu \{([^}]*)\}/m.exec(ui)?.[1] ?? "";
    expect(rule).toContain("position: fixed");
    expect(rule).toContain("inset: auto");
    expect(rule).toContain("width: auto");
    expect(rule).toContain("height: auto");
    expect(rule).toContain("color: var(--color-text)");
  });
});

describe("view switch", () => {
  // The prototype segment is 22 px high, so with padding and border it is
  // 28 px and the toolbar stays 41 px. The shared option is 28 px high.
  it("makes the toolbar view switch options 22 px high", () => {
    const rule =
      /\.wt-toolbar \.tb-r button\.seg-option \{([^}]*)\}/.exec(shell)?.[1] ??
      "";
    expect(rule).toContain("height: 22px");
  });
});

describe("small button", () => {
  // The prototype .btn.sm is 12 px text (the PDF button, the Settings buttons).
  it("sets the sm button text to 12 px", () => {
    const rule = /^button\.btn\.sm \{([^}]*)\}/m.exec(ui)?.[1] ?? "";
    expect(rule).toContain("font-size: 12px");
  });
});

describe("root row count", () => {
  // The prototype root row count is muted text; tree row counts are faint.
  it("colours the root row count muted", () => {
    const rule =
      /\.sb button\.root-btn \.badge \{([^}]*)\}/.exec(shell)?.[1] ?? "";
    expect(rule).toContain("color: var(--color-text-muted)");
  });
});

describe("status bar counts", () => {
  // Spec 0012 AC-20: margin/padding/weight live on .pb-btn; inner count spans are inline-flex with 5 px gap.
  it("draws the problems button and inner error, warning, and clean marks", () => {
    const btn = /\.status \.pb-btn \{([^}]*)\}/.exec(shell)?.[1] ?? "";
    expect(btn).toContain("gap: 5px");
    expect(btn).toContain("margin-left: 2px");
    expect(btn).toContain("padding-right: 4px");
    expect(btn).toContain("font-weight: 500");

    const spans =
      /\.status \.err-cnt,\s*\.status \.warn-cnt,\s*\.status \.ok-cnt \{([^}]*)\}/.exec(
        shell,
      )?.[1] ?? "";
    expect(spans).toContain("display: inline-flex");
    expect(spans).toContain("align-items: center");
    expect(spans).toContain("gap: 5px");
  });
});

describe("icons", () => {
  it("draws the shared icons, including the formatting toolbar", () => {
    expect(Object.keys(icons).sort()).toEqual([...iconIds].sort());
  });
});

describe("command matching", () => {
  it("folds Polish marks both ways and ignores case", () => {
    expect(foldPolish("Źródło")).toBe("zrodlo");
    expect(commandMatches("Całka", "calka")).toBe(true);
    expect(commandMatches("Całka", "CAŁKA")).toBe(true);
    expect(commandMatches("Zbiór", "zbior")).toBe(true);
    expect(commandMatches("Notatka", "  ")).toBe(true);
    expect(commandMatches("Notatka", "xyz")).toBe(false);
  });
});

describe("match segments", () => {
  it("marks a substring, then a subsequence, and keeps the label whole otherwise", () => {
    expect(matchSegments("Nowa notatka", "nota")).toEqual([
      { text: "Nowa ", hit: false },
      { text: "nota", hit: true },
      { text: "tka", hit: false },
    ]);
    expect(matchSegments("Zbiór", "zbior")).toEqual([
      { text: "Zbiór", hit: true },
    ]);
    expect(matchSegments("Nowa", "nw")).toEqual([
      { text: "N", hit: true },
      { text: "o", hit: false },
      { text: "w", hit: true },
      { text: "a", hit: false },
    ]);
    expect(matchSegments("Nowa", "xyz")).toEqual([
      { text: "Nowa", hit: false },
    ]);
    expect(matchSegments("Nowa", " ")).toEqual([{ text: "Nowa", hit: false }]);
  });
});

describe("editor contrast", () => {
  it("uses interface theme colours in source mode and page colours only when rendered", () => {
    const baseRule = /^\.cm-editor \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(baseRule).toContain("color: var(--color-text)");
    expect(baseRule).not.toContain("var(--page-text)");

    const gutterRule =
      /^\.cm-editor \.cm-gutters \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(gutterRule).toContain("background: var(--color-bg)");
    expect(gutterRule).toContain("color: var(--color-text-faint)");

    const sourceCursorRule =
      /\.cm-editor \.cm-cursor,\s*\.cm-editor \.cm-dropCursor \{([^}]*)\}/.exec(
        editor,
      )?.[1] ?? "";
    expect(sourceCursorRule).toContain("border-left-color: var(--color-text)");

    const renderedRule =
      /^\.cm-editor\.cm-rendered \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(renderedRule).toContain("background: var(--page-bg)");
    expect(renderedRule).toContain("color: var(--page-text)");

    const renderedCursorRule =
      /\.cm-editor\.cm-rendered \.cm-cursor,\s*\.cm-editor\.cm-rendered \.cm-dropCursor \{([^}]*)\}/.exec(
        editor,
      )?.[1] ?? "";
    expect(renderedCursorRule).toContain("border-left-color: var(--page-text)");
  });

  // covers: spec 0015 AC-8
  it("defines spell tokens across light, dark, system, and all four page colours with zero motion", () => {
    expect(tokens).toContain("--color-spell: #c8372d");
    expect(tokens).toContain("--color-spell: #f07c70");
    expect(base).toContain("--color-spell: #f07c70");
    expect(tokens).toContain("--page-white-spell: #c8372d");
    expect(tokens).toContain("--page-beige-spell: #b43226");
    expect(tokens).toContain("--page-graphite-spell: #f07c70");
    expect(tokens).toContain("--page-oled-spell: #f2877c");

    const linkIdx = editor.indexOf(".cm-link {");
    const spellIdx = editor.indexOf(".cm-spell-err {");
    expect(linkIdx).toBeGreaterThan(-1);
    expect(spellIdx).toBeGreaterThan(linkIdx);

    const spellRule = /^\.cm-spell-err \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(spellRule).toContain("text-decoration-style: wavy");
    expect(spellRule).toContain("text-decoration-color: var(--color-spell)");
    expect(spellRule).toContain("transition: none");
    expect(spellRule).toContain("animation: none");

    const renderedSpellRule =
      /\.cm-editor\.cm-rendered \.cm-spell-err \{([^}]*)\}/.exec(editor)?.[1] ??
      "";
    expect(renderedSpellRule).toContain(
      "text-decoration-color: var(--page-spell)",
    );

    const spellMenuRule =
      /^\.menu\.spell-menu \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(spellMenuRule).toContain("zoom: var(--ui-zoom)");
    expect(spellMenuRule).toContain(
      "max-width: calc((100vw - var(--space-4)) / var(--ui-zoom, 1))",
    );
    expect(spellMenuRule).toContain(
      "max-height: calc((100vh - 24px) / var(--ui-zoom, 1))",
    );
  });

  // covers: spec 0016 AC-18
  it("scales dialog.dlg bounds by --ui-zoom and keeps .dlg-body min-height: 0", () => {
    const dlgRule = /^dialog\.dlg \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(dlgRule).toContain(
      "max-width: calc((100vw - 32px) / var(--ui-zoom, 1))",
    );
    expect(dlgRule).toContain(
      "max-height: calc((100vh - 100px) / var(--ui-zoom, 1))",
    );

    const bodyRule = /^\.dlg-body \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(bodyRule).toContain("min-height: 0");

    const linkDlgRule =
      /^dialog\.dlg\.ins-link \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(linkDlgRule).toContain(
      "width: min(30rem, calc((100vw - 32px) / var(--ui-zoom, 1)))",
    );

    const imgDlgRule =
      /^dialog\.dlg\.ins-img \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(imgDlgRule).toContain(
      "width: min(34rem, calc((100vw - 32px) / var(--ui-zoom, 1)))",
    );

    const figRule = /^\.cm-figure-frame \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(figRule).toContain("transition: none");
    expect(figRule).toContain("animation: none");

    const tblDlgRule = /^dialog\.dlg\.tbl \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(tblDlgRule).toContain(
      "width: min(680px, calc((100vw - 32px) / var(--ui-zoom, 1)))",
    );

    const tblWrapRule = /^\.cm-tbl-wrap \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(tblWrapRule).toContain("background: var(--page-bg)");
    expect(tblWrapRule).toContain("color: var(--page-text)");
    expect(tblWrapRule).toContain("border: 1px solid var(--page-border)");
    expect(tblWrapRule).toContain("transition: none");
    expect(tblWrapRule).toContain("animation: none");

    const tblCellRule =
      /^input\.cm-tbl-cell \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(tblCellRule).toContain("transition: none");
    expect(tblCellRule).toContain("animation: none");
    expect(tblCellRule).toContain("var(--pz, 1)");

    const figCaptionRule =
      /^\.cm-image-caption \{([^}]*)\}/m.exec(editor)?.[1] ?? "";
    expect(figCaptionRule).toContain("var(--page-muted)");
    expect(figCaptionRule).toContain("var(--pz, 1)");

    expect(shell).toContain("@media (max-width: 640px)");
    expect(shell).toContain(".tbl-body");
    expect(shell).toContain(".tgrid");
    expect(shell).toContain(".tc");

    const imgHoverRule =
      /^button\.img-row:hover \{([^}]*)\}/m.exec(shell)?.[1] ?? "";
    expect(imgHoverRule).toContain("background: var(--color-hover)");
    expect(shell).not.toContain("--color-surface-hover");
  });

  // covers: spec 0021 AC-17
  it("defines --ic-* icon colour tokens across light, dark, and system-dark with >= 4.5:1 contrast", () => {
    const icNames = [
      "--ic-red",
      "--ic-orange",
      "--ic-amber",
      "--ic-green",
      "--ic-teal",
      "--ic-blue",
      "--ic-violet",
      "--ic-pink",
    ];
    const relLum = (hex: string): number => {
      const n = Number.parseInt(hex.slice(1), 16);
      const chan = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * chan[0]! + 0.7152 * chan[1]! + 0.0722 * chan[2]!;
    };
    const contrast = (a: string, b: string): number => {
      const la = relLum(a);
      const lb = relLum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    const lightBlock =
      /:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "";
    const darkBlock =
      /\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "";
    const sysDarkBlock =
      /:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/.exec(base)?.[1] ?? "";

    for (const name of icNames) {
      const lightVal = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(
        lightBlock,
      )?.[1];
      const darkVal = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(
        darkBlock,
      )?.[1];
      const sysVal = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(
        sysDarkBlock,
      )?.[1];
      expect(lightVal, `${name} light`).toBeTruthy();
      expect(darkVal, `${name} dark`).toBeTruthy();
      expect(sysVal, `${name} system-dark`).toBe(darkVal);
      // Contrast against light sidebar bg (#f6f4ef) and dark raised surface (#27292c).
      expect(
        contrast(lightVal!, "#f6f4ef"),
        `${name} light contrast`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(darkVal!, "#27292c"),
        `${name} dark contrast`,
      ).toBeGreaterThanOrEqual(4.5);
    }

    expect(shell).toContain(".topbar .wt-tag");
    expect(shell).toContain("@media (max-width: 760px)");
  });
});

// Spec 0004 AC-1 to AC-4: the token and focus rules as the built CSS states
// them. A small rule reader keeps each check to one rule and its media block,
// so a token missing from one theme or a focus rule that loses the cascade is
// caught without snapshotting whole files.
type CssRule = {
  file: string;
  order: number;
  media: string | null;
  selectors: string[];
  body: string;
};

function readRules(file: string): CssRule[] {
  const css = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const rules: CssRule[] = [];
  const walk = (text: string, media: string | null) => {
    let at = 0;
    while (at < text.length) {
      const open = text.indexOf("{", at);
      if (open < 0) return;
      const prelude = text.slice(at, open).trim();
      let depth = 1;
      let end = open + 1;
      while (end < text.length && depth > 0) {
        if (text[end] === "{") depth += 1;
        else if (text[end] === "}") depth -= 1;
        end += 1;
      }
      const inner = text.slice(open + 1, end - 1);
      if (prelude.startsWith("@media") || prelude.startsWith("@supports")) {
        walk(inner, prelude);
      } else if (!prelude.startsWith("@")) {
        rules.push({
          file,
          order: 0,
          media,
          selectors: prelude.split(",").map((part) => part.trim()),
          body: inner,
        });
      }
      at = end;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""), null);
  return rules;
}

/** Every stylesheet main.ts loads, in the order it loads them. */
const cascadeFiles = [
  "styles/tokens.css",
  "styles/base.css",
  "styles/fonts.css",
  "app.css",
  "styles/ui.css",
  "styles/editor.css",
  "styles/settings.css",
  "styles/shell.css",
];

const cascade: CssRule[] = cascadeFiles
  .flatMap((file) => readRules(file))
  .map((rule, order) => ({ ...rule, order }));

function customProps(body: string): Map<string, string> {
  return new Map(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((match) => [
      match[1]!,
      match[2]!.trim(),
    ]),
  );
}

function ruleFor(
  file: string,
  selectors: readonly string[],
  media: string | null,
): CssRule {
  const found = cascade.find(
    (rule) =>
      rule.file === file &&
      rule.media === media &&
      rule.selectors.join(",") === selectors.join(","),
  );
  if (!found) throw new Error(`no rule ${selectors.join(", ")} in ${file}`);
  return found;
}

const themed = /^--(color|syntax|tag|shadow)-/;

function themedProps(rule: CssRule): Map<string, string> {
  return new Map(
    [...customProps(rule.body)].filter(([name]) => themed.test(name)),
  );
}

describe("light and dark tokens", () => {
  const light = themedProps(
    ruleFor("styles/tokens.css", [":root", '[data-theme="light"]'], null),
  );
  const dark = themedProps(
    ruleFor("styles/tokens.css", ['[data-theme="dark"]'], null),
  );
  const systemDark = themedProps(
    ruleFor(
      "styles/base.css",
      [":root:not([data-theme])"],
      "@media (prefers-color-scheme: dark)",
    ),
  );

  // covers: AC-1, a token missing from one theme paints that theme with the other's colour
  it("defines every colour, syntax, tag, and shadow token in both the light and the dark theme", () => {
    expect(light.size).toBeGreaterThan(50);
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
  });

  // covers: AC-2, the Windows dark setting paints exactly the forced dark palette
  it("repeats the forced dark values, name for name, in the system dark block", () => {
    expect(Object.fromEntries(systemDark)).toEqual(Object.fromEntries(dark));
  });

  it("gives the dark theme its own values for the main surfaces", () => {
    for (const name of [
      "--color-bg",
      "--color-surface",
      "--color-text",
      "--color-border",
      "--color-focus-ring",
    ]) {
      expect(dark.get(name), name).not.toBe(light.get(name));
    }
  });

  // covers: AC-2, color-scheme follows the theme so scrollbars and fields match
  it("sets color-scheme to follow Windows, or to the forced theme", () => {
    expect(ruleFor("styles/base.css", ["html"], null).body).toContain(
      "color-scheme: light dark",
    );
    expect(
      ruleFor("styles/base.css", ['html[data-theme="light"]'], null).body,
    ).toContain("color-scheme: light;");
    expect(
      ruleFor("styles/base.css", ['html[data-theme="dark"]'], null).body,
    ).toContain("color-scheme: dark;");
  });

  // covers: AC-4, stronger contrast is written after the theme blocks and wins in every theme
  it("writes the stronger contrast block after both dark blocks and on every theme selector", () => {
    const contrast = cascade.find(
      (rule) => rule.media === "@media (prefers-contrast: more)",
    )!;
    expect(contrast.selectors).toEqual(
      expect.arrayContaining([
        ":root",
        ":root:not([data-theme])",
        '[data-theme="light"]',
        '[data-theme="dark"]',
      ]),
    );
    const props = customProps(contrast.body);
    expect(props.get("--color-border")).toBe("var(--color-border-strong)");
    expect(props.get("--color-text-muted")).toBe("var(--color-text)");
    const darkBlocks = cascade.filter(
      (rule) =>
        rule.selectors.includes('[data-theme="dark"]') ||
        (rule.media === "@media (prefers-color-scheme: dark)" &&
          rule.selectors.includes(":root:not([data-theme])")),
    );
    for (const block of darkBlocks.filter((rule) => rule !== contrast)) {
      if (!themedProps(block).has("--color-border")) continue;
      expect(contrast.order).toBeGreaterThan(block.order);
    }
  });

  it("loads the token file before the base file, as the cascade above assumes", () => {
    const main = readFileSync(
      new URL("../../main.ts", import.meta.url),
      "utf8",
    );
    const order = cascadeFiles.map((file) => main.indexOf(`"./${file}"`));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe("page colours", () => {
  const colours = ["white", "beige", "graphite", "oled"] as const;
  const sets = ruleFor("styles/tokens.css", [":root"], null);
  const pageRoot = cascade.find(
    (rule) =>
      rule.file === "styles/tokens.css" &&
      rule.selectors.join(",") === ":root" &&
      rule.body.includes("--page-white-bg"),
  )!;

  // covers: AC-3, every page colour has the same set of page tokens
  it("defines the same page tokens for white, beige, graphite, and OLED", () => {
    expect(sets).toBeTruthy();
    const names = [...customProps(pageRoot.body).keys()];
    const suffixes = (colour: string) =>
      names
        .filter((name) => name.startsWith(`--page-${colour}-`))
        .map((name) => name.slice(`--page-${colour}-`.length))
        .sort();
    const white = suffixes("white");
    for (const required of ["bg", "text", "muted", "math", "code-bg"]) {
      expect(white).toContain(required);
    }
    for (const colour of colours) {
      expect(suffixes(colour), colour).toEqual(white);
    }
  });

  // covers: AC-3, each data-page block points every alias at its own colour
  it("points every --page alias at the chosen colour, with white as the default", () => {
    const suffixes = [...customProps(pageRoot.body).keys()]
      .filter((name) => name.startsWith("--page-white-"))
      .map((name) => name.slice("--page-white-".length));
    for (const colour of colours) {
      const selectors =
        colour === "white"
          ? ['[data-page="white"]', ":root"]
          : [`[data-page="${colour}"]`];
      const aliases = customProps(
        ruleFor("styles/tokens.css", selectors, null).body,
      );
      for (const suffix of suffixes) {
        expect(aliases.get(`--page-${suffix}`), `${colour} ${suffix}`).toBe(
          `var(--page-${colour}-${suffix})`,
        );
      }
    }
  });

  it("keeps the page colours out of the theme blocks", () => {
    for (const rule of cascade.filter((item) =>
      item.selectors.some((selector) => selector.includes("data-theme")),
    )) {
      expect(rule.body).not.toMatch(/--page-/);
    }
  });
});

describe("motion", () => {
  // covers: AC-4, reduced motion zeroes every motion token and stops the card
  it("sets every motion token to 0ms and stops the card under reduced motion", () => {
    const declared = [
      ...customProps(
        cascade.find(
          (rule) =>
            rule.file === "styles/base.css" &&
            rule.media === null &&
            rule.body.includes("--motion-fast"),
        )!.body,
      ).keys(),
    ].filter((name) => name.startsWith("--motion-"));
    expect(declared).toEqual(
      expect.arrayContaining([
        "--motion-fast",
        "--motion-pop",
        "--motion-slow",
      ]),
    );
    const reduced = cascade.filter(
      (rule) => rule.media === "@media (prefers-reduced-motion: reduce)",
    );
    const zeroed = customProps(
      reduced.find(
        (rule) =>
          rule.file === "styles/base.css" && rule.selectors.includes(":root"),
      )!.body,
    );
    for (const name of declared) {
      expect(zeroed.get(name), name).toBe("0ms");
    }
    const everything = reduced.find((rule) => rule.selectors.includes("*"))!;
    expect(everything.body).toMatch(/transition-duration:\s*1ms !important/);
    expect(everything.body).toMatch(/animation-duration:\s*1ms !important/);
    const cardHover = reduced.find((rule) =>
      rule.selectors.includes(".card:hover"),
    );
    expect(cardHover?.body).toContain("transform: none");
  });

  // covers: AC-4 and the gap table, no spinner animation and no chevron transition
  it("adds no spinner keyframes and no chevron transition", () => {
    for (const file of cascadeFiles) {
      const css = readFileSync(
        new URL(`../../${file}`, import.meta.url),
        "utf8",
      );
      expect(css, file).not.toMatch(/@keyframes\s+spin/);
    }
    const chevrons = cascade.filter(
      (rule) =>
        rule.file === "app.css" &&
        rule.selectors.some((selector) => selector.includes(".chevron")),
    );
    for (const rule of chevrons) {
      expect(rule.body).not.toContain("transition");
    }
  });
});

/** [ids, classes and attributes and pseudo classes, elements] */
function specificity(selector: string): [number, number, number] {
  let rest = selector;
  let extra: [number, number, number] = [0, 0, 0];
  rest = rest.replace(/:where\([^()]*\)/g, "");
  rest = rest.replace(/:(not|is|has)\(([^()]*)\)/g, (_all, _name, inner) => {
    const best = (inner as string)
      .split(",")
      .map((part) => specificity(part.trim()))
      .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]!;
    extra = [extra[0] + best[0], extra[1] + best[1], extra[2] + best[2]];
    return "";
  });
  const attrs = rest.match(/\[[^\]]*\]/g)?.length ?? 0;
  rest = rest.replace(/\[[^\]]*\]/g, "");
  const ids = rest.match(/#[\w-]+/g)?.length ?? 0;
  const classes = rest.match(/\.[\w-]+/g)?.length ?? 0;
  const pseudoElements = rest.match(/::[\w-]+/g)?.length ?? 0;
  rest = rest.replace(/::[\w-]+/g, "");
  const pseudoClasses = rest.match(/:[\w-]+/g)?.length ?? 0;
  const elements = rest
    .split(/[\s>+~]+/)
    .filter((compound) => /^[a-zA-Z]/.test(compound)).length;
  return [
    ids + extra[0],
    classes + attrs + pseudoClasses + extra[1],
    elements + pseudoElements + extra[2],
  ];
}

/** The element and classes of the last compound, the part that picks the element. */
function subject(selector: string): { element: string; classes: string[] } {
  const last =
    selector
      .replace(/\[[^\]]*\]/g, "")
      .split(/[\s>+~]+/)
      .pop() ?? "";
  return {
    element: /^[a-zA-Z][\w-]*/.exec(last)?.[0] ?? "",
    classes: [...last.matchAll(/\.([\w-]+)/g)].map((match) => match[1]!),
  };
}

const forcedOutlines = cascade
  .filter(
    (rule) =>
      rule.media === "@media (forced-colors: active)" &&
      /outline:\s*2px solid CanvasText/.test(rule.body),
  )
  .flatMap((rule) =>
    rule.selectors.map((selector) => ({ selector, order: rule.order })),
  );

function outlineRemovals(): {
  selector: string;
  order: number;
  file: string;
}[] {
  return cascade
    .filter(
      (rule) =>
        rule.media !== "@media (forced-colors: active)" &&
        /(^|[;\s])outline:\s*(none|0)\s*(;|$)/.test(rule.body),
    )
    .flatMap((rule) =>
      rule.selectors.map((selector) => ({
        selector,
        order: rule.order,
        file: rule.file,
      })),
    );
}

/** True when a forced colours outline rule beats `removal` on the same element. */
function systemOutlineWins(removal: { selector: string; order: number }) {
  const target = subject(removal.selector);
  return forcedOutlines.some((forced) => {
    const key = subject(forced.selector);
    if (key.element && key.element !== target.element) return false;
    if (!key.classes.every((name) => target.classes.includes(name))) {
      return false;
    }
    const a = specificity(forced.selector);
    const b = specificity(removal.selector);
    const compare = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    return compare > 0 || (compare === 0 && forced.order > removal.order);
  });
}

describe("focus rings", () => {
  // covers: AC-4, raw controls in app.css draw two rings and drop the browser ring
  it("draws the two ring focus on raw buttons, selects, and inputs", () => {
    const rule = ruleFor(
      "app.css",
      ["button:focus-visible", "select:focus-visible", "input:focus-visible"],
      null,
    );
    expect(rule.body).toContain("outline: none");
    expect(rule.body.replace(/\s+/g, " ")).toContain(
      "box-shadow: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-focus-ring)",
    );
  });

  // covers: AC-4, tree rows and menu items use the inner ring
  it("draws an inner ring on menu items and tree rows", () => {
    const rule = ruleFor(
      "styles/ui.css",
      ["button.menu-item:focus-visible", "nav.sidebar .tree-row:focus-visible"],
      null,
    );
    expect(rule.body).toContain(
      "box-shadow: inset 0 0 0 2px var(--color-focus-ring)",
    );
  });

  // covers: AC-4 and the gap table, every named shared control gets a system outline
  it("gives each control the spec names a CanvasText outline under forced colours", () => {
    const named = [
      "html button:focus-visible",
      "html select:focus-visible",
      "html input:focus-visible",
      "html nav.sidebar .tree-row:focus-visible",
      "html button.menu-item:focus-visible",
      "html .palette-option:focus-visible",
      "html button.section-title:focus-visible",
      "html button.tag-main:focus-visible",
      "html button.card:focus-visible",
      "html button.card-title-btn:focus-visible",
      "html input.sidebar-search:focus-visible",
    ];
    const selectors = forcedOutlines.map((forced) => forced.selector);
    for (const selector of named) {
      expect(selectors, selector).toContain(selector);
    }
  });

  // covers: AC-4, no shared control rule takes the system outline away again.
  // Forced colours drops box-shadow, so a lost outline means no focus at all.
  it("keeps the system outline on raw controls, menu items, palette rows, tree rows, and the sidebar search", () => {
    const shared =
      /(^|\.)(menu-item|palette-option|tree-row|sidebar-search|section-title|tag-main|tag-remove|card|card-title-btn|btn|ibtn|seg-option|menu-trigger)\b/;
    const removals = outlineRemovals().filter(
      (removal) =>
        removal.file === "app.css" ||
        removal.file === "styles/ui.css" ||
        shared.test(
          subject(removal.selector)
            .classes.map((c) => `.${c}`)
            .join(""),
        ),
    );
    expect(removals.length).toBeGreaterThan(4);
    const lost = removals
      .filter((removal) => !systemOutlineWins(removal))
      .map((removal) => `${removal.file}: ${removal.selector}`);
    expect(lost).toEqual([]);
  });

  // These rows set `outline: none` above the plain `html button` rule and
  // show focus with a box-shadow, which forced colours drops. Each needs its
  // own forced colours outline, or a Windows contrast theme shows no focus.
  it("keeps the system outline on rows that draw focus with a shadow", () => {
    for (const selector of [
      ".sb button.root-btn:focus-visible",
      ".sb button.res:focus-visible",
      "button.sb-edge:focus-visible",
      ".sb-resize:focus-visible",
      "dialog.settings-modal.quiet .st-nav button:focus-visible",
      ".ui-opt:focus-visible",
    ]) {
      const removal = outlineRemovals().find(
        (item) => item.selector === selector,
      );
      expect(removal, selector).toBeDefined();
      expect(systemOutlineWins(removal!), selector).toBe(true);
    }
  });

  it("reads specificity the way the cascade does", () => {
    expect(specificity("html button:focus-visible")).toEqual([0, 1, 2]);
    expect(specificity(".sb button.root-btn:focus-visible")).toEqual([0, 3, 1]);
    expect(specificity('.palette-option[aria-selected="true"]')).toEqual([
      0, 2, 0,
    ]);
    expect(specificity("button:not(:disabled)")).toEqual([0, 1, 1]);
  });
});

// covers: spec 0004 AC-9, desktop verify finding D2: the print preview is
// not recoloured by the note page colour
describe("print preview sheet", () => {
  it("keeps a rendered preview sheet paper white whatever the page colour", () => {
    expect(shell).toMatch(
      /\.pg-sheet\.pg-sheet-svg:not\(\.pg-sheet-empty\)\s*\{\s*--page-border:\s*var\(--page-white-border\);\s*background:\s*var\(--page-white-bg\);/,
    );
  });
});
