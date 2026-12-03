import type { AppLocale } from "./locale";

// Count local calendar days from 1 January. UTC date parts keep a daylight
// saving change from moving the index. 1 January is 0.
export function greetingIndex(date: Date): number {
  const year = date.getFullYear();
  const start = Date.UTC(year, 0, 1);
  const today = Date.UTC(year, date.getMonth(), date.getDate());
  const days = Math.round((today - start) / 86_400_000);
  return ((days % 7) + 7) % 7;
}

/**
 * Which greeting the start page opens with. "Dzień dobry" runs from 5:00 to
 * 17:59, "Dobry wieczór" from 18:00 to 4:59 (spec 0011, AC-35).
 */
export function greetingPart(date: Date): "day" | "evening" {
  const hour = date.getHours();
  return hour >= 5 && hour < 18 ? "day" : "evening";
}

export function formatNoteDate(date: Date, locale: AppLocale): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
}

/** Today's date as plain text for the Data tool (AC-25), not a Typst call. */
export function formatTodayText(
  date: Date | number,
  locale: AppLocale,
): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function localDateStamp(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
