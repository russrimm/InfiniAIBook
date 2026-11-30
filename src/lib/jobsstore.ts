/**
 * Small lists the browser remembers per notebook, such as which finished jobs
 * were dismissed. Kept in localStorage: nothing here is worth a server round
 * trip, and a cleared browser merely brings the history back.
 */
import type { NoticeMemory } from "./jobsnotify";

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

export const noticesKey = (notebookId: string): string => `infiniaibook.jobs.notices.${notebookId}`;

/** What this browser last knew about a notebook's jobs, or null if it never looked. */
export function readMemory(store: KeyStore | null | undefined, key: string): NoticeMemory | null {
  try {
    const parsed = JSON.parse(store?.getItem(key) ?? "null") as Partial<NoticeMemory> | null;
    if (!parsed || !Array.isArray(parsed.seen) || !Array.isArray(parsed.running)) return null;
    return {
      seen: parsed.seen.filter((v): v is string => typeof v === "string"),
      running: parsed.running.filter((v): v is string => typeof v === "string"),
    };
  } catch {
    return null;
  }
}

export function writeMemory(store: KeyStore | null | undefined, key: string, memory: NoticeMemory): void {
  try {
    store?.setItem(key, JSON.stringify(memory));
  } catch {
    /* storage full or blocked: a toast may repeat after a reload, nothing worse */
  }
}

/** Whether the person asked for browser notifications. Off unless they ticked the box. */
export const NOTIFY_KEY = "infiniaibook.jobs.notify";

export function readNotifyChoice(store: KeyStore | null | undefined): boolean {
  try {
    return store?.getItem(NOTIFY_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeNotifyChoice(store: KeyStore | null | undefined, on: boolean): void {
  try {
    store?.setItem(NOTIFY_KEY, on ? "1" : "0");
  } catch {
    /* the choice then lasts until the page reloads */
  }
}
