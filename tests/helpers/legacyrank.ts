/**
 * The vector ranking exactly as it was before the vector cache, kept here as the
 * reference the new code must match: same passages, same scores, same order,
 * including the order of ties. Read every row, score it, sort them all.
 * Do not "improve" this file; it is the yardstick.
 */
import { db, blobToFloats } from "../../src/lib/db";
import { keywordScorer, passageSearchSql, type Passage, type SearchHit } from "../../src/lib/retrieve";

type ChunkRow = {
  id: string;
  source_id: string;
  idx: number;
  text: string;
  embedding: Uint8Array | null;
  embed_model: string | null;
  embed_dims: number | null;
  title: string;
};

function legacyRows(notebookId: string, sourceIds?: string[]): ChunkRow[] {
  if (Array.isArray(sourceIds) && sourceIds.length === 0) return [];
  let sql = `SELECT c.id, c.source_id, c.idx, c.text, c.embedding,
                    c.embed_model, c.embed_dims, s.title
             FROM chunks c JOIN sources s ON s.id = c.source_id
             WHERE c.notebook_id = ? AND s.notebook_id = c.notebook_id`;
  const params: string[] = [notebookId];
  if (sourceIds && sourceIds.length) {
    sql += ` AND c.source_id IN (${sourceIds.map(() => "?").join(",")})`;
    params.push(...sourceIds);
  }
  sql += " ORDER BY s.created_at, c.idx";
  return db.prepare(sql).all(...params) as unknown as ChunkRow[];
}

function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  const n = a.length;
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

const sameModel = (stored: string | null, current: string) => stored !== null && stored === current;

export function legacyRankChat(
  notebookId: string,
  query: string,
  qv: Float32Array | null,
  model: string,
  sourceIds: string[] | undefined,
  k = 12,
) {
  const all = legacyRows(notebookId, sourceIds);
  if (!all.length) return { passages: [] as Passage[], mismatch: null };
  const stale = new Set<string>();
  let staleCount = 0;
  const kwScore = keywordScorer(query);
  const scored = all.map((r) => {
    const ev = blobToFloats(r.embedding);
    let sem = 0;
    if (qv && ev.length) {
      if (ev.length === qv.length && sameModel(r.embed_model, model)) {
        sem = cosine(qv, ev);
      } else {
        staleCount++;
        stale.add(r.embed_model ?? `${ev.length}-dim`);
      }
    }
    const kw = kwScore(r.text);
    return {
      id: r.id,
      sourceId: r.source_id,
      sourceTitle: r.title,
      idx: r.idx,
      text: r.text,
      score: sem * 0.85 + kw * 0.15,
    } satisfies Passage;
  });
  const mismatch = staleCount
    ? { staleChunks: staleCount, totalChunks: all.length, models: [...stale], currentModel: model }
    : null;
  scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { passages: scored.slice(0, k), mismatch };
}

export function legacyRankSearch(
  q: string,
  qv: Float32Array | null,
  model: string,
  opts: { mode?: "text" | "vector"; notebookId?: string; k?: number } = {},
) {
  const sql = passageSearchSql(opts.mode === "vector", Boolean(opts.notebookId));
  const params: string[] = opts.notebookId ? [opts.notebookId] : [];
  const all = db.prepare(sql).all(...params) as unknown as (ChunkRow & { notebook_id: string; notebook_title: string })[];
  if (!all.length) return { hits: [] as SearchHit[], semantic: false };
  const phrase = q.toLowerCase();
  const kwScore = keywordScorer(q);
  const scored = all
    .map((r) => {
      let kw = kwScore(r.text);
      if (r.text.toLowerCase().includes(phrase)) kw = Math.max(kw, 1);
      let sem: number | null = null;
      if (qv) {
        const ev = blobToFloats(r.embedding);
        if (ev.length === qv.length && sameModel(r.embed_model, model)) sem = cosine(qv, ev);
      }
      const score = sem !== null ? sem * 0.85 + kw * 0.15 : kw;
      return {
        id: r.id,
        sourceId: r.source_id,
        sourceTitle: r.title,
        notebookId: r.notebook_id,
        notebookTitle: r.notebook_title,
        idx: r.idx,
        text: r.text,
        score,
        semantic: sem !== null,
      };
    })
    .filter((h) => (h.score ?? 0) > (qv && h.semantic ? 0.2 : 0))
    .map(
      (h): SearchHit => ({
        id: h.id,
        sourceId: h.sourceId,
        sourceTitle: h.sourceTitle,
        notebookId: h.notebookId,
        notebookTitle: h.notebookTitle,
        idx: h.idx,
        text: h.text,
        score: h.score,
      }),
    );
  scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { hits: scored.slice(0, opts.k ?? 20), semantic: !!qv };
}
