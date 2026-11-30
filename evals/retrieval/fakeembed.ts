/**
 * A deterministic stand-in for an embedding model: each text becomes a unit
 * vector of hashed word counts (plus a little weight on word pairs). Texts that
 * share words land close together, so the ranking code has something real to
 * rank, with no network, no key and no model to drift between runs.
 *
 * It measures the retrieval code, not a model's understanding: it cannot match
 * a paraphrase that shares no words, which a real embedding model can. The live
 * layer (npm run eval:live) covers that.
 */

export const FAKE_EMBED_MODEL = "fake-hash-256";
export const FAKE_EMBED_DIMS = 256;

/** Words that carry no signal for matching, so a question's "what is the" does not pull in every passage. */
const SKIP = new Set(
  (
    "the and for are but not you all any can had her was one our out has have what when where which who whom " +
    "why how that this these those with from into about than then them they their there here also just only " +
    "very does did will would should been being were your yours its is of to in on at by or an as it be do if " +
    "we us my me so"
  ).split(" "),
);

/** FNV-1a, 32 bit: integer arithmetic only, so every platform gets the same numbers. */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Lowercase words, a plural "s" removed so "beds" and "bed" agree, common words dropped. */
export function fakeTokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}$%.,]+/gu) ?? []) {
    const word = raw.replace(/^[.,]+|[.,]+$/g, "");
    if (word.length < 2 || SKIP.has(word)) continue;
    out.push(word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
  }
  return out;
}

export function fakeEmbedOne(text: string, dims = FAKE_EMBED_DIMS): number[] {
  const v = new Array<number>(dims).fill(0);
  const add = (token: string, weight: number) => {
    const h = fnv1a(token);
    // A second bit of the hash picks the sign, so unrelated words tend to cancel instead of piling up.
    v[h % dims] += (h & 0x80000000 ? -1 : 1) * weight;
  };
  const tokens = fakeTokens(text);
  tokens.forEach((t, i) => {
    add(t, 1);
    if (i > 0) add(`${tokens[i - 1]} ${t}`, 0.5);
  });
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm);
  return norm ? v.map((x) => x / norm) : v;
}

/** Same shape as `embed` in src/lib/ai.ts. */
export async function fakeEmbed(texts: string[]): Promise<number[][]> {
  return texts.map((t) => fakeEmbedOne(t));
}
