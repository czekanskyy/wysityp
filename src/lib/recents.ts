/** How many recent notes the welcome page shows. */
export const WELCOME_RECENT_LIMIT = 5;

/** How many recent notes of the open folder the start page shows. */
export const START_RECENT_LIMIT = 8;

export function recentFileName(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut === -1 ? path : path.slice(cut + 1);
}

export function welcomeRecents<T>(
  items: readonly T[],
  limit = WELCOME_RECENT_LIMIT,
): T[] {
  return items.slice(0, Math.max(0, limit));
}
