/**
 * Retakes the screenshots in docs/screenshots/ from a throwaway copy of the app.
 *
 *   npm run build
 *   npm run screenshots                   # every picture
 *   npm run screenshots -- --only home,status
 *
 * It starts the built app on its own port with a fresh data folder, stands in
 * for the model and video providers with the local servers the browser tests
 * use (e2e/mock-llm.mjs and e2e/mock-video.mjs), seeds a fictional
 * community-garden notebook and a few small ones, and photographs the UI with
 * Playwright: dark theme at 1440x900, a phone at 390x844, and one light shot.
 *
 * Model-written content (chat answers, a report, a mind map, a quiz, an
 * infographic, clip prompts, a training script, a library-wide answer) is
 * replayed from scripts/screenshots/recorded.json, which scripts/screenshots/
 * record.ts wrote once from a real model. Nothing is generated, billed or sent
 * anywhere during a run, and your own data folder is never read.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { sampleInfographic } from "../src/lib/infographicSamples";
import { BASE_TIME, GARDEN_TITLE, OTHER_NOTEBOOKS } from "./screenshots/seed";
import {
  api,
  importPack,
  newPack,
  root,
  startApp,
  startNode,
  stopAll,
  throwawayDataDir,
  waitForUrl,
  type Pack,
} from "./screenshots/stack";

const PORT = Number(process.env.CAPTURE_PORT || 3400);
const MOCK_LLM_PORT = PORT + 1;
const MOCK_VIDEO_PORT = PORT + 2;
const out = path.resolve(root, argValue("--out") ?? "docs/screenshots");
const only = new Set((argValue("--only") ?? "").split(",").filter(Boolean));

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Recorded = {
  garden: Pack;
  suggestions: string[];
  clipPrompts: unknown;
  ask: { answer: string; citations: { notebookTitle: string; sourceTitle: string; [k: string]: unknown }[] };
};
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, "screenshots", "recorded.json"), "utf8")) as Recorded;

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

let browser: Browser;
let base = "";
let activePage: Page | null = null;
const written: string[] = [];
const failures: string[] = [];

async function context(opts: { scheme?: "dark" | "light"; phone?: boolean } = {}): Promise<BrowserContext> {
  return browser.newContext({
    viewport: opts.phone ? PHONE : DESKTOP,
    deviceScaleFactor: opts.phone ? 2 : 1,
    isMobile: opts.phone ?? false,
    hasTouch: opts.phone ?? false,
    colorScheme: opts.scheme ?? "dark",
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  });
}

/** Waits for fonts and layout, then removes the caret and the pointer, so a run looks like the last one. */
async function settle(page: Page, ms = 400): Promise<void> {
  await page.addStyleTag({ content: "*{caret-color:transparent!important}" });
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(() => Array.from(document.images).every((img) => img.complete), undefined, { timeout: 5000 })
    .catch(() => undefined);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(ms);
}

type Sharp = (input: Buffer) => { png: (o: object) => { toBuffer: () => Promise<Buffer> } };

/** Shrinks a PNG with sharp when it is installed (Next brings it); otherwise keeps the original. */
async function shrink(png: Buffer): Promise<Buffer> {
  try {
    const name = "sharp";
    const sharp = ((await import(name)) as { default: Sharp }).default;
    const small = await sharp(png).png({ palette: true, quality: 90, effort: 10, compressionLevel: 9 }).toBuffer();
    return small.length < png.length ? small : png;
  } catch {
    return png;
  }
}

/** File names in docs/screenshots/, where they differ from the short name a shot is run by. */
const FILES: Record<string, string> = {
  "home-empty": "home-first-run",
  home: "home-notebooks",
  citation: "citation-source-passage",
  library: "studio-library",
  shortcuts: "keyboard-shortcuts",
  status: "status-page",
  "workspace-light": "workspace-light-theme",
  "video-clip": "video-clip-generator",
  jobs: "jobs-panel",
};

