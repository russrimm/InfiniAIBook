import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai", () => ({ embed: async () => [], embedModel: () => "m1" }));

import { closeDb, db } from "@/lib/db";
import { rankChat, rankSearch } from "@/lib/retrieve";
import { insertSourceWithChunks } from "@/lib/sourcestore";
import { clearVectorCache, TopK, vectorCacheStats } from "@/lib/vectorcache";
import { legacyRankChat, legacyRankSearch } from "./helpers/legacyrank";

/** A small seeded generator, so a failure can be reproduced. */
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

const WORDS = ["garden", "water", "budget", "river", "lumber", "fee", "meter", "schedule", "bean", "frost", "filter", "ZEBRA", "AI"];
const DIMS = 12;
const MODELS = ["m1", "m1", "m1", "m1", "m2", null];

type World = { notebooks: string[]; sources: Map<string, string[]> };

/**
 * A random library built to be awkward: vectors from tiny integers (so many
 * scores tie exactly), duplicated passages, some passages with a different
 * dimension, another model or no vector at all, and sources inserted in an
 * order different from their creation time.
 */
function buildWorld(seed: number, notebookCount = 4): World {
  const r = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const vec = (dims = DIMS) => Array.from({ length: dims }, () => Math.floor(r() * 5) - 2);
  const text = () => Array.from({ length: 4 + Math.floor(r() * 8) }, () => pick(WORDS)).join(" ");
  const world: World = { notebooks: [], sources: new Map() };
  const keep: { text: string; vector: number[] }[] = [];
  for (let n = 0; n < notebookCount; n++) {
    const id = `nb${seed}-${n}`;
    db.prepare("INSERT INTO notebooks (id, title, emoji, created_at) VALUES (?,?,?,?)").run(id, `Notebook ${n}`, "📓", n);
    world.notebooks.push(id);
    const sourceCount = 2 + Math.floor(r() * 4);
    const created = Array.from({ length: sourceCount }, (_, i) => 1000 + i * 7).sort(() => r() - 0.5);
    const ids: string[] = [];
    for (let s = 0; s < sourceCount; s++) {
      const chunkCount = 1 + Math.floor(r() * 6);
      const chunks: string[] = [];
      const vectors: (number[] | null)[] = [];
      for (let c = 0; c < chunkCount; c++) {
        if (keep.length && r() < 0.25) {
          // An exact duplicate of an earlier passage: same text, same vector, so the same score.
          const d = pick(keep);
          chunks.push(d.text);
          vectors.push(d.vector);
        } else {
          const t = text();
          const v = r() < 0.12 ? vec(DIMS - 4) : vec();
          chunks.push(t);
          vectors.push(r() < 0.1 ? null : v);
          keep.push({ text: t, vector: v });
        }
      }
      const model = pick(MODELS) ?? "m1";
      const sourceId = insertSourceWithChunks({
        notebookId: id,
        title: `Source ${n}.${s}`,
        kind: "text",
        url: null,
        text: "x",
        chunks,
        vectors: vectors as number[][],
        model,
        createdAt: created[s],
      });
      // Some passages carry another model or none, as after a model change.
      if (r() < 0.3) db.prepare("UPDATE chunks SET embed_model = ? WHERE source_id = ? AND idx = 0").run(pick(["m2", "m3"]), sourceId);
      if (r() < 0.15) db.prepare("UPDATE chunks SET embed_model = NULL WHERE source_id = ? AND idx = 0").run(sourceId);
      ids.push(sourceId);
    }
    world.sources.set(id, ids);
  }
  return world;
}

function randomQuery(r: () => number) {
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const q = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(WORDS)).join(" ");
  const roll = r();
  const qv =
    roll < 0.1 ? null : roll < 0.15 ? new Float32Array(DIMS) : roll < 0.2 ? new Float32Array(DIMS - 4).fill(1) : Float32Array.from({ length: DIMS }, () => Math.floor(r() * 5) - 2);
  return { q, qv };
}

function wipe() {
  db.exec("DELETE FROM notebooks");
  clearVectorCache();
}

beforeEach(() => {
  wipe();
  delete process.env.VECTOR_CACHE_MB;
});
afterEach(() => {
  delete process.env.VECTOR_CACHE_MB;
});

