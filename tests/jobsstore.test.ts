import { describe, expect, it } from "vitest";
import {
  NOTIFY_KEY,
  addKeys,
  dismissedKey,
  noticesKey,
  readKeys,
  readMemory,
  readNotifyChoice,
  writeMemory,
  writeNotifyChoice,
  type KeyStore,
} from "@/lib/jobsstore";

const memory = (initial: Record<string, string> = {}): KeyStore & { data: Record<string, string> } => {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe("remembered job keys", () => {
  it("reads nothing from a missing, unreadable or wrong-shaped value", () => {
    expect(readKeys(null, "k")).toEqual([]);
    expect(readKeys(memory(), "k")).toEqual([]);
    expect(readKeys(memory({ k: "{oops" }), "k")).toEqual([]);
    expect(readKeys(memory({ k: '{"a":1}' }), "k")).toEqual([]);
    expect(readKeys(memory({ k: '["a", 3, "b"]' }), "k")).toEqual(["a", "b"]);
  });

  it("adds without duplicates and keeps only the newest ones", () => {
    const store = memory();
    expect(addKeys(store, "k", ["a", "b"])).toEqual(["a", "b"]);
    expect(addKeys(store, "k", ["b", "c"])).toEqual(["a", "b", "c"]);
    expect(addKeys(store, "k", ["d", "e"], 3)).toEqual(["c", "d", "e"]);
    expect(readKeys(store, "k")).toEqual(["c", "d", "e"]);
  });

  it("survives storage that refuses writes", () => {
    const blocked: KeyStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(addKeys(blocked, "k", ["a"])).toEqual(["a"]);
    expect(addKeys(null, "k", ["a"])).toEqual(["a"]);
  });

  it("keeps each notebook's dismissals apart", () => {
    expect(dismissedKey("one")).not.toBe(dismissedKey("two"));
  });
});

describe("what the browser last knew about a notebook's jobs", () => {
  it("is null until something was saved, and ignores unreadable or wrong-shaped values", () => {
    expect(readMemory(null, "k")).toBeNull();
    expect(readMemory(memory(), "k")).toBeNull();
    expect(readMemory(memory({ k: "{oops" }), "k")).toBeNull();
    expect(readMemory(memory({ k: '{"seen":"x","running":[]}' }), "k")).toBeNull();
    expect(readMemory(memory({ k: '{"seen":["a",1],"running":["b",null]}' }), "k")).toEqual({ seen: ["a"], running: ["b"] });
  });

  it("round-trips, per notebook, and survives storage that refuses writes", () => {
    const store = memory();
    writeMemory(store, noticesKey("one"), { seen: ["a"], running: ["b"] });
    expect(readMemory(store, noticesKey("one"))).toEqual({ seen: ["a"], running: ["b"] });
    expect(readMemory(store, noticesKey("two"))).toBeNull();
    expect(() => writeMemory({ getItem: () => null, setItem: () => { throw new Error("quota"); } }, "k", { seen: [], running: [] })).not.toThrow();
  });
});

describe("the browser notification opt-in", () => {
  it("is off until the person ticked the box, and off again when they untick it", () => {
    const store = memory();
    expect(readNotifyChoice(store)).toBe(false);
    expect(readNotifyChoice(null)).toBe(false);
    writeNotifyChoice(store, true);
    expect(store.data[NOTIFY_KEY]).toBe("1");
    expect(readNotifyChoice(store)).toBe(true);
    writeNotifyChoice(store, false);
    expect(readNotifyChoice(store)).toBe(false);
  });
});
