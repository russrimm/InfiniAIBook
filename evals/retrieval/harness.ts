/**
 * Runs the question set through the application's own retrieval and citation
 * code: the real chunker, the real database writer, the real keyword scorer and
 * hybrid ranking, and the same context and citation builders the chat route
 * uses. Only the embedding model is swapped (the caller mocks `embed`).
 */
import { nanoid } from "nanoid";
import { db, transaction } from "../../src/lib/db";
import { chunkText } from "../../src/lib/ingest";
import { insertSourceWithChunks } from "../../src/lib/sourcestore";
import { citationList, retrieveWithDiagnostics, type Passage } from "../../src/lib/retrieve";
import { citationsUsed } from "../../src/lib/citations";
import { FIXTURES, type FixtureNotebook } from "./fixtures";
import { QUESTIONS, type EvalQuestion } from "./questions";
import { scoreCitations, supportRank, type Citation, type QuestionResult } from "./metrics";

/** The chat route's default: how many passages go into the prompt. */
export const CHAT_K = 12;

export type Seeded = {
  /** notebook key -> notebook id */
  notebooks: Map<string, string>;
  /** "notebook/source" -> source id */
  sources: Map<string, string>;
  chunksBySource: Map<string, string[]>;
};

export type Embedder = (texts: string[]) => Promise<number[][]>;

export async function seedFixtures(embed: Embedder, model: string, fixtures: FixtureNotebook[] = FIXTURES): Promise<Seeded> {
  const seeded: Seeded = { notebooks: new Map(), sources: new Map(), chunksBySource: new Map() };
  for (const nb of fixtures) {
    const id = nanoid(12);
    db.prepare("INSERT INTO notebooks (id, title, emoji, created_at) VALUES (?,?,?,?)").run(id, nb.title, "📓", 1);
    seeded.notebooks.set(nb.key, id);
    let at = 1_000;
    for (const src of nb.sources) {
      const chunks = chunkText(src.text);
      const vectors = await embed(chunks);
      const sourceId = transaction(() =>
        insertSourceWithChunks({
          notebookId: id,
          title: src.title,
          kind: "text",
          url: null,
          text: src.text,
          chunks,
          vectors,
          model,
          createdAt: at++,
        }),
      );
      seeded.sources.set(`${nb.key}/${src.key}`, sourceId);
      seeded.chunksBySource.set(`${nb.key}/${src.key}`, chunks);
    }
  }
  return seeded;
}

export type RetrieveFn = (notebookId: string, query: string, sourceIds: string[] | undefined, k: number) => Promise<{ passages: Passage[] }>;

const defaultRetrieve: RetrieveFn = (notebookId, query, sourceIds, k) => retrieveWithDiagnostics(notebookId, query, sourceIds, k);

/** What a model that quotes its evidence would write: each fact, in quotes, with the marker of the passage that holds it. */
export function scriptedAnswer(claims: { quote: string; n: number }[]): string {
  return `According to the sources: ${claims.map((c) => `"${c.quote}" [${c.n}]`).join(" ")}`;
}

export async function runQuestion(seeded: Seeded, q: EvalQuestion, retrieve: RetrieveFn = defaultRetrieve): Promise<QuestionResult> {
  const notebookId = seeded.notebooks.get(q.notebook)!;
  const sourceId = (key: string) => seeded.sources.get(`${q.notebook}/${key}`)!;
  const selected = q.onlySources?.map(sourceId);
  const { passages } = await retrieve(notebookId, q.question, selected, CHAT_K);

  const ranks = q.supports.map((s) => supportRank(passages, sourceId(s.source), s.quote));

  // A model that finds nothing to cite still writes a marker; it points at the top passage, which does not hold the fact.
  const claims = q.supports.map((s, i) => ({ quote: s.quote, sourceId: sourceId(s.source), n: ranks[i] ?? 1 }));
  const answer = scriptedAnswer(claims);
  const citations = citationList(passages) as Citation[];
  const used = citationsUsed(answer, citations);

  const allowed = new Set(selected ?? [...seeded.sources].filter(([k]) => k.startsWith(`${q.notebook}/`)).map(([, id]) => id));
  const leaks = passages.filter((p) => !allowed.has(p.sourceId)).length;

  return {
    id: q.id,
    kind: q.kind,
    ranks,
    citation: scoreCitations({ passages, citations, used, answer, claims }),
    leaks,
  };
}

export async function runAll(seeded: Seeded, questions: EvalQuestion[] = QUESTIONS, retrieve: RetrieveFn = defaultRetrieve) {
  const out: QuestionResult[] = [];
  for (const q of questions) out.push(await runQuestion(seeded, q, retrieve));
  return out;
}
