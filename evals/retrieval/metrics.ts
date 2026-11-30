/**
 * Scoring for the retrieval eval. Pure functions over plain data: nothing here
 * touches the database, the network or the app's retrieval code, so the maths
 * can be tested by itself.
 */

export type Retrieved = { id: string; sourceId: string; idx: number; text: string };

export const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

/** 1-based rank of the first passage from `sourceId` that contains `quote`, or null when none is in the list. */
export function supportRank(passages: Retrieved[], sourceId: string, quote: string): number | null {
  const q = normalize(quote);
  const i = passages.findIndex((p) => p.sourceId === sourceId && normalize(p.text).includes(q));
  return i === -1 ? null : i + 1;
}

/** Share of the facts a question needs whose passage is within the first `k`. */
export function recallAtK(ranks: (number | null)[], k: number): number {
  if (ranks.length === 0) return 0;
  return ranks.filter((r) => r !== null && r <= k).length / ranks.length;
}

/** 1 / the rank of the first useful passage (any fact), 0 when none was retrieved. */
export function reciprocalRank(ranks: (number | null)[]): number {
  const found = ranks.filter((r): r is number => r !== null);
  return found.length ? 1 / Math.min(...found) : 0;
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export type Citation = { n: number; sourceId: string; sourceTitle: string; part: number; snippet: string };
export type Claim = { quote: string; sourceId: string; n: number };

export type CitationScore = {
  /** Claims whose cited passage really contains the claim's quote, from the right source. */
  supported: number;
  claims: number;
  /** Citation objects that do not match the passage they stand for (number, source, part, snippet). */
  integrityFailures: number;
  citations: number;
  /** Markers in the answer that point at no retrieved passage. */
  dangling: number;
  /** True when the citations kept for the answer are exactly the markers it wrote, and no others. */
  usedExact: boolean;
};

/**
 * Checks the citation path structurally, on a scripted answer. `citations` is
 * what the chat route sends for the retrieved passages, `used` is the subset it
 * keeps for the answer; both come from the app's own code.
 */
export function scoreCitations(input: {
  passages: Retrieved[];
  citations: Citation[];
  used: Citation[];
  answer: string;
  claims: Claim[];
}): CitationScore {
  const { passages, citations, used, answer, claims } = input;
  let integrityFailures = 0;
  citations.forEach((c, i) => {
    const p = passages[i];
    const ok = p && c.n === i + 1 && c.sourceId === p.sourceId && c.part === p.idx + 1 && p.text.startsWith(c.snippet);
    if (!ok) integrityFailures++;
  });

  const markers = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  const inRange = new Set(markers.filter((n) => n >= 1 && n <= citations.length));
  const dangling = markers.filter((n) => n < 1 || n > citations.length).length;
  const usedNumbers = new Set(used.map((c) => c.n));
  const usedExact = usedNumbers.size === inRange.size && [...inRange].every((n) => usedNumbers.has(n));

  let supported = 0;
  for (const claim of claims) {
    const p = passages[claim.n - 1];
    if (p && p.sourceId === claim.sourceId && normalize(p.text).includes(normalize(claim.quote))) supported++;
  }
  return { supported, claims: claims.length, integrityFailures, citations: citations.length, dangling, usedExact };
}

export type QuestionResult = {
  id: string;
  kind: string;
  ranks: (number | null)[];
  citation: CitationScore;
  /** Retrieved passages that came from another notebook, or from a source that was not selected. */
  leaks: number;
};

export type Summary = {
  questions: number;
  recallAt1: number;
  recallAt3: number;
  recallAt5: number;
  mrr: number;
  /** supported claims / claims across all questions */
  citationPrecision: number;
  /** Share of citation objects that match their passage. */
  citationIntegrity: number;
  danglingMarkers: number;
  usedExactRate: number;
  isolationLeaks: number;
  byKind: Record<string, { questions: number; recallAt3: number; mrr: number }>;
  /** Questions whose first useful passage was not in the top 3, for the report. */
  misses: string[];
};

export function summarize(results: QuestionResult[]): Summary {
  const sum = (f: (r: QuestionResult) => number) => results.reduce((a, r) => a + f(r), 0);
  const claims = sum((r) => r.citation.claims);
  const citations = sum((r) => r.citation.citations);
  const kinds = [...new Set(results.map((r) => r.kind))].sort();
  return {
    questions: results.length,
    recallAt1: mean(results.map((r) => recallAtK(r.ranks, 1))),
    recallAt3: mean(results.map((r) => recallAtK(r.ranks, 3))),
    recallAt5: mean(results.map((r) => recallAtK(r.ranks, 5))),
    mrr: mean(results.map((r) => reciprocalRank(r.ranks))),
    citationPrecision: claims ? sum((r) => r.citation.supported) / claims : 0,
    citationIntegrity: citations ? 1 - sum((r) => r.citation.integrityFailures) / citations : 0,
    danglingMarkers: sum((r) => r.citation.dangling),
    usedExactRate: mean(results.map((r) => (r.citation.usedExact ? 1 : 0))),
    isolationLeaks: sum((r) => r.leaks),
    byKind: Object.fromEntries(
      kinds.map((kind) => {
        const of = results.filter((r) => r.kind === kind);
        return [kind, { questions: of.length, recallAt3: mean(of.map((r) => recallAtK(r.ranks, 3))), mrr: mean(of.map((r) => reciprocalRank(r.ranks))) }];
      }),
    ),
    misses: results.filter((r) => recallAtK(r.ranks, 3) < 1).map((r) => r.id),
  };
}

export type Thresholds = {
  minimum: Partial<Record<keyof Summary, number>>;
  maximum: Partial<Record<keyof Summary, number>>;
};

/** What is below its floor or above its ceiling, as readable lines; empty when everything passes. */
export function checkThresholds(summary: Summary, thresholds: Thresholds): string[] {
  const problems: string[] = [];
  for (const [name, floor] of Object.entries(thresholds.minimum)) {
    const value = summary[name as keyof Summary] as number;
    if (!(value >= floor)) problems.push(`${name} is ${value.toFixed(3)}, below the minimum ${floor}`);
  }
  for (const [name, ceiling] of Object.entries(thresholds.maximum)) {
    const value = summary[name as keyof Summary] as number;
    if (!(value <= ceiling)) problems.push(`${name} is ${value}, above the maximum ${ceiling}`);
  }
  return problems;
}

export function formatReport(summary: Summary, thresholds?: Thresholds): string {
  const row = (name: string, value: number, digits = 3) => {
    const min = thresholds?.minimum[name as keyof Summary];
    const max = thresholds?.maximum[name as keyof Summary];
    const limit = min !== undefined ? `min ${min}` : max !== undefined ? `max ${max}` : "";
    return `  ${name.padEnd(20)} ${value.toFixed(digits).padStart(7)}   ${limit}`;
  };
  const lines = [
    `Retrieval eval: ${summary.questions} questions`,
    row("recallAt1", summary.recallAt1),
    row("recallAt3", summary.recallAt3),
    row("recallAt5", summary.recallAt5),
    row("mrr", summary.mrr),
    row("citationPrecision", summary.citationPrecision),
    row("citationIntegrity", summary.citationIntegrity),
    row("usedExactRate", summary.usedExactRate),
    row("danglingMarkers", summary.danglingMarkers, 0),
    row("isolationLeaks", summary.isolationLeaks, 0),
    "  by kind (recall@3, MRR):",
    ...Object.entries(summary.byKind).map(
      ([kind, k]) => `    ${kind.padEnd(16)} ${String(k.questions).padStart(2)} q   ${k.recallAt3.toFixed(2)}   ${k.mrr.toFixed(2)}`,
    ),
  ];
  if (summary.misses.length) lines.push(`  not in the top 3: ${summary.misses.join(", ")}`);
  return lines.join("\n");
}
