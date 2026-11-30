#!/usr/bin/env node
/**
 * Splits the browser-test spec files across the CI shards by how long each file
 * takes, so the shards finish together. Playwright's own --shard cuts the sorted
 * test list into slices of equal test count, which left one shard running about
 * twice as long as another because a handful of files (axe, generation status,
 * training) hold most of the time.
 *
 *   node scripts/e2e-shards.mjs run 3/6 [playwright arguments]   run shard 3 of 6
 *   node scripts/e2e-shards.mjs plan 6                           show how 6 shards would split
 *   node scripts/e2e-shards.mjs timings <run dir> ...            refresh e2e/shard-timings.json
 *   node scripts/e2e-shards.mjs flaky report.json ...            list tests that only passed on a retry
 *
 * The seconds per file live in e2e/shard-timings.json. A spec file that is not
 * listed there is given the median, so a new spec is still run (never skipped)
 * and merely lands a little less evenly until the file is refreshed. See
 * CONTRIBUTING.md.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const TIMINGS_FILE = "e2e/shard-timings.json";

/** Every spec file Playwright would pick up (testDir "e2e", testMatch "**\/*.spec.ts"), as sorted posix paths. */
export function specFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".spec.ts")) out.push(rel);
    }
  };
  walk("e2e");
  return out.sort();
}

