import { describe, expect, it } from "vitest";
import { addKeys, dismissedKey, readKeys, type KeyStore } from "@/lib/jobsstore";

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
