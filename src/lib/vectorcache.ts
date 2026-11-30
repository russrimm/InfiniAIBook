/**
 * Decoded passage vectors, kept in memory per notebook, so a search does not
 * read hundreds of megabytes from SQLite on every question.
 *
 * Reading the rows was about 80% of a vector search over 30,000 passages (180 MB
 * of vector bytes and 40 MB of text copied out of SQLite into JavaScript for
 * every query). Here each notebook's passages are read once into typed arrays:
 * all vectors in one Float32Array, the length of each stored vector's norm, the
 * ids, texts and models. A search then only scans arrays.
 *
 * The ranking is unchanged. The arithmetic is the same operations in the same
 * order (the norm of a stored vector is computed once, with the same loop, and
 * reused), so every score is bit for bit what the old code computed, and ties
 * keep their old order. tests/vectorsearch.test.ts compares the two on random
 * libraries.
 *
 * Staying current: each notebook's entry remembers the change counter that
 * triggers in the database keep per notebook (see trackChunkChanges in db.ts),
 * plus its passage count, and is rebuilt on the next search when either moved:
 * after a source is added, deleted or re-embedded, a notebook is imported or
 * deleted, or another process wrote. A restore that swaps the database file
 * opens a new connection, and the whole cache is dropped with it. Nothing is
 * kept across a restart.
 *
 * Size: VECTOR_CACHE_MB (default 256, 0 turns the cache off and restores the
 * previous behavior exactly). Least recently used notebooks are dropped to make
 * room. A notebook larger than the whole budget is never cached and is searched
 * the old way.
 */
import { db, blobToFloats, dbEpoch } from "./db";

const MB = 1024 * 1024;
export const DEFAULT_VECTOR_CACHE_MB = 256;

export function vectorCacheBudgetBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env.VECTOR_CACHE_MB?.trim();
  if (!raw) return DEFAULT_VECTOR_CACHE_MB * MB;
  const mb = Number(raw);
  return Number.isFinite(mb) && mb >= 0 ? Math.floor(mb * MB) : DEFAULT_VECTOR_CACHE_MB * MB;
}

/** One notebook's passages in the order chat reads them: source creation time, then position in the source. */
export type NotebookVectors = {
  notebookId: string;
  n: number;
  /** SQLite rowid of each passage: the order cross-notebook search resolves ties in. */
  rowids: Float64Array;
  ids: string[];
  sourceIds: string[];
  idx: Int32Array;
  texts: string[];
  models: (string | null)[];
  /** How many floats the passage's stored vector has; 0 when it has none. */
  lengths: Int32Array;
  offsets: Float64Array;
  /** Square root of the sum of squares of each stored vector. */
  norms: Float64Array;
  pool: Float32Array;
  bytes: number;
  version: number;
  count: number;
  epoch: number;
};

type Stats = { hits: number; builds: number; evictions: number; rebuilds: number };
const state = globalThis as unknown as {
  __vectorCache?: { entries: Map<string, NotebookVectors>; bytes: number; stats: Stats };
};
function cache() {
  return (state.__vectorCache ??= { entries: new Map(), bytes: 0, stats: { hits: 0, builds: 0, evictions: 0, rebuilds: 0 } });
}

export function clearVectorCache() {
  const c = cache();
  c.entries.clear();
  c.bytes = 0;
}

export function vectorCacheStats() {
  const c = cache();
  return { notebooks: c.entries.size, megabytes: Math.round(c.bytes / MB), budgetMegabytes: Math.round(vectorCacheBudgetBytes() / MB), ...c.stats };
}

function currentVersion(notebookId: string): { version: number; count: number } {
  const v = db.prepare("SELECT v FROM chunk_versions WHERE notebook_id = ?").get(notebookId) as unknown as { v: number } | undefined;
  const c = db.prepare("SELECT COUNT(*) AS n FROM chunks WHERE notebook_id = ?").get(notebookId) as unknown as { n: number };
  return { version: v?.v ?? 0, count: c.n };
}

