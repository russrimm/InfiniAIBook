# Retrieval and citation quality eval

The app's promise is "cited answers grounded in your sources". Nothing in the
unit or browser tests could notice if a change made retrieval quietly worse (a
ranking tweak, a chunking change, a scoring weight), because the mock model
cannot judge an answer. This eval closes that gap in two layers.

| | Layer 1: deterministic | Layer 2: live (optional) |
| --- | --- | --- |
| Command | `npm run eval` (also part of `npm test` and CI) | `EVAL_LIVE=1 npm run eval:live` |
| Cost | none, no network, no key | a few cents of real model calls |
| Embeddings | a hashed word-count stand-in | your real embedding model |
| Answers | scripted (quotes of the evidence) | your real chat model |
| Catches | ranking, chunking, hybrid merge, citation mapping, source scoping regressions | a model or prompt that stops citing, invents facts, or an embedding model that ranks badly |

## Layer 1: the deterministic eval

`npm run eval` seeds two small notebooks into a temporary database, asks 26
questions, and scores the results. It uses the application's own code for
everything except the embedding model:

- the real chunker (`chunkText`) and database writer (`insertSourceWithChunks`),
- the real keyword scorer and 85/15 hybrid ranking (`retrieveWithDiagnostics`),
- the real context and citation builders the chat route uses (`buildContext`,
  `citationList`, `citationsUsed`).

The embedding model is replaced by `evals/retrieval/fakeembed.ts`: each text
becomes a unit vector of hashed word counts. Texts that share words land close
together, so the ranking has something to rank, and the numbers are identical on
every machine.

### What the fixtures contain

`evals/retrieval/fixtures.ts` holds a community-garden notebook (9 sources, 12
chunks) and a warehouse-training notebook that reuses words like "budget",
"schedule" and "water". Between them they cover a table, bullet lists, a long
guide that becomes several chunks, two near-duplicate board minutes that differ in
a few facts, a one-line source that is a single tiny chunk, and topics that
overlap across sources. With 12 chunks to choose from, recall@5 is the loosest
score and recall@1 and MRR the strictest.

### What is measured

| Metric | Meaning |
| --- | --- |
| `recallAt1`, `recallAt3`, `recallAt5` | For each question, the share of the facts it needs whose passage is within the first 1, 3 or 5 results, averaged over questions. The chat route sends the first 12 to the model. |
| `mrr` | Mean reciprocal rank: 1 divided by the rank of the first useful passage (0 when none is retrieved). |
| `citationPrecision` | A scripted answer quotes each fact and cites the passage that holds it, or the top passage when retrieval missed it, as a model that found nothing would. The share of citations whose passage really contains the quoted fact, from the right source. A retrieval miss lowers it. |
| `citationIntegrity` | Every citation object matches the passage it stands for: its number is its position, its source and part are the passage's, and its snippet is the start of the passage text. Must be 1. |
| `usedExactRate` | The citations kept for an answer are exactly the markers the answer wrote, and no others. Must be 1. |
| `danglingMarkers` | Markers like `[9]` that point at no retrieved passage. Must be 0. |
| `isolationLeaks` | Passages from another notebook, or from a source that was not selected. Must be 0. |

A passage "supports" a fact when it comes from the named source and contains the
quoted words, whatever the chunk boundaries.

### What it does not measure

- **How good a real embedding model is.** The stand-in matches shared words, not
  meaning. A question that shares no words with its passage can only be found by a
  real model; layer 2 covers that.
- **Whether a model's answer is faithful.** The answer text in layer 1 is
  scripted, so it checks the retrieval and the citation mapping, not what a model
  writes. Layer 2 samples that.
- **Large libraries.** The fixtures are small on purpose, so every run takes
  well under a second.

### How to add a question

1. Add the facts you need to a source in `evals/retrieval/fixtures.ts` (or add a
   source). Keep it US English and fictional.
2. Add an entry to `evals/retrieval/questions.ts`: the notebook key, the question,
   a `kind`, and one `supports` entry per fact, with the source key and a quote
   copied word for word from the source. Use `onlySources` to ask with a source
   selection, and `live: true` plus `facts` to include it in the live run.
3. Run `npm run eval`. A test fails if a quote is not found in a chunk of its
   source, so typos show up immediately.
4. If the question is fair but the numbers moved, see below.

### How thresholds are set

`evals/retrieval/thresholds.json` holds a floor for each score and a ceiling of 0
for the counts that must stay 0. They were set at the measured value minus about
one question's worth (the set is small, so one question moves a recall score by
0.04). Measured when they were set: recall@1 0.692, recall@3 0.923, recall@5
0.942, MRR 0.817, citation precision 1.000.

The run is deterministic, so a threshold failure is a real change, not noise.
When a change is meant to trade one score for another, change the code and the
thresholds in the same pull request and say why. Raise a floor when an
improvement lifts a score; never lower one to get green without a reason in the
pull request. `npm run eval` prints every score next to its limit, which
questions were not in the top 3, and the scores by question kind.

The test file also feeds the thresholds a deliberately bad ranker (the real
ranking reversed, then an empty one) and asserts that it fails them, so the
checks cannot go slack unnoticed.

## Layer 2: the live eval (optional)

```bash
EVAL_LIVE=1 npm run eval:live          # PowerShell: $env:EVAL_LIVE=1; npm run eval:live
```

It is off unless `EVAL_LIVE=1`. It uses the provider in `.env.local` exactly as
the app does, writes to a throwaway `DATA_DIR` (never your library), embeds the
fixtures with your real embedding model, then for a handful of questions (the ones
marked `live: true`, at most 8) retrieves with real embeddings, asks your chat
model for a short answer with the chat route's prompt, and checks it:

- recall@3 and MRR with real embeddings;
- the share of answers that cite at least one passage;
- the share of expected facts the answer states in words that a cited passage also
  contains (string check);
- the share of the answer's claims that a second model call (the judge) finds
  supported by the excerpts;
- markers that point at no passage.

It prints the numbers and does not fail a build. The judge is a model, so treat its
percentage as a signal to read, not a gate.

**Cost ceilings.** The run stops at the first of: `EVAL_LIVE_QUESTIONS` questions
(default 6, at most 8), `EVAL_LIVE_MAX_CALLS` chat calls (default 2 per question:
one answer, one judgement), and `EVAL_LIVE_MAX_USD` (default 1.00), which it
enforces through the app's own daily budget accounting (`DAILY_BUDGET_USD` is set
to it for the run). That accounting is the app's conservative estimate, not a
bill. The real cost of a default run is the 6 answers and 6 judgements (about two
thousand input tokens each, and answers of two sentences) plus embedding about 25
passages and 6 questions: normally a few cents.

A run that reaches a ceiling reports what it finished and marks the rest as
skipped.

### What the live eval does not measure

Six questions cannot rank two models against each other, and one run is one sample
of a nondeterministic model. Use it to see whether a model, an embedding model or a
prompt change behaves sensibly on your provider, and to compare before and after
on the same provider with the same questions.
