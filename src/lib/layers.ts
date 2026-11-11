// The Esc layers of the shell (spec 0011, AC-41). One Esc press closes one
// layer, the top one first. Anything the student can dismiss registers here
// while it is open and unregisters when it closes.
//
// The order, top first, is the order of LAYER_RANKS: an open menu or popover,
// then a dialog (the confirm dialog included), then the command palette, then
// the settings modal, then an inline rename, then the overlay sidebar at 760
// px or less, then the start page. Within one rank the layer that opened last
// closes first. With no layer open, Esc does nothing here.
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

function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
    return;
  }
  if (!closeTopLayer()) return;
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
