import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * First run: a person with an empty library can open a ready-made notebook,
 * ask a question and open a citation within a minute. The e2e database is
 * shared by every spec, so the sample is deleted again after each test.
 */

const SAMPLE_TITLE = "Sample: how InfiniAIBook works";

const emptyLibrary = (page: Page) =>
  page.route("**/api/notebooks", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: [] }) : route.continue(),
  );

async function removeSample(page: Page) {
  const list = (await (await page.request.get("/api/notebooks")).json()) as { id: string; title: string }[];
  for (const nb of list.filter((n) => n.title === SAMPLE_TITLE)) await page.request.delete(`/api/notebooks/${nb.id}`);
}

test.afterEach(async ({ page }) => {
  await removeSample(page);
});

test("an empty library offers a sample that answers a question with a citation", async ({ page }) => {
  await emptyLibrary(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "No notebooks yet" })).toBeVisible();
  await page.getByRole("button", { name: "Or try a sample notebook" }).click();

  await expect(page).toHaveURL(/\/notebook\/[\w-]+$/, { timeout: 30_000 });
  await expect(page.getByText(SAMPLE_TITLE).first()).toBeVisible();
  await expect(page.getByText("Using 3 of 3 sources").first()).toBeVisible();

  // The three sources are in the notebook, with summaries ready.
  await page.getByRole("banner").getByRole("button", { name: "Sources (3)", exact: true }).click();
  const sources = page.getByRole("region", { name: "Source synopses" });
  for (const title of ["What InfiniAIBook does", "How cited answers work", "Your data, costs and safety"]) {
    await expect(sources.getByText(title).first()).toBeVisible();
  }
  await expect(sources.getByText(/self-hosted research notebook/).first()).toBeVisible();

  // A real question gets a cited answer, and the citation opens the passage.
  await expect(page.getByLabel("Question")).toBeEnabled();
  await page.getByLabel("Question").fill("Where is my data stored?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Answer \d+ to "Where is my data stored\?"/)).toBeVisible();
  const citation = page.getByRole("button", { name: /^Citation 1: / }).first();
  await expect(citation).toBeVisible();
  await citation.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(/InfiniAIBook|data|sources/);
});

test("the sample comes with a note of questions to try, and a second click opens the same notebook", async ({ page }) => {
  const first = await page.request.post("/api/notebooks/sample");
  expect(first.status()).toBe(201);
  const { id } = (await first.json()) as { id: string };
  const again = await page.request.post("/api/notebooks/sample");
  expect(again.status()).toBe(200);
  expect(((await again.json()) as { id: string }).id).toBe(id);

  await page.goto(`/notebook/${id}`);
  await expect(page.getByLabel("Question")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill("go to notes");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Questions to try").first()).toBeVisible();
});

test("a missing model provider is called out on the home page, with a way to see what to set up", async ({ page }) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: {
        generatedAt: Date.now(),
        probed: false,
        problems: 1,
        warnings: 0,
        recentErrors: [],
        groups: [{ id: "models", title: "Models", items: [{ id: "provider", label: "Model provider", level: "problem", detail: "No model provider is set up." }] }],
      },
    }),
  );
  await page.goto("/");
  const notice = page.getByRole("status").filter({ hasText: "No model provider is set up yet" });
  await expect(notice).toBeVisible();
  await notice.getByRole("link", { name: "See what to set up" }).click();
  await expect(page).toHaveURL(/\/status$/);
});

test("with a provider set up there is no provider notice on the home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("No model provider is set up yet")).toHaveCount(0);
});

for (const [scheme, width, height] of [
  ["dark", 1280, 860],
  ["light", 1280, 860],
  ["dark", 390, 844],
  ["light", 390, 844],
] as const) {
  test(`the first-run home page has no accessibility violations or sideways scrolling: ${scheme} at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await emptyLibrary(page);
    await page.route("**/api/status", (route) =>
      route.fulfill({
        json: {
          generatedAt: Date.now(),
          probed: false,
          problems: 1,
          warnings: 0,
          recentErrors: [],
          groups: [{ id: "models", title: "Models", items: [{ id: "provider", label: "Model provider", level: "problem", detail: "No model provider is set up." }] }],
        },
      }),
    );
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Or try a sample notebook" })).toBeVisible();
    await expect(page.getByText("No model provider is set up yet")).toBeVisible();
    await page.addStyleTag({ content: "*, *::before, *::after { animation: none !important; transition: none !important; }" });
    await page.waitForTimeout(150);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
