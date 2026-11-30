# Contributing

Issues and pull requests are welcome. For anything larger than a small fix,
open an issue first so the approach can be agreed before you invest time in it.

## Development setup

Requirements: Node.js 22.13 or later (the database uses the built-in
`node:sqlite`), and a model provider — Azure OpenAI or any OpenAI-compatible
endpoint. Python is only needed for whiteboard videos.

```bash
npm install
cp .env.example .env.local   # configure a provider; see docs/configuration.md
npm run dev             # development server
npm run dev:watch       # same, restarted if it exits (see docs/getting-started.md)
npm run doctor          # checks Node, packages, .env.local, ports, Python, Azure sign-in and the npm registry
```

## Before opening a pull request

Run the checks that cover your change:

```bash
npx tsc --noEmit        # type check
npm run lint            # ESLint
npm test                # unit tests (vitest; no network or credentials needed), including the README and docs link check
npm run test:coverage   # unit tests with a v8 coverage report in coverage/ and CI-enforced floors
npm run eval            # retrieval and citation quality on fixture notebooks (no network; also runs inside npm test)
npx tsx scripts/bench-vectors.ts   # vector search timings on a synthetic 30,000-passage library (throwaway folder; see docs/grounding.md)
npm run test:e2e        # browser tests (Playwright; run `npx playwright install chromium` once)
npm run build           # production build
npm run check:ssrf      # URL-fetch safety tests (no network or credentials needed)
npm run check:motion    # synthetic motion render (needs Python: numpy, pillow, imageio-ffmpeg)
npm run check:training  # synthetic training video compose (same Python packages)
npm run check:ai        # live provider checks; add --studio, --styles or --image as relevant
```

`check:ai` calls the configured model provider and costs tokens; run it when you
change prompts, schemas or `src/lib/ai.ts`. Run `npm run eval` when you change
chunking, ranking or citations: it fails if recall, rank or citation scores fall
below the floors in `evals/retrieval/thresholds.json` (see
[docs/retrieval-eval.md](docs/retrieval-eval.md)); `EVAL_LIVE=1 npm run eval:live`
repeats it with your real models and costs a few cents. Everything else except `check:ai`
also runs in CI (`.github/workflows/ci.yml`) on every pull request, along with
a Docker build and boot test, a dependency audit and CodeQL. The coverage thresholds in `vitest.config.mts` sit just under the
current numbers; raise them when you add tests, and don't lower them. Unit tests
live in `tests/` and use a temporary `DATA_DIR`, never your real `.data/`.
Browser tests live in `e2e/`. They start their own dev server on port 3123 with
a temporary `DATA_DIR`, and use a local mock model, so they need no credentials.
`e2e/axe.spec.ts` scans the main screens and dialogs with axe-core (WCAG 2.2 A and
AA plus best practices, including color contrast, landmarks and heading order) in
the dark and light themes at 1280 px and 390 px wide. It must report zero
violations: fix the markup instead of disabling a rule, and add a step for any new
screen or dialog.

CI runs the browser tests as six parallel shards (`e2e shard 1/6` to `6/6`),
each on its own runner, and a final job named `e2e` that is green only when every
shard passed. `e2e` is the name branch protection requires, so keep that name on
the aggregate job and do not give it to a shard. The spec files are split by how
long each takes, not by test count, so the shards finish together:
`e2e/shard-timings.json` holds the seconds per file and `scripts/e2e-shards.mjs`
deals the files out longest first. A new spec file needs no entry (it is run with
the median time, and CI says so in a warning), but one that is much slower than
the median makes its shard the long pole until it is listed: download the
`e2e-report-shard-N` artifacts of a few green runs into one folder per run and run
`node scripts/e2e-shards.mjs timings <folder> <folder> ...`, which takes the
median per file. To reproduce one
shard locally, run `node scripts/e2e-shards.mjs run 2/6` (one at a time: Next allows
one dev server per checkout), and `node scripts/e2e-shards.mjs plan 6` shows how
the files would split. `npm run test:e2e` still runs everything in one go. A failed
shard uploads its Playwright traces as `playwright-traces-shard-N`. CI retries a
failed browser test once, which would hide a flaky test, so every shard lists the
tests that passed only on the retry in its job summary: fix those, do not raise a
timeout. Playwright's own `--shard` is not used.

