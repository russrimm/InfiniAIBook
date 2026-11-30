import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/notebooks/sample/route";
import { db } from "@/lib/db";
import { retrieve } from "@/lib/retrieve";
import { SAMPLE_EMOJI, SAMPLE_NOTE, SAMPLE_SOURCES, SAMPLE_TITLE, createSampleNotebook, findSampleNotebook } from "@/lib/sample";
import { resetNotebooks } from "./routehelpers";

const state = vi.hoisted(() => ({ embed: vi.fn() }));

vi.mock("@/lib/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai")>();
  return new Proxy(actual, {
    get(target, prop, receiver) {
      if (prop === "embed") return state.embed;
      if (prop === "embedModel") return () => "test-embed";
      return Reflect.get(target, prop, receiver);
    },
  });
});

const unavailable = () => state.embed.mockRejectedValue(Object.assign(new Error("401 Incorrect API key"), { status: 401 }));
const available = () =>
  state.embed.mockImplementation(async (texts: string[]) => texts.map((_t, i) => [1, i % 7, 0.5]));

beforeEach(() => {
  resetNotebooks();
  state.embed.mockReset();
  available();
});

describe("createSampleNotebook", () => {
  it("makes a notebook with three sources, their summaries, embedded passages and a note of questions", async () => {
    const { id, created, warnings } = await createSampleNotebook();
    expect(created).toBe(true);
    expect(warnings).toEqual([]);
    expect(db.prepare("SELECT title, emoji FROM notebooks WHERE id = ?").get(id)).toEqual({ title: SAMPLE_TITLE, emoji: SAMPLE_EMOJI });

    const sources = db.prepare("SELECT title, kind, summary, chars FROM sources WHERE notebook_id = ? ORDER BY created_at").all(id) as unknown as {
      title: string;
      kind: string;
      summary: string;
      chars: number;
    }[];
    expect(sources.map((s) => s.title)).toEqual(SAMPLE_SOURCES.map((s) => s.title));
    expect(sources.every((s) => s.kind === "text" && s.summary.length > 30)).toBe(true);
    expect(sources.map((s) => s.chars)).toEqual(SAMPLE_SOURCES.map((s) => s.text.length));

    // One embedding call for every passage, each stored with the model that made it.
    expect(state.embed).toHaveBeenCalledTimes(1);
    const chunks = db.prepare("SELECT embed_model, embed_dims FROM chunks WHERE notebook_id = ?").all(id) as unknown as {
      embed_model: string | null;
      embed_dims: number | null;
    }[];
    expect(chunks.length).toBe(state.embed.mock.calls[0][0].length);
    expect(chunks.every((c) => c.embed_model === "test-embed" && c.embed_dims === 3)).toBe(true);

    const notes = db.prepare("SELECT title, content FROM notes WHERE notebook_id = ?").all(id) as unknown as { title: string; content: string }[];
    expect(notes).toEqual([{ title: SAMPLE_NOTE.title, content: SAMPLE_NOTE.content }]);
  });

  it("returns the existing notebook instead of piling up copies", async () => {
    const first = await createSampleNotebook();
    state.embed.mockClear();
    const second = await createSampleNotebook();
    expect(second).toEqual({ id: first.id, created: false, warnings: [] });
    expect(state.embed).not.toHaveBeenCalled();
    expect((db.prepare("SELECT COUNT(*) AS n FROM notebooks").get() as unknown as { n: number }).n).toBe(1);
    expect(findSampleNotebook()).toBe(first.id);
  });

  it("still makes the notebook when no embedding model works, and says why", async () => {
    unavailable();
    const { id, warnings } = await createSampleNotebook();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Search by meaning is off: /);
    const row = db.prepare("SELECT COUNT(*) AS total, SUM(embedding IS NOT NULL) AS embedded FROM chunks WHERE notebook_id = ?").get(id) as unknown as {
      total: number;
      embedded: number;
    };
    expect(row.total).toBeGreaterThan(2);
    expect(row.embedded).toBe(0);
  });
});

describe("what the sample can answer, by keyword alone", () => {
  it("ranks the source that holds the answer first", async () => {
    unavailable();
    const { id } = await createSampleNotebook();
    const asks: [string, string][] = [
      ["Where is my data stored and what is the data folder?", "Your data, costs and safety"],
      ["How are passages ranked and what do the citation numbers mean?", "How cited answers work"],
      ["Which formats can Studio make, such as quizzes and infographics?", "What InfiniAIBook does"],
      ["How does the daily budget work?", "Your data, costs and safety"],
    ];
    for (const [question, title] of asks) {
      const top = (await retrieve(id, question, undefined, 3))[0];
      expect(top.sourceTitle, question).toBe(title);
    }
  });
});

describe("the sample text", () => {
  it("uses US spelling", () => {
    const all = [...SAMPLE_SOURCES.map((s) => `${s.title} ${s.summary} ${s.text}`), SAMPLE_NOTE.content].join("\n");
    expect(all).not.toMatch(/\b(colour|organis|behaviour|centre|licence|analyse|favourite|catalogue|summaris|recognis|customis|grey|cancelled)\w*/i);
  });

  it("gives every source a summary short enough to read at a glance", () => {
    for (const s of SAMPLE_SOURCES) expect(s.summary.split(/\s+/).length).toBeLessThanOrEqual(45);
  });
});

describe("POST /api/notebooks/sample", () => {
  it("answers 201 for a new sample and 200 with the same id for the next click", async () => {
    const first = await POST();
    expect(first.status).toBe(201);
    const a = (await first.json()) as { id: string; created: boolean };
    expect(a.created).toBe(true);

    const second = await POST();
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ id: a.id, created: false });
  });
});
