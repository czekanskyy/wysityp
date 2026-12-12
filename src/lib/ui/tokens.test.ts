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
