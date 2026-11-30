/**
 * Small lists the browser remembers per notebook, such as which finished jobs
 * were dismissed. Kept in localStorage: nothing here is worth a server round
 * trip, and a cleared browser merely brings the history back.
 */

export type KeyStore = Pick<Storage, "getItem" | "setItem">;

export const dismissedKey = (notebookId: string): string => `infiniaibook.jobs.dismissed.${notebookId}`;

/** The saved list, or an empty one when nothing is saved, it is unreadable, or storage is blocked. */
export function readKeys(store: KeyStore | null | undefined, key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Adds keys to the saved list, keeps only the newest `cap`, and returns the list as saved. */
export function addKeys(store: KeyStore | null | undefined, key: string, add: string[], cap = 200): string[] {
  const next = [...new Set([...readKeys(store, key), ...add])].slice(-cap);
  try {
    store?.setItem(key, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the choice then lasts until the page reloads */
  }
  return next;
}

/** The browser's localStorage, or null where it is blocked or missing (private modes, tests). */
export function browserStore(): KeyStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
