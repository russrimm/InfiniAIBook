import { nanoid } from "nanoid";
import { db, transaction } from "./db";
import { chunkText } from "./ingest";
import { describeAuthError, embed, embedModel } from "./ai";
import { createNote } from "./notes";
import { insertSourceWithChunks } from "./sourcestore";

/**
 * The sample notebook: a few short sources about InfiniAIBook itself, so a new
 * person can ask a real question and see a cited answer within a minute,
 * before they have collected anything of their own. The text is written for
 * this app and describes what it actually does, so the answers are checkable
 * against the docs.
 */

export const SAMPLE_TITLE = "Sample: how InfiniAIBook works";
export const SAMPLE_EMOJI = "🧭";

export type SampleSource = { title: string; summary: string; text: string };

export const SAMPLE_SOURCES: SampleSource[] = [
  {
    title: "What InfiniAIBook does",
    summary:
      "InfiniAIBook is a self-hosted research notebook: add sources, chat with them for cited answers, and turn them into reports, quizzes, audio and video.",
    text: `InfiniAIBook is a self-hosted research notebook. You collect sources, ask questions about them, and turn them into other formats, and every answer stays tied to the sources you chose.

A notebook holds your sources. You can add PDFs, Word documents, EPUB books, plain text and Markdown, CSV and JSON data files, web pages and feeds, YouTube videos with their transcripts, Google Docs, images, and audio or video recordings. Recordings need a transcription model. You can also paste text, or drop files anywhere on the page.

Chat answers questions using only the sources that are ticked in the Sources panel. Each claim in an answer carries a numbered citation, and clicking one opens the exact passage it came from. An answer that cites nothing is labeled Not cited, so you can tell that it is not grounded in your sources.

Studio turns the ticked sources into other formats: reports, briefing documents, FAQs, study guides, timelines, quizzes, flashcards, mind maps, PowerPoint decks and infographics. With the optional services set up, it can also make audio overviews, whiteboard and motion videos, avatar-presented training videos and short AI video clips. The spoken and video formats stop at an editable script, so you review the words before anything is generated.

Notes keep what you want to remember. Save an answer as a note, or write your own. Search finds passages and notes across every notebook in your library.`,
  },
  {
    title: "How cited answers work",
    summary:
      "Sources are split into passages, ranked against your question by meaning and keywords, numbered for the model, and the numbers in its answer become citations you can open.",
    text: `When you add a source, InfiniAIBook extracts its text and splits it into passages of about 1,400 characters that overlap slightly, breaking on paragraph boundaries. Each passage is stored in the local database. When an embedding model is set up, each passage is stored with an embedding, a list of numbers that captures its meaning.

When you ask a question, the question is embedded too, and the passages are ranked by how close they are in meaning. That score is blended with a keyword match, so rare names and terms are not lost. Without an embedding model, ranking uses keywords only. The best passages are numbered and sent to the chat model along with your question, and the model is told to answer from them and to mark each claim with its number.

In the answer, each number becomes a citation chip. Click it to see the source title, the part number and the excerpt. A number the model never wrote is never attached to an answer, and an answer that cites nothing is labeled Not cited.

Only ticked sources are used. If no source is ticked, chat and Studio refuse instead of falling back to the whole notebook, so the count shown in the Sources panel is always what an answer was drawn from.

Citations cannot guarantee that a model never makes a mistake. For anything important, open the excerpt and check it against what the answer claims.`,
  },
  {
    title: "Your data, costs and safety",
    summary:
      "Everything is stored on your own computer, the server listens only on this machine by default, spending is estimated and capped, and one ZIP backs up the whole library.",
    text: `InfiniAIBook runs on your own computer or server. Sources, passages, chats, notes and generated files are stored in a data folder, which is .data in the project folder unless DATA_DIR names another one. There is one SQLite database plus the media files. Nothing is sent anywhere except to the model services you configure, and only the text a request needs.

By default the server listens on 127.0.0.1, so only this computer can open it. To use it from other devices, set INFINIAIBOOK_PASSWORD first.

Model calls cost money with a cloud provider. Before a costly generation, such as a video, InfiniAIBook shows an estimate and asks you to confirm, and you can cancel a running job. A daily budget, DAILY_BUDGET_USD, refuses new paid work once it is reached. It defaults to 25 dollars for cloud setups, and setting it to 0 turns the ceiling off. A model running on your own computer has no ceiling by default.

Deleting a source, note, chat or notebook can be undone for 8 seconds. To keep a copy of everything, use Backup on the home page to download one ZIP of the whole library, and restore it later with a check and automatic rollback. Export inside a notebook downloads just that notebook. The Status page shows what is set up and how to fix what is not.`,
  },
];

export const SAMPLE_NOTE = {
  title: "Questions to try",
  content: `Ask these in the chat, then click a citation to see the passage it came from:

- What can Studio make from my sources?
- How does InfiniAIBook decide which passages to use for an answer?
- Where is my data stored, and what leaves my computer?
- How do I keep model costs under control?
- What happens when the sources do not contain the answer?

Untick a source in the Sources panel and ask again to see the answer change. Then open Studio and try a Report or a Quiz.

When you are done, delete this notebook from the home page. Nothing else depends on it.`,
};

/** The id of the sample notebook if one already exists, found by its title. */
export function findSampleNotebook(): string | null {
  const row = db.prepare("SELECT id FROM notebooks WHERE title = ? ORDER BY created_at LIMIT 1").get(SAMPLE_TITLE) as
    | { id: string }
    | undefined;
  return row?.id ?? null;
}

/**
 * Creates the sample notebook, or returns the one that is already there so a
 * second click does not pile up copies. Embedding comes first and may fail
 * (no provider yet); the sources are then stored for keyword search and a
 * warning says why, because reading them still shows how a notebook looks.
 */
export async function createSampleNotebook(): Promise<{ id: string; created: boolean; warnings: string[] }> {
  const existing = findSampleNotebook();
  if (existing) return { id: existing, created: false, warnings: [] };

  const warnings: string[] = [];
  const chunked = SAMPLE_SOURCES.map((s) => chunkText(s.text));
  const all = chunked.flat();
  const model = embedModel();
  let vectors: number[][] | null = null;
  try {
    vectors = await embed(all, model);
  } catch (e) {
    console.warn("[sample] embeddings unavailable, keyword search only:", e);
    warnings.push(`Search by meaning is off: ${describeAuthError(e) ?? (e instanceof Error ? e.message : "the embedding call failed")}`);
  }

  const id = nanoid(12);
  const now = Date.now();
  transaction(() => {
    db.prepare("INSERT INTO notebooks (id, title, emoji, created_at) VALUES (?, ?, ?, ?)").run(id, SAMPLE_TITLE, SAMPLE_EMOJI, now);
    let offset = 0;
    SAMPLE_SOURCES.forEach((s, i) => {
      const chunks = chunked[i];
      insertSourceWithChunks({
        notebookId: id,
        title: s.title,
        kind: "text",
        url: null,
        text: s.text,
        chunks,
        vectors: vectors ? vectors.slice(offset, offset + chunks.length) : null,
        model,
        summary: s.summary,
        // Kept in order in the source list.
        createdAt: now + i,
      });
      offset += chunks.length;
    });
    createNote({ notebookId: id, title: SAMPLE_NOTE.title, content: SAMPLE_NOTE.content });
  });
  return { id, created: true, warnings };
}
