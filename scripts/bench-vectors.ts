/**
 * Repeatable benchmark for vector search on a large synthetic library.
 *
 *   npx tsx scripts/bench-vectors.ts                       30,000 passages, 20 notebooks, 1,536 dimensions
 *   npx tsx scripts/bench-vectors.ts --passages 6000 --notebooks 4 --runs 9
 *   npx tsx scripts/bench-vectors.ts --verify 10           also compare 30 searches with the old implementation, result by result`n *   VECTOR_CACHE_MB=0 npx tsx scripts/bench-vectors.ts     the same with the cache off (the old behavior)`n *   npx tsx scripts/bench-vectors.ts --keep                keep the generated database and print its path
 *
 * It builds the library in a throwaway folder under the system temp directory
 * (never your DATA_DIR, whatever it is set to), then times what a search does
 * once the question has been embedded: the cross-notebook vector search, the
 * same search limited to one notebook, and the chat retrieval for one notebook.
 * No model is called; the question's vector is made up.
 *
 * "cold" is the first call in this process, "warm" the median of the rest.
 * Vectors and texts are random, so the numbers describe the cost of the work,
 * not the quality of the answers.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
const PASSAGES = arg("passages", 30_000);
const NOTEBOOKS = Math.min(arg("notebooks", 20), PASSAGES);
const DIMS = arg("dims", 1536);
const RUNS = arg("runs", 7);
const SEED = arg("seed", 1);
const KEEP = process.argv.includes("--keep");
const VERIFY = process.argv.includes("--verify") ? arg("verify", 10) : 0;

// Never the owner's real data: always a fresh folder, set before the app's modules read it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "infiniaibook-bench-"));
process.env.DATA_DIR = dir;

/** A small, fast, seeded generator, so every run builds the same library. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(0)} MB`;
const ms = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} ms`;

async function main() {
  const { db, transaction, closeDb } = await import("../src/lib/db");
  const retrieve = await import("../src/lib/retrieve");
  const random = rng(SEED);

  const syllables = ["ka", "to", "ri", "mel", "dan", "ova", "lis", "pen", "tor", "qui", "bra", "nex", "fil", "gum", "hor", "ish"];
  const vocabulary = Array.from({ length: 3000 }, () => {
    const n = 2 + Math.floor(random() * 3);
    return Array.from({ length: n }, () => syllables[Math.floor(random() * syllables.length)]).join("");
  });
  const word = () => vocabulary[Math.floor(random() * random() * vocabulary.length)];
  const passageText = () => {
    const parts: string[] = [];
    let len = 0;
    const target = 1100 + Math.floor(random() * 400);
    while (len < target) {
      const w = word();
      parts.push(w);
      len += w.length + 1;
    }
    return parts.join(" ");
  };

  console.log(`Building ${PASSAGES.toLocaleString()} passages in ${NOTEBOOKS} notebooks, ${DIMS} dimensions, in ${dir} ...`);
  const t0 = performance.now();
  const insertNotebook = db.prepare("INSERT INTO notebooks (id, title, emoji, created_at) VALUES (?,?,?,?)");
  const insertSource = db.prepare("INSERT INTO sources (id, notebook_id, title, kind, url, text, chars, created_at) VALUES (?,?,?,?,?,?,?,?)");
  const insertChunk = db.prepare(
    "INSERT INTO chunks (id, source_id, notebook_id, idx, text, embedding, embed_model, embed_dims) VALUES (?,?,?,?,?,?,?,?)",
  );
  const perNotebook = Math.ceil(PASSAGES / NOTEBOOKS);
  const perSource = 60;
  let made = 0;
  for (let n = 0; n < NOTEBOOKS && made < PASSAGES; n++) {
    transaction(() => {
      const nb = `nb${String(n).padStart(3, "0")}`;
      insertNotebook.run(nb, `Notebook ${n}`, "📓", 1_000 + n);
      for (let s = 0, left = Math.min(perNotebook, PASSAGES - made); left > 0; s++) {
        const src = `${nb}-s${s}`;
        insertSource.run(src, nb, `Source ${s} of notebook ${n}`, "text", null, "x", 1, 1_000 + s);
        for (let i = 0; i < Math.min(perSource, left); i++) {
          const v = new Float32Array(DIMS);
          for (let d = 0; d < DIMS; d++) v[d] = random() - 0.5;
          insertChunk.run(`${src}-c${i}`, src, nb, i, passageText(), new Uint8Array(v.buffer), "bench-model", DIMS);
          made++;
        }
        left -= perSource;
      }
    });
  }
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const dbBytes = fs.statSync(path.join(dir, "infiniaibook.db")).size;
  console.log(`Built ${made.toLocaleString()} passages in ${((performance.now() - t0) / 1000).toFixed(1)} s; database ${mb(dbBytes)}.\n`);

  const qv = new Float32Array(DIMS);
  for (let d = 0; d < DIMS; d++) qv[d] = random() - 0.5;
  const query = `${word()} ${word()} ${word()}`;
  const model = "bench-model";
  const firstNotebook = "nb000";

  type Scenario = { name: string; run: () => unknown };
  const scenarios: Scenario[] = [
    { name: "vector search, all notebooks", run: () => retrieve.rankSearch(query, qv, model, { mode: "vector", k: 20 }) },
    { name: "vector search, one notebook", run: () => retrieve.rankSearch(query, qv, model, { mode: "vector", notebookId: firstNotebook, k: 20 }) },
    { name: "chat retrieval, one notebook", run: () => retrieve.rankChat(firstNotebook, query, qv, model, undefined, 12) },
  ];

  const before = process.memoryUsage();
  const results: { name: string; cold: number; warm: number; best: number }[] = [];
  for (const s of scenarios) {
    const t = performance.now();
    s.run();
    const cold = performance.now() - t;
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const w = performance.now();
      s.run();
      times.push(performance.now() - w);
    }
    times.sort((a, b) => a - b);
    results.push({ name: s.name, cold, warm: times[Math.floor(times.length / 2)], best: times[0] });
  }
  const after = process.memoryUsage();

  console.log("scenario".padEnd(34), "cold".padStart(9), "warm (median)".padStart(15), "best".padStart(9));
  for (const r of results) console.log(r.name.padEnd(34), ms(r.cold).padStart(9), ms(r.warm).padStart(15), ms(r.best).padStart(9));
  console.log(
    `\nmemory after the runs: rss ${mb(after.rss)} (${mb(after.rss - before.rss)} more than before), ` +
      `array buffers ${mb(after.arrayBuffers)} (${mb(after.arrayBuffers - before.arrayBuffers)} more)`,
  );
  try {
    const cache = await import("../src/lib/vectorcache");
    console.log(`vector cache: ${JSON.stringify(cache.vectorCacheStats())}`);
  } catch {
    // The cache does not exist in older versions of the code; nothing to report.
  }

  if (VERIFY > 0) {
    // The old ranking (tests/helpers/legacyrank.ts) against the current code, on this library: same ids, same order, same scores.
    const { legacyRankChat, legacyRankSearch } = await import("../tests/helpers/legacyrank");
    let different = 0;
    for (let t = 0; t < VERIFY; t++) {
      const v = new Float32Array(DIMS);
      for (let d = 0; d < DIMS; d++) v[d] = random() - 0.5;
      const nb = `nb${String(Math.floor(random() * NOTEBOOKS)).padStart(3, "0")}`;
      const text = `${word()} ${word()}`;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      if (!same(retrieve.rankChat(nb, text, v, model, undefined, 12), legacyRankChat(nb, text, v, model, undefined, 12))) different++;
      if (!same(retrieve.rankSearch(text, v, model, { mode: "vector", k: 20 }), legacyRankSearch(text, v, model, { mode: "vector", k: 20 }))) different++;
      if (!same(retrieve.rankSearch(text, v, model, { mode: "vector", notebookId: nb, k: 20 }), legacyRankSearch(text, v, model, { mode: "vector", notebookId: nb, k: 20 }))) different++;
    }
    console.log(`\nverified ${VERIFY * 3} searches against the old implementation: ${different === 0 ? "all identical (ids, order and scores)" : `${different} DIFFERENT`}`);
    if (different) process.exitCode = 1;
  }

  closeDb();
  if (KEEP) console.log(`\nKept: ${dir}`);
  else fs.rmSync(dir, { recursive: true, force: true });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
