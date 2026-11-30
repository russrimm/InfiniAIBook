/**
 * Records the model-written parts of the documentation screenshots once, so
 * `npm run screenshots` can replay them with no credentials and no spend.
 *
 *   npm run build
 *   npx tsx scripts/screenshots/record.ts
 *
 * It needs a chat provider in the environment (for example the Azure OpenAI
 * settings you already use). It asks that model, through the app's own routes,
 * for a handful of answers about the fictional community-garden notebook (about
 * ten model calls) and writes them to scripts/screenshots/recorded.json.
 * Everything else a run could spend on (images, video, speech, transcription,
 * realtime) is removed from the environment first, and a low daily budget is set.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ASK_QUESTION,
  BASE_TIME,
  CHAT_QUESTIONS,
  GARDEN_EMOJI,
  GARDEN_NOTES,
  GARDEN_SOURCES,
  GARDEN_TITLE,
  OTHER_NOTEBOOKS,
} from "./seed";
import { api, importPack, newPack, startApp, stopAll, throwawayDataDir, type Pack } from "./stack";

const PORT = Number(process.env.CAPTURE_PORT || 3402);
const OUT = path.join(__dirname, "recorded.json");

const BLOCKED = [
  /^AZURE_SPEECH_/,
  /^AZURE_OPENAI_(IMAGE|REALTIME|TRANSCRIPTION|VIDEO|VISION|EMBEDDING)/,
  /^AI_(IMAGE|VIDEO|REALTIME|TRANSCRIPTION|VISION|EMBEDDING|STUDIO)/,
  /^GEMINI_/,
  /^YOUTUBE_/,
  /^INFINIAIBOOK_/,
  /^DATA_DIR$/,
];

function cleanEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!BLOCKED.some((re) => re.test(k))) env[k] = v;
  env.DATA_DIR = throwawayDataDir("record");
  env.DAILY_BUDGET_USD = "3";
  env.COST_CONFIRM_USD = "0";
  env.NEXT_TELEMETRY_DISABLED = "1";
  return env;
}

let calls = 0;
const counted = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
  calls += 1;
  console.log(`model call ${calls}: ${label}`);
  return run();
};

/** Reads a streamed chat answer to its end; the app saves it to the session itself. */
async function chat(base: string, notebookId: string, sourceIds: string[], message: string): Promise<void> {
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notebookId, sourceIds, message }),
  });
  if (!res.ok) throw new Error(`chat -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  await res.text();
}

async function exportPack(base: string, notebookId: string): Promise<Pack> {
  const res = await fetch(`${base}/api/notebooks/${notebookId}/export`);
  if (!res.ok) throw new Error(`export -> ${res.status}`);
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(Buffer.from(await res.arrayBuffer()));
  return JSON.parse(await zip.file("manifest.json")!.async("string")) as Pack;
}

/** Fixed, evenly spaced times, so a replay never depends on when the recording ran. */
function normalize(pack: Pack): Pack {
  const hour = 3_600_000;
  const t = (n: number) => BASE_TIME + n * hour;
  pack.exportedAt = new Date(BASE_TIME).toISOString();
  pack.sources.forEach((s, i) => (s.createdAt = t(i)));
  pack.notes.forEach((n, i) => {
    n.createdAt = t(30 + i);
    n.updatedAt = t(30 + i);
  });
  pack.artifacts
    .sort((a, b) => a.createdAt - b.createdAt)
    .forEach((a, i) => (a.createdAt = t(10 + i * 4)));
  pack.sessions
    .sort((a, b) => a.createdAt - b.createdAt)
    .forEach((s, i) => {
      s.createdAt = t(20 + i * 6);
      s.updatedAt = t(21 + i * 6);
      s.messages.forEach((m, j) => (m.createdAt = t(20 + i * 6) + j * 90_000));
    });
  return pack;
}

/** The docs use US English, so the few words a model spells the British way are respelled. */
const US_SPELLING: [RegExp, string][] = [
  [/neighbour/g, "neighbor"],
  [/Neighbour/g, "Neighbor"],
  [/colour/g, "color"],
  [/organis(e|ed|ing|ation)/g, "organiz$1"],
  [/prioritis(e|ed|ing)/g, "prioritiz$1"],
  [/\bcentre\b/g, "center"],
];
const usSpelling = (json: string): string => US_SPELLING.reduce((text, [from, to]) => text.replace(from, to), json);

async function main() {
  if (!process.env.AZURE_OPENAI_ENDPOINT && !process.env.AI_BASE_URL && !process.env.AI_PROVIDER) {
    throw new Error("Configure a chat provider in the environment first (see docs/configuration.md).");
  }
  const base = await startApp(PORT, cleanEnv());
  try {
    // The notebooks come in through the notebook-import route, which stores text only, so retrieval is keyword-based.
    const pack = newPack(GARDEN_TITLE, GARDEN_EMOJI);
    GARDEN_SOURCES.forEach((s, i) =>
      pack.sources.push({ id: `src${i}`, title: s.title, kind: "text", url: null, text: s.text, summary: s.summary, createdAt: BASE_TIME + i, tags: s.tags }),
    );
    GARDEN_NOTES.forEach((n, i) =>
      pack.notes.push({ id: `note${i}`, title: n.title, content: n.content, kind: "human", sourceId: null, citations: null, createdAt: BASE_TIME, updatedAt: BASE_TIME }),
    );
    const gardenId = await importPack(base, pack);
    for (const other of OTHER_NOTEBOOKS) {
      const p = newPack(other.title, other.emoji);
      other.sources.forEach((s, i) => p.sources.push({ id: `s${i}`, title: s.title, kind: "text", url: null, text: s.text, summary: null, createdAt: BASE_TIME, tags: [] }));
      await importPack(base, p);
    }
    const nb = await api<{ sources: { id: string; title: string }[] }>(base, "GET", `/api/notebooks/${gardenId}`);
    const sourceIds = nb.sources.map((s) => s.id);

    // The second question is asked first so the first one is the newest chat.
    await counted("chat: " + CHAT_QUESTIONS[1], () => chat(base, gardenId, sourceIds, CHAT_QUESTIONS[1]));
    await counted("chat: " + CHAT_QUESTIONS[0], () => chat(base, gardenId, sourceIds, CHAT_QUESTIONS[0]));

    const sessions = await api<{ sessions: { id: string; title: string }[] }>(base, "GET", `/api/notebooks/${gardenId}/sessions`);
    const newest = sessions.sessions.find((s) => s.title.toLowerCase().includes("prioritize")) ?? sessions.sessions[0];
    const detail = await api<{ messages: { id: string; role: string }[] }>(base, "GET", `/api/sessions/${newest.id}`);
    const lastAnswer = [...detail.messages].reverse().find((m) => m.role === "assistant");
    if (!lastAnswer) throw new Error("No answer was recorded.");
    const suggestions = await counted("chat follow-up suggestions", () =>
      api<{ suggestions: string[] }>(base, "POST", "/api/chat/suggest", { sessionId: newest.id, messageId: lastAnswer.id }),
    );

    for (const [type, extra] of [
      ["report", {}],
      ["mindmap", {}],
      ["quiz", { difficulty: "medium", length: "short" }],
      ["infographic", { style: "illustrated" }],
    ] as const) {
      await counted(`generate: ${type}`, () => api(base, "POST", "/api/generate", { notebookId: gardenId, type, sourceIds, ...extra }));
    }

    const clipPrompts = await counted("video clip prompts", () =>
      api<unknown>(base, "POST", "/api/videoclip/prompts", { notebookId: gardenId, sourceIds, count: 3, duration: 4 }),
    );

    await counted("training script (presenter only)", () =>
      api(base, "POST", "/api/training", {
        notebookId: gardenId,
        sourceIds,
        length: "short",
        composition: { mode: "presenter" },
      }),
    );

    const ask = await counted("search ask: " + ASK_QUESTION, () => api<unknown>(base, "POST", "/api/search/ask", { question: ASK_QUESTION }));

    const exported = normalize(await exportPack(base, gardenId));
    fs.writeFileSync(
      OUT,
      usSpelling(
        JSON.stringify(
          {
            about: "Model-written content for the documentation screenshots, recorded once by scripts/screenshots/record.ts from a real chat model through the app's own routes. The sources and notes are fictional (scripts/screenshots/seed.ts).",
            garden: exported,
            suggestions: suggestions.suggestions,
            clipPrompts,
            ask,
          } satisfies Record<string, unknown>,
          null,
          2,
        ),
      ) + "\n",
    );
    console.log(`Recorded ${OUT} after ${calls} model calls.`);
  } finally {
    stopAll();
  }
}

main().catch((e) => {
  console.error(e);
  stopAll();
  process.exit(1);
});
