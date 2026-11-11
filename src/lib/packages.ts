import type { PackageInfo } from "../bindings";
import { formatDecimal } from "./editorSettings";

/** A package as a note imports it: `@preview/cetz:0.3.4`. */
export function packageLabel(
  info: Pick<PackageInfo, "namespace" | "name" | "version">,
): string {
  return `@${info.namespace}/${info.name}:${info.version}`;
}

export type SizeUnit = "mb" | "kb" | "b";

/**
 * A byte count in the unit a reader expects: megabytes with one decimal from
 * 1 MB, whole kilobytes from 1 KB, else bytes. The decimal follows the language.
 */
export function sizeParts(
  bytes: number | null | undefined,
  locale: "pl" | "en",
): { unit: SizeUnit; value: string } {
  const size = typeof bytes === "number" && bytes > 0 ? bytes : 0;
  if (size >= 1024 * 1024) {
    const mb = Math.round((size / (1024 * 1024)) * 10) / 10;
    return { unit: "mb", value: formatDecimal(Number(mb.toFixed(1)), locale) };
  }
  if (size >= 1024) {
    return { unit: "kb", value: String(Math.round(size / 1024)) };
  }
  return { unit: "b", value: String(Math.round(size)) };
}
