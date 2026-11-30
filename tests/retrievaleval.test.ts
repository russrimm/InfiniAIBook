import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai", async () => {
  const fake = await import("../evals/retrieval/fakeembed");
  return { embed: fake.fakeEmbed, embedModel: () => fake.FAKE_EMBED_MODEL };
});

import thresholds from "../evals/retrieval/thresholds.json";
import { FIXTURES } from "../evals/retrieval/fixtures";
import { QUESTIONS } from "../evals/retrieval/questions";
import { FAKE_EMBED_MODEL, fakeEmbed, fakeEmbedOne } from "../evals/retrieval/fakeembed";
import { runAll, seedFixtures, type RetrieveFn, type Seeded } from "../evals/retrieval/harness";
import {
  checkThresholds,
  formatReport,
  mean,
  recallAtK,
  reciprocalRank,
  scoreCitations,
  summarize,
  supportRank,
  type Thresholds,
} from "../evals/retrieval/metrics";
import { retrieveWithDiagnostics } from "../src/lib/retrieve";

const limits = thresholds as unknown as Thresholds;
let seeded: Seeded;

beforeAll(async () => {
  seeded = await seedFixtures(fakeEmbed, FAKE_EMBED_MODEL);
});

describe("retrieval eval: fixtures", () => {
  it("quotes every fact word for word from a chunk of its source", () => {
    for (const q of QUESTIONS) {
      for (const s of q.supports) {
        const chunks = seeded.chunksBySource.get(`${q.notebook}/${s.source}`);
        expect(chunks, `${q.id}: source ${s.source} exists`).toBeDefined();
        expect(
          chunks!.some((c) => c.replace(/\s+/g, " ").includes(s.quote)),
          `${q.id}: "${s.quote}" is in a chunk of ${s.source}`,
        ).toBe(true);
      }
    }
  });

  it("has unique question ids, and covers every kind of passage it is meant to", () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    const kinds = new Set(QUESTIONS.map((q) => q.kind));
    for (const kind of ["table", "list", "long", "near-duplicate", "short", "paraphrase", "multi", "scoped"]) {
      expect(kinds.has(kind as never), kind).toBe(true);
    }
    const garden = FIXTURES.find((f) => f.key === "garden")!;
    expect(garden.sources.length).toBeGreaterThanOrEqual(8);
    expect([...seeded.chunksBySource].some(([k, c]) => k.startsWith("garden/irrigation") && c.length >= 3)).toBe(true);
  });
});

describe("retrieval eval: the real ranking and citation code", () => {
  let results: Awaited<ReturnType<typeof runAll>>;
  beforeAll(async () => {
    results = await runAll(seeded);
  });

  it("meets the checked-in thresholds", () => {
    const summary = summarize(results);
    console.log(`\n${formatReport(summary, limits)}\n`);
    expect(checkThresholds(summary, limits)).toEqual([]);
  });

  it("never returns a passage from another notebook or an unselected source", () => {
    expect(results.reduce((n, r) => n + r.leaks, 0)).toBe(0);
  });

  it("maps every marker to the passage it stands for", () => {
    for (const r of results) {
      expect(r.citation.integrityFailures, r.id).toBe(0);
      expect(r.citation.dangling, r.id).toBe(0);
      expect(r.citation.usedExact, r.id).toBe(true);
    }
  });

  it("ranks the same way on every run", async () => {
    const again = await runAll(seeded);
    expect(again.map((r) => r.ranks)).toEqual(results.map((r) => r.ranks));
  });

  it("ranks the same with the vector cache off as with it on", async () => {
    // The cache is a speed-up only: switching it off (VECTOR_CACHE_MB=0) must not move a single rank.
    process.env.VECTOR_CACHE_MB = "0";
    try {
      const off = await runAll(seeded);
      expect(off.map((r) => r.ranks)).toEqual(results.map((r) => r.ranks));
    } finally {
      delete process.env.VECTOR_CACHE_MB;
    }
  });

  it("fails a ranker that is no good, so the thresholds mean something", async () => {
    // The real ranking, with its answer order reversed: the evidence is still retrieved, but last.
    const reversed: RetrieveFn = async (nb, q, ids, k) => ({
      passages: (await retrieveWithDiagnostics(nb, q, ids, k)).passages.reverse(),
    });
    const summary = summarize(await runAll(seeded, QUESTIONS, reversed));
    expect(checkThresholds(summary, limits).length).toBeGreaterThan(0);
    // A ranker that returns nothing relevant at all scores zero, not a pass.
    const empty = summarize(await runAll(seeded, QUESTIONS, async () => ({ passages: [] })));
    expect(empty.recallAt5).toBe(0);
    expect(empty.mrr).toBe(0);
    expect(checkThresholds(empty, limits).length).toBeGreaterThan(0);
  });
});

