// The Esc layers of the shell (spec 0011, AC-41). One Esc press closes one
// layer, the top one first. Anything the student can dismiss registers here
// while it is open and unregisters when it closes.
//
// The order, top first, is the order of LAYER_RANKS: an open menu or popover,
// then a dialog (the confirm dialog included), then the command palette, then
// the settings modal, then an inline rename, then the overlay sidebar at 760
// px or less, then the start page. Within one rank the layer that opened last
// closes first. With no layer open, Esc does nothing here. When the top layer
// is the sidebar or the start page, a field that has focus gets the key first
// (see fieldTakesEscape).
//
// The registry owns one window keydown listener in the capture phase. It
// calls preventDefault and stopPropagation (not stopImmediatePropagation), so
// a native dialog does not also cancel itself, and a recorder that listens on
// the window in the capture phase (the shortcut recorder in the settings
// modal) still sees the key.

export const LAYER_RANKS = [
  "menu",
  "dialog",
  "palette",
  "settings",
  "rename",
  "sidebar",
  "start",
] as const;

export type LayerRank = (typeof LAYER_RANKS)[number];

type Layer = { rank: LayerRank; close: () => void };

const layers: Layer[] = [];
let listening = false;

/** The layer that Esc closes now, or undefined. */
function top(): Layer | undefined {
  let best: Layer | undefined;
  for (const layer of layers) {
    if (
      best === undefined ||
      LAYER_RANKS.indexOf(layer.rank) <= LAYER_RANKS.indexOf(best.rank)
    ) {
      best = layer;
    }
  }
  return best;
}

/**
 * Close the top layer. Returns false when no layer is open. The close
 * callback must take the layer out of the registry itself (by calling the
 * function `registerLayer` returned), or it is called again on the next Esc.
 */
export function closeTopLayer(): boolean {
  const layer = top();
  if (!layer) return false;
  layer.close();
  return true;
}

/** The page layers under everything else; a field's own Esc comes first. */
const PAGE_RANKS: readonly LayerRank[] = ["sidebar", "start"];

/**
 * Give a field its own Esc before a page layer closes: the editor keeps Esc
 * while its autocomplete or a panel field is open, and a text box is cleared,
 * or left when already empty. Returns true when the key was used up here.
 */
function fieldTakesEscape(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  const field =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target
      : null;
  const editor = target.closest(".cm-editor");
  if (editor) {
    // Leave the key to CodeMirror, which closes the tooltip, snippet, or panel.
    return (
      field !== null ||
      editor.querySelector(
        ".cm-tooltip, .cm-snippetField, .cm-snippetFieldPosition",
      ) !== null
    );
  }
  if (!field || field.readOnly || field.disabled) return false;
  if (field.value) {
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    field.blur();
  }
  event.preventDefault();
  return true;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
    return;
  }
  const layer = top();
  if (!layer) return;
  if (PAGE_RANKS.includes(layer.rank) && fieldTakesEscape(event)) return;
  layer.close();
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Register an open layer. Call the returned function when the layer closes
 * for any reason. It is safe to call it more than once.
 */
export function registerLayer(rank: LayerRank, close: () => void): () => void {
  const layer: Layer = { rank, close };
  layers.push(layer);
  if (!listening && typeof window !== "undefined") {
    window.addEventListener("keydown", onKeydown, true);
    listening = true;
  }
  return () => {
    const at = layers.indexOf(layer);
    if (at >= 0) layers.splice(at, 1);
  };
}

/** How many layers are open. For tests and for checks that nothing is open. */
export function openLayerCount(): number {
  return layers.length;
}
