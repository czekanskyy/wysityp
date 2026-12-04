/** Pure layout math for split view, A4 page view, zoom, and problems dock (spec 0012). */

export const PAGE_W = 794;
export const PAGE_H = 1123;
export const PG_PAD = 20;
export const FIT_PAD = 14;
export const PAGE_HEIGHT_TOLERANCE_PX = 2;

export const ZOOMS = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
] as const;

export const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200] as const;

export const ZOOM_MIN = 0.25;
export const ZOOM_FIT_PAGE_MIN = 0.05;
export const ZOOM_MAX = 3;

export const SPLIT_DEFAULT = 0.5;
export const SPLIT_MIN_PX = 240;
export const SPLIT_MAX_MIN_RATIO = 0.45;
export const SPLIT_STEP = 0.05;

export const PROBLEMS_MIN = 90;
export const PROBLEMS_DEFAULT = 200;
export const PROBLEMS_STEP = 16;

export type PageFit = "width" | "page" | null;

export type ViewZoomState = {
  fit: PageFit;
  zoom: number;
};

export type PageOutside = "theme" | "page";

export type PageViewState = {
  split: ViewZoomState;
  page: ViewZoomState;
  outside: PageOutside;
  round: boolean;
};

export function defaultPageView(): PageViewState {
  return {
    split: { fit: "width", zoom: 1 },
    page: { fit: null, zoom: 1 },
    outside: "theme",
    round: true,
  };
}

/**
 * Min and max split ratios for a container of `widthPx` CSS px.
 * Neither pane shrinks below 240 px, capped at 45% on narrow windows.
 */
export function splitBounds(widthPx: number): { min: number; max: number } {
  const min =
    Number.isFinite(widthPx) && widthPx > 0
      ? Math.min(SPLIT_MAX_MIN_RATIO, SPLIT_MIN_PX / widthPx)
      : SPLIT_MAX_MIN_RATIO;
  return { min, max: 1 - min };
}

/** Clamps a split ratio to [min, 1 - min] and rounds to 3 decimals. */
export function clampSplitRatio(ratio: number, widthPx: number): number {
  if (!Number.isFinite(ratio)) return SPLIT_DEFAULT;
  const { min, max } = splitBounds(widthPx);
  const clamped = Math.max(min, Math.min(max, ratio));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Next split ratio for a keyboard press on `.ed-gutter`, or null if unhandled.
 * Arrows step by 5 percentage points, Home/End go to limits, Enter resets to 50%.
 */
export function splitRatioForKey(
  key: string,
  ratio: number,
  widthPx: number,
): number | null {
  const current = Number.isFinite(ratio) ? ratio : SPLIT_DEFAULT;
  switch (key) {
    case "ArrowLeft":
      return clampSplitRatio(current - SPLIT_STEP, widthPx);
    case "ArrowRight":
      return clampSplitRatio(current + SPLIT_STEP, widthPx);
    case "Home":
      return clampSplitRatio(0, widthPx);
    case "End":
      return clampSplitRatio(1, widthPx);
    case "Enter":
      return clampSplitRatio(SPLIT_DEFAULT, widthPx);
    default:
      return null;
  }
}

/** Clamps a manual zoom factor to [0.25, 3]. Non-finite returns 1. */
export function clampManualZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
}

/**
 * Effective zoom factor for the active view given `.pg-scroll` CSS dimensions.
 * Fit width clamps to 25%..300%; fit page skips the 25% manual floor (5%..300%).
 */
export function computePageZoom(
  state: ViewZoomState,
  paneWidth: number,
  paneHeight: number,
): number {
  if (
    !Number.isFinite(paneWidth) ||
    paneWidth <= 0 ||
    !Number.isFinite(paneHeight) ||
    paneHeight <= 0
  ) {
    return clampManualZoom(state.zoom);
  }
  if (state.fit === "width") {
    const z = (paneWidth - 2 * PG_PAD) / PAGE_W;
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
  }
  if (state.fit === "page") {
    const w = paneWidth - 2 * FIT_PAD;
    const h = paneHeight - 2 * FIT_PAD;
    const z = Math.min(w / PAGE_W, h / PAGE_H);
    return Math.max(ZOOM_FIT_PAGE_MIN, Math.min(ZOOM_MAX, z));
  }
  return clampManualZoom(state.zoom);
}

