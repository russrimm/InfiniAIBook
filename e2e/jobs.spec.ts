import AxeBuilder from "@axe-core/playwright";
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

/* ------------------------------------------------------------------ */
/* Finish notices, the tab title, browser notifications and Retry      */
/* ------------------------------------------------------------------ */

type FakePhase = "running" | "done" | "failed" | "cancelled";

/** Feeds the page a job list the test controls, so a finish or a failure happens on cue. */
async function fakeJobs(page: Page, title = "Synthetic clip") {
  let phase: FakePhase = "running";
  const startedAt = Date.now() - 5000;
  await page.route("**/api/notebooks/*/jobs", (route) => {
    const running = phase === "running";
    const job = running
      ? { id: "fake1", kind: "clip", title, state: "running", startedAt, percent: 40, step: "0 of 1 clip ready" }
      : {
          id: "fake1",
          kind: "clip",
          title,
          state: phase,
          startedAt,
          finishedAt: Date.now(),
          message: phase === "failed" ? "The video service refused the prompt. Reword it and try again." : "A secret-looking detail that must never reach a notification.",
          ...(phase === "failed" ? { retry: "again" } : {}),
        };
    return route.fulfill({ json: { jobs: [job], running: running ? 1 : 0, serverTime: Date.now() } });
  });
  return { set: (next: FakePhase) => void (phase = next) };
}

const toasts = (page: Page) => page.getByTestId("job-toast");
const announcer = (page: Page) => page.getByTestId("jobs-announcer");