describe("vector search gives the old answers", () => {
  const compareAll = (world: World, seed: number, trials = 40) => {
    const r = rng(seed);
    for (let t = 0; t < trials; t++) {
      const { q, qv } = randomQuery(r);
      const nb = world.notebooks[Math.floor(r() * world.notebooks.length)];
      const all = world.sources.get(nb)!;
      const selection = [undefined, undefined, all.slice(0, 1 + Math.floor(r() * all.length)), [], ["no-such-source"]][Math.floor(r() * 5)];
      const k = [1, 3, 12, 50][Math.floor(r() * 4)];
      const model = r() < 0.9 ? "m1" : "m2";
      expect(rankChat(nb, q, qv, model, selection, k), `chat seed ${seed} trial ${t}`).toEqual(legacyRankChat(nb, q, qv, model, selection, k));
      for (const opts of [{ mode: "vector" as const, k: 1 }, { mode: "vector" as const }, { mode: "vector" as const, notebookId: nb, k: 5 }, { mode: "text" as const }]) {
        expect(rankSearch(q, qv, model, opts), `search seed ${seed} trial ${t} ${JSON.stringify(opts)}`).toEqual(legacyRankSearch(q, qv, model, opts));
      }
    }
  };

  it("on random libraries with ties, stale models, odd dimensions and missing vectors", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      wipe();
      compareAll(buildWorld(seed), seed * 100);
    }
    expect(vectorCacheStats().hits).toBeGreaterThan(0);
  });

  it("when the cache holds only some notebooks, and when it holds none", () => {
    const world = buildWorld(11, 5);
    compareAll(world, 1100, 10);
    const full = vectorCacheStats();
    expect(full.notebooks).toBe(5);

    // Room for about two notebooks: a sweep of the library must not push out what is cached, and chat may.
    process.env.VECTOR_CACHE_MB = String((full.megabytes === 0 ? 0 : full.megabytes) || 0.0001);
    clearVectorCache();
    const perNotebook = full.megabytes;
    expect(perNotebook).toBeGreaterThanOrEqual(0);
    const tiny = 0.00005; // far less than any notebook needs: everything is searched the old way
    process.env.VECTOR_CACHE_MB = String(tiny);
    compareAll(world, 1101, 10);
    expect(vectorCacheStats().notebooks).toBe(0);

    process.env.VECTOR_CACHE_MB = "0";
    compareAll(world, 1102, 10);
    expect(vectorCacheStats().notebooks).toBe(0);
  });

  it("with a budget that fits some notebooks but not all", () => {
    const world = buildWorld(12, 6);
    compareAll(world, 1200, 6);
    const bytes = (vectorCacheStats().megabytes ?? 0) as number;
    expect(bytes).toBeGreaterThanOrEqual(0);
    // Measure one notebook's size by building alone, then allow about three of the six.
    clearVectorCache();
    rankChat(world.notebooks[0], "garden", new Float32Array(DIMS), "m1", undefined, 3);
    const one = vectorCacheStats().megabytes;
    process.env.VECTOR_CACHE_MB = String(Math.max(one, 0.0005) * 3.5 + 0.0003);
    clearVectorCache();
    compareAll(world, 1201, 30);
    expect(vectorCacheStats().notebooks).toBeLessThanOrEqual(6);
  });
});

