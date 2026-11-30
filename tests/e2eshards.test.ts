import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assign, filterFor, flakyFromReports, median, parseShard, specFiles, timingsFromReports, timingsFromRuns, weights } from "../scripts/e2e-shards.mjs";

const root = path.resolve(__dirname, "..");
const timings = JSON.parse(fs.readFileSync(path.join(root, "e2e", "shard-timings.json"), "utf8")).seconds as Record<string, number>;

describe("e2e shard assignment", () => {
  const files = specFiles(root);
  const weightOf = weights(files, timings) as Record<string, number>;

  it("finds every spec file Playwright would run", () => {
    const onDisk = fs.readdirSync(path.join(root, "e2e")).filter((f) => f.endsWith(".spec.ts")).map((f) => `e2e/${f}`);
    expect(files).toEqual(onDisk.sort());
    expect(files.length).toBeGreaterThan(30);
  });

  for (const total of [1, 4, 5, 6, 8]) {
    it(`puts every file on exactly one of ${total} shards, the same way every time`, () => {
      const shards = assign(files, weightOf, total) as { files: string[]; seconds: number }[];
      expect(shards).toHaveLength(total);
      expect(shards.flatMap((s) => s.files).sort()).toEqual(files);
      expect(assign(files, weightOf, total)).toEqual(shards);
    });
  }

  it("keeps the shards within one file's length of each other", () => {
    const longest = Math.max(...files.map((f) => weightOf[f]));
    for (const total of [4, 5, 6]) {
      const seconds = (assign(files, weightOf, total) as { seconds: number }[]).map((s) => s.seconds);
      expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(longest);
    }
  });

  it("still runs a spec file that has no timing, using the median", () => {
    const withNew = [...files, "e2e/brand-new.spec.ts"];
    const w = weights(withNew, timings) as Record<string, number>;
    expect(w["e2e/brand-new.spec.ts"]).toBe(median(Object.values(timings)));
    const shards = assign(withNew, w, 6) as { files: string[] }[];
    expect(shards.flatMap((s) => s.files)).toContain("e2e/brand-new.spec.ts");
  });

  it("falls back to the median when the timings file is empty", () => {
    const w = weights(["e2e/a.spec.ts", "e2e/b.spec.ts"], {}) as Record<string, number>;
    expect(Object.values(w)).toEqual([20, 20]);
  });
});

describe("e2e shard arguments", () => {
  it("reads n/total and refuses anything else", () => {
    expect(parseShard("3/6")).toEqual({ current: 3, total: 6 });
    for (const bad of ["", "3", "0/6", "7/6", "a/b", undefined]) expect(() => parseShard(bad as string)).toThrow(/like 3\/6/);
  });

  it("matches one spec file, not a file whose name only starts the same way", () => {
    const filter = new RegExp(filterFor("e2e/accessibility.spec.ts"));
    expect(filter.test("/work/e2e/accessibility.spec.ts")).toBe(true);
    expect(filter.test("/work/e2e/accessibility-names.spec.ts")).toBe(false);
    expect(filter.test("/work/e2e/accessibilityXspec.ts")).toBe(false);
  });
});

describe("e2e timings from Playwright reports", () => {
  it("adds up the last attempt of every test per file, across reports", () => {
    const test = (...durations: number[]) => ({ results: durations.map((duration) => ({ duration })) });
    const a = {
      suites: [
        { specs: [{ file: "axe.spec.ts", tests: [test(15_000), test(14_000)] }] },
        { suites: [{ specs: [{ file: "backup.spec.ts", tests: [test(60_000, 3_000)] }] }] },
      ],
    };
    const b = { suites: [{ specs: [{ file: "axe.spec.ts", tests: [test(1_000)] }] }] };
    expect(timingsFromReports([a, b])).toEqual({ "e2e/axe.spec.ts": 30, "e2e/backup.spec.ts": 3 });
  });

  it("takes the median per file across runs, so one slow runner does not set the map", () => {
    const run = (seconds: number, file = "axe.spec.ts") => [{ suites: [{ specs: [{ file, tests: [{ results: [{ duration: seconds * 1000 }] }] }] }] }];
    expect(timingsFromRuns([run(10), run(100), run(12)])).toEqual({ "e2e/axe.spec.ts": 12 });
    expect(timingsFromRuns([run(10), run(30, "new.spec.ts")])).toEqual({ "e2e/axe.spec.ts": 10, "e2e/new.spec.ts": 30 });
  });

  it("lists the tests a retry rescued, with the first failure's first line", () => {
    const flaky = {
      status: "flaky",
      results: [{ status: "timedOut", error: { message: "\u001b[31mTest timeout of 120000ms exceeded.\u001b[39m\nmore" } }, { status: "passed" }],
    };
    const steady = { status: "expected", results: [{ status: "passed" }] };
    const report = { suites: [{ suites: [{ specs: [{ file: "bookends.spec.ts", title: "a motion explainer", tests: [flaky, steady] }] }] }] };
    expect(flakyFromReports([report])).toEqual([
      { file: "e2e/bookends.spec.ts", title: "a motion explainer", attempts: 2, error: "Test timeout of 120000ms exceeded." },
    ]);
    expect(flakyFromReports([{ suites: [] }])).toEqual([]);
  });
});
