import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTHY_MS, MAX_DELAY_MS, MAX_QUICK_FAILURES, buildArgs, createSupervisor, restartDelay } from "../scripts/supervise.mjs";

class FakeChild extends EventEmitter {
  pid = 1234;
  killed = false;
  kill() {
    this.killed = true;
  }
}

function harness() {
  let clock = 0;
  const children: FakeChild[] = [];
  const logs: string[] = [];
  const supervisor = createSupervisor({
    spawnChild: () => {
      const c = new FakeChild();
      children.push(c);
      return c;
    },
    kill: (c: FakeChild) => {
      c.kill();
      // A real server leaves shortly after it is asked to.
      queueMicrotask(() => c.emit("exit", 0, null));
    },
    log: (m: string) => logs.push(m),
    now: () => clock,
  });
  const advance = async (ms: number) => {
    clock += ms;
    await vi.advanceTimersByTimeAsync(ms);
  };
  return { supervisor, children, logs, advance };
}

describe("restart timing", () => {
  it("waits 1, 2, 4 seconds and so on, up to a cap", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(restartDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]);
    expect(MAX_DELAY_MS).toBe(30000);
    expect(restartDelay(0)).toBe(1000);
  });
});

describe("buildArgs", () => {
  it("keeps the loopback default unless a host was chosen", () => {
    expect(buildArgs("dev")).toEqual(["dev", "-H", "127.0.0.1"]);
    expect(buildArgs("start", ["-p", "3100"])).toEqual(["start", "-H", "127.0.0.1", "-p", "3100"]);
    expect(buildArgs("dev", ["-H", "0.0.0.0"])).toEqual(["dev", "-H", "0.0.0.0"]);
    expect(buildArgs("dev", ["--hostname=0.0.0.0", "-p", "3200"])).toEqual(["dev", "--hostname=0.0.0.0", "-p", "3200"]);
  });
});

describe("createSupervisor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the server once and leaves it alone while it runs", () => {
    const { children } = harness();
    expect(children).toHaveLength(1);
  });

  it("restarts it after a crash, waiting longer each time", async () => {
    const { children, logs, advance } = harness();
    children[0].emit("exit", 1, null);
    expect(children).toHaveLength(1);
    expect(logs.at(-1)).toContain("exited with code 1");
    expect(logs.at(-1)).toContain("Restarting in 1 s");
    await advance(1000);
    expect(children).toHaveLength(2);

    children[1].emit("exit", null, "SIGKILL");
    expect(logs.at(-1)).toContain("was killed by SIGKILL");
    expect(logs.at(-1)).toContain("Restarting in 2 s");
    await advance(1999);
    expect(children).toHaveLength(2);
    await advance(1);
    expect(children).toHaveLength(3);
  });

  it("starts the count over once the server has stayed up for a while", async () => {
    const { children, logs, advance } = harness();
    for (let i = 0; i < 3; i++) {
      children[i].emit("exit", 1, null);
      await advance(restartDelay(i + 1));
    }
    expect(children).toHaveLength(4);
    await advance(HEALTHY_MS);
    children[3].emit("exit", 1, null);
    expect(logs.at(-1)).toContain("Restarting in 1 s");
    expect(logs.at(-1)).toContain(`failure 1 of ${MAX_QUICK_FAILURES}`);
  });

  it("gives up after too many quick failures and points at the doctor", async () => {
    const { supervisor, children, logs, advance } = harness();
    for (let i = 0; i < MAX_QUICK_FAILURES; i++) {
      children[i].emit("exit", 1, null);
      await advance(MAX_DELAY_MS);
    }
    expect(children).toHaveLength(MAX_QUICK_FAILURES + 1);
    children[MAX_QUICK_FAILURES].emit("exit", 1, null);
    await expect(supervisor.done).resolves.toBe(1);
    expect(logs.at(-1)).toContain("npm run doctor");
    await advance(MAX_DELAY_MS * 2);
    expect(children).toHaveLength(MAX_QUICK_FAILURES + 1);
  });

  it("does not restart after a clean exit or a Ctrl+C", async () => {
    for (const [code, signal] of [[0, null], [130, null], [3221225786, null], [null, "SIGINT"], [null, "SIGTERM"]] as const) {
      const { supervisor, children, advance } = harness();
      children[0].emit("exit", code, signal);
      await expect(supervisor.done).resolves.toBe(0);
      await advance(MAX_DELAY_MS);
      expect(children).toHaveLength(1);
    }
  });

  it("stops the server when asked, and does not bring it back", async () => {
    const { supervisor, children, advance } = harness();
    supervisor.stop();
    expect(children[0].killed).toBe(true);
    await expect(supervisor.done).resolves.toBe(0);
    await advance(MAX_DELAY_MS);
    expect(children).toHaveLength(1);
  });

  it("cancels a pending restart when asked to stop", async () => {
    const { supervisor, children, advance } = harness();
    children[0].emit("exit", 1, null);
    supervisor.stop();
    await expect(supervisor.done).resolves.toBe(0);
    await advance(MAX_DELAY_MS);
    expect(children).toHaveLength(1);
  });

  it("treats a server that cannot even start as a failure to retry", async () => {
    const { children, logs, advance } = harness();
    children[0].emit("error", new Error("spawn ENOENT"));
    expect(logs.at(-1)).toContain("could not start (spawn ENOENT)");
    await advance(1000);
    expect(children).toHaveLength(2);
  });
});