const ORDER_SQL = `SELECT c.rowid AS rid FROM chunks c JOIN sources s ON s.id = c.source_id
                   WHERE c.notebook_id = ? AND s.notebook_id = c.notebook_id
                   ORDER BY s.created_at, c.idx, c.rowid`;
const ROWS_SQL = `SELECT c.rowid AS rid, c.id, c.source_id, c.idx, c.text, c.embedding, c.embed_model
                  FROM chunks c WHERE c.notebook_id = ?`;
const SIZE_SQL = `SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(c.embedding)), 0) AS vbytes, COALESCE(SUM(LENGTH(c.text)), 0) AS tchars
                  FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.notebook_id = ? AND s.notebook_id = c.notebook_id`;

/** What an entry for these passages will occupy, close enough to decide whether it fits. */
const estimate = (n: number, vbytes: number, tchars: number) => vbytes + tchars * 2 + n * 200;

/**
 * Read a notebook's passages into typed arrays, or null when they could not fit in `limit` bytes.
 * The vectors are copied in the same bytes SQLite holds them in, so the floats are identical.
 */
function build(notebookId: string, limit: number): NotebookVectors | null {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = currentVersion(notebookId);
    const epoch = dbEpoch();
    const size = db.prepare(SIZE_SQL).get(notebookId) as unknown as { n: number; vbytes: number; tchars: number };
    if (estimate(size.n, size.vbytes, size.tchars) > limit) return null;

    // The order first, from light columns only (sorting rows that carry 6 KB vectors is what made the old query slow).
    const position = new Map<number, number>();
    for (const r of db.prepare(ORDER_SQL).all(notebookId) as unknown as { rid: number }[]) position.set(Number(r.rid), position.size);
    const n = position.size;

    const rowids = new Float64Array(n);
    const ids = new Array<string>(n);
    const sourceIds = new Array<string>(n);
    const idx = new Int32Array(n);
    const texts = new Array<string>(n);
    const models = new Array<string | null>(n).fill(null);
    const lengths = new Int32Array(n);
    const offsets = new Float64Array(n);
    const norms = new Float64Array(n);
    const pool = new Float32Array(Math.floor(size.vbytes / 4));
    let used = 0;
    let textChars = 0;

    for (const r of db.prepare(ROWS_SQL).all(notebookId) as unknown as {
      rid: number;
      id: string;
      source_id: string;
      idx: number;
      text: string;
      embedding: Uint8Array | null;
      embed_model: string | null;
    }[]) {
      const at = position.get(Number(r.rid));
      if (at === undefined) continue; // not selected by the join (its source belongs to another notebook)
      rowids[at] = Number(r.rid);
      ids[at] = r.id;
      sourceIds[at] = r.source_id;
      idx[at] = r.idx;
      texts[at] = r.text;
      textChars += r.text.length;
      models[at] = r.embed_model;
      const ev = blobToFloats(r.embedding);
      lengths[at] = ev.length;
      offsets[at] = used;
      if (ev.length) {
        pool.set(ev, used);
        // The same loop the old cosine ran per row: a sum of squares in order, in doubles.
        let nb = 0;
        for (let i = 0; i < ev.length; i++) nb += ev[i] * ev[i];
        norms[at] = Math.sqrt(nb);
        used += ev.length;
      }
    }

    const after = currentVersion(notebookId);
    if (after.version !== before.version || after.count !== before.count || dbEpoch() !== epoch) continue; // changed while reading
    return {
      notebookId,
      n,
      rowids,
      ids,
      sourceIds,
      idx,
      texts,
      models,
      lengths,
      offsets,
      norms,
      pool: used === pool.length ? pool : pool.subarray(0, used),
      bytes: pool.byteLength + textChars * 2 + n * 200,
      version: after.version,
      count: after.count,
      epoch,
    };
  }
  return null;
}

export type Admit = "evict" | "free-only";

