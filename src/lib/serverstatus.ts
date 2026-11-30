/**
 * Knowing when the InfiniAIBook server itself is gone.
 *
 * When the server stops or restarts, every request from the page fails with
 * the browser's own "Failed to fetch", which says nothing about the cause and
 * is easy to mistake for a bug in whatever was being done. ServerWatch wraps
 * the page's fetch for this app's own /api routes so that:
 *
 * - a request that dies at the network level is checked against /api/health,
 *   and the caller gets an error that says what happened and what to do;
 * - when the server really is gone, the page shows one banner and keeps
 *   checking /api/health until the server answers again;
 * - a connection that was cut while the server is fine is called that, rather
 *   than blamed on the server.
 *
 * Nothing here touches the server, so it cannot change what is stored.
 */

export type ServerState = {
  /** The server did not answer, and has not answered since. */
  down: boolean;
  /** The device reports no network, which only matters for choosing the wording. */
  offline: boolean;
  /** Health checks made since the server went quiet. */
  checks: number;
  /** True for a few seconds after the server comes back. */
  recovered: boolean;
  /** How many times the server has come back since the page loaded. */
  reconnects: number;
};

export const INITIAL_SERVER_STATE: ServerState = {
  down: false,
  offline: false,
  checks: 0,
  recovered: false,
  reconnects: 0,
};

export type UnreachableKind = "down" | "offline" | "interrupted";

export const UNREACHABLE_MESSAGES: Record<UnreachableKind, string> = {
  down: "The InfiniAIBook server is not responding, so that did not go through. It may have stopped or be restarting. This page reconnects on its own; try again once the banner at the top clears.",
  offline:
    "This device has no network connection and the InfiniAIBook server did not answer, so that did not go through. Check the connection, then try again.",
  interrupted:
    "The connection to the InfiniAIBook server was cut before it answered, so that may not have gone through. The server is still running; try again.",
};

/** What a request that never got an answer rejects with, in place of the browser's "Failed to fetch". */
export class ServerUnreachableError extends Error {
  readonly kind: UnreachableKind;
  constructor(kind: UnreachableKind) {
    super(UNREACHABLE_MESSAGES[kind]);
    this.name = "ServerUnreachableError";
    this.kind = kind;
  }
}

export function isServerUnreachable(e: unknown): e is ServerUnreachableError {
  return e instanceof ServerUnreachableError;
}

/** Wait before health check number `attempt` (0 for the first), in milliseconds. */
export function reconnectDelay(attempt: number): number {
  const steps = [1000, 2000, 3000, 5000, 8000, 10000];
  return steps[Math.min(Math.max(0, Math.floor(attempt)), steps.length - 1)];
}

/** Longest a health check may take before it counts as no answer. */
export const HEALTH_TIMEOUT_MS = 5000;
/** How long "Reconnected" stays on screen. */
export const RECOVERED_MS = 4000;
/** A tab that comes back to the front checks the server if it has not been heard from this recently. */
export const STALE_MS = 30_000;

const HEALTH_PATH = "/api/health";

/** This app's own API, other than the health probe the watch makes itself. */
export function isWatchedRequest(url: URL, origin: string): boolean {
  return url.origin === origin && url.pathname.startsWith("/api/") && url.pathname !== HEALTH_PATH;
}

/**
 * A reply that a gateway or proxy sends when the app behind it is gone: 502,
 * 503 or 504 that is not JSON. The app answers its own failures with JSON, so
 * those are left for the caller to report.
 */
export function isGatewayFailure(status: number, contentType: string | null): boolean {
  return (status === 502 || status === 503 || status === 504) && !/json/i.test(contentType ?? "");
}

function isAbort(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name;
  return name === "AbortError" || name === "TimeoutError";
}

function requestUrl(input: RequestInfo | URL, origin: string): URL | null {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, origin);
  } catch {
    return null;
  }
}

type Listener = (state: ServerState) => void;

export type ServerWatchOptions = {
  /** The browser's own fetch, which the watch uses for its health checks. */
  fetch: typeof fetch;
  origin: string;
  isOnline?: () => boolean;
  now?: () => number;
};

