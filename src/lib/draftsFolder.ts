import type { MovedDraft } from "../bindings";
import type { TabModel } from "./tabs";

/** Thrown by the page when a draft tab could not be saved before a move. */
export const DRAFTS_UNSAVED = "drafts-unsaved";

/** Why a drafts folder change stopped, as the section words it. */
export type DraftsProblem =
  | { kind: "taken"; name: string }
  | { kind: "failed"; reason: string }
  | { kind: "stranded"; paths: string }
  | { kind: "refused" }
  | { kind: "hasNotes"; name: string }
  | { kind: "tooWide" }
  | { kind: "link"; path: string }
  | { kind: "unsaved" }
  | { kind: "other"; reason: string };

const PREFIXES = {
  taken: "draft-name-taken: ",
  failed: "drafts-move-failed: ",
  stranded: "drafts-move-stranded: ",
  refused: "drafts-dir-refused: ",
  hasNotes: "drafts-dir-has-notes: ",
  tooWide: "drafts-dir-too-wide: ",
  link: "drafts-link-refused: ",
} as const;

/** Reads the error prefix Rust puts on a refused or failed change. */
export function draftsProblem(message: string): DraftsProblem {
  if (message.startsWith(PREFIXES.taken)) {
    return { kind: "taken", name: message.slice(PREFIXES.taken.length) };
  }
  if (message.startsWith(PREFIXES.failed)) {
    return { kind: "failed", reason: message.slice(PREFIXES.failed.length) };
  }
  if (message.startsWith(PREFIXES.stranded)) {
    return {
      kind: "stranded",
      paths: message.slice(PREFIXES.stranded.length),
    };
  }
  if (message.startsWith(PREFIXES.refused)) return { kind: "refused" };
  if (message.startsWith(PREFIXES.hasNotes)) {
    return { kind: "hasNotes", name: message.slice(PREFIXES.hasNotes.length) };
  }
  if (message.startsWith(PREFIXES.tooWide)) return { kind: "tooWide" };
  if (message.startsWith(PREFIXES.link)) {
    return { kind: "link", path: message.slice(PREFIXES.link.length) };
  }
  if (message === DRAFTS_UNSAVED) return { kind: "unsaved" };
  return { kind: "other", reason: message };
}

/**
 * Points draft tabs at the paths Rust moved them to. A moved tab gets a new
 * epoch, so a save queued for the old path is dropped. Other tabs stay.
 */
export function retargetDraftTabs(
  tabs: readonly TabModel[],
  moved: readonly MovedDraft[],
): TabModel[] {
  return tabs.map((tab) => {
    if (tab.kind !== "draft") return tab;
    const hit = moved.find(
      (item) => item.from.toLowerCase() === tab.key.toLowerCase(),
    );
    if (!hit) return tab;
    return { ...tab, key: hit.to, epoch: tab.epoch + 1 };
  });
}

/** True when a draft tab still has text that is not on disk. */
export function hasUnsavedDraft(tabs: readonly TabModel[]): boolean {
  return tabs.some(
    (tab) =>
      tab.kind === "draft" &&
      (tab.conflict || tab.saveFailed || tab.savePhase !== "saved"),
  );
}
