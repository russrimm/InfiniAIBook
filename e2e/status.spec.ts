import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The Status page: what is set up, what is missing and how to fix it. The
 * mock model server answers model discovery, so the real checks run.
 */

const status = (page: Page) => page.getByRole("main");
const row = (page: Page, label: string) => status(page).getByRole("listitem").filter({ hasText: label }).first();

test("the home page links to Status, which reads the real setup and finishes its slower checks", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: /Status/ }).click();
  await expect(page).toHaveURL(/\/status$/);
  await expect(page.getByRole("heading", { level: 1, name: "Status" })).toBeVisible();

  for (const title of ["Models", "Optional features", "Video and audio tools", "This computer", "Spending today"]) {
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  }

  // The provider row is the e2e mock; its connection check runs and answers.
  await expect(row(page, "Model provider")).toContainText("OK");
  await expect(row(page, "Connection to the model service")).toContainText("OK", { timeout: 30_000 });
  await expect(row(page, "Connection to the model service")).toContainText("lists 3 models");
  await expect(row(page, "Chat model")).toContainText("mock-chat");
  await expect(row(page, "Data folder")).toContainText("Everything you add and make is stored here");

  // The tool checks finish, whatever this machine has installed.
  await expect(status(page).getByText("Checking", { exact: true })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Run checks again" })).toBeEnabled();

  // Optional features that are not set up say which setting turns them on.
  await expect(row(page, "Transcription model")).toContainText("Off");
  await expect(row(page, "Transcription model")).toContainText("How to fix:");
});

test("a problem shows its fix, and recent errors are listed", async ({ page }) => {
  await page.route("**/api/status**", async (route) => {
    const body = {
      generatedAt: Date.now(),
      probed: true,
      problems: 1,
      warnings: 1,
      recentErrors: [{ at: Date.now(), status: 502, message: "The provider could not be reached." }],
      groups: [
        {
          id: "models",
          title: "Models",
          items: [
            {
              id: "connection",
              label: "Connection to the model service",
              level: "problem",
              detail: "Azure said the deployment was not found (404).",
              fix: "Set AZURE_OPENAI_DEPLOYMENT to one of: gpt-4o, gpt-4o-mini. Edit .env.local, then restart the app.",
            },
            { id: "embeddings", label: "Embedding model", level: "warn", detail: "12 passages rank by keyword only." },
          ],
        },
      ],
    };
    await route.fulfill({ json: body });
  });
  await page.goto("/status");
  await expect(page.getByRole("status").filter({ hasText: "1 thing needs attention and 1 worth a look" })).toBeVisible();
  const problem = row(page, "Connection to the model service");
  await expect(problem).toContainText("Problem");
  await expect(problem).toContainText("How to fix: Set AZURE_OPENAI_DEPLOYMENT");
  await expect(row(page, "Embedding model")).toContainText("Check");
  await expect(page.getByRole("heading", { level: 2, name: "Recent errors" })).toBeVisible();
  await expect(page.getByText("The provider could not be reached.")).toBeVisible();
});

test("Copy report puts a plain-text report on the clipboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/status");
  await expect(row(page, "Model provider")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run checks again" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Copy report" }).click();
  await expect(page.getByText("Copied. Paste it into a message or an issue.")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("InfiniAIBook status,");
  expect(text).toContain("MODELS");
  expect(text).toMatch(/\[OK\] Model provider:/);
});

test("with no provider, the notebook notice and the command palette lead to Status", async ({ page }) => {
  const created = await page.request.post("/api/notebooks", { data: { title: "Needs setup" } });
  const { id } = (await created.json()) as { id: string };
  await page.route("**/api/models", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    return route.fulfill({ response, json: { ...body, configured: false } });
  });

  await page.goto(`/notebook/${id}`);
  const notice = page.getByRole("status").filter({ hasText: "No model provider is set up" });
  await notice.getByRole("button", { name: "Check status" }).click();
  await expect(page).toHaveURL(/\/status$/);

  await page.goto(`/notebook/${id}`);
  await expect(page.getByLabel("Question")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("status");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/status$/);
});

for (const [scheme, width, height] of [
  ["dark", 1280, 860],
  ["light", 1280, 860],
  ["dark", 390, 844],
  ["light", 390, 844],
] as const) {
  test(`Status has no accessibility violations or sideways scrolling: ${scheme} at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await page.goto("/status");
    await expect(page.getByRole("button", { name: "Run checks again" })).toBeEnabled({ timeout: 60_000 });
    await page.addStyleTag({ content: "*, *::before, *::after { animation: none !important; transition: none !important; }" });
    await page.waitForTimeout(150);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