test("a finish out of sight shows one polite toast that takes no focus, and a reload does not repeat it", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: finish toast");
  await startClip(request, nb, SLOW, "Toast clip");
  await page.goto(`/notebook/${nb.id}`);
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");
  const question = page.getByRole("textbox", { name: "Question" });
  await question.click();
  await expect(toasts(page)).toHaveCount(0);

  await request.post(`${VIDEO}/control`, { data: { release: true } });
  const toast = toasts(page).first();
  await expect(toast).toBeVisible({ timeout: 30_000 });
  await expect(toast).toContainText("Video clip is ready");
  await expect(toast).toContainText("Toast clip");
  await expect(toast.getByRole("button", { name: "Open Toast clip" })).toBeVisible();
  await expect(toast.getByRole("button", { name: /^Dismiss notice/ })).toBeVisible();
  await expect(announcer(page)).toHaveAttribute("aria-live", "polite");
  await expect(announcer(page)).toHaveText("Video clip is ready: Toast clip.");
  await expect(question).toBeFocused();
  await expect(headerButton(page)).toHaveAccessibleName("Jobs");

  const scan = await new AxeBuilder({ page }).include('[data-testid="job-toasts"]').analyze();
  expect(scan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // Open takes you to the result and the toast goes away.
  await toast.getByRole("button", { name: "Open Toast clip" }).click();
  await expect(page.getByTestId("clip-viewer")).toBeVisible();
  await expect(toasts(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  const loaded = page.waitForResponse("**/api/notebooks/*/jobs");
  await page.reload();
  await loaded;
  await expect(page.getByRole("banner")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(toasts(page)).toHaveCount(0);
});

test("a job that finished while the page was closed is announced once when you come back", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: finished while away");
  await startClip(request, nb, SLOW, "Away clip");
  await page.goto(`/notebook/${nb.id}`);
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");
  await page.goto("/");
  await request.post(`${VIDEO}/control`, { data: { release: true } });
  await expect.poll(async () => {
    const jobs = (await (await request.get(`/api/notebooks/${nb.id}/jobs`)).json()) as { jobs: { state: string }[] };
    return jobs.jobs[0]?.state;
  }, { timeout: 30_000 }).toBe("done");

  await page.goto(`/notebook/${nb.id}`);
  await expect(toasts(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(toasts(page).first()).toContainText("Video clip is ready");
  await page.reload();
  await expect(page.getByRole("banner")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(toasts(page)).toHaveCount(0);
});

test("a failure toast says what failed and View in Jobs opens the panel", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: failure toast");
  const fake = await fakeJobs(page, "Soil chemistry clip");
  await page.goto(`/notebook/${nb.id}`);
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");
  fake.set("failed");
  const toast = toasts(page).first();
  await expect(toast).toBeVisible({ timeout: 20_000 });
  await expect(toast).toHaveAttribute("data-job-state", "failed");
  await expect(toast).toContainText("Video clip failed");
  await expect(toast).toContainText("Soil chemistry clip");
  await expect(toast).toContainText("The video service refused the prompt.");
  await expect(announcer(page)).toContainText("Video clip failed: Soil chemistry clip.");
  await toast.getByRole("button", { name: "View in Jobs" }).click();
  await expect(panelOf(page)).toBeVisible();
  await expect(toasts(page)).toHaveCount(0);
  const row = rowOf(page, "Soil chemistry clip");
  await expect(row).toHaveAttribute("data-job-state", "failed");
  await expect(row.getByRole("button", { name: "Retry Soil chemistry clip" })).toBeVisible();
});

test("no toast for a job whose result is open or while the Jobs panel is open", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: looking");
  const slow = await startClip(request, nb, SLOW, "Watched clip");
  await page.goto(`/notebook/${nb.id}`);
  await openJobsWithKey(page);
  await rowOf(page, "Watched clip").getByRole("button", { name: "Open result: Watched clip" }).click();
  await expect(page.getByTestId("clip-viewer")).toBeVisible();
  await request.post(`${VIDEO}/control`, { data: { release: true } });
  await expect(page.getByTestId("clip-summary")).toHaveText("1 clip ready.", { timeout: 30_000 });
  await page.waitForTimeout(3500);
  await expect(toasts(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
  await expect(toasts(page)).toHaveCount(0);

  // With the panel open, the list itself shows the change and a screen reader hears it there.
  const other = await startClip(request, nb, SLOW, "Second clip");
  await headerButton(page).click();
  await expect(rowOf(page, "Second clip")).toHaveAttribute("data-job-state", "running");
  await request.post(`/api/videoclip/${other}/cancel`);
  await expect(rowOf(page, "Second clip")).toHaveAttribute("data-job-state", "cancelled", { timeout: 30_000 });
  await expect(toasts(page)).toHaveCount(0);
  expect(slow).not.toBe(other);
});

test("the tab title counts running jobs, and a background tab says when something finished", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: tab title");
  const fake = await fakeJobs(page);
  await page.goto(`/notebook/${nb.id}`);
  const base = "Jobs: tab title — InfiniAIBook";
  await expect(page).toHaveTitle(`(1 running) ${base}`);

  // Put the tab in the background, let the job finish, and wait for the background check.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  fake.set("done");
  await expect(page).toHaveTitle(`(1 finished) ${base}`, { timeout: 30_000 });

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page).toHaveTitle(base);
});

const stubNotifications = (page: Page, grant: boolean) =>
  page.addInitScript((granted) => {
    const w = window as unknown as { __asked: number; __notes: { title: string; body?: string }[]; Notification: unknown };
    w.__asked = 0;
    w.__notes = [];
    class FakeNotification {
      // Like a real browser, the choice outlives a reload.
      static permission: string = localStorage.getItem("__fakePermission") ?? "default";
      static async requestPermission() {
        w.__asked++;
        FakeNotification.permission = granted ? "granted" : "denied";
        localStorage.setItem("__fakePermission", FakeNotification.permission);
        return FakeNotification.permission;
      }
      onclick: (() => void) | null = null;
      constructor(title: string, options?: { body?: string }) {
        w.__notes.push({ title, body: options?.body });
      }
      close() {}
    }
    w.Notification = FakeNotification;
  }, grant);

const notificationState = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __asked: number; __notes: { title: string; body?: string }[] };
    return { asked: w.__asked, notes: w.__notes, saved: localStorage.getItem("infiniaibook.jobs.notify") };
  });

test("browser notifications are opt-in: never asked for on their own, then titled with the format and name only", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: notifications");
  await stubNotifications(page, true);
  const fake = await fakeJobs(page, "Garden walkthrough");
  await page.goto(`/notebook/${nb.id}`);
  await expect(headerButton(page)).toHaveAccessibleName("Jobs 1 running");
  expect(await notificationState(page)).toMatchObject({ asked: 0, notes: [], saved: null });

  await openJobsWithKey(page);
  const box = panelOf(page).getByRole("checkbox", { name: "Notify me when jobs finish" });
  await expect(box).not.toBeChecked();
  await expect(panelOf(page)).toContainText("It names only the format and the title.");
  expect(await notificationState(page)).toMatchObject({ asked: 0 });
  await box.check();
  await expect(box).toBeChecked();
  expect(await notificationState(page)).toMatchObject({ asked: 1, saved: "1" });
  await page.keyboard.press("Escape");

  // In the background, a finish becomes a notification: format and title, never the reason or anything else.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  fake.set("done");
  await expect.poll(async () => (await notificationState(page)).notes, { timeout: 30_000 }).toEqual([
    { title: "Video clip is ready", body: "Garden walkthrough" },
  ]);

  // The choice is remembered across a reload without asking again.
  await page.reload();
  await expect(page.getByRole("banner")).toBeVisible();
  await openJobsWithKey(page);
  await expect(panelOf(page).getByRole("checkbox", { name: "Notify me when jobs finish" })).toBeChecked();
});

