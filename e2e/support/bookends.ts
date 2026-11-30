import { expect, type APIRequestContext, type Page } from "@playwright/test";
import path from "node:path";

/** Shared by the intro and outro specs. The video model is e2e/mock-video.mjs, so nothing is billed. */
export const VIDEO = `http://127.0.0.1:${process.env.MOCK_VIDEO_PORT || 3125}`;
export const FIXTURE = path.join(__dirname, "..", "fixtures", "clip.mp4");

export async function notebookWithSource(request: APIRequestContext): Promise<string> {
  await request.post(`${VIDEO}/control`, { data: { reset: true } });
  const nb = await request.post("/api/notebooks", { data: { title: "Garden pilot bookends" } });
  const { id } = (await nb.json()) as { id: string };
  const src = await request.post(`/api/notebooks/${id}/sources`, {
    data: {
      title: "Garden notes",
      text:
        "The Riverside garden pilot builds 24 raised beds in April 2025. " +
        "A drip kit costs $640 and uses about 40% less water than hand watering.",
    },
  });
  expect(src.ok()).toBeTruthy();
  return id;
}

export const created = async (request: APIRequestContext) =>
  ((await (await request.get(`${VIDEO}/state`)).json()) as { created: { prompt: string; seconds: string }[] }).created;

export async function artifactId(request: APIRequestContext, notebookId: string, type: string) {
  const list = (await (await request.get(`/api/notebooks/${notebookId}`)).json()) as { artifacts: { id: string; type: string }[] };
  return list.artifacts.find((a) => a.type === type)!.id;
}

/** A training video's Design tab, where the intro and outro editor lives. */
export async function openTraining(page: Page, request: APIRequestContext) {
  const notebookId = await notebookWithSource(request);
  await page.goto(`/notebook/${notebookId}`);
  await page.getByRole("button", { name: "Generate Training video" }).click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByRole("tab", { name: "Design" })).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole("tab", { name: "Design" }).click();
  return { dialog, id: await artifactId(request, notebookId, "training") };
}
