/**
 * The optional live layer: the same questions, a real embedding model and a
 * real chat model. Off unless EVAL_LIVE=1, and it spends real (small) money.
 *
 *   EVAL_LIVE=1 npm run eval:live
 *
 * Settings (all optional):
 *   EVAL_LIVE_QUESTIONS   how many questions to ask, at most 8 (default 6)
 *   EVAL_LIVE_MAX_USD     ceiling for the whole run, enforced by the app's own
 *                         daily budget accounting (default 1.00)
 *   EVAL_LIVE_MAX_CALLS   ceiling on chat calls, answers plus judgements (default 2 per question)
 *
 * It uses the provider in .env.local exactly as the app does, writes to a
 * throwaway DATA_DIR (never your library), and stops at the first ceiling it
 * reaches. What it does and does not measure is in docs/retrieval-eval.md.
 *
 * The app's modules read their settings when they are imported, so they are
 * imported below, after the throwaway DATA_DIR and the budget are in place.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

if (process.env.EVAL_LIVE !== "1") {
  console.error(
    "The live eval calls your real model provider and costs a few cents.\n" +
      "Run it on purpose with:  EVAL_LIVE=1 npm run eval:live   (PowerShell: $env:EVAL_LIVE=1; npm run eval:live)\n" +
      "The free, deterministic eval is:  npm run eval",
  );
  process.exit(2);
}

const questionsWanted = Math.min(8, Math.max(1, Number(process.env.EVAL_LIVE_QUESTIONS) || 6));
const maxUsd = Number(process.env.EVAL_LIVE_MAX_USD) > 0 ? Number(process.env.EVAL_LIVE_MAX_USD) : 1;
const maxCalls = Number(process.env.EVAL_LIVE_MAX_CALLS) > 0 ? Number(process.env.EVAL_LIVE_MAX_CALLS) : questionsWanted * 2;

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "infiniaibook-eval-live-"));
process.env.DAILY_BUDGET_USD = String(maxUsd);

async function main() {
  const ai = await import("../../src/lib/ai");
  const { buildContext, retrieveWithDiagnostics } = await import("../../src/lib/retrieve");
  const { GROUNDING_RULES } = await import("../../src/lib/studio");
  const { BudgetExceededError, spentTodayCents } = await import("../../src/lib/budget");
  const { seedFixtures, CHAT_K } = await import("./harness");
  const { QUESTIONS } = await import("./questions");
  const { formatLiveReport, parseJudgement, runLive } = await import("./livecore");

  if (!ai.providerConfigured()) {
    console.error("No model provider is configured. Set one in .env.local first (see docs/configuration.md).");
    process.exit(2);
  }
  const reason = ai.embeddingUnavailableReason();
  if (reason) {
    console.error(`Embeddings are not available: ${reason}`);
    process.exit(2);
  }

  const questions = QUESTIONS.filter((q) => q.live).slice(0, questionsWanted);
  console.log(
    `Live eval: ${questions.length} questions, chat model ${ai.chatModel()}, embedding model ${ai.embedModel()}, ` +
      `ceiling $${maxUsd.toFixed(2)} and ${maxCalls} chat calls.`,
  );

  const seeded = await seedFixtures((texts) => ai.embed(texts), ai.embedModel());
  const idOf = (q: { notebook: string }, key: string) => seeded.sources.get(`${q.notebook}/${key}`)!;

  const report = await runLive(questions, {
    maxCalls,
    isStop: (e) => e instanceof BudgetExceededError,
    sourceId: idOf,
    retrieve: async (q) =>
      (await retrieveWithDiagnostics(seeded.notebooks.get(q.notebook)!, q.question, q.onlySources?.map((k) => idOf(q, k)), CHAT_K)).passages,
    // The chat route's prompt, with an instruction to stay short so the answer costs little.
    answer: (q, passages) =>
      ai.chatText(
        [
          {
            role: "system",
            content: `${GROUNDING_RULES}\n\nAnswer the user's question using the numbered excerpts below. Answer in at most two short sentences.\n\nSOURCE EXCERPTS\n===============\n${buildContext(passages)}`,
          },
          { role: "user", content: q.question },
        ],
        0.1,
      ),
    judge: async (q, passages, answer) => {
      const reply = await ai.chatText(
        [
          {
            role: "system",
            content:
              "You check an answer against numbered source excerpts. Count the factual claims in the answer, and how many of them the excerpts support. " +
              'Reply with only JSON: {"claims": <number>, "supported": <number>}.',
          },
          { role: "user", content: `EXCERPTS\n${buildContext(passages)}\n\nQUESTION\n${q.question}\n\nANSWER\n${answer}` },
        ],
        0,
      );
      return parseJudgement(reply);
    },
  });

  console.log(`\n${formatLiveReport(report)}`);
  console.log(`\nAccounted spend (the app's estimate, not a bill): $${(spentTodayCents() / 100).toFixed(2)} of the $${maxUsd.toFixed(2)} ceiling.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