export function median(values) {
  if (values.length === 0) return 20;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Seconds per file: what the timings file says, the median of those for a file it does not list. */
export function weights(files, seconds) {
  const known = Object.values(seconds).filter((n) => Number.isFinite(n) && n > 0);
  const fallback = median(known);
  return Object.fromEntries(files.map((f) => [f, Number.isFinite(seconds[f]) && seconds[f] > 0 ? seconds[f] : fallback]));
}

/**
 * Longest file first, each onto the shard with the least time so far (ties go to
 * the lower shard number), so the result is the same on every runner. Every file
 * lands on exactly one shard; within a shard the files keep their sorted order.
 */
export function assign(files, weightOf, total) {
  const shards = Array.from({ length: total }, () => ({ files: [], seconds: 0 }));
  const byWeight = [...files].sort((a, b) => weightOf[b] - weightOf[a] || (a < b ? -1 : 1));
  for (const file of byWeight) {
    let best = shards[0];
    for (const shard of shards) if (shard.seconds < best.seconds) best = shard;
    best.files.push(file);
    best.seconds += weightOf[file];
  }
  for (const shard of shards) shard.files.sort();
  return shards;
}

export function parseShard(text) {
  const m = /^(\d+)\/(\d+)$/.exec(text ?? "");
  const current = m ? Number(m[1]) : NaN;
  const total = m ? Number(m[2]) : NaN;
  if (!m || current < 1 || total < 1 || current > total) throw new Error(`Expected a shard like 3/6, got "${text}".`);
  return { current, total };
}

/** A Playwright file filter is a regular expression over the path, so match this one file exactly. */
export const filterFor = (file) => `${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;

/** Seconds per spec file from Playwright JSON reports: the last attempt of every test, added up per file. */
export function timingsFromReports(reports) {
  const totals = {};
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const last = test.results?.[test.results.length - 1];
        if (!last) continue;
        const file = `e2e/${spec.file}`.replace(/\\/g, "/");
        totals[file] = (totals[file] ?? 0) + last.duration / 1000;
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const report of reports) for (const suite of report.suites ?? []) visit(suite);
  return Object.fromEntries(
    Object.entries(totals)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, seconds]) => [file, Math.max(1, Math.round(seconds))]),
  );
}

/**
 * Seconds per file across several runs: each run is the set of reports from one
 * CI run (one per shard), and a file's time is the median over the runs that
 * contain it, so one slow runner does not set the map.
 */
export function timingsFromRuns(runs) {
  const perRun = runs.map((reports) => timingsFromReports(reports));
  const files = [...new Set(perRun.flatMap((t) => Object.keys(t)))].sort();
  return Object.fromEntries(
    files.map((file) => [file, Math.max(1, Math.round(median(perRun.filter((t) => file in t).map((t) => t[file]))))]),
  );
}

/** Tests that failed an attempt and passed on the retry, with the first failure's first line: a retry hides these otherwise. */
export function flakyFromReports(reports) {
  const found = [];
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.status !== "flaky") continue;
        const firstFailure = (test.results ?? []).find((r) => r.status !== "passed" && r.status !== "skipped");
        const message = String(firstFailure?.error?.message ?? "").replace(/\u001b\[[0-9;]*m/g, "");
        found.push({
          file: `e2e/${spec.file}`.replace(/\\/g, "/"),
          title: spec.title,
          attempts: test.results?.length ?? 0,
          error: message.split("\n").find((line) => line.trim()) ?? "",
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const report of reports) for (const suite of report.suites ?? []) visit(suite);
  return found;
}

function readTimings(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, TIMINGS_FILE), "utf8")).seconds ?? {};
  } catch {
    return {};
  }
}

function plan(root, total) {
  const files = specFiles(root);
  const seconds = readTimings(root);
  const weightOf = weights(files, seconds);
  const unlisted = files.filter((f) => !(f in seconds));
  const stale = Object.keys(seconds).filter((f) => !files.includes(f));
  return { files, shards: assign(files, weightOf, total), unlisted, stale };
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const [mode, ...rest] = argv;

  if (mode === "timings") {
    // A directory is one CI run (its shards' reports, at any depth); loose files are one run together.
    if (rest.length === 0) throw new Error("Give the Playwright JSON reports of one run, or one directory of reports per run.");
    const jsonIn = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return jsonIn(full);
        return e.name.endsWith(".json") ? [full] : [];
      });
    const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
    const runs = [];
    const loose = [];
    for (const arg of rest) {
      if (fs.statSync(arg).isDirectory()) runs.push(jsonIn(arg).map(read));
      else loose.push(read(arg));
    }
    if (loose.length) runs.push(loose);
    const seconds = timingsFromRuns(runs);
    const body = {
      note: "Seconds each spec file takes on a CI runner, used by scripts/e2e-shards.mjs to balance the shards. Refresh with: node scripts/e2e-shards.mjs timings <one directory of Playwright JSON reports per CI run>.",
      seconds,
    };
    fs.writeFileSync(path.join(root, TIMINGS_FILE), `${JSON.stringify(body, null, 2)}\n`);
    console.log(`Wrote ${Object.keys(seconds).length} files, from ${runs.length} run(s), to ${TIMINGS_FILE}.`);
    return 0;
  }

  if (mode === "flaky") {
    // Markdown for the job summary: the tests the single retry rescued. Silent when there are none or no report was written.
    const reports = rest.filter((p) => fs.existsSync(p)).map((p) => JSON.parse(fs.readFileSync(p, "utf8")));
    const flaky = flakyFromReports(reports);
    if (flaky.length === 0) return 0;
    console.log("### Flaky browser tests (failed, then passed on retry)\n");
    for (const f of flaky) console.log(`- \`${f.file}\` ${f.title}: ${f.error}`);
    console.log("\nA retry hides these from the check status. Fix the cause; do not raise a timeout.");
    return 0;
  }

  if (mode === "plan") {
    const total = Number(rest[0]);
    if (!Number.isInteger(total) || total < 1) throw new Error("Usage: plan <shard count>");
    const { shards, unlisted, stale, files } = plan(root, total);
    shards.forEach((s, i) => console.log(`shard ${i + 1}/${total}: ${Math.round(s.seconds)} s, ${s.files.length} files`));
    console.log(`${files.length} spec files, longest shard ${Math.round(Math.max(...shards.map((s) => s.seconds)))} s`);
    if (unlisted.length) console.log(`Not in ${TIMINGS_FILE} (given the median): ${unlisted.join(", ")}`);
    if (stale.length) console.log(`In ${TIMINGS_FILE} but no longer a spec file: ${stale.join(", ")}`);
    return 0;
  }

  if (mode === "run") {
    const { current, total } = parseShard(rest[0]);
    const { shards, unlisted } = plan(root, total);
    const mine = shards[current - 1];
    console.log(`Shard ${current}/${total}: ${mine.files.length} spec files, about ${Math.round(mine.seconds)} s.`);
    for (const f of mine.files) console.log(`  ${f}`);
    if (unlisted.length) {
      console.log(`::warning title=e2e shard timings::${unlisted.join(", ")} not in ${TIMINGS_FILE}; run once with the median. Refresh the file (see CONTRIBUTING.md).`);
    }
    const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
    const result = spawnSync(process.execPath, [cli, "test", ...mine.files.map(filterFor), ...rest.slice(1)], {
      cwd: root,
      stdio: "inherit",
    });
    return result.status ?? 1;
  }

  throw new Error("Usage: e2e-shards.mjs run <n>/<total> [playwright args] | plan <total> | timings <reports...> | flaky <reports...>");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 2;
  }
}
