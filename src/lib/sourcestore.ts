import { nanoid } from "nanoid";
import { db, floatsToBlob } from "./db";

/**
 * Writes one source and its passages. The caller wraps it in `transaction`, so
 * a source never exists without its chunks, and has already done the slow
 * work (extracting text, embedding), so nothing half-finished is left behind
 * if that fails.
 *
 * Each stored vector is stamped with the model that made it, so retrieval can
 * tell whether it is comparable with the current model's output.
 */
export function insertSourceWithChunks(input: {
  notebookId: string;
  title: string;
  kind: string;
  url: string | null;
  text: string;
  chunks: string[];
  /** One vector per chunk, or null when embeddings were unavailable (keyword search only). */
  vectors: number[][] | null;
  model: string;
  summary?: string | null;
  createdAt?: number;
}): string {
  const sourceId = nanoid(12);
  db.prepare(
    `INSERT INTO sources (id, notebook_id, title, kind, url, text, chars, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sourceId,
    input.notebookId,
    input.title,
    input.kind,
    input.url,
    input.text,
    input.text.length,
    input.summary ?? null,
    input.createdAt ?? Date.now()
  );
  const insert = db.prepare(
    `INSERT INTO chunks (id, source_id, notebook_id, idx, text, embedding, embed_model, embed_dims)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  input.chunks.forEach((chunk, i) => {
    const vec = input.vectors?.[i];
    insert.run(
      nanoid(12),
      sourceId,
      input.notebookId,
      i,
      chunk,
      vec ? floatsToBlob(vec) : null,
      vec ? input.model : null,
      vec ? vec.length : null
    );
  });
  return sourceId;
}