describe("retrieval eval: the maths", () => {
  const p = (id: string, sourceId: string, text: string, idx = 0) => ({ id, sourceId, idx, text });

  it("finds the rank of a quoted fact in the right source, ignoring spacing", () => {
    const passages = [p("a", "s1", "No fact here."), p("b", "s2", "The fee   is\n$30."), p("c", "s1", "The fee is $30.")];
    expect(supportRank(passages, "s1", "fee is $30")).toBe(3);
    expect(supportRank(passages, "s2", "fee is $30")).toBe(2);
    expect(supportRank(passages, "s3", "fee is $30")).toBeNull();
  });

  it("computes recall@k and reciprocal rank", () => {
    expect(recallAtK([1, 4, null], 3)).toBeCloseTo(1 / 3);
    expect(recallAtK([1, 4, null], 5)).toBeCloseTo(2 / 3);
    expect(recallAtK([], 5)).toBe(0);
    expect(reciprocalRank([null, 4, 2])).toBe(0.5);
    expect(reciprocalRank([null])).toBe(0);
    expect(mean([1, 0])).toBe(0.5);
  });

  it("flags a citation that does not match its passage, a dangling marker, and a claim the passage does not hold", () => {
    const passages = [p("a", "s1", "The fee is $30."), p("b", "s1", "Other text.")];
    const citation = (n: number, i: number, snippet?: string) => ({
      n,
      sourceId: passages[i].sourceId,
      sourceTitle: "S",
      part: passages[i].idx + 1,
      snippet: snippet ?? passages[i].text,
    });
    const good = [citation(1, 0), citation(2, 1)];
    const ok = scoreCitations({
      passages,
      citations: good,
      used: [good[0]],
      answer: '"fee is $30" [1]',
      claims: [{ quote: "fee is $30", sourceId: "s1", n: 1 }],
    });
    expect(ok).toMatchObject({ supported: 1, claims: 1, integrityFailures: 0, dangling: 0, usedExact: true });

    const bad = scoreCitations({
      passages,
      citations: [citation(1, 0, "Something else"), citation(3, 1)],
      used: [],
      answer: '"fee is $30" [2] [9]',
      claims: [{ quote: "fee is $30", sourceId: "s1", n: 2 }],
    });
    expect(bad.integrityFailures).toBe(2);
    expect(bad.dangling).toBe(1);
    expect(bad.supported).toBe(0);
    expect(bad.usedExact).toBe(false);
  });

  it("checks thresholds in both directions", () => {
    const summary = summarize([
      { id: "a", kind: "fact", ranks: [1], leaks: 1, citation: { supported: 1, claims: 1, integrityFailures: 0, citations: 1, dangling: 0, usedExact: true } },
    ]);
    const problems = checkThresholds(summary, { minimum: { recallAt1: 1, mrr: 1.5 }, maximum: { isolationLeaks: 0 } });
    expect(problems).toHaveLength(2);
    expect(problems.join("\n")).toMatch(/mrr is 1.000, below the minimum 1.5/);
    expect(problems.join("\n")).toMatch(/isolationLeaks is 1, above the maximum 0/);
  });
});

describe("the stand-in embedding model", () => {
  it("is deterministic, unit length, and puts shared words close together", () => {
    const a = fakeEmbedOne("The drip irrigation kit costs $640");
    expect(fakeEmbedOne("The drip irrigation kit costs $640")).toEqual(a);
    expect(Math.hypot(...a)).toBeCloseTo(1, 6);
    const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0);
    expect(dot(a, fakeEmbedOne("irrigation kit cost"))).toBeGreaterThan(dot(a, fakeEmbedOne("forklift capacity in pounds")));
  });
});

afterAll(() => {
  seeded = undefined as never;
});