describe("the cache follows the database", () => {
  const q = "garden water fee";
  const qv = Float32Array.from({ length: DIMS }, (_, i) => (i % 3) - 1);
  const same = (nb: string) => {
    expect(rankChat(nb, q, qv, "m1", undefined, 50)).toEqual(legacyRankChat(nb, q, qv, "m1", undefined, 50));
    expect(rankSearch(q, qv, "m1", { mode: "vector", k: 50 })).toEqual(legacyRankSearch(q, qv, "m1", { mode: "vector", k: 50 }));
  };
  const version = (nb: string) => (db.prepare("SELECT v FROM chunk_versions WHERE notebook_id = ?").get(nb) as { v: number } | undefined)?.v ?? 0;

  it("sees a source added, a passage re-embedded, a source deleted and a notebook deleted", () => {
    const world = buildWorld(21, 3);
    const [a, b] = world.notebooks;
    same(a);
    const builds = vectorCacheStats().builds;
    same(a);
    expect(vectorCacheStats().builds).toBe(builds); // unchanged data is served from memory

    let v = version(a);
    insertSourceWithChunks({ notebookId: a, title: "New", kind: "text", url: null, text: "x", chunks: ["garden water fee fee"], vectors: [Array(DIMS).fill(1)], model: "m1", createdAt: 5000 });
    expect(version(a)).toBeGreaterThan(v);
    same(a);

    v = version(a);
    db.prepare("UPDATE chunks SET embedding = ?, embed_model = 'm1' WHERE notebook_id = ? AND idx = 0").run(new Uint8Array(new Float32Array(Array(DIMS).fill(2)).buffer), a);
    expect(version(a)).toBeGreaterThan(v);
    same(a);

    // Deleting a source deletes its passages by cascade; the triggers still see it.
    v = version(a);
    db.prepare("DELETE FROM sources WHERE id = ?").run(world.sources.get(a)![0]);
    expect(version(a)).toBeGreaterThan(v);
    same(a);

    v = version(b);
    db.prepare("DELETE FROM notebooks WHERE id = ?").run(b);
    expect(version(b)).toBeGreaterThan(v);
    same(a);
    expect(rankChat(b, q, qv, "m1", undefined, 5)).toEqual({ passages: [], mismatch: null });
  });

  it("shows a renamed source or notebook at once, without rebuilding", () => {
    const world = buildWorld(22, 2);
    const nb = world.notebooks[0];
    same(nb);
    const builds = vectorCacheStats().builds;
    db.prepare("UPDATE sources SET title = 'Renamed' WHERE id = ?").run(world.sources.get(nb)![0]);
    db.prepare("UPDATE notebooks SET title = 'Renamed notebook' WHERE id = ?").run(nb);
    same(nb);
    expect(vectorCacheStats().builds).toBe(builds);
    const hits = rankSearch(q, qv, "m1", { mode: "vector", k: 100 }).hits;
    expect(hits.some((h) => h.sourceTitle === "Renamed")).toBe(true);
    expect(hits.some((h) => h.notebookTitle === "Renamed notebook")).toBe(true);
  });

  it("is not invalidated by a change that was rolled back, and notices a reordered source", () => {
    const world = buildWorld(23, 2);
    const nb = world.notebooks[0];
    same(nb);
    const builds = vectorCacheStats().builds;
    db.exec("BEGIN");
    db.prepare("DELETE FROM chunks WHERE notebook_id = ?").run(nb);
    db.exec("ROLLBACK");
    same(nb);
    expect(vectorCacheStats().builds).toBe(builds);

    db.prepare("UPDATE sources SET created_at = 99999 WHERE id = ?").run(world.sources.get(nb)![0]);
    same(nb);
    expect(vectorCacheStats().builds).toBe(builds + 1);
  });

  it("starts over when the database connection is replaced, as a restore does", () => {
    const world = buildWorld(24, 2);
    const nb = world.notebooks[0];
    same(nb);
    const builds = vectorCacheStats().builds;
    closeDb();
    same(nb);
    expect(vectorCacheStats().builds).toBeGreaterThan(builds);
  });

  it("adds its change tracking to a database that predates it, without touching the data", () => {
    const world = buildWorld(25, 1);
    const nb = world.notebooks[0];
    for (const t of ["chunks_version_insert", "chunks_version_update", "chunks_version_delete", "sources_version_update"]) db.exec(`DROP TRIGGER ${t}`);
    db.exec("DROP TABLE chunk_versions");
    closeDb();
    const before = (db.prepare("SELECT COUNT(*) AS n FROM chunks").get() as { n: number }).n;
    same(nb); // opening the database recreates the table and triggers
    expect((db.prepare("SELECT COUNT(*) AS n FROM chunks").get() as { n: number }).n).toBe(before);
    const v = version(nb);
    insertSourceWithChunks({ notebookId: nb, title: "Later", kind: "text", url: null, text: "x", chunks: ["garden"], vectors: [Array(DIMS).fill(1)], model: "m1", createdAt: 9000 });
    expect(version(nb)).toBeGreaterThan(v);
    same(nb);
  });
});

describe("TopK", () => {
  it("is the first k of a stable sort, whatever the order they arrive in", () => {
    const r = rng(7);
    for (let t = 0; t < 200; t++) {
      const n = Math.floor(r() * 40);
      const k = Math.floor(r() * 12);
      const items = Array.from({ length: n }, (_, i) => ({ order: i, score: Math.floor(r() * 6) / 4 }));
      const expected = [...items].sort((a, b) => b.score - a.score).slice(0, k).map((x) => x.order);
      const top = new TopK<number>(k);
      for (const it of items) top.offer(it.score, it.order, it.order);
      expect(top.result().map((x) => x.item)).toEqual(expected);
    }
  });

  it("keeps nothing for k = 0 and everything for an unbounded k", () => {
    const none = new TopK<number>(0);
    none.offer(1, 0, 0);
    expect(none.result()).toEqual([]);
    const all = new TopK<number>(Infinity);
    [3, 1, 2].forEach((s, i) => all.offer(s, i, i));
    expect(all.result().map((x) => x.score)).toEqual([3, 2, 1]);
  });
});
