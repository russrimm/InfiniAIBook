#!/usr/bin/env node
/**
 * Runs InfiniAIBook and starts it again if it stops.
 *
 *   npm run dev:watch                 development server, restarted if it exits
 *   npm run start:watch               production server (after npm run build), restarted if it exits
 *   npm run dev:watch -- -p 3100      anything after -- goes to Next.js
 *   npm run dev:watch -- -H 0.0.0.0   listen on the network (set INFINIAIBOOK_PASSWORD first)
 *
 * Only an unexpected exit is retried. Ctrl+C, a clean exit and a kill signal
 * from you stop it for good. Restarts wait 1, 2, 4 ... up to 30 seconds, and
 * after 8 quick failures in a row it stops and points at `npm run doctor`, so a
 * server that cannot start does not spin forever.
 */
import { spawn as nodeSpawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_QUICK_FAILURES = 8;
/** A run at least this long counts as healthy and clears the failure count. */
export const HEALTHY_MS = 60_000;
export const MAX_DELAY_MS = 30_000;
/** How long a stopping child gets to exit before it is killed outright. */
const STOP_GRACE_MS = 8000;

/** Exit codes that mean a person stopped the server (Ctrl+C or a terminate signal), not that it crashed. */
const INTERRUPTED_CODES = new Set([130, 143, 0xc000013a]);

export const restartDelay = (failures) => Math.min(MAX_DELAY_MS, 1000 * 2 ** Math.max(0, failures - 1));

/** The arguments for `next`, with this app's loopback default unless the caller chose a host. */
export function buildArgs(mode, extra = []) {
  const command = mode === "start" ? "start" : "dev";
  const chosenHost = extra.some((a) => a === "-H" || a === "--hostname" || a.startsWith("--hostname="));
  return [command, ...(chosenHost ? [] : ["-H", "127.0.0.1"]), ...extra];
}

/**
 * The restart loop, with everything it touches passed in so it can be tested.
 * `spawnChild()` returns an object with `on(event, fn)`, `pid` and `kill()`.
 * Resolves with the exit code the supervisor should leave with.
 */
export function createSupervisor({ spawnChild, kill = (child) => child.kill(), log = console.log, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let child = null;
  let stopping = false;
  let failures = 0;
  let startedAt = 0;
  let timer = null;
  let forceTimer = null;
  let finish;
  const done = new Promise((resolve) => (finish = resolve));

  const launch = () => {
    timer = null;
    startedAt = now();
    child = spawnChild();
    let exited = false;
    child.on("error", (e) => {
      if (exited) return;
      exited = true;
      onExit(null, null, e);
    });
    child.on("exit", (code, signal) => {
      if (exited) return;
      exited = true;
      onExit(code, signal);
    });
  };

  const onExit = (code, signal, error) => {
    child = null;
    if (forceTimer) clearTimer(forceTimer);
    forceTimer = null;
    if (stopping) return finish(0);
    if (!error && (code === 0 || INTERRUPTED_CODES.has(code) || signal === "SIGINT" || signal === "SIGTERM")) {
      log(`The server stopped${code === 0 ? "" : " (interrupted)"}. Not restarting.`);
      return finish(0);
    }
    const ranFor = now() - startedAt;
    if (ranFor >= HEALTHY_MS) failures = 0;
    failures++;
    const why = error ? `could not start (${error.message})` : signal ? `was killed by ${signal}` : `exited with code ${code}`;
    if (failures > MAX_QUICK_FAILURES) {
      log(`The server ${why}, and it has failed ${MAX_QUICK_FAILURES} times in a row without staying up for a minute. Not restarting. Run \`npm run doctor\` to see what is wrong.`);
      return finish(1);
    }
    const delay = restartDelay(failures);
    log(`The server ${why} after ${Math.round(ranFor / 1000)} s. Restarting in ${delay / 1000} s (failure ${failures} of ${MAX_QUICK_FAILURES} allowed).`);
    timer = setTimer(launch, delay);
  };

  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
    if (!child) return finish(0);
    kill(child);
    forceTimer = setTimer(() => {
      if (child) {
        log("The server did not stop in time. Ending it.");
        kill(child, true);
      }
      finish(0);
    }, STOP_GRACE_MS);
  };

  launch();
  return { done, stop };
}

/** End a process and the workers it started. Windows has no process groups to signal, so it asks taskkill for the tree. */
function killTree(child, force = false) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    nodeSpawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      child.kill(force ? "SIGKILL" : "SIGTERM");
    } catch {
      // Already gone.
    }
  }
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode !== "dev" && mode !== "start") {
    console.error("Usage: node scripts/supervise.mjs <dev|start> [next arguments]");
    return 2;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  let nextBin;
  try {
    nextBin = createRequire(path.join(root, "package.json")).resolve("next/dist/bin/next");
  } catch {
    console.error("[supervise] Next.js is not installed here. Run `npm install` first, or `npm run doctor` to see why it cannot.");
    return 1;
  }
  const stamp = () => new Date().toLocaleTimeString();
  const log = (message) => console.log(`[supervise ${stamp()}] ${message}`);
  const args = buildArgs(mode, rest);
  log(`Starting: next ${args.join(" ")}  (Ctrl+C stops it; if it dies on its own it is restarted)`);

  const supervisor = createSupervisor({
    log,
    kill: killTree,
    spawnChild: () => nodeSpawn(process.execPath, [nextBin, ...args], { cwd: root, stdio: "inherit", env: process.env }),
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => supervisor.stop());
  supervisor.done.then((code) => process.exit(code));
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = main();
  if (code !== null) process.exit(code);
}
