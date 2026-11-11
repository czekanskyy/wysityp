import type { NoteView } from "./noteSafety";

/** A number setting on a grid, the same grid Rust checks it against. */
export type StepRange = { min: number; max: number; step: number };

export const SOURCE_SIZE_RANGE: StepRange = { min: 11, max: 20, step: 1 };
export const RENDER_SIZE_RANGE: StepRange = { min: 13, max: 24, step: 1 };
export const LINE_HEIGHT_RANGE: StepRange = { min: 1.3, max: 2, step: 0.05 };
/** PDF margin in centimetres. */
export const PDF_MARGIN_RANGE: StepRange = { min: 1, max: 4, step: 0.5 };

/** The paper sizes Rust accepts for `pdf_paper`. */
export const PDF_PAPERS = ["A4", "A5", "Letter"] as const;
export type PdfPaper = (typeof PDF_PAPERS)[number];

/** A stored `pdf_paper` value, or A4 for anything else. */
export function pdfPaper(value: string | undefined): PdfPaper {
  return PDF_PAPERS.find((paper) => paper === value) ?? "A4";
}

/**
 * One step up or down from `current`, kept on the grid and inside the range.
 * The result is rounded to two decimals, so 1.65 + 0.05 is 1.7, not 1.7000000000000002.
 */
export function stepValue(
  current: number,
  direction: 1 | -1,
  range: StepRange,
): number {
  const next = current + direction * range.step;
  const clamped = Math.min(range.max, Math.max(range.min, next));
  return Math.round(clamped * 100) / 100;
}

export function atMin(value: number, range: StepRange): boolean {
  return value <= range.min + 1e-9;
}

export function atMax(value: number, range: StepRange): boolean {
  return value >= range.max - 1e-9;
}

/** The note view the saved `view` word stands for. `page` is the rendered page. */
export function viewFromSetting(value: string | undefined): NoteView {
  if (value === "source") return "source";
  if (value === "page") return "rendered";
  return "split";
}

/** The saved `view` word for a note view. */
export function settingFromView(view: NoteView): string {
  return view === "rendered" ? "page" : view;
}

/** A line height as the reader writes it: `1,65` in Polish, `1.65` in English. */
export function formatLineHeight(value: number, locale: "pl" | "en"): string {
  const text = value.toFixed(2);
  return locale === "pl" ? text.replace(".", ",") : text;
}

/** A short decimal as the reader writes it: `0,5` in Polish, `0.5` in English. */
export function formatDecimal(value: number, locale: "pl" | "en"): string {
  const text = String(value);
  return locale === "pl" ? text.replace(".", ",") : text;
}

/** Seconds as the reader writes them: `0,5` in Polish, `0.5` in English. */
export function formatSeconds(value: number, locale: "pl" | "en"): string {
  return formatDecimal(value, locale);
}
