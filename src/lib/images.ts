import { escapeContentBrackets, escapeTypstString } from "./links";

export const IMAGE_WIDTH_PRESETS = ["100%", "70%", "50%", "8cm"] as const;
export const DEFAULT_IMAGE_WIDTH = "70%";

const WIDTH_PATTERN = /^(\d+(?:\.\d+)?|\.\d+)(%|cm|mm|pt|in|em)$/;

/**
 * Accepts a trimmed positive Typst length or percentage with unit
 * `%`, `cm`, `mm`, `pt`, `in`, or `em`.
 */
export function isValidTypstWidth(raw: string): boolean {
  const trimmed = raw.trim();
  const match = WIDTH_PATTERN.exec(trimmed);
  if (!match) return false;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0;
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * Converts a Typst image width to CSS for the rendered page widget:
 * `%` stays percentage-based (clamped to `<= 100%`), while physical Typst
 * units (`cm`, `mm`, `pt`, `in`, `em`) convert to CSS `px` at 96 DPI
 * (matching `PAGE_W = 794` in `pageView.ts`) multiplied by `var(--pz, 1)`.
 */
export function parseTypstWidthCss(width: string | null): string | null {
  if (!width) return null;
  const trimmed = width.trim();
  const match = WIDTH_PATTERN.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(num) || num <= 0) return null;
  if (unit === "%") {
    return `${formatNumber(Math.min(100, num))}%`;
  }
  let px: number;
  switch (unit) {
    case "in":
      px = num * 96;
      break;
    case "cm":
      px = num * (96 / 2.54);
      break;
    case "mm":
      px = num * (96 / 25.4);
      break;
    case "pt":
      px = num * (96 / 72);
      break;
    case "em":
      px = num * 16;
      break;
    default:
      return null;
  }
  return `calc(${formatNumber(px)}px * var(--pz, 1))`;
}

/**
 * Formats `#image("path", width: W)` when caption is empty, or
 * `#figure(image("path", width: W), caption: [...])` when caption is non-empty.
 */
export function formatImageMarkup(
  relativePath: string,
  width: string,
  caption: string,
): string {
  const safePath = escapeTypstString(relativePath.replaceAll("\\", "/").trim());
  const cleanWidth = width.trim();
  const args =
    cleanWidth && isValidTypstWidth(cleanWidth)
      ? `"${safePath}", width: ${cleanWidth}`
      : `"${safePath}"`;
  const cleanCaption = caption.trim();
  if (!cleanCaption) return `#image(${args})`;
  return `#figure(image(${args}), caption: [${escapeContentBrackets(cleanCaption)}])`;
}

export type ByteSizeLabels = {
  b: (value: string) => string;
  kb: (value: string) => string;
  mb: (value: string) => string;
};

/** Formats a byte count using the app's localized `settings_size_*` labels. */
export function formatByteSize(bytes: number, labels: ByteSizeLabels): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) {
    return labels.b(String(Math.round(safe)));
  }
  if (safe < 1024 * 1024) {
    return labels.kb(String(Math.max(1, Math.round(safe / 1024))));
  }
  return labels.mb((safe / (1024 * 1024)).toFixed(1));
}
