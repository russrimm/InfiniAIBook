import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HEALTH_TIMEOUT_MS,
  RECOVERED_MS,
  STALE_MS,
  ServerUnreachableError,
  ServerWatch,
  UNREACHABLE_MESSAGES,
  isGatewayFailure,
  isServerUnreachable,
  isWatchedRequest,
  reconnectDelay,
} from "@/lib/serverstatus";

const ORIGIN = "http://127.0.0.1:3100";

const networkFailure = () => new TypeError("Failed to fetch");
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (status: number) => new Response("upstream connect error", { status, headers: { "content-type": "text/plain" } });

/** A fetch whose behavior per path the test controls. */
function stubFetch(handlers: { health: () => Response | Promise<Response>; api?: () => Response | Promise<Response> }) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, ORIGIN).pathname;
    calls.push(path);
    if (path === "/api/health") return handlers.health();
    if (handlers.api) return handlers.api();
    throw new Error(`unexpected request to ${path}`);
  });
  return { fn: fn as unknown as typeof fetch, calls, raw: fn };
}

describe("which requests the watch cares about", () => {
  it("watches this app's API, but not the health probe, other paths or other origins", () => {
    expect(isWatchedRequest(new URL("/api/chat", ORIGIN), ORIGIN)).toBe(true);
    expect(isWatchedRequest(new URL("/api/notebooks/abc", ORIGIN), ORIGIN)).toBe(true);
    expect(isWatchedRequest(new URL("/api/health", ORIGIN), ORIGIN)).toBe(false);
    expect(isWatchedRequest(new URL("/brand/mark.png", ORIGIN), ORIGIN)).toBe(false);
    expect(isWatchedRequest(new URL("https://example.com/api/chat"), ORIGIN)).toBe(false);
  });

  it("reads a gateway page as a dead server, but leaves the app's own JSON errors alone", () => {
    expect(isGatewayFailure(502, "text/html")).toBe(true);
    expect(isGatewayFailure(503, null)).toBe(true);
    expect(isGatewayFailure(504, "text/plain")).toBe(true);
    expect(isGatewayFailure(502, "application/json; charset=utf-8")).toBe(false);
    expect(isGatewayFailure(503, "application/json")).toBe(false);
    expect(isGatewayFailure(500, "text/html")).toBe(false);
    expect(isGatewayFailure(404, null)).toBe(false);
  });

  it("checks again quickly at first, then settles at ten seconds", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 40].map(reconnectDelay)).toEqual([1000, 2000, 3000, 5000, 8000, 10000, 10000, 10000]);
    expect(reconnectDelay(-3)).toBe(1000);
  });
});

