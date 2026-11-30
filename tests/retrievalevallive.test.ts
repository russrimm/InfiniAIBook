import { describe, expect, it } from "vitest";
import { QUESTIONS } from "../evals/retrieval/questions";
import { formatLiveReport, markersIn, parseJudgement, runLive, type LiveDeps } from "../evals/retrieval/livecore";

const live = QUESTIONS.filter((q) => q.live);

/** Passages with the facts the live questions expect, so a faithful fake answer can cite them. */
const passageFor = (q: (typeof QUESTIONS)[number]) => [
  { id: "x", sourceId: "other", sourceTitle: "Other", idx: 0, text: "Unrelated text." },
  ...q.supports.map((s, i) => ({ id: `p${i}`, sourceId: `id:${s.source}`, sourceTitle: s.source, idx: 0, text: `${s.quote} ${(q.facts ?? []).join(" ")}` })),
];

function deps(overrides: Partial<LiveDeps> = {}): LiveDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    maxCalls: 100,
    sourceId: (_q, key) => `id:${key}`,
    retrieve: async (q) => passageFor(q),
    answer: async (q) => {
      calls.push(`answer:${q.id}`);
      return `${(q.facts ?? []).join(" and ")} [2]`;
    },
    judge: async (q) => {
      calls.push(`judge:${q.id}`);
      return { claims: 2, supported: 2 };
    },
    ...overrides,
  };
}

describe("live eval logic (with fake model calls)", () => {
  it("asks only the live questions it is given, within the call ceiling, and says what it skipped", async () => {
    const d = deps({ maxCalls: 4 });
    const report = await runLive(live.slice(0, 3), d);
    expect(d.calls).toHaveLength(4);
    expect(report.calls).toBe(4);
    expect(report.results.map((r) => r.skipped)).toEqual([undefined, undefined, "call limit reached"]);
    expect(formatLiveReport(report)).toMatch(/skipped \(call limit reached\)/);
  });

  it("scores retrieval, citations, facts and the judge", async () => {
    const report = await runLive(live.slice(0, 2), deps());
    expect(report.recallAt3).toBe(1);
    expect(report.citedRate).toBe(1);
    expect(report.factRate).toBe(1);
    expect(report.judgeRate).toBe(1);
    expect(report.danglingMarkers).toBe(0);
  });

  it("flags an uncited answer, a marker that points nowhere, and a fact the cited passage does not hold", async () => {
    const q = live[0];
    const uncited = await runLive([q], deps({ answer: async () => (q.facts ?? []).join(" ") }));
    expect(uncited.results[0].cited).toBe(false);
    expect(uncited.citedRate).toBe(0);

    const dangling = await runLive([q], deps({ answer: async () => `${(q.facts ?? []).join(" ")} [9]` }));
    expect(dangling.danglingMarkers).toBe(1);
    expect(dangling.results[0].cited).toBe(false);

    // Cites passage 1, which is unrelated: the fact is stated but not backed by what was cited.
    const wrongPassage = await runLive([q], deps({ answer: async () => `${(q.facts ?? []).join(" ")} [1]` }));
    expect(wrongPassage.results[0].cited).toBe(true);
    expect(wrongPassage.factRate).toBe(0);
  });

  it("stops at the money ceiling and still reports what it has", async () => {
    let asked = 0;
    const stop = new Error("Daily model budget reached");
    const d = deps({
      isStop: (e) => e === stop,
      answer: async () => {
        if (++asked === 2) throw stop;
        return "$640 [2]";
      },
    });
    const report = await runLive(live.slice(0, 3), d);
    expect(report.results.map((r) => r.skipped)).toEqual([undefined, "cost ceiling reached", "cost ceiling reached"]);
    // Any other failure is not swallowed.
    await expect(runLive([live[0]], deps({ answer: async () => Promise.reject(new Error("boom")) }))).rejects.toThrow("boom");
  });

  it("reads the judge's reply leniently, and refuses nonsense", () => {
    expect(parseJudgement('Here you go: {"claims": 3, "supported": 2}.')).toEqual({ claims: 3, supported: 2 });
    expect(parseJudgement('{"claims": 1, "supported": 2}')).toBeNull();
    expect(parseJudgement("no json")).toBeNull();
    expect(parseJudgement('{"claims": "x"}')).toBeNull();
    expect(markersIn("a [1] b [2] c [1]")).toEqual([1, 2]);
  });

  it("keeps the live set small, so a run stays cheap", () => {
    expect(live.length).toBeLessThanOrEqual(8);
    expect(live.every((q) => (q.facts ?? []).length > 0)).toBe(true);
  });
});