test("a browser that refuses notifications leaves the box unticked and says how to allow them", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: notifications refused");
  await stubNotifications(page, false);
  await page.goto(`/notebook/${nb.id}`);
  await openJobsWithKey(page);
  const box = panelOf(page).getByRole("checkbox", { name: "Notify me when jobs finish" });
  // The page leaves a refused box unticked, so this is a click, not check(), which insists on a change.
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(panelOf(page)).toContainText("Your browser is blocking notifications for this site.");
  expect(await notificationState(page)).toMatchObject({ asked: 1, saved: "0" });
});

test("Retry makes the clips that did not finish as a new set", async ({ page, request }) => {
  const nb = await notebook(request, "Jobs: retry clip");
  await startClip(request, nb, BLOCKED, "Refused clip");
  await page.goto(`/notebook/${nb.id}`);
  await headerButton(page).click();
  const failed = rowOf(page, "Refused clip").first();
  await expect(failed).toHaveAttribute("data-job-state", "failed", { timeout: 30_000 });
  await expect(failed).toContainText("Retry runs it again with the same settings.");
  await failed.getByRole("button", { name: "Retry Refused clip" }).click();

  // A second set starts with the same prompt and the same options.
  await expect.poll(async () => (await (await request.get(`${VIDEO}/state`)).json() as { created: unknown[] }).created.length, { timeout: 30_000 }).toBe(2);
  const listed = (await (await request.get(`/api/notebooks/${nb.id}`)).json()) as { artifacts: { type: string; title: string }[] };
  expect(listed.artifacts.filter((a) => a.type === "clip")).toHaveLength(2);
  const { created } = (await (await request.get(`${VIDEO}/state`)).json()) as { created: { prompt: string; seconds: string; model: string }[] };
  expect(created[1]).toMatchObject({ prompt: created[0].prompt, seconds: created[0].seconds, model: created[0].model });
  await expect(panelOf(page).getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
});

test("Retry runs a whiteboard video again from its saved script, and opens one that has no script to replay", async ({ page, request }) => {
  const now = Date.now();
  const id = await importNotebook(request, "Jobs: retry video", [
    {
      type: "video",
      title: "Video with a script",
      content: { run: { startedAt: now - 60_000 }, heartbeatAt: now - 1000, plan: { scenes: [{ title: "One", caption: "c", narration: "n" }] }, progress: { stage: "artwork", done: 1, total: 1 } },
    },
    {
      type: "video",
      title: "Video from before scripts",
      content: { run: { startedAt: now - 90_000, endedAt: now - 80_000, outcome: "failed" }, heartbeatAt: now - 80_000, progress: { stage: "failed", done: 0, total: 3, note: "The build failed." }, scenes: [] },
    },
  ]);
  const renders: string[] = [];
  await page.route("**/api/video/*/render", (route) => {
    renders.push(route.request().url());
    return route.fulfill({ json: { ok: true, content: {} } });
  });
  await page.goto(`/notebook/${id}`);
  await openJobsWithKey(page);

  const withScript = rowOf(page, "Video with a script");
  await expect(withScript).toHaveAttribute("data-job-state", "interrupted");
  await withScript.getByRole("button", { name: "Retry Video with a script" }).click();
  await expect.poll(() => renders.length).toBe(1);
  expect(renders[0]).toMatch(/\/api\/video\/[\w-]+\/render$/);

  const legacy = rowOf(page, "Video from before scripts");
  await expect(legacy).toContainText("Retry opens it, where you can start it again.");
  await legacy.getByRole("button", { name: "Retry Video from before scripts" }).click();
  await expect(panelOf(page)).toBeHidden();
  await expect(page.getByRole("dialog").first()).toBeVisible();
  expect(renders).toHaveLength(1);
});
