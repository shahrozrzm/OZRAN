/**
 * localStorage that never throws. A browser can block it (then even reading throws) or refuse a write when it is full.
 * What could not be written is remembered until the page closes, so a limit such as the copy bot's spent amount of the
 * day still holds, and a page does not fail after a transaction was sent (BUG-069).
 */
const memory = new Map<string, string>();
export const deviceStore = {
  getItem(k: string): string | null {
    const kept = memory.get(k);
    if (kept !== undefined) return kept;
    try { return localStorage.getItem(k); } catch { return null; }
  },
  setItem(k: string, v: string) {
    try { localStorage.setItem(k, v); memory.delete(k); } catch { memory.set(k, v); }
  },
  removeItem(k: string) {
    memory.delete(k);
    try { localStorage.removeItem(k); } catch { /* blocked: nothing is stored */ }
  },
};
