# How grounding works

1. **Ingest** — text is extracted (`unpdf` for PDF, `mammoth` for DOCX, `jszip` for PPTX and
   ZIP archives, `cheerio` for HTML), normalized, and split into ~1400-character chunks with 200 characters
   of overlap on paragraph boundaries.
2. **Embed** — each chunk is embedded and stored as a `Float32Array` blob in SQLite.
3. **Retrieve** — queries are embedded and ranked by cosine similarity, blended
   with a lexical overlap score (85/15) so rare proper nouns are not lost. The
   lexical score matches Unicode words (so accented and non-Latin text counts)
   of three or more letters, plus two-letter acronyms like "AI" or "EU", at word
   starts. If the embedding call fails, retrieval degrades gracefully to
   keyword-only.
4. **Generate** — chat uses the top-k passages; studio generation uses an evenly
   spread sample across *every* selected source, so a report is not written from
   page one alone. Each selected source is guaranteed its opening passage first
   (shortened if many sources share the context budget), then the remaining
   budget is shared round-robin with passages spread through each document.
   With no source selected, saved-source chat and Studio refuse rather than
   falling back to all sources. The optional per-notebook **Use live Microsoft
   Learn in chat** setting is a chat-only exception: it retrieves fresh Learn
   passages alongside the selected saved sources, or by itself when none are
   selected. It never includes unselected saved documents. Training videos use
   only selected sources too; notebook notes are not automatically included.
5. **Cite** — passages are numbered in the prompt, the model emits `[n]` markers,
   and the UI resolves them back to source title, part number and the raw excerpt.
   Live Learn citations instead open the exact excerpt saved with the answer and
   a link to the original page. These snapshots survive history, saved notes and
   notebook export/import without becoming notebook sources; explicitly import
   pages to use them in Studio, discussions or library-wide Search/Ask.

Studio outputs are requested as JSON, then parsed defensively and normalized
(clamped answer indices, depth-limited mind-map trees, validated stat blocks) so a
malformed model response can never break the UI.

## Studio and Library boundaries

Every Studio generation request requires an explicit, nonempty `sourceIds` list.
All IDs must belong to the current notebook; missing selections and mixed
cross-notebook selections are rejected rather than expanded or silently filtered.
Artifacts save the selected IDs and citations from the actual input excerpts.
Focus, style instructions and editable scripts steer presentation, not evidence.
To include a note or a live web result, first add its content as a notebook source
and check it.

Training visual planning also receives the original selected-source excerpts.
Reused infographics must have verifiable provenance entirely within the video's
selection; the editor and API reject incompatible references. Screenshot lookup
uses only selected Microsoft Learn source pages, not a live search of other
articles. Generated illustrations are decorative, not evidence. User uploads
and manual edits are not automatically verified against the sources.

These checks enforce the input boundary, not a guarantee that a model cannot
hallucinate. Review important claims against their excerpts. Library items are
saved snapshots: changing a source or the current checkboxes does not rewrite
existing items. Generate a new item to reflect updated sources. Older artifacts
without verifiable provenance cannot be reused as grounded infographics or
replanned training visuals; existing saved media is not deleted or regenerated.

## Changing the embedding model

Embeddings from different models occupy unrelated vector spaces, so their
similarity scores are meaningless against each other. Worse, comparing them
returns a plausible-looking number rather than an error, which would quietly
reduce retrieval to noise with nothing to indicate why.

Every chunk therefore records the model and dimension it was embedded with.
Retrieval compares only vectors that match the current model, counts any that
do not, and reports the shortfall in chat:

> 12 of 40 passages were embedded with nomic-embed-text, not the current
> text-embedding-3-large, so they were ranked by keyword only. Re-embed this
> notebook to restore semantic search.

Those chunks still participate through keyword ranking, so answers degrade
rather than disappear. To repair a notebook:

```bash
# how many chunks are stale
curl localhost:3000/api/notebooks/<id>/reembed

# re-embed them with the current model
curl -X POST localhost:3000/api/notebooks/<id>/reembed
```

Databases created before this was added are migrated automatically: dimensions
are recovered from the stored blob, and the model is inferred from the
configured deployment, which is the only one that could have produced them.

## Vector search speed and the vector cache

Ranking a question needs every passage's vector. Reading them out of SQLite was
most of the time on a large library: on a synthetic library of 30,000 passages
(20 notebooks, 1,536 dimensions, a 236 MB database) about 80% of a vector search
was spent copying 180 MB of vector bytes and 40 MB of text into JavaScript, for
every question.

The first search of a notebook now decodes its passages once into typed arrays
(all vectors in one `Float32Array`, plus each vector's norm, the ids, texts and
models) and keeps them in memory, so later questions only scan arrays. Chat
retrieval, cross-notebook vector search and one-notebook vector search all use
it. The ranking is unchanged: the arithmetic is the same operations in the same
order, so scores are bit for bit what the old code computed, and passages with
equal scores keep their old order. `tests/vectorsearch.test.ts` checks this
against a copy of the old implementation on random libraries built to be awkward
(many exact ties, stale models, odd dimensions, missing vectors), and
`npm run eval` gives the same ranks with the cache on and off.

- **Size.** `VECTOR_CACHE_MB`, default 256 (about a library of 30,000 passages at
  1,536 dimensions). Least recently used notebooks are dropped to make room. A
  search across every notebook never evicts what chat has cached, so a library
  larger than the budget keeps its first notebooks cached and reads the rest as
  before. A single notebook larger than the whole budget is not cached and is
  searched the old way. `VECTOR_CACHE_MB=0` turns the cache off and restores the
  previous behavior exactly.
- **Staying current.** Each notebook's entry remembers a change counter that
  database triggers keep per notebook (the `chunk_versions` table, added when the
  database opens, nothing to run). It moves whenever a passage is inserted,
  updated or deleted by any code or process: a source added, deleted or
  refreshed, a passage re-embedded, a notebook imported or deleted (including the
  deletes that cascade from a source or notebook). The next search rebuilds that
  notebook. Renaming a source or notebook needs no rebuild, because titles are
  read fresh for the few passages returned. A restore that swaps the database
  file opens a new connection and drops the whole cache. Nothing is kept across a
  restart, and the first search of each notebook after a restart reads it from
  the database (about 40% slower than before, once).
- **Memory.** Each process holds its own cache. `next start` and the container
  run one server process; `next dev` may run route code in several processes,
  each with its own copy, so lower `VECTOR_CACHE_MB` on a small machine.

To measure it on your machine: `npx tsx scripts/bench-vectors.ts` builds the
synthetic library in a throwaway folder (never your `DATA_DIR`) and prints cold
and warm times and memory; add `--verify 10` to also compare the results with the
old implementation, and run it with `VECTOR_CACHE_MB=0` for the old numbers.
Measured on a Windows development machine with a fast SSD (30,000 passages,
Node 26):

| | cache off (before) | cache on, first search | cache on, later searches |
| --- | --- | --- | --- |
| vector search, all notebooks | 883 ms | 1,223 ms | 184 ms |
| vector search, one notebook | 41 ms | 9 ms | 9 ms |
| chat retrieval, one notebook | 82 ms | 9 ms | 8 ms |

The cache costs about 250 MB of memory for this library. What it does not fix:
the first search after a restart, keyword scoring (a regular expression per
passage, about 70 ms of the 184 ms), and libraries far larger than the budget,
which need either more memory or an index that does not read every passage
(approximate nearest-neighbor search, not added here).
