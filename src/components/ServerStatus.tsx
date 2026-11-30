"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { INITIAL_SERVER_STATE, ServerWatch, type ServerState } from "@/lib/serverstatus";

const KEY = "__infiniaibookServerWatch";

type WithWatch = Window & { [KEY]?: ServerWatch };

/** The one watch for this page, created on first use. Installing it replaces window.fetch, so it must happen once. */
function installWatch(): ServerWatch {
  const w = window as WithWatch;
  if (w[KEY]) return w[KEY];
  const watch = new ServerWatch({
    fetch: window.fetch.bind(window),
    origin: window.location.origin,
    isOnline: () => navigator.onLine,
  });
  window.fetch = watch.fetch;
  w[KEY] = watch;
  // Leaving the page cancels requests in flight; that is not the server's doing.
  window.addEventListener("pagehide", () => watch.setUnloading(true));
  window.addEventListener("pageshow", () => watch.setUnloading(false));
  window.addEventListener("online", () => void watch.checkNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void watch.checkIfStale();
  });
  return watch;
}

const subscribe = (onChange: () => void) => installWatch().subscribe(onChange);
const snapshot = (): ServerState => (window as WithWatch)[KEY]?.getState() ?? INITIAL_SERVER_STATE;
const serverSnapshot = (): ServerState => INITIAL_SERVER_STATE;

const ServerStatusContext = createContext<ServerState>(INITIAL_SERVER_STATE);

/** Whether the server is answering, and how many times it has come back since the page loaded. */
export function useServerStatus(): ServerState {
  return useContext(ServerStatusContext);
}

/**
 * Watches this app's own API calls for a server that has stopped, shows one
 * banner while it is gone, and checks until it answers again. See
 * src/lib/serverstatus.ts.
 */
export function ServerStatusProvider({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  return (
    <ServerStatusContext.Provider value={state}>
      {children}
      {state.down && (
        <div role="alert" className="pointer-events-none fixed inset-x-0 top-2 z-[80] flex justify-center px-3">
          <div className="fade-up pointer-events-auto w-full max-w-xl rounded-xl border border-[var(--border-strong)] bg-[var(--panel)] shadow-xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-900/50 bg-amber-950/25 px-4 py-3 text-[13px] text-amber-100">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium">
                  {state.offline
                    ? "This device has no network connection."
                    : "The InfiniAIBook server is not responding."}
                </p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  {state.offline
                    ? "Check the connection. This page keeps what you have open and reconnects on its own."
                    : "It may have stopped or be restarting. This page keeps what you have open and checks again every few seconds. If you started it yourself, look at the terminal window that is running it."}
                </p>
              </div>
              <span aria-hidden="true" className="text-[11px] opacity-80">
                {state.checks > 0 ? `Checked ${state.checks} ${state.checks === 1 ? "time" : "times"}` : "Checking…"}
              </span>
              <button
                type="button"
                className="btn !py-1 !text-[11px]"
                onClick={() => void (window as WithWatch)[KEY]?.checkNow()}
              >
                Try now
              </button>
            </div>
          </div>
        </div>
      )}
      {!state.down && state.recovered && (
        <div role="status" className="pointer-events-none fixed inset-x-0 top-2 z-[80] flex justify-center px-3">
          <p className="fade-up rounded-full border border-[var(--border-strong)] bg-[var(--panel)] px-4 py-2 text-[13px] shadow-xl">
            Reconnected. The server is answering again, and you can carry on.
          </p>
        </div>
      )}
    </ServerStatusContext.Provider>
  );
}
