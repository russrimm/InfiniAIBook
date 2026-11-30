import { expect, test } from "@playwright/test";
import { openTraining } from "./support/bookends";

/**
 * The intro and outro editor saves a moment after the last change. These hold a
 * save in flight with page.route, so the order of events that used to be a rare
 * race (a slow save answered after a newer change) happens every time: the
 * answer to an older save must never wipe what was typed or drafted since.
 */

test.describe.configure({ timeout: 120_000 });

type Deferred = { promise: Promise<void>; resolve: () => void };
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const PROMPT = /slow push-in over a sunlit community garden/;

async function storedIntro(request: import("@playwright/test").APIRequestContext, id: string) {
  const res = await request.get(`/api/bookends/${id}`);
  return ((await res.json()) as { bookends: { intro: { mode: string; prompt?: string } } }).bookends.intro;
}

test("a prompt drafted while an older save is still in flight is kept", async ({ page, request }) => {
  const { dialog, id } = await openTraining(page, request);
  const editor = dialog.getByTestId("bookends-editor");

  // The save that follows choosing "AI" is sent while the prompt is being drafted, and answered only after the prompt is on screen.
  const olderSaveSent = deferred();
  const olderSaveAnswered = deferred();
  let saves = 0;
  await page.route("**/api/bookends/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    saves += 1;
    if (saves !== 2) return route.continue();
    const res = await route.fetch();
    olderSaveSent.resolve();
    await olderSaveAnswered.promise;
    await route.fulfill({ response: res });
  });
  await page.route("**/api/bookends/*/prompt", async (route) => {
    const res = await route.fetch();
    await Promise.race([olderSaveSent.promise, new Promise((r) => setTimeout(r, 3_000))]);
    await route.fulfill({ response: res });
  });

  await editor.getByTestId("bookend-mode-intro").selectOption("ai");
  await editor.getByTestId("bookend-draft-intro").click();
  const prompt = editor.getByTestId("bookend-prompt-intro");
  await expect(prompt).toHaveValue(PROMPT, { timeout: 30_000 });

  olderSaveAnswered.resolve();
  await expect(editor.getByTestId("bookend-saved")).toHaveText("Saved");
  await page.waitForLoadState("networkidle");

  await expect(prompt).toHaveValue(PROMPT);
  await expect(editor.getByTestId("bookend-generate-intro")).toBeEnabled();
  await expect.poll(async () => (await storedIntro(request, id)).prompt).toMatch(PROMPT);
});

test("text typed while a save is in flight is neither reverted nor lost", async ({ page, request }) => {
  const { dialog, id } = await openTraining(page, request);
  const editor = dialog.getByTestId("bookends-editor");

  const firstSaveSent = deferred();
  const firstSaveAnswered = deferred();
  let saves = 0;
  await page.route("**/api/bookends/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    saves += 1;
    if (saves !== 1) return route.continue();
    const res = await route.fetch();
    firstSaveSent.resolve();
    await firstSaveAnswered.promise;
    await route.fulfill({ response: res });
  });

  await editor.getByTestId("bookend-mode-intro").selectOption("ai");
  const prompt = editor.getByTestId("bookend-prompt-intro");
  await prompt.fill("A slow push-in");
  await firstSaveSent.promise;
  await prompt.fill("A slow push-in over the raised beds");

  firstSaveAnswered.resolve();
  await expect(editor.getByTestId("bookend-saved")).toHaveText("Saved");
  await page.waitForLoadState("networkidle");

  await expect(prompt).toHaveValue("A slow push-in over the raised beds");
  await expect.poll(async () => (await storedIntro(request, id)).prompt).toBe("A slow push-in over the raised beds");
});
