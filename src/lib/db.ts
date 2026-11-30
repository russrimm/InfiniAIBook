import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");
if (!fs.existsSync(/*turbopackIgnore: true*/ DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const globalForDb = globalThis as unknown as { __db?: DatabaseSync };

export const DB_FILE = "infiniaibook.db";
/** Name used before the project was renamed to InfiniAIBook. */
const LEGACY_DB_FILE = "opennotebook.db";

/**
 * Carry an existing database across the rename rather than silently starting
 * empty. The WAL and shared-memory sidecars move with it, or committed writes
 * still sitting in the WAL would be lost.
 */
function adoptLegacyDatabase() {
  const next = path.join(DATA_DIR, DB_FILE);
  const old = path.join(DATA_DIR, LEGACY_DB_FILE);
  if (fs.existsSync(next) || !fs.existsSync(old)) return;
  for (const suffix of ["", "-wal", "-shm"]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ old + suffix)) fs.renameSync(old + suffix, next + suffix);
  }
  console.log(`[db] moved ${LEGACY_DB_FILE} to ${DB_FILE}`);
}

function init(): DatabaseSync {
  adoptLegacyDatabase();
  const db = new DatabaseSync(path.join(DATA_DIR, DB_FILE));
  // WAL needs shared memory that network file shares (such as the Azure Files
  // volume a cloud container mounts) do not provide reliably; DELETE works there.
  const journal = (process.env.SQLITE_JOURNAL_MODE || "WAL").trim().toUpperCase();
  const mode = ["WAL", "DELETE", "TRUNCATE", "PERSIST"].includes(journal) ? journal : "WAL";
  db.exec(`PRAGMA journal_mode = ${mode}`);
  // Safe under WAL: a power cut can lose the last commits but never corrupts
  // the file, and it skips an fsync per commit. Other modes keep the default.
  if (mode === "WAL") db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA busy_timeout = 8000");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS notebooks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      emoji TEXT NOT NULL DEFAULT '📓',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      url TEXT,
      text TEXT NOT NULL,
      chars INTEGER NOT NULL,
      summary TEXT,
      created_at INTEGER NOT NULL,
      content_hash TEXT,
      checked_at INTEGER,
      check_error TEXT,
      pending_text TEXT,
      pending_hash TEXT,
      pending_title TEXT,
      pending_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sources_nb ON sources(notebook_id);

    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      notebook_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      text TEXT NOT NULL,
      embedding BLOB,
      embed_model TEXT,
      embed_dims INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_chunks_nb ON chunks(notebook_id);
    CREATE INDEX IF NOT EXISTS idx_chunks_src ON chunks(source_id);

    CREATE TABLE IF NOT EXISTS artifacts (
      id TEXT PRIMARY KEY,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_artifacts_nb ON artifacts(notebook_id);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_nb ON messages(notebook_id);

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_nb ON chat_sessions(notebook_id);

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'human',
      source_id TEXT,
      citations TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notes_nb ON notes(notebook_id);

    CREATE TABLE IF NOT EXISTS transformations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      prompt TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  migrate(db);
  trackChunkChanges(db);
  epoch++;
  return db;
}

/** Counts the connections opened in this process, so a cache can tell the database it was built from was swapped out (a restore). */
let epoch = 0;
export function dbEpoch(): number {
  getDb();
  return epoch;
}

/**
 * A change counter per notebook, bumped by triggers on every insert, update and
 * delete of a passage (and when a source's creation time or notebook changes,
 * which decides the order passages are read in). Anything cached from the
 * passages, such as the decoded vectors in vectorcache.ts, compares the counter
 * to know whether it is still current, whichever code, request or process wrote
 * the change, and a rolled-back change rolls its bump back with it.
 * Additive and guarded: older databases gain the table and triggers on open.
 */
function trackChunkChanges(db: DatabaseSync) {
  const bump = (notebook: string, when = "") =>
    `INSERT INTO chunk_versions (notebook_id, v) SELECT ${notebook}, 1 WHERE ${when || "1"}
       ON CONFLICT(notebook_id) DO UPDATE SET v = v + 1;`;
  db.exec(`
    CREATE TABLE IF NOT EXISTS chunk_versions (
      notebook_id TEXT PRIMARY KEY,
      v INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS chunks_version_insert AFTER INSERT ON chunks BEGIN
      ${bump("NEW.notebook_id")}
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_version_update AFTER UPDATE ON chunks BEGIN
      ${bump("NEW.notebook_id")}
      ${bump("OLD.notebook_id", "OLD.notebook_id IS NOT NEW.notebook_id")}
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_version_delete AFTER DELETE ON chunks BEGIN
      ${bump("OLD.notebook_id")}
    END;
    CREATE TRIGGER IF NOT EXISTS sources_version_update AFTER UPDATE OF created_at, notebook_id ON sources BEGIN
      ${bump("NEW.notebook_id")}
      ${bump("OLD.notebook_id", "OLD.notebook_id IS NOT NEW.notebook_id")}
    END;
  `);
}

/**
 * Additive migrations for databases created before a column existed.
 * `CREATE TABLE IF NOT EXISTS` leaves older tables untouched, so new columns
 * have to be added explicitly.
 */
function migrate(db: DatabaseSync) {
  const cols = (db.prepare("PRAGMA table_info(chunks)").all() as unknown as {
    name: string;
  }[]).map((c) => c.name);

  if (!cols.includes("embed_model")) {
    db.exec("ALTER TABLE chunks ADD COLUMN embed_model TEXT");
  }
  if (!cols.includes("embed_dims")) {
    db.exec("ALTER TABLE chunks ADD COLUMN embed_dims INTEGER");
  }

  // Change tracking for sources that came from a URL.
  const srcCols = (db.prepare("PRAGMA table_info(sources)").all() as unknown as {
    name: string;
  }[]).map((c) => c.name);

  for (const [name, type] of [
    ["content_hash", "TEXT"],
    ["checked_at", "INTEGER"],
    ["check_error", "TEXT"],
    ["pending_text", "TEXT"],
    ["pending_hash", "TEXT"],
    ["pending_title", "TEXT"],
    ["pending_at", "INTEGER"],
    // JSON array of tags; NULL when there are none (see tags.ts).
    ["tags", "TEXT"],
  ] as const) {
    if (!srcCols.includes(name)) {
      db.exec(`ALTER TABLE sources ADD COLUMN ${name} ${type}`);
    }
  }

  // Per-notebook narration defaults for the spoken Studio formats.
  const nbCols = (db.prepare("PRAGMA table_info(notebooks)").all() as unknown as {
    name: string;
  }[]).map((c) => c.name);
  if (!nbCols.includes("live_learn")) {
    db.exec("ALTER TABLE notebooks ADD COLUMN live_learn INTEGER NOT NULL DEFAULT 0");
  }
  for (const name of ["narration_instructions", "narration_replacements"]) {
    if (!nbCols.includes(name)) {
      db.exec(`ALTER TABLE notebooks ADD COLUMN ${name} TEXT`);
    }
  }

  // Chat sessions. Messages written before sessions existed belong to one
  // implicit conversation per notebook, so each such notebook gets a session
  // that adopts them — nothing already said disappears from view.
  const msgCols = (db.prepare("PRAGMA table_info(messages)").all() as unknown as {
    name: string;
  }[]).map((c) => c.name);
  if (!msgCols.includes("session_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN session_id TEXT");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id)");

  const orphaned = db
    .prepare(
      `SELECT notebook_id, MIN(created_at) AS first, MAX(created_at) AS last
         FROM messages WHERE session_id IS NULL GROUP BY notebook_id`
    )
    .all() as unknown as { notebook_id: string; first: number; last: number }[];
  for (const o of orphaned) {
    const sid = `s_${o.notebook_id}_${o.first}`;
    db.prepare(
      `INSERT OR IGNORE INTO chat_sessions (id, notebook_id, title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sid, o.notebook_id, "Earlier conversation", o.first, o.last);
    db.prepare(
      "UPDATE messages SET session_id = ? WHERE notebook_id = ? AND session_id IS NULL"
    ).run(sid, o.notebook_id);
  }

  // Backfill rows embedded before the columns existed. Their dimension is
  // recoverable from the blob (4 bytes per float32); the model is not, so it is
  // inferred from the deployment configured at the time, which is the only
  // model that could have produced them.
  const legacy = db
    .prepare(
      "SELECT COUNT(*) AS c FROM chunks WHERE embedding IS NOT NULL AND embed_dims IS NULL"
    )
    .get() as unknown as { c: number };

  if (legacy.c > 0) {
    const assumed =
      process.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT || "text-embedding-3-small";
    db.prepare(
      `UPDATE chunks
         SET embed_dims = LENGTH(embedding) / 4,
             embed_model = COALESCE(embed_model, ?)
       WHERE embedding IS NOT NULL AND embed_dims IS NULL`
    ).run(assumed);
    console.log(
      `[db] tagged ${legacy.c} existing chunk(s) as "${assumed}" from blob size`
    );
  }
}

function getDb(): DatabaseSync {
  if (!globalForDb.__db) globalForDb.__db = init();
  return globalForDb.__db;
}

/**
 * Close the shared connection. The next query reopens it, which is how a
 * restore swaps the database file underneath a running server.
 */
export function closeDb() {
  const open = globalForDb.__db;
  globalForDb.__db = undefined;
  open?.close();
}

/**
 * Lazily-opened handle. Opening on first *use* (rather than at import time)
 * keeps `next build` page-data collection from racing several workers onto the
 * same SQLite file.
 */
export const db: DatabaseSync = new Proxy({} as DatabaseSync, {
  get(_t, prop: string | symbol) {
    const target = getDb() as unknown as Record<string | symbol, unknown>;
    const value = target[prop];
    return typeof value === "function" ? value.bind(target) : value;
  },
});

export function floatsToBlob(v: number[]): Uint8Array {
  return new Uint8Array(new Float32Array(v).buffer);
}

/**
 * Run `fn` in one transaction: all of its writes land together or none do.
 *
 * `fn` must be synchronous. Every request shares this one connection, so an
 * `await` inside would let another request's writes join the transaction.
 */
export function transaction<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function blobToFloats(b: Uint8Array | null): Float32Array {
  if (!b) return new Float32Array(0);
  // A row's blob owns its bytes, so when they are aligned they can be read in place instead of copied.
  if (b.byteOffset % 4 === 0 && b.byteLength % 4 === 0) {
    return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  }
  const copy = new Uint8Array(b.byteLength);
  copy.set(b);
  return new Float32Array(copy.buffer);
}
