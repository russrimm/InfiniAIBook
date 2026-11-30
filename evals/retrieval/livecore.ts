/**
 * The live layer's logic, with every model call passed in, so it can be tested
 * with fakes and run against a real provider only by evals/retrieval/live.ts.
 */
import type { EvalQuestion } from "./questions";
import type { Passage } from "../../src/lib/retrieve";
import { normalize, recallAtK, reciprocalRank, supportRank } from "./metrics";

export type Judgement = { claims: number; supported: number } | null;

export type LiveDeps = {
  /** Real embeddings and the app's real retrieval, for one question. */
  retrieve: (q: EvalQuestion) => Promise<Passage[]>;
  /** The chat route's prompt, a real model, a short answer. Counts as one model call. */
  answer: (q: EvalQuestion, passages: Passage[]) => Promise<string>;
  /** A model judge: how many of the answer's claims do the excerpts support. Counts as one model call. */
  judge: (q: EvalQuestion, passages: Passage[], answer: string) => Promise<Judgement>;
  /** The source id of a fixture source key, to find the supporting passage. */
  sourceId: (q: EvalQuestion, key: string) => string;
  /** Hard ceiling on model calls (answers plus judgements) for the whole run. */
  maxCalls: number;
  /** True for an error that means the money ceiling was reached: the run stops there and reports what it has. */
  isStop?: (e: unknown) => boolean;
};

export type LiveQuestionResult = {
  id: string;
  ranks: (number | null)[];
  answer: string;
  /** Markers the answer wrote, and how many point at no retrieved passage. */
  markers: number[];
  dangling: number;
  /** The answer cites at least one passage. An answer with no marker is not grounded. */
  cited: boolean;
  /** Facts the answer must state, and how many it states in words that a cited passage also contains. */
  facts: { expected: number; statedAndCited: number };
  judge: Judgement;
  skipped?: string;
};

export type LiveReport = {
  results: LiveQuestionResult[];
  calls: number;
  recallAt3: number;
  mrr: number;
  citedRate: number;
  factRate: number;
  judgeRate: number | null;
  danglingMarkers: number;
};

const contains = (text: string, fact: string) => normalize(text).toLowerCase().includes(normalize(fact).toLowerCase());

/** The markers an answer wrote, in order, without repeats. */
export function markersIn(answer: string): number[] {
  return [...new Set([...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))];
}

/** A model's reply to the judge prompt, read leniently: `{"claims": 3, "supported": 2}` inside any wrapping text. */
export function parseJudgement(reply: string): Judgement {
  const m = reply.match(/\{[^{}]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { claims?: unknown; supported?: unknown };
    const claims = Number(j.claims);
    const supported = Number(j.supported);
    if (!Number.isFinite(claims) || !Number.isFinite(supported) || claims < 0 || supported < 0 || supported > claims) return null;
    return { claims, supported };
  } catch {
    return null;
  }
}

export async function runLive(questions: EvalQuestion[], deps: LiveDeps): Promise<LiveReport> {
  const results: LiveQuestionResult[] = [];
  let calls = 0;
  let stopped = false;
  const skip = (q: EvalQuestion, ranks: (number | null)[], reason: string): LiveQuestionResult => ({
    id: q.id,
    ranks,
    answer: "",
    markers: [],
    dangling: 0,
    cited: false,
    facts: { expected: 0, statedAndCited: 0 },
    judge: null,
    skipped: reason,
  });
  for (const q of questions) {
    if (stopped) {
      results.push(skip(q, [], "cost ceiling reached"));
      continue;
    }
    const passages = await deps.retrieve(q);
    const ranks = q.supports.map((s) => supportRank(passages, deps.sourceId(q, s.source), s.quote));
    if (calls + 2 > deps.maxCalls) {
      results.push(skip(q, ranks, "call limit reached"));
      continue;
    }
    let answer: string;
    let judge: Judgement;
    try {
      calls++;
      answer = await deps.answer(q, passages);
      calls++;
      judge = await deps.judge(q, passages, answer);
    } catch (e) {
      if (!deps.isStop?.(e)) throw e;
      stopped = true;
      results.push(skip(q, ranks, "cost ceiling reached"));
      continue;
    }
    const markers = markersIn(answer);
    const cites = markers.filter((n) => n >= 1 && n <= passages.length).map((n) => passages[n - 1]);
    const expected = q.facts ?? [];
    results.push({
      id: q.id,
      ranks,
      answer,
      markers,
      dangling: markers.length - cites.length,
      cited: cites.length > 0,
      facts: {
        expected: expected.length,
        statedAndCited: expected.filter((f) => contains(answer, f) && cites.some((p) => contains(p.text, f))).length,
      },
      judge,
    });
  }
  const done = results.filter((r) => !r.skipped);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const judged = done.filter((r) => r.judge && r.judge.claims > 0);
  const factsExpected = done.reduce((n, r) => n + r.facts.expected, 0);
  return {
    results,
    calls,
    recallAt3: mean(done.map((r) => recallAtK(r.ranks, 3))),
    mrr: mean(done.map((r) => reciprocalRank(r.ranks))),
    citedRate: mean(done.map((r) => (r.cited ? 1 : 0))),
    factRate: factsExpected ? done.reduce((n, r) => n + r.facts.statedAndCited, 0) / factsExpected : 0,
    judgeRate: judged.length ? judged.reduce((n, r) => n + r.judge!.supported, 0) / judged.reduce((n, r) => n + r.judge!.claims, 0) : null,
    danglingMarkers: done.reduce((n, r) => n + r.dangling, 0),
  };
}

export function formatLiveReport(report: LiveReport): string {
  const pct = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(0)}%`);
  return [
    `Live retrieval eval: ${report.results.length} questions, ${report.calls} model calls`,
    `  recall@3 ${report.recallAt3.toFixed(2)}   MRR ${report.mrr.toFixed(2)}   (real embeddings)`,
    `  answers that cite a passage      ${pct(report.citedRate)}`,
    `  expected facts stated and cited  ${pct(report.factRate)}`,
    `  claims the judge found supported ${pct(report.judgeRate)}`,
    `  markers pointing at no passage   ${report.danglingMarkers}`,
    ...report.results.map(
      (r) =>
        `    ${r.id.padEnd(20)} ${r.skipped ? `skipped (${r.skipped})` : `rank ${r.ranks.map((x) => x ?? "-").join("/")}, ${r.cited ? "cited" : "UNCITED"}, facts ${r.facts.statedAndCited}/${r.facts.expected}, judge ${r.judge ? `${r.judge.supported}/${r.judge.claims}` : "n/a"}`}`,
    ),
  ].join("\n");
}
