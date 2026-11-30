import JSZip from "jszip";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const VIDEO = `http://127.0.0.1:${process.env.MOCK_VIDEO_PORT || 3125}`;
const SLOW = "SLOWJOB a long slow pan across the vegetable beds in the evening.";
const QUICK = "A calm shot of tomato seedlings in a greenhouse, soft light.";
const BLOCKED = "BLOCKME a famous person waving at the camera in a garden.";

type Made = { id: string; sourceId: string };

async function notebook(request: APIRequestContext, title: string): Promise<Made> {
  await request.post(`${VIDEO}/control`, { data: { reset: true } });
  const created = await request.post("/api/notebooks", { data: { title } });
  const { id } = (await created.json()) as { id: string };
  const source = await request.post(`/api/notebooks/${id}/sources`, {
    data: { title: "Garden notes", text: "The pilot built 24 raised beds in April. Volunteers water them weekly. ".repeat(12) },
  });
  expect(source.ok()).toBeTruthy();
  const saved = (await (await request.get(`/api/notebooks/${id}`)).json()) as { sources: { id: string }[] };
  return { id, sourceId: saved.sources[0].id };
}

async function startClip(request: APIRequestContext, nb: Made, prompt: string, title: string) {
  const res = await request.post("/api/videoclip", {
    data: { notebookId: nb.id, sourceIds: [nb.sourceId], prompts: [prompt], duration: 4, title },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** Notebook zips carry artifact rows as they are, so a row can say "running" with nothing running: what a restart leaves behind. */
async function importNotebook(request: APIRequestContext, title: string, artifacts: { type: string; title: string; content: unknown }[]) {
  const zip = new JSZip();
  zip.file(
    "manifest.json",
    JSON.stringify({
      format: "infiniaibook-notebook",
      version: 1,
      exportedAt: new Date().toISOString(),
      notebook: { title, emoji: "📓", narrationInstructions: "", narrationReplacements: "[]" },
      sources: [],
      notes: [],
      sessions: [],
      artifacts: artifacts.map((a, i) => ({
        id: `seed-${i}`,
        type: a.type,
        title: a.title,
        content: JSON.stringify(a.content),
        createdAt: Date.now() - 1000 * (i + 1),
      })),
    }),
  );
  const res = await request.post("/api/notebooks/import", {
    multipart: { file: { name: "jobs.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) } },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

const panelOf = (page: Page) => page.getByRole("dialog", { name: "Jobs", exact: true });
const rowOf = (page: Page, title: string) => panelOf(page).getByRole("listitem").filter({ hasText: title });
const headerButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Jobs/ });

async function openJobsWithKey(page: Page) {
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("j");
  await expect(panelOf(page)).toBeVisible();
}

test("lists a running clip with its progress, shows it finish, and keeps the history after a reload", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: running to done");
  await startClip(request, nb, SLOW, "Slow evening pan");
  await page.goto(`/notebook/${nb.id}`);
  await expect(page.getByRole("banner")).toBeVisible();

  // The header says one job is running, without the panel being open.
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");

  await openJobsWithKey(page);
  const row = rowOf(page, "Slow evening pan");
  await expect(row).toHaveAttribute("data-job-state", "running");
  await expect(row).toContainText("Video clip");
  await expect(row).toContainText("Running");
  await expect(row).toContainText("0 of 1 clip ready");
  await expect(row.getByRole("progressbar")).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect.poll(async () => Number(await row.getByRole("progressbar").getAttribute("aria-valuenow"))).toBeGreaterThan(0);

  // Closing the panel does not stop anything; it comes back with the job still there.
  await page.keyboard.press("Escape");
  await expect(panelOf(page)).toBeHidden();
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");

  await request.post(`${VIDEO}/control`, { data: { release: true } });
  await expect(headerButton(page)).toHaveAccessibleName("Jobs", { timeout: 30_000 });

  await headerButton(page).click();
  const done = rowOf(page, "Slow evening pan");
  await expect(done).toHaveAttribute("data-job-state", "done");
  await expect(done).toContainText("Finished");
  await expect(done.getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
  await done.getByRole("button", { name: "Open result: Slow evening pan" }).click();
  await expect(panelOf(page)).toBeHidden();
  await expect(page.getByTestId("clip-viewer")).toBeVisible();
  await page.keyboard.press("Escape");

  // History survives a reload, because it comes from the saved artifact.
  await page.reload();
  await expect(page.getByRole("banner")).toBeVisible();
  await openJobsWithKey(page);
  await expect(rowOf(page, "Slow evening pan")).toHaveAttribute("data-job-state", "done");
});

test("Cancel shows Cancelling… and then Cancelled, and the provider's job is deleted", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: cancel");
  await startClip(request, nb, SLOW, "Cancel me");
  await page.goto(`/notebook/${nb.id}`);
  // Hold the cancel request so the in-between state is visible.
  await page.route("**/api/videoclip/*/cancel", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  await openJobsWithKey(page);
  const row = rowOf(page, "Cancel me");
  await expect(row).toHaveAttribute("data-job-state", "running");
  await row.getByRole("button", { name: "Cancel Cancel me" }).click();
  await expect(row.getByRole("button", { name: "Cancelling Cancel me" })).toBeDisabled();
  await expect(row).toContainText("Cancelling…");
  await expect(row).toHaveAttribute("data-job-state", "cancelled", { timeout: 30_000 });
  await expect(row).toContainText("Cancelled");
  await expect(row.getByRole("button", { name: "Dismiss Cancel me" })).toBeVisible();
  await expect(headerButton(page)).toHaveAccessibleName("Jobs");
  const state = (await (await request.get(`${VIDEO}/state`)).json()) as { deleted: string[] };
  expect(state.deleted).toHaveLength(1);
});

test("a build that a server restart ended shows as interrupted, next to the other outcomes in plain language", async ({ page, request }) => {
  const now = Date.now();
  const id = await importNotebook(request, "Jobs: outcomes", [
    {
      type: "video",
      title: "Whiteboard that was mid-draw",
      content: { run: { startedAt: now - 90_000 }, heartbeatAt: now - 1000, plan: { scenes: [] }, progress: { stage: "artwork", done: 2, total: 6 } },
    },
    {
      type: "clip",
      title: "Clips lost in a restart",
      content: {
        createdAt: now - 80_000,
        run: { startedAt: now - 80_000 },
        title: "Clips lost in a restart",
        clips: [{ index: 0, prompt: "a", variant: 1, status: "in_progress" }],
        progress: { stage: "generating", done: 0, failed: 0, total: 1 },
      },
    },
    {
      type: "motion",
      title: "Motion that finished",
      content: { run: { startedAt: now - 300_000, endedAt: now - 120_000, outcome: "done" }, heartbeatAt: now - 120_000, progress: { stage: "done", done: 100, total: 100 } },
    },
    {
      type: "video",
      title: "Whiteboard that failed",
      content: {
        run: { startedAt: now - 200_000, endedAt: now - 150_000, outcome: "failed" },
        heartbeatAt: now - 150_000,
        progress: { stage: "failed", done: 0, total: 4, note: "The image service said the request was too large. Shorten the script and try again." },
      },
    },
    {
      type: "motion",
      title: "Motion you stopped",
      content: { run: { startedAt: now - 400_000, endedAt: now - 380_000, outcome: "cancelled" }, heartbeatAt: now - 380_000, progress: { stage: "cancelled", done: 0, total: 3 } },
    },
    { type: "video", title: "Script still waiting for review", content: { progress: { stage: "script", done: 0, total: 4 } } },
  ]);
  await page.goto(`/notebook/${id}`);
  await openJobsWithKey(page);

  const states: Record<string, string> = {
    "Whiteboard that was mid-draw": "interrupted",
    "Clips lost in a restart": "interrupted",
    "Motion that finished": "done",
    "Whiteboard that failed": "failed",
    "Motion you stopped": "cancelled",
  };
  for (const [title, state] of Object.entries(states)) {
    await expect(rowOf(page, title)).toHaveAttribute("data-job-state", state);
  }
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(5);
  await expect(panelOf(page)).not.toContainText("Script still waiting for review");

  const interrupted = rowOf(page, "Whiteboard that was mid-draw");
  await expect(interrupted).toContainText("Interrupted");
  await expect(interrupted).toContainText("The server restarted while this was being made");
  await expect(interrupted.getByRole("progressbar")).toHaveCount(0);
  await expect(rowOf(page, "Clips lost in a restart")).toContainText("The provider may still have billed");
  await expect(rowOf(page, "Whiteboard that failed")).toContainText("The image service said the request was too large. Shorten the script and try again.");
  await expect(rowOf(page, "Motion you stopped")).toContainText("Nothing more will be charged");
  // Nothing is running, so the header carries no count.
  await expect(headerButton(page)).toHaveAccessibleName("Jobs");
});

test("Dismiss and Clear finished hide finished jobs in this browser", async ({ page, request }) => {
  const now = Date.now();
  const finished = (title: string, i: number) => ({
    type: "motion",
    title,
    content: { run: { startedAt: now - 500_000 - i, endedAt: now - 400_000 - i, outcome: "done" }, heartbeatAt: now - 400_000 - i, progress: { stage: "done", done: 100, total: 100 } },
  });
  const id = await importNotebook(request, "Jobs: dismiss", [finished("First finished", 1), finished("Second finished", 2), finished("Third finished", 3)]);
  await page.goto(`/notebook/${id}`);
  await openJobsWithKey(page);
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(3);

  await rowOf(page, "First finished").getByRole("button", { name: "Dismiss First finished" }).click();
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await openJobsWithKey(page);
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(2);
  await expect(panelOf(page)).not.toContainText("First finished");

  await panelOf(page).getByRole("button", { name: "Clear finished" }).click();
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(0);
  await expect(panelOf(page)).toContainText("No jobs to show");
  await page.reload();
  await openJobsWithKey(page);
  await expect(panelOf(page)).toContainText("No jobs to show");
});

test("every way in works: J, the command palette, the Studio button, and More on a narrow screen", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: ways in");
  await page.goto(`/notebook/${nb.id}`);
  await expect(page.getByRole("banner")).toBeVisible();

  await openJobsWithKey(page);
  await expect(panelOf(page)).toContainText("No jobs to show");
  await page.keyboard.press("Escape");
  await expect(panelOf(page)).toBeHidden();

  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("show jobs");
  await page.getByRole("option", { name: /^Show jobs/ }).click();
  await expect(panelOf(page)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("complementary", { name: "Studio" }).getByRole("button", { name: /^Jobs/ }).click();
  await expect(panelOf(page)).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panelOf(page)).toBeHidden();

  // The shortcut is documented where the others are.
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" }).getByRole("row", { name: /Show jobs/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Jobs/ }).click();
  await expect(panelOf(page)).toBeVisible();
  const box = await panelOf(page).boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  expect(box!.x).toBeGreaterThanOrEqual(0);
});

test("J is just a letter while typing and does nothing while another dialog is open", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: shortcut guard");
  await page.goto(`/notebook/${nb.id}`);
  const question = page.getByRole("textbox", { name: "Question" });
  await question.click();
  await page.keyboard.type("jam");
  await expect(question).toHaveValue("jam");
  await expect(panelOf(page)).toHaveCount(0);

  await page.getByRole("banner").getByRole("button", { name: "Help and about" }).click();
  await expect(page.getByRole("dialog", { name: "InfiniAIBook" })).toBeVisible();
  await page.keyboard.press("j");
  await expect(panelOf(page)).toHaveCount(0);
});

test("the panel is a proper dialog: focus moves in and stays, Escape closes and focus goes back", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: dialog");
  await startClip(request, nb, QUICK, "Quick greenhouse shot");
  await page.goto(`/notebook/${nb.id}`);
  await headerButton(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeFocused();
  await expect(panel).toHaveAttribute("aria-modal", "true");
  await expect(panel.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(headerButton(page)).toBeFocused();
});

test("a failed jobs request leaves the notebook working and says nothing is known yet", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: list unavailable");
  await page.route("**/api/notebooks/*/jobs", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
  await page.goto(`/notebook/${nb.id}`);
  await expect(page.getByRole("textbox", { name: "Question" })).toBeVisible();
  await headerButton(page).click();
  await expect(panelOf(page)).toContainText("Loading jobs");
});

test("a clip the provider refuses shows as failed with the reason", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: failed clip");
  await startClip(request, nb, BLOCKED, "Refused clip");
  await page.goto(`/notebook/${nb.id}`);
  await headerButton(page).click();
  const row = rowOf(page, "Refused clip");
  await expect(row).toHaveAttribute("data-job-state", "failed", { timeout: 30_000 });
  await expect(row).toContainText("describes a real person");
  await expect(row.getByRole("button", { name: "Open result: Refused clip" })).toBeVisible();
});