/** Next zoom preset in `ZOOMS` above or below `currentZoom`, or null at the ends. */
export function nextZoomStep(
  currentZoom: number,
  direction: 1 | -1,
): number | null {
  const z = Number.isFinite(currentZoom) ? currentZoom : 1;
  if (direction > 0) {
    return ZOOMS.find((preset) => preset > z + 0.005) ?? null;
  }
  for (let index = ZOOMS.length - 1; index >= 0; index -= 1) {
    const preset = ZOOMS[index]!;
    if (preset < z - 0.005) return preset;
  }
  return null;
}

/** 1-based index of the sheet closest to `viewportCenterY`. Empty returns 1. */
export function closestPageIndex(
  rects: readonly { top: number; bottom: number }[],
  viewportCenterY: number,
): number {
  if (rects.length === 0) return 1;
  let best = Number.POSITIVE_INFINITY;
  let current = 1;
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!;
    const distance =
      viewportCenterY < rect.top
        ? rect.top - viewportCenterY
        : viewportCenterY > rect.bottom
          ? viewportCenterY - rect.bottom
          : 0;
    if (distance < best) {
      best = distance;
      current = index + 1;
    }
  }
  return current;
}

/**
 * Number of A4 pages for a continuous `page`-view sheet of height `contentHeight`
 * at `zoom`, with a 2 px subpixel tolerance so fractional zoom never creates a
 * phantom page 2.
 */
export function pageCountForHeight(
  contentHeight: number,
  zoom: number,
): number {
  if (
    !Number.isFinite(contentHeight) ||
    contentHeight <= 0 ||
    !Number.isFinite(zoom) ||
    zoom <= 0
  ) {
    return 1;
  }
  return Math.max(
    1,
    Math.ceil(
      Math.max(0, contentHeight - PAGE_HEIGHT_TOLERANCE_PX) / (PAGE_H * zoom),
    ),
  );
}

/** 1-based A4 page index at the vertical centre of `.pg-scroll` in continuous `page` view. */
export function pageIndexForScroll(
  scrollTop: number,
  clientHeight: number,
  sheetTop: number,
  zoom: number,
  totalPages: number,
): number {
  const total = Math.max(1, Math.floor(totalPages));
  if (!Number.isFinite(zoom) || zoom <= 0) return 1;
  const centerY = scrollTop + clientHeight / 2 - sheetTop;
  const page = Math.floor(Math.max(0, centerY) / (PAGE_H * zoom)) + 1;
  return Math.min(total, Math.max(1, page));
}

/** Maximum CSS px height for the problems panel inside a stage of `stageHeight`. */
export function problemsMaxHeight(stageHeight: number, uiZoom = 1): number {
  const zoom = Number.isFinite(uiZoom) && uiZoom > 0 ? uiZoom : 1;
  const height = Number.isFinite(stageHeight) ? stageHeight : 0;
  return Math.max(120, Math.floor((height - 160) / zoom));
}

/** Clamps problems panel height to [90, max] integer CSS px. Non-finite returns 200. */
export function clampProblemsHeight(
  height: number,
  stageHeight: number,
  uiZoom = 1,
): number {
  if (!Number.isFinite(height)) return PROBLEMS_DEFAULT;
  const max = problemsMaxHeight(stageHeight, uiZoom);
  return Math.round(Math.max(PROBLEMS_MIN, Math.min(max, height)));
}

/** Next problems panel height for a keyboard press on `.pb-resize`, or null if unhandled. */
export function problemsHeightForKey(
  key: string,
  height: number,
  stageHeight: number,
  uiZoom = 1,
): number | null {
  const current = Number.isFinite(height) ? height : PROBLEMS_DEFAULT;
  switch (key) {
    case "ArrowUp":
      return clampProblemsHeight(current + PROBLEMS_STEP, stageHeight, uiZoom);
    case "ArrowDown":
      return clampProblemsHeight(current - PROBLEMS_STEP, stageHeight, uiZoom);
    case "Home":
      return PROBLEMS_MIN;
    case "End":
      return problemsMaxHeight(stageHeight, uiZoom);
    case "Enter":
      return clampProblemsHeight(PROBLEMS_DEFAULT, stageHeight, uiZoom);
    default:
      return null;
  }
}
