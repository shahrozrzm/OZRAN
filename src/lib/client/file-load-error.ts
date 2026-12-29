const KEY = "ozran.reloadedAt";
const ONCE_PER_MS = 60_000;

/** A page's own JavaScript file could not be downloaded: a weak connection, or a file of the release before this one. */
export const isFileLoadError = (e: unknown) =>
  e instanceof Error && (e.name === "ChunkLoadError" || /failed to load chunk|loading (css )?chunk .+ failed/i.test(e.message));

/**
 * Loads the page again, at most once a minute, so that a file that stays missing ends on the error page and not in a
 * loop. Does nothing offline or when the browser blocks storage (the count could not be kept).
 */
export function reloadOnce(now = Date.now()): boolean {
  try {
    if (!navigator.onLine || now - Number(sessionStorage.getItem(KEY) ?? 0) < ONCE_PER_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch { return false; }
  location.reload();
  return true;
}