export class ServerWatch {
  private readonly real: typeof fetch;
  private readonly origin: string;
  private readonly isOnline: () => boolean;
  private readonly now: () => number;
  private state: ServerState = INITIAL_SERVER_STATE;
  private listeners = new Set<Listener>();
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveredTimer: ReturnType<typeof setTimeout> | null = null;
  private probing: Promise<boolean> | null = null;
  private unloading = false;
  private lastHeard = 0;

  constructor(options: ServerWatchOptions) {
    this.real = options.fetch;
    this.origin = options.origin;
    this.isOnline = options.isOnline ?? (() => true);
    this.now = options.now ?? Date.now;
    this.lastHeard = this.now();
  }

  getState = (): ServerState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stop treating failures as the server's: the page is being left, which cancels requests in flight. */
  setUnloading(value: boolean) {
    this.unloading = value;
  }

  /** The fetch to install on the page. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input, this.origin);
    if (!url || !isWatchedRequest(url, this.origin)) return this.real(input, init);

    let res: Response;
    try {
      res = await this.real(input, init);
    } catch (e) {
      const signal = init?.signal ?? (typeof input === "object" && "signal" in input ? input.signal : undefined);
      if (this.unloading || isAbort(e) || signal?.aborted || !(e instanceof TypeError)) throw e;
      throw await this.explainFailure();
    }

    if (isGatewayFailure(res.status, res.headers.get("content-type"))) {
      this.markDown();
      throw new ServerUnreachableError(this.kindWhenDown());
    }
    this.heard();
    return res;
  };

  /** Check the server now, for a "Try now" button or a tab coming back to the front. */
  async checkNow(): Promise<boolean> {
    const up = await this.probe();
    if (up) this.heard();
    else this.markDown();
    return up;
  }

  /** Check only if the server has not been heard from lately. */
  async checkIfStale(): Promise<void> {
    if (!this.state.down && this.now() - this.lastHeard < STALE_MS) return;
    await this.checkNow();
  }

  dispose() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.recoveredTimer) clearTimeout(this.recoveredTimer);
    this.pollTimer = this.recoveredTimer = null;
    this.listeners.clear();
  }

  private kindWhenDown(): UnreachableKind {
    return this.isOnline() ? "down" : "offline";
  }

  /** A request failed at the network level: find out whether the server is the reason. */
  private async explainFailure(): Promise<ServerUnreachableError> {
    if (this.state.down) return new ServerUnreachableError(this.kindWhenDown());
    const up = await this.probe();
    if (up) {
      this.heard();
      return new ServerUnreachableError("interrupted");
    }
    this.markDown();
    return new ServerUnreachableError(this.kindWhenDown());
  }

  /** One health check, shared by every request that fails while it is running. */
  private probe(): Promise<boolean> {
    if (!this.probing) {
      this.probing = (async () => {
        try {
          const res = await this.real(HEALTH_PATH, {
            cache: "no-store",
            signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
          });
          return res.ok;
        } catch {
          return false;
        } finally {
          this.probing = null;
        }
      })();
    }
    return this.probing;
  }

  private heard() {
    this.lastHeard = this.now();
    if (this.state.down) this.markUp();
  }

  private markDown() {
    if (this.state.down) return;
    if (this.recoveredTimer) clearTimeout(this.recoveredTimer);
    this.recoveredTimer = null;
    this.set({ ...this.state, down: true, offline: !this.isOnline(), checks: 0, recovered: false });
    this.schedulePoll();
  }

  private markUp() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.set({
      ...this.state,
      down: false,
      checks: 0,
      recovered: true,
      reconnects: this.state.reconnects + 1,
    });
    this.recoveredTimer = setTimeout(() => {
      this.recoveredTimer = null;
      this.set({ ...this.state, recovered: false });
    }, RECOVERED_MS);
  }

  private schedulePoll() {
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      if (!this.state.down) return;
      if (await this.probe()) {
        this.heard();
        return;
      }
      if (!this.state.down) return;
      this.set({ ...this.state, offline: !this.isOnline(), checks: this.state.checks + 1 });
      this.schedulePoll();
    }, reconnectDelay(this.state.checks));
  }

  private set(next: ServerState) {
    this.state = next;
    for (const l of this.listeners) l(next);
  }
}