/**
 * A notebook's vectors, from memory when they are current, otherwise read now.
 * `evict` makes room by dropping the least recently used notebooks (chat, one
 * notebook at a time); `free-only` caches the notebook only if there is room
 * already (a search across every notebook, which would otherwise push out what
 * it is about to need again). Null means the notebook cannot be held in the
 * budget: the caller searches it the old way.
 */
export function notebookVectors(notebookId: string, admit: Admit): { entry: NotebookVectors; cached: boolean } | null {
  const budget = vectorCacheBudgetBytes();
  if (budget <= 0) return null;
  const c = cache();
  if (dbEpoch() !== (c.entries.values().next().value?.epoch ?? dbEpoch())) clearVectorCache();

  const held = c.entries.get(notebookId);
  if (held) {
    const now = currentVersion(notebookId);
    if (held.version === now.version && held.count === now.count && held.epoch === dbEpoch()) {
      c.entries.delete(notebookId);
      c.entries.set(notebookId, held); // most recently used
      c.stats.hits++;
      return { entry: held, cached: true };
    }
    c.entries.delete(notebookId);
    c.bytes -= held.bytes;
    c.stats.rebuilds++;
  }

  const built = build(notebookId, budget);
  if (!built) return null;
  c.stats.builds++;
  if (admit === "free-only" && c.bytes + built.bytes > budget) return { entry: built, cached: false };
  while (c.bytes + built.bytes > budget && c.entries.size) {
    const [oldest, entry] = c.entries.entries().next().value!;
    c.entries.delete(oldest);
    c.bytes -= entry.bytes;
    c.stats.evictions++;
  }
  if (c.bytes + built.bytes > budget) return { entry: built, cached: false };
  c.entries.set(notebookId, built);
  c.bytes += built.bytes;
  return { entry: built, cached: true };
}

/**
 * Cosine similarity of the query with stored vector `i`: the same operations as
 * the old cosine(), with the stored vector's norm taken from the cache.
 * `qSqrt` is the square root of the query's sum of squares, computed once.
 */
export function cosineAt(entry: NotebookVectors, i: number, q: Float32Array, qSqrt: number): number {
  const len = entry.lengths[i];
  if (len !== q.length || len === 0) return 0;
  const base = entry.offsets[i];
  const pool = entry.pool;
  let dot = 0;
  for (let j = 0; j < len; j++) dot += q[j] * pool[base + j];
  const norm = entry.norms[i];
  return qSqrt && norm ? dot / (qSqrt * norm) : 0;
}

export function sumSquaresSqrt(q: Float32Array): number {
  let na = 0;
  for (let i = 0; i < q.length; i++) na += q[i] * q[i];
  return Math.sqrt(na);
}

/**
 * The best `k` of a stream of scored items, highest score first, and among equal
 * scores the smallest `order` first: what sorting everything with a stable sort
 * and taking the first k gives, without sorting everything.
 */
export class TopK<T> {
  private readonly scores: number[] = [];
  private readonly orders: number[] = [];
  private readonly items: T[] = [];
  readonly k: number;
  constructor(k: number) {
    this.k = Number.isFinite(k) ? Math.max(0, Math.trunc(k)) : k > 0 ? Infinity : 0;
  }
  offer(score: number, order: number, item: T) {
    const n = this.scores.length;
    if (this.k === 0) return;
    if (n === this.k) {
      const w = n - 1;
      if (!(score > this.scores[w] || (score === this.scores[w] && order < this.orders[w]))) return;
      this.scores.pop();
      this.orders.pop();
      this.items.pop();
    }
    let p = this.scores.length;
    while (p > 0 && (score > this.scores[p - 1] || (score === this.scores[p - 1] && order < this.orders[p - 1]))) p--;
    this.scores.splice(p, 0, score);
    this.orders.splice(p, 0, order);
    this.items.splice(p, 0, item);
  }
  result(): { score: number; item: T }[] {
    return this.items.map((item, i) => ({ score: this.scores[i], item }));
  }
}
