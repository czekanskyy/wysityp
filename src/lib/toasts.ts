// Toast model for spec 0011, AC-31. Pure helpers: the list rules and the timer.
// The session owns the list, and the toast host owns the clock for each toast.

export type ToastType = "ok" | "warn" | "err" | "info";

export type ToastAction = {
  label: string;
  run: () => void;
};

export type Toast = {
  id: number;
  type: ToastType;
  text: string;
  action?: ToastAction;
};

/** At most this many toasts are shown. The oldest goes first. */
export const TOAST_MAX = 4;
/** How long a toast stays, in milliseconds. */
export const TOAST_LIFETIME_MS = 4200;
/** Extra time when a toast has an action button. */
export const TOAST_ACTION_EXTRA_MS = 2500;
/** The fade out before a toast leaves the list. */
export const TOAST_FADE_MS = 220;

export function toastLifetime(hasAction: boolean): number {
  return TOAST_LIFETIME_MS + (hasAction ? TOAST_ACTION_EXTRA_MS : 0);
}

/**
 * Add a toast. An identical visible toast (same type and text) is replaced,
 * so a repeated failure restarts one toast instead of stacking copies. The
 * list never grows past TOAST_MAX.
 */
export function pushToast(list: readonly Toast[], toast: Toast): Toast[] {
  const next = list.filter(
    (item) => item.type !== toast.type || item.text !== toast.text,
  );
  next.push(toast);
  return next.length > TOAST_MAX ? next.slice(next.length - TOAST_MAX) : next;
}

export function removeToast(list: readonly Toast[], id: number): Toast[] {
  return list.filter((item) => item.id !== id);
}

export type ToastTimer = {
  /** Stop the clock. The time left is kept. */
  pause: () => void;
  /** Start the clock again with the time left. */
  resume: () => void;
  /** Stop for good without calling done. */
  cancel: () => void;
  /** Milliseconds still to run. */
  remaining: () => number;
};

/**
 * A timer that can pause. `done` runs once, after `ms` milliseconds of
 * running time. It starts running at once.
 */
export function createToastTimer(ms: number, done: () => void): ToastTimer {
  let left = ms;
  let startedAt = 0;
  let handle: ReturnType<typeof setTimeout> | undefined;
  let finished = false;

  const start = () => {
    if (finished || handle !== undefined) return;
    startedAt = Date.now();
    handle = setTimeout(() => {
      handle = undefined;
      finished = true;
      left = 0;
      done();
    }, left);
  };
  const stop = () => {
    if (handle === undefined) return;
    clearTimeout(handle);
    handle = undefined;
    left = Math.max(0, left - (Date.now() - startedAt));
  };

  start();
  return {
    pause: stop,
    resume: start,
    cancel: () => {
      stop();
      finished = true;
    },
    remaining: () =>
      handle === undefined ? left : left - (Date.now() - startedAt),
  };
}
