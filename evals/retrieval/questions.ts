/**
 * The question set. Each question says which fact answers it by quoting the
 * words that carry the fact, so the check does not depend on where chunk
 * boundaries fall: a retrieved passage supports a question when it comes from
 * the named source and contains the quote.
 *
 * To add a question: pick the notebook, write the question, and add one entry
 * to `supports` per fact (source key from fixtures.ts, plus a quote copied word
 * for word from that source). Use `kind` to say what the question is built to
 * test. Then run `npm run eval` and, if the new question is fair but the
 * numbers moved, see "How thresholds are set" in docs/retrieval-eval.md.
 */

export type Support = { source: string; quote: string };
export type Kind = "fact" | "table" | "list" | "long" | "near-duplicate" | "short" | "paraphrase" | "multi" | "scoped";

export type EvalQuestion = {
  id: string;
  notebook: string;
  question: string;
  kind: Kind;
  supports: Support[];
  /** Ask with only these sources selected, as the source picker does. */
  onlySources?: string[];
  /** Part of the small set the optional live layer runs. */
  live?: boolean;
  /** For live questions: what a correct answer must state, word for word as it appears in the source. */
  facts?: string[];
};

export const QUESTIONS: EvalQuestion[] = [
  {
    id: "kit-cost",
    notebook: "garden",
    question: "How much does the drip irrigation kit cost?",
    kind: "table",
    supports: [{ source: "budget", quote: "Drip irrigation kit | $640" }],
    live: true,
    facts: ["$640"],
  },
  {
    id: "total-request",
    notebook: "garden",
    question: "What is the total budget request for the pilot?",
    kind: "table",
    supports: [{ source: "budget", quote: "Total request: $4,320" }],
  },
  {
    id: "funders",
    notebook: "garden",
    question: "Which organizations are funding the pilot?",
    kind: "table",
    supports: [{ source: "budget", quote: "the Parks Foundation ($1,320)" }],
  },
  {
    id: "emitter-rate",
    notebook: "garden",
    question: "How many gallons per hour does each emitter deliver?",
    kind: "long",
    supports: [{ source: "irrigation", quote: "1.5 gallons per hour" }],
    live: true,
    facts: ["1.5"],
  },
  {
    id: "summer-schedule",
    notebook: "garden",
    question: "When should the irrigation run in the summer?",
    kind: "long",
    supports: [{ source: "irrigation", quote: "6 a.m. for 20 minutes on Monday, Wednesday and Friday" }],
  },
  {
    id: "frost",
    notebook: "garden",
    question: "At what temperature should the system be shut off for frost?",
    kind: "long",
    supports: [{ source: "irrigation", quote: "below 34°F" }],
  },
  {
    id: "filter",
    notebook: "garden",
    question: "How often is the inline filter cleaned?",
    kind: "long",
    supports: [{ source: "irrigation", quote: "every first Saturday of the month" }],
  },
  {
    id: "reduced-months",
    notebook: "garden",
    question: "In which months is watering reduced to two days a week?",
    kind: "long",
    supports: [{ source: "irrigation", quote: "In April, May and September, reduce watering to Tuesday and Friday only" }],
  },
  {
    id: "saturday-lead",
    notebook: "garden",
    question: "Who leads the Saturday work party and when does it run?",
    kind: "list",
    supports: [{ source: "schedule", quote: "Saturday work party: 8:00 a.m. to 11:00 a.m., led by Maria Lopez" }],
    live: true,
    facts: ["Maria Lopez", "8:00"],
  },
  {
    id: "wednesday-check",
    notebook: "garden",
    question: "When is the Wednesday evening watering check?",
    kind: "list",
    supports: [{ source: "schedule", quote: "5:30 p.m. to 7:30 p.m." }],
  },
  {
    id: "shoes",
    notebook: "garden",
    question: "What shoes do volunteers need to wear?",
    kind: "paraphrase",
    supports: [{ source: "schedule", quote: "Closed-toe shoes are required" }],
  },
  {
    id: "march-fee",
    notebook: "garden",
    question: "What plot fee did the board approve in March?",
    kind: "near-duplicate",
    supports: [{ source: "minutes-march", quote: "a plot fee of $25 per household" }],
    live: true,
    facts: ["$25"],
  },
  {
    id: "april-fee",
    notebook: "garden",
    question: "What did the board raise the plot fee to in April?",
    kind: "near-duplicate",
    supports: [{ source: "minutes-april", quote: "raised the plot fee to $30 per household" }],
    live: true,
    facts: ["$30"],
  },
  {
    id: "march-lumber",
    notebook: "garden",
    question: "When is lumber delivery scheduled according to the March minutes?",
    kind: "near-duplicate",
    supports: [{ source: "minutes-march", quote: "Delivery of lumber is scheduled for April 6" }],
  },
  {
    id: "april-lumber",
    notebook: "garden",
    question: "To what date did the lumber delivery move in April?",
    kind: "near-duplicate",
    supports: [{ source: "minutes-april", quote: "Delivery of lumber moved to April 20" }],
  },
  {
    id: "hotline",
    notebook: "garden",
    question: "What is the pilot hotline number?",
    kind: "short",
    supports: [{ source: "hotline", quote: "555-0142" }],
    live: true,
    facts: ["555-0142"],
  },
  {
    id: "children",
    notebook: "garden",
    question: "Can children help in the garden?",
    kind: "short",
    supports: [{ source: "faq", quote: "Children under 12 must be accompanied by an adult" }],
  },
  {
    id: "squash-water",
    notebook: "garden",
    question: "How much water do squash need?",
    kind: "fact",
    supports: [{ source: "plants", quote: "each hill needs about 1 inch of water per week" }],
  },
  {
    id: "tomatoes",
    notebook: "garden",
    question: "When can I plant tomatoes outdoors?",
    kind: "paraphrase",
    supports: [{ source: "plants", quote: "Tomatoes: transplant after May 10" }],
  },
  {
    id: "meter-fee",
    notebook: "garden",
    question: "What does the city charge for the water meter connection?",
    kind: "table",
    supports: [{ source: "budget", quote: "Water meter connection | $380" }],
  },
  {
    id: "funding-and-fee",
    notebook: "garden",
    question: "How is the garden funded, and what is the plot fee now?",
    kind: "multi",
    supports: [
      { source: "budget", quote: "the Parks Foundation ($1,320)" },
      { source: "minutes-april", quote: "raised the plot fee to $30 per household" },
    ],
    live: true,
    facts: ["Parks Foundation", "$30"],
  },
  {
    id: "march-only",
    notebook: "garden",
    question: "What was the budget and the plot fee?",
    kind: "scoped",
    onlySources: ["minutes-march"],
    supports: [{ source: "minutes-march", quote: "a first-season budget of $4,200 and a plot fee of $25 per household" }],
  },
  {
    id: "forklift-evaluation",
    notebook: "warehouse",
    question: "How often must forklift operators be evaluated again?",
    kind: "fact",
    supports: [{ source: "forklift", quote: "every three years" }],
  },
  {
    id: "forklift-capacity",
    notebook: "warehouse",
    question: "What is the rated capacity of the forklift?",
    kind: "fact",
    supports: [{ source: "forklift", quote: "rated capacity of 5,000 pounds" }],
  },
  {
    id: "training-budget",
    notebook: "warehouse",
    question: "What is the training budget per quarter?",
    kind: "fact",
    supports: [{ source: "training-schedule", quote: "$12,000 per quarter" }],
  },
  {
    id: "new-hire-days",
    notebook: "warehouse",
    question: "On which days does new hire training run?",
    kind: "fact",
    supports: [{ source: "training-schedule", quote: "Monday and Tuesday" }],
  },
];
