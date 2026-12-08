/** Pure edge-proximity & offset geometry for float-style autohide panels (spec 0020). */

export type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

export type FloatPanelKind = "top" | "sb" | "status" | "vtb";

export const FLOAT_GAP_PX = 8;
export const FLOAT_HIDE_DELAY_MS = 450;
export const FLOAT_PEEK_DELAY_MS = 1200;

/** Space reserved by a visible top or dock panel (height + 8 px float gap). */
export function panelOffset(height: number): number {
  return height > 0 ? Math.round(height) + FLOAT_GAP_PX : 0;
}

/** True when pointer X falls over the note column (between pinned sidebars). */
export function isOverNoteColumn(clientX: number, noteRect: Rect): boolean {
  return clientX >= noteRect.left && clientX <= noteRect.right;
}

/** Top floating panel activates over the note column near the top edge. */
export function isNearTopEdge(
  clientX: number,
  clientY: number,
  shellRect: Rect,
  noteRect: Rect,
  panelHeight: number,
  isShown: boolean,
): boolean {
  if (!isOverNoteColumn(clientX, noteRect)) return false;
  const threshold = isShown ? panelHeight + 24 : 28;
  return clientY - shellRect.top < threshold;
}

/** Left floating sidebar activates near the left edge strictly between top and dock offsets. */
export function isNearLeftEdge(
  clientX: number,
  clientY: number,
  shellRect: Rect,
  panelWidth: number,
  topOff: number,
  dockOff: number,
  isShown: boolean,
): boolean {
  const threshold = isShown ? panelWidth + 24 : 24;
  return (
    clientX - shellRect.left < threshold &&
    clientY > shellRect.top + topOff &&
    clientY < shellRect.bottom - dockOff
  );
}

/** Bottom floating dock activates over the note column near the bottom edge. */
export function isNearBottomEdge(
  clientX: number,
  clientY: number,
  shellRect: Rect,
  noteRect: Rect,
  panelHeight: number,
  isShown: boolean,
): boolean {
  if (!isOverNoteColumn(clientX, noteRect)) return false;
  const threshold = isShown ? panelHeight + 28 : 36;
  return shellRect.bottom - clientY < threshold;
}

/** Floating page view bar activates near the right edge of the page pane. */
export function isNearRightEdge(clientX: number, pageRect: Rect): boolean {
  return pageRect.right - clientX < 96 && clientX <= pageRect.right + 16;
}