async function save(
  name: string,
  page: Page,
  clip?: { x: number; y: number; width: number; height: number },
  fullPage = false,
): Promise<void> {
  const file = path.join(out, `${FILES[name] ?? name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const png = await page.screenshot({ clip, fullPage, animations: "disabled", caret: "hide" });
  fs.writeFileSync(file, await shrink(png));
  written.push(`${path.basename(file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
}

async function shot(name: string, run: () => Promise<void>): Promise<void> {
  if (only.size > 0 && !only.has(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures.push(name);
    console.error(`FAIL ${name}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    // What the browser showed when it gave up, for working out why.
    if (process.argv.includes("--debug") && activePage) {
      await activePage.screenshot({ path: path.join(out, `_failed-${name}.png`) }).catch(() => undefined);
    }
  }
}

async function notebookIds(): Promise<Map<string, string>> {
  const res = await api<{ id: string; title: string }[]>(base, "GET", "/api/notebooks");
  return new Map(res.map((n) => [n.title, n.id]));
}

type Ids = { garden: string; sample: string; sources: { id: string; title: string }[] };

async function seed(): Promise<Ids> {
  const sample = await api<{ id: string }>(base, "POST", "/api/notebooks/sample");

  const garden = structuredClone(recorded.garden);
  // The saved answer in Notes, kept with its citations, as the "Save to notes" button makes it.
  const priorities = garden.sessions.find((s) => /prioritize/i.test(s.title))?.messages.find((m) => m.role === "assistant");
  if (priorities) {
    garden.notes.unshift({
      id: "saved-answer",
      title: "Pilot priorities",
      content: priorities.content,
      kind: "ai",
      sourceId: null,
      citations: priorities.citations,
      createdAt: BASE_TIME + 40 * 3_600_000,
      updatedAt: BASE_TIME + 40 * 3_600_000,
    });
  }
  // Two more infographic styles from the gallery's own prepared example content.
  for (const [i, style] of (["bento", "chalkboard"] as const).entries()) {
    const content = sampleInfographic(style);
    garden.artifacts.push({
      id: `sample${i}`,
      type: "infographic",
      title: `${content.title} (${style === "bento" ? "Bento grid" : "Chalkboard"})`,
      content: JSON.stringify({ ...content, style }),
      createdAt: BASE_TIME + (50 + i) * 3_600_000,
    });
  }
  const gardenId = await importPack(base, garden);
  for (const other of OTHER_NOTEBOOKS) {
    const pack = newPack(other.title, other.emoji);
    other.sources.forEach((s, i) =>
      pack.sources.push({ id: `s${i}`, title: s.title, kind: "text", url: null, text: s.text, summary: null, createdAt: BASE_TIME, tags: [] }),
    );
    await importPack(base, pack);
  }

  const nb = await api<{ sources: { id: string; title: string }[] }>(base, "GET", `/api/notebooks/${gardenId}`);
  return { garden: gardenId, sample: sample.id, sources: nb.sources };
}

/** Replays the recorded answers for the routes that would call a model. */
async function stubModelRoutes(page: Page, ids: Ids): Promise<void> {
  await page.route("**/api/chat/suggest", (route) => route.fulfill({ json: { suggestions: recorded.suggestions } }));
  await page.route("**/api/videoclip/prompts", (route) => route.fulfill({ json: recorded.clipPrompts }));
  const notebooks = await notebookIds();
  const sourceIdsByNotebook = new Map<string, Map<string, string>>();
  for (const [title, id] of notebooks) {
    const detail = await api<{ sources: { id: string; title: string }[] }>(base, "GET", `/api/notebooks/${id}`);
    sourceIdsByNotebook.set(title, new Map(detail.sources.map((s) => [s.title, s.id])));
  }
  await page.route("**/api/search/ask", (route) =>
    route.fulfill({
      json: {
        ...recorded.ask,
        citations: recorded.ask.citations.map((c) => ({
          ...c,
          notebookId: notebooks.get(c.notebookTitle) ?? c.notebookId,
          sourceId: sourceIdsByNotebook.get(c.notebookTitle)?.get(c.sourceTitle) ?? c.sourceId,
        })),
      },
    }),
  );
  void ids;
}

async function openNotebook(page: Page, ids: Ids): Promise<void> {
  await page.goto(`${base}/notebook/${ids.garden}`);
  await page.getByLabel("Question").waitFor();
}

const CHAT_TITLE = "Who covers the weekly watering rota";

/** The notebook's own sources, so recorded citations point at the copies this run created. */
function remap(citations: unknown, ids: Ids): unknown[] {
  return ((citations as { sourceTitle: string; sourceId: string }[] | null) ?? []).map((c) => ({
    ...c,
    sourceId: ids.sources.find((s) => s.title === c.sourceTitle)?.id ?? c.sourceId,
  }));
}

/**
 * Pressing Regenerate on the last answer would ask the stand-in model, so the
 * recorded answer from a real one is streamed back instead, in the same
 * NDJSON events the chat route sends. The page then behaves as after any
 * fresh answer: citations, message actions and follow-up questions appear.
 */
async function replayRecordedAnswer(page: Page, ids: Ids): Promise<void> {
  const answer = recorded.garden.sessions.find((s) => s.title.startsWith(CHAT_TITLE))!.messages.find((m) => m.role === "assistant")!;
  const citations = remap(answer.citations, ids);
  await page.route("**/api/chat", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as { sessionId: string };
    const { session } = await api<{ session: unknown }>(base, "GET", `/api/sessions/${body.sessionId}`);
    const lines: unknown[] = [{ type: "session", session }, { type: "citations", citations }];
    for (let i = 0; i < answer.content.length; i += 48) lines.push({ type: "delta", v: answer.content.slice(i, i + 48) });
    lines.push({ type: "done", id: "replayed-answer", citations, stopped: false });
    return route.fulfill({ contentType: "application/x-ndjson", body: lines.map((l) => JSON.stringify(l)).join("\n") + "\n" });
  });
}

async function selectChat(page: Page, title: string): Promise<void> {
  const select = page.locator("select").filter({ has: page.locator("option", { hasText: title }) }).first();
  const value = await select.locator("option", { hasText: title }).first().getAttribute("value");
  await select.selectOption(value!);
}

/** The workspace as the README's hero shows it: sources with tags, a cited short answer with its actions and follow-ups, and Studio. */
async function workspaceView(page: Page, ids: Ids): Promise<void> {
  await openNotebook(page, ids);
  await selectChat(page, CHAT_TITLE);
  await page.getByRole("banner").getByRole("button", { name: /^Sources/ }).first().click();
  await page.getByRole("button", { name: "Pin sources panel" }).click();
  await page.getByRole("button", { name: "Regenerate this answer" }).click();
  await page.getByRole("group", { name: "Suggested follow-up questions" }).waitFor();
  await settle(page, 800);
}

const studio = (page: Page) => page.getByRole("complementary", { name: "Studio" });

/** Opens the notebook with Studio's Library showing, narrowed by a filter. */
async function openLibrary(page: Page, ids: Ids, filter: string): Promise<void> {
  await openNotebook(page, ids);
  await studio(page).getByRole("button", { name: /^Library \(/ }).click();
  await studio(page).getByRole("searchbox", { name: "Filter Library" }).fill(filter);
}

/** Photographs just the open dialog, so the picture is the dialog and not the dimmed app behind it. */
async function saveDialog(name: string, page: Page): Promise<void> {
  const box = await page.getByRole("dialog").last().boundingBox();
  if (!box) throw new Error("No dialog is open.");
  await save(name, page, { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) });
}

async function main() {
  const dataDir = throwawayDataDir("shots");
  startNode(["e2e/mock-llm.mjs"], { ...process.env, MOCK_LLM_PORT: String(MOCK_LLM_PORT) }, "mock-llm");
  startNode(["e2e/mock-video.mjs"], { ...process.env, MOCK_VIDEO_PORT: String(MOCK_VIDEO_PORT) }, "mock-video");
  await waitForUrl(`http://127.0.0.1:${MOCK_LLM_PORT}/health`);
  await waitForUrl(`http://127.0.0.1:${MOCK_VIDEO_PORT}/health`);
  const llm = `http://127.0.0.1:${MOCK_LLM_PORT}`;
  const video = `http://127.0.0.1:${MOCK_VIDEO_PORT}`;
  base = await startApp(PORT, {
    DATA_DIR: dataDir,
    NEXT_TELEMETRY_DISABLED: "1",
    INFINIAIBOOK_PASSWORD: "",
    AI_PROVIDER: "",
    AI_BASE_URL: `${llm}/v1`,
    AI_API_KEY: "demo",
    AI_MODEL: "gpt-5-mini",
    AI_VISION_MODEL: "gpt-5-mini",
    DAILY_BUDGET_USD: "25",
    AI_VIDEO_BASE_URL: `${video}/v1`,
    AI_VIDEO_API_KEY: "demo",
    AI_VIDEO_MODEL: "video-demo",
    AI_VIDEO_DURATIONS: "4,8,12",
    VIDEO_CLIP_POLL_SECONDS: "1",
    AZURE_SPEECH_REGION: "westus2",
    AZURE_SPEECH_KEY: "demo",
    PYTHON_BIN: "",
  });

  browser = await chromium.launch();
  try {
    // The empty home page comes first: the sample-notebook offer only shows there.
    await shot("home-empty", async () => {
      const ctx = await context();
      const page = await ctx.newPage();
      await page.goto(base);
      await page.getByText("Or try a sample notebook").waitFor();
      await settle(page);
      await save("home-empty", page, undefined, true);
      await ctx.close();
    });

    const ids = await seed();
    const ctx = await context();
    const page = await ctx.newPage();
    activePage = page;
    await stubModelRoutes(page, ids);
    await replayRecordedAnswer(page, ids);

    await shot("home", async () => {
      // Real clocks would print today's date and reorder the cards; give every notebook a fixed day.
      await page.route(/\/api\/notebooks$/, async (route) => {
        const res = await route.fetch();
        const list = (await res.json()) as { title: string; createdAt: number; lastActivity: number }[];
        const rank = (t: string) => (t === GARDEN_TITLE ? 0 : t.startsWith("Sample:") ? 1 : 2);
        list
          .sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title))
          .forEach((n, i) => {
            n.createdAt = BASE_TIME - (i + 1) * 86_400_000;
            n.lastActivity = BASE_TIME - i * 3_600_000;
          });
        await route.fulfill({ response: res, json: list });
      });
      await page.goto(base);
      await page.getByRole("searchbox", { name: "Search notebooks" }).waitFor();
      await settle(page);
      await save("home", page, undefined, true);
      await page.unroute(/\/api\/notebooks$/);
    });

    await shot("workspace", async () => {
      await workspaceView(page, ids);
      await save("workspace", page);
    });

    await shot("citation", async () => {
      await page.getByRole("button", { name: /^Citation 1: / }).first().click();
      await page.getByRole("dialog").waitFor();
      await settle(page);
      await saveDialog("citation", page);
      await page.keyboard.press("Escape");
    });

    await shot("library", async () => {
      await openLibrary(page, ids, "infographic");
      await settle(page);
      await save("library", page);
    });

    await shot("infographic", async () => {
      await openLibrary(page, ids, "Riverside Garden: One-Season");
      await studio(page).getByText("Riverside Garden: One-Season", { exact: false }).first().click();
      await page.getByRole("dialog").waitFor();
      await settle(page, 800);
      await save("infographic", page);
      await page.keyboard.press("Escape");
    });

    await shot("mind-map", async () => {
      await openLibrary(page, ids, "Riverside Garden Project");
      await studio(page).getByText("Riverside Garden Project").first().click();
      await page.getByRole("dialog").waitFor();
      const expand = page.getByRole("dialog").getByRole("button", { name: /Expand all/ });
      if (await expand.count()) await expand.first().click();
      await settle(page, 800);
      await saveDialog("mind-map", page);
      await page.keyboard.press("Escape");
    });

    await shot("notes", async () => {
      await openNotebook(page, ids);
      await page.getByRole("button", { name: /^notes \(\d+\)/i }).first().click();
      await page.getByText("Pilot priorities").first().waitFor();
      await settle(page);
      await save("notes", page);
    });

    await shot("search", async () => {
      await page.goto(`${base}/search`);
      await page.getByLabel("Search passages and notes, or ask a question").fill("Who leads and covers the weekly watering rota?");
      await page.getByRole("button", { name: /Ask$/ }).click();
      await page.getByText(/site secretary/i).first().waitFor();
      await settle(page, 800);
      await save("search", page, { x: 260, y: 16, width: 920, height: 380 });
    });

    await shot("command-palette", async () => {
      await openNotebook(page, ids);
      await page.keyboard.press("Control+k");
      await page.getByRole("dialog", { name: "Command palette" }).waitFor();
      await settle(page);
      await save("command-palette", page);
      await page.keyboard.press("Escape");
    });

    await shot("shortcuts", async () => {
      await openNotebook(page, ids);
      await page.locator("body").click({ position: { x: 700, y: 300 } });
      await page.keyboard.press("?");
      await page.getByRole("dialog").waitFor();
      await settle(page);
      await save("shortcuts", page);
      await page.keyboard.press("Escape");
    });

    await shot("status", async () => {
      // The page names the data folder; show the default folder instead of this machine's temporary one.
      const scrub = (text: string): string => {
        const forms = (p: string) => [p, p.replace(/\\/g, "\\\\"), p.replace(/\\/g, "/")];
        let t = text;
        for (const p of forms(dataDir)) t = t.split(p).join("./.data");
        for (const p of [...forms(os.tmpdir()), ...forms(os.homedir()), ...forms(root)]) t = t.split(p).join("~");
        return t.replace(/running for [^.]*\./, "running for 5 min.");
      };
      await page.route("**/api/status**", async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: scrub(await res.text()) });
      });
      await page.setViewportSize({ width: 1440, height: 1350 });
      await page.goto(`${base}/status`);
      await page.getByRole("heading", { name: /Status/ }).first().waitFor();
      await page.getByText("Checking…").first().waitFor({ state: "detached", timeout: 90_000 });
      await settle(page);
      await save("status", page, { x: 340, y: 0, width: 760, height: 1350 });
      await page.setViewportSize(DESKTOP);
      await page.unroute("**/api/status**");
    });
    await shot("workspace-light", async () => {
      const light = await context({ scheme: "light" });
      const lightPage = await light.newPage();
      activePage = lightPage;
      await stubModelRoutes(lightPage, ids);
      await replayRecordedAnswer(lightPage, ids);
      await workspaceView(lightPage, ids);
      await save("workspace-light", lightPage);
      await light.close();
      activePage = page;
    });

    await shot("mobile-workspace", async () => {
      const phone = await context({ phone: true });
      const phonePage = await phone.newPage();
      activePage = phonePage;
      await openNotebook(phonePage, ids);
      await selectChat(phonePage, CHAT_TITLE);
      await settle(phonePage);
      await save("mobile-workspace", phonePage);
      await phonePage.getByRole("button", { name: "More actions" }).click();
      await phonePage.getByRole("menu", { name: "More actions" }).waitFor();
      await settle(phonePage);
      await save("mobile-more-menu", phonePage);
      await phone.close();
      activePage = page;
    });

    await shot("training-card", async () => {
      await openNotebook(page, ids);
      const card = page.getByTestId("training-card");
      await card.getByRole("button", { name: /^Options/ }).click();
      await page.getByText("Checking for a video model").waitFor({ state: "detached" });
      await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await settle(page, 800);
      const box = await studio(page).boundingBox();
      if (!box) throw new Error("Studio is not showing.");
      await save("training-card", page, { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) });
    });

    await shot("training-editor", async () => {
      await openLibrary(page, ids, "Setting Up a Community Garden Pilot");
      await studio(page).getByText("Setting Up a Community Garden Pilot").first().click();
      await page.getByRole("dialog").waitFor();
      await settle(page, 1200);
      await save("training-editor", page);
      // The live presenter opens from the script editor; nothing starts until Start session.
      await page.setViewportSize({ width: DESKTOP.width, height: 1100 });
      await page.getByRole("button", { name: /Preview live/ }).click();
      await page.getByRole("dialog", { name: /Live presenter/ }).waitFor();
      await settle(page, 800);
      await saveDialog("live-presenter", page);
      await page.setViewportSize(DESKTOP);
      await page.keyboard.press("Escape");
    });

    await shot("transformations", async () => {
      await openNotebook(page, ids);
      await page.getByRole("button", { name: /^notes \(\d+\)/i }).first().click();
      await page.getByRole("button", { name: /Transformations/ }).click();
      await page.getByRole("dialog").waitFor();
      await settle(page);
      await saveDialog("transformations", page);
      await page.keyboard.press("Escape");
    });

    await shot("getting-started", async () => {
      const composting = (await notebookIds()).get("Neighborhood composting guide")!;
      await page.goto(`${base}/notebook/${composting}`);
      await page.getByLabel("Question").waitFor();
      await page.getByRole("banner").getByRole("button", { name: /^Sources/ }).first().click();
      const tick = page.getByRole("checkbox").first();
      if (await tick.isChecked()) await tick.uncheck();
      await page.getByRole("button", { name: "Pin sources panel" }).click();
      await settle(page, 1200);
      await save("getting-started", page);
    });

    await shot("video-clip", async () => {
      await openNotebook(page, ids);
      await studio(page).getByRole("button", { name: "Generate Video clip" }).click();
      const dialog = page.getByTestId("clip-composer");
      await dialog.getByTestId("clip-prompt").first().waitFor();
      await page.waitForFunction(() => {
        const field = document.querySelector('[data-testid="clip-prompt"]') as HTMLTextAreaElement | null;
        return !!field && field.value.length > 20;
      });
      await dialog.getByLabel("Length").selectOption("8");
      await settle(page, 600);
      await saveDialog("video-clip", page);
      await page.keyboard.press("Escape");
    });

    await shot("jobs", async () => {
      await fetch(`${video}/control`, { method: "POST", body: JSON.stringify({ reset: true }) });
      const make = (title: string, prompt: string) =>
        api<{ id: string }>(base, "POST", "/api/videoclip", {
          notebookId: ids.garden,
          sourceIds: ids.sources.map((s) => s.id),
          prompts: [prompt],
          duration: 4,
          title,
        });
      await make("Tomato seedlings at golden hour", "A calm shot of tomato seedlings in a raised bed, soft evening light.");
      for (let i = 0; i < 60; i++) {
        const jobs = await api<{ jobs: { state: string }[] }>(base, "GET", `/api/notebooks/${ids.garden}/jobs`);
        if (jobs.jobs.length > 0 && jobs.jobs.every((j) => j.state === "done")) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      await make("Walk along the path to the gate", "SLOWJOB a slow walk along the gravel path to the gate in the morning sun.");
      await openNotebook(page, ids);
      await page.locator("body").click({ position: { x: 5, y: 300 } });
      await page.keyboard.press("j");
      const panel = page.getByRole("dialog", { name: "Jobs", exact: true });
      await panel.waitFor();
      await panel.getByText("Running").first().waitFor();
      await settle(page, 1500);
      await saveDialog("jobs", page);
      await page.keyboard.press("Escape");
    });
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    stopAll();
    console.log(`\nWrote ${written.length} pictures to ${path.relative(root, out)}:\n  ${written.join("\n  ")}`);
    if (failures.length > 0) {
      console.error(`\n${failures.length} failed: ${failures.join(", ")}`);
      process.exit(1);
    }
  })
  .catch((e) => {
    console.error(e);
    stopAll();
    process.exit(1);
  });
