/**
 * The last few failures the server reported to the browser, kept in memory so
 * the Status page can show what went wrong without digging through a terminal.
 * They are lost on restart, which is intended: this is a recent-activity aid,
 * not a log.
 */

export type RecentError = {
  at: number;
  status: number;
  message: string;
};

const MAX_KEPT = 20;
const MAX_MESSAGE = 300;

const g = globalThis as unknown as { __recentErrors?: RecentError[] };
const kept = (g.__recentErrors ??= []);

/** Keys and tokens that could appear inside a provider's error text. */
export function redactSecrets(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [hidden]")
    .replace(/\b(sk|rk|pk|gsk|AIza)[-_A-Za-z0-9]{12,}/g, "[hidden]")
    .replace(/\b(api[-_ ]?key|key|token|secret|password|sig)(["'\s:=]+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1$2[hidden]");
}

export function recordServerError(status: number, message: string, at = Date.now()) {
  const text = redactSecrets(message.replace(/\s+/g, " ").trim()).slice(0, MAX_MESSAGE);
  if (!text) return;
  kept.unshift({ at, status, message: text });
  if (kept.length > MAX_KEPT) kept.length = MAX_KEPT;
}

export function recentServerErrors(limit = 8): RecentError[] {
  return kept.slice(0, limit).map((e) => ({ ...e }));
}

/** For tests. */
export function clearRecentErrors() {
  kept.length = 0;
}