Browser tests that save settings in the background (the intro and outro editor)
must never apply the answer to an older request over what was typed since;
`e2e/bookends-save.spec.ts` holds a save in flight to prove it. Hold a request with
`page.route` and release it from the test, rather than waiting for a timing to line up.

New pull requests start from a [template](.github/pull_request_template.md)
with these checks and the guidelines below as a checklist.

## Screenshots

The pictures in `docs/screenshots/` come from a script, so they can be retaken
the same way each time. Run `npm run build` and then `npm run screenshots`
(`npx playwright install chromium` once; `-- --only workspace,jobs` retakes
just those). It starts the built app on its own port with an empty data folder
and local stand-ins for the model and video services, imports the fictional
community-garden notebook from `scripts/screenshots/seed.ts`, and photographs it
at 1440 by 900 in the dark theme (plus a phone and one light view). Your own
`.data/` is never read and nothing is billed. Retake the pictures a change
affects, look at each one before you commit it (fictional data only: no real
paths, addresses, keys or endpoints), keep them to a few hundred KB, and leave
unchanged ones as they are. Model-written content is replayed from
`scripts/screenshots/recorded.json`; if you change the seed text, rerecord it with
`npx tsx scripts/screenshots/record.ts` and a chat provider in your environment
(about ten model calls; it strips every image, video, speech and realtime
setting first). `tests/docslinks.test.ts` fails when a picture nothing shows is
left in the folder.

## Dependency audit

CI fails when `npm audit --omit=dev` reports a **high or critical** advisory in a
production dependency (`scripts/audit-gate.ts`, tested in
`tests/auditgate.test.ts`). The usual fix is to update the package, or to add an
`overrides` entry when the vulnerable copy is a transitive one. If the advisory
cannot apply here or no fix exists yet, record a reviewed exception in
[`.github/audit-allowlist.json`](.github/audit-allowlist.json):

```json
{
  "exceptions": [
    {
      "id": "GHSA-xxxx-xxxx-xxxx",
      "reason": "Why it does not apply, or what is blocking the fix (at least 20 characters).",
      "expires": "2027-01-31"
    }
  ]
}
```

An exception must name the GitHub advisory, give a reason, and expire within 90
days, so it is looked at again; after that date the advisory fails the build
again. A check run prints which exceptions are in use, which have expired and
which match nothing and can be deleted. If npm's registry cannot be reached or is
rate limiting, the gate reports a warning and passes instead of blocking every
merge; a failure to run the audit for any other reason (no lockfile, output the
script cannot read) fails the job. To run it yourself: `npx tsx scripts/audit-gate.ts`.

## Guidelines

- Keep the grounding rule intact: generated content must come from the selected
  sources, with citations, never from the model's own knowledge.
- Keep changes focused, and update `README.md`, the relevant page in `docs/` and
  `.env.example` when you add a feature, setting or environment variable.
  `tests/docslinks.test.ts` (part of `npm test`) fails on a dead relative link,
  image or `#anchor` in the README, the root Markdown files and `docs/`, on an
  `npm run` script that is not in `package.json`, on a page in `docs/` that the
  docs index does not link, and on a screenshot nothing shows. Link a new doc
  from `docs/README.md`, and delete an image when you remove the last mention of it.
- Never commit `.env*` files (other than `.env.example`), `.data/`, API keys,
  cookies or real user documents. Screenshots should use fictional sample data.
- `package-lock.json` must resolve every package from `https://registry.npmjs.org/`
  (CI checks this). If you install through a private mirror, set
  `replace-registry-host=npmjs` in your `.npmrc` so its host is not written
  into the lockfile. `npm run doctor` checks this, and whether your registry has
  every version the lockfile pins (a mirror can lag behind npmjs.org, which makes
  a plain `npm ci` fail; CI installs from the public registry and is the check
  for the exact lockfile).
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- By contributing you agree that your contributions are licensed under the
  [MIT License](LICENSE).