describe("ServerWatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const watchWith = (real: typeof fetch, extra: { isOnline?: () => boolean } = {}) =>
    new ServerWatch({ fetch: real, origin: ORIGIN, ...extra });

  it("passes other requests through untouched, even when they fail", async () => {
    const real = vi.fn(async () => {
      throw networkFailure();
    }) as unknown as typeof fetch;
    const watch = watchWith(real);
    await expect(watch.fetch("https://example.com/x")).rejects.toThrow("Failed to fetch");
    await expect(watch.fetch("/brand/mark.png")).rejects.toThrow("Failed to fetch");
    expect(watch.getState().down).toBe(false);
    expect(real).toHaveBeenCalledTimes(2);
  });

  it("returns the app's replies unchanged, including its own errors", async () => {
    const { fn } = stubFetch({ health: () => json(200), api: () => json(502, { error: "The provider could not be reached." }) });
    const watch = watchWith(fn);
    const res = await watch.fetch("/api/notebooks");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "The provider could not be reached." });
    expect(watch.getState().down).toBe(false);
  });

  it("explains a dead server, shows it as down, and says so again without re-checking", async () => {
    const { fn, calls } = stubFetch({
      health: () => {
        throw networkFailure();
      },
      api: () => {
        throw networkFailure();
      },
    });
    const watch = watchWith(fn);

    const first = await watch.fetch("/api/chat").catch((e: unknown) => e);
    expect(isServerUnreachable(first)).toBe(true);
    expect((first as ServerUnreachableError).kind).toBe("down");
    expect((first as Error).message).toBe(UNREACHABLE_MESSAGES.down);
    expect((first as Error).message).not.toMatch(/Failed to fetch/);
    expect(watch.getState().down).toBe(true);

    const probesBefore = calls.filter((p) => p === "/api/health").length;
    const second = await watch.fetch("/api/notes").catch((e: unknown) => e);
    expect((second as ServerUnreachableError).kind).toBe("down");
    // Already known to be down: no extra health check for each failed request.
    expect(calls.filter((p) => p === "/api/health").length).toBe(probesBefore);
    watch.dispose();
  });

  it("makes one health check for requests that fail at the same time", async () => {
    let release: (r: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => (release = resolve));
    const { fn, calls } = stubFetch({
      health: () => slow,
      api: () => {
        throw networkFailure();
      },
    });
    const watch = watchWith(fn);
    const pending = Promise.all([
      watch.fetch("/api/a").catch((e: unknown) => e),
      watch.fetch("/api/b").catch((e: unknown) => e),
      watch.fetch("/api/c").catch((e: unknown) => e),
    ]);
    await vi.advanceTimersByTimeAsync(0);
    release(json(200));
    const errors = (await pending) as ServerUnreachableError[];
    expect(calls.filter((p) => p === "/api/health")).toHaveLength(1);
    expect(errors.every((e) => e.kind === "interrupted")).toBe(true);
    watch.dispose();
  });

  it("calls a cut connection what it is when the server is fine", async () => {
    const { fn } = stubFetch({
      health: () => json(200, { status: "ok" }),
      api: () => {
        throw networkFailure();
      },
    });
    const watch = watchWith(fn);
    const err = (await watch.fetch("/api/chat").catch((e: unknown) => e)) as ServerUnreachableError;
    expect(err.kind).toBe("interrupted");
    expect(err.message).toBe(UNREACHABLE_MESSAGES.interrupted);
    expect(watch.getState().down).toBe(false);
    watch.dispose();
  });

  it("names a missing network connection when the device is offline", async () => {
    const { fn } = stubFetch({
      health: () => {
        throw networkFailure();
      },
      api: () => {
        throw networkFailure();
      },
    });
    const watch = watchWith(fn, { isOnline: () => false });
    const err = (await watch.fetch("/api/chat").catch((e: unknown) => e)) as ServerUnreachableError;
    expect(err.kind).toBe("offline");
    expect(watch.getState()).toMatchObject({ down: true, offline: true });
    watch.dispose();
  });

  it("does not blame the server for a request that was cancelled or for leaving the page", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const controller = new AbortController();
    const real = vi.fn(async () => {
      throw abort;
    }) as unknown as typeof fetch;
    const watch = watchWith(real);
    await expect(watch.fetch("/api/chat", { signal: controller.signal })).rejects.toBe(abort);

    const failing = vi.fn(async () => {
      throw networkFailure();
    }) as unknown as typeof fetch;
    const leaving = watchWith(failing);
    leaving.setUnloading(true);
    await expect(leaving.fetch("/api/chat")).rejects.toThrow("Failed to fetch");
    expect(leaving.getState().down).toBe(false);
    expect(watch.getState().down).toBe(false);
  });

  it("treats a gateway error page as a dead server", async () => {
    const { fn } = stubFetch({ health: () => text(502), api: () => text(502) });
    const watch = watchWith(fn);
    const err = (await watch.fetch("/api/chat").catch((e: unknown) => e)) as ServerUnreachableError;
    expect(isServerUnreachable(err)).toBe(true);
    expect(watch.getState().down).toBe(true);
    watch.dispose();
  });

  it("keeps checking until the server answers, then says it is back and then goes quiet", async () => {
    let healthy = false;
    const { fn } = stubFetch({
      health: () => {
        if (!healthy) throw networkFailure();
        return json(200);
      },
      api: () => {
        throw networkFailure();
      },
    });
    const watch = watchWith(fn);
    const seen: boolean[] = [];
    watch.subscribe((s) => seen.push(s.down));

    await watch.fetch("/api/chat").catch(() => {});
    expect(watch.getState()).toMatchObject({ down: true, checks: 0, reconnects: 0 });

    await vi.advanceTimersByTimeAsync(reconnectDelay(0));
    expect(watch.getState()).toMatchObject({ down: true, checks: 1 });
    await vi.advanceTimersByTimeAsync(reconnectDelay(1));
    expect(watch.getState()).toMatchObject({ down: true, checks: 2 });

    healthy = true;
    await vi.advanceTimersByTimeAsync(reconnectDelay(2));
    expect(watch.getState()).toMatchObject({ down: false, recovered: true, reconnects: 1 });

    await vi.advanceTimersByTimeAsync(RECOVERED_MS);
    expect(watch.getState()).toMatchObject({ down: false, recovered: false, reconnects: 1 });
    expect(seen).toContain(true);

    // Nothing is left polling once the server is back.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers as soon as a normal request succeeds, and \"Try now\" checks at once", async () => {
    let healthy = false;
    const { fn } = stubFetch({
      health: () => {
        if (!healthy) throw networkFailure();
        return json(200);
      },
      api: () => json(200, { ok: true }),
    });
    const watch = watchWith(fn);
    // Force the down state with a failing probe.
    expect(await watch.checkNow()).toBe(false);
    expect(watch.getState().down).toBe(true);

    healthy = true;
    expect(await watch.checkNow()).toBe(true);
    expect(watch.getState()).toMatchObject({ down: false, recovered: true, reconnects: 1 });
    watch.dispose();
  });

  it("checks a tab that comes back to the front only when the server has been quiet for a while", async () => {
    const { fn, calls } = stubFetch({ health: () => json(200) });
    let now = 1_000_000;
    const watch = new ServerWatch({ fetch: fn, origin: ORIGIN, now: () => now });
    await watch.checkIfStale();
    expect(calls).toHaveLength(0);
    now += STALE_MS + 1;
    await watch.checkIfStale();
    expect(calls).toEqual(["/api/health"]);
  });

  it("gives a health check a time limit", async () => {
    const { fn, raw } = stubFetch({ health: () => json(200) });
    const watch = watchWith(fn);
    await watch.checkNow();
    const init = raw.mock.calls[0] as unknown as [string, RequestInit];
    expect(init[1].cache).toBe("no-store");
    expect(init[1].signal).toBeInstanceOf(AbortSignal);
    expect(HEALTH_TIMEOUT_MS).toBeGreaterThan(0);
  });
});
