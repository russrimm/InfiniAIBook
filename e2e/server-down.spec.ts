import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * A server that has stopped or is restarting looks like "Failed to fetch" in
 * the browser. These tests take the API away from the page (the page's own
 * requests are aborted, as they are when the process is gone) and check that
 * the app says what happened, keeps what was typed, and recovers on its own.
 */

const API = "**/api/**";
const REFUSED = (route: { abort: (reason?: string) => Promise<void> }) => route.abort("connectionrefused");

async function openChat(page: Page, title: string) {
  // A dev server compiles /api/health on first use, which can outlast the watch's own time limit.
  await page.request.get("/api/health");
  const created = await page.request.post("/api/notebooks", { data: { title } });
  const { id } = (await created.json()) as { id: string };
  await page.request.post(`/api/notebooks/${id}/sources`, {
    data: { title: "Garden pilot", text: "The Riverside garden pilot builds 24 raised beds in April 2025. A drip kit costs $640." },
  });
  await page.goto(`/notebook/${id}`);
  await expect(page.getByLabel("Question")).toBeEnabled();
  // Requests the page started on load would still finish after the API is taken away, which a stopped server would not allow.
  await page.waitForLoadState("networkidle");
  return id;
}

// The banner is the alert with the "Try now" button; the chat also shows the same words in its own error.
const banner = (page: Page) =>
  page.getByRole("alert").filter({ has: page.getByRole("button", { name: "Try now" }) });

test("a stopped server shows one clear banner, keeps the question, and recovers by itself", async ({ page }) => {
  await openChat(page, "Server stops");
  const question = `How many beds ${Date.now().toString(36)}?`;

  await page.route(API, REFUSED);
  await page.getByLabel("Question").fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(banner(page)).toBeVisible();
  await expect(banner(page).getByRole("button", { name: "Try now" })).toBeVisible();
  // The failed question says what happened instead of "Failed to fetch", and is back in the box.
  await expect(page.getByText(/did not go through/).first()).toBeVisible();
  await expect(page.getByText("Failed to fetch")).toHaveCount(0);
  await expect(page.getByLabel("Question")).toHaveValue(question);
  // The only place the question appears is the box; it was not left behind as a sent message.
  await expect(page.getByText(question)).toHaveCount(1);

  // The server comes back: the banner clears and says so, without a reload.
  await page.unroute(API);
  await expect(banner(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "Reconnected" })).toBeVisible();

  // The same question goes through, with nothing retyped.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(new RegExp(`Answer \\d+ to "${question.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`))).toBeVisible();
});

test("Try now checks at once instead of waiting for the next automatic check", async ({ page }) => {
  await openChat(page, "Try now");
  await page.route(API, REFUSED);
  await page.getByLabel("Question").fill("Anything there?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(banner(page)).toBeVisible();

  await page.unroute(API);
  await banner(page).getByRole("button", { name: "Try now" }).click();
  await expect(banner(page)).toHaveCount(0, { timeout: 5_000 });
});

test("a cut connection to a healthy server is not blamed on the server", async ({ page }) => {
  await openChat(page, "Cut connection");
  const question = `Cut once ${Date.now().toString(36)}?`;

  // Only the chat request dies; /api/health answers, so the server is fine.
  let cut = false;
  await page.route("**/api/chat", (route) => {
    if (route.request().method() === "POST" && !cut) {
      cut = true;
      return route.abort("connectionreset");
    }
    return route.continue();
  });
  await page.getByLabel("Question").fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(page.getByText(/connection to the InfiniAIBook server was cut/)).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.getByLabel("Question")).toHaveValue(question);

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Answer \d+ to "Cut once/)).toBeVisible();
});

test("the home list loads by itself when the server comes back", async ({ page }) => {
  const created = await page.request.post("/api/notebooks", { data: { title: "Back after a restart" } });
  expect(created.ok()).toBeTruthy();

  await page.route(API, REFUSED);
  await page.goto("/");
  await expect(page.getByText("Your notebooks could not be loaded.")).toBeVisible();
  await expect(banner(page)).toBeVisible({ timeout: 10_000 });

  await page.unroute(API);
  await expect(page.getByText("Back after a restart").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Your notebooks could not be loaded.")).toHaveCount(0);
});

test("a failing request to another site does not raise the banner", async ({ page }) => {
  await openChat(page, "No false alarm");
  // A failing request to somewhere else is not about this server.
  const result = await page.evaluate(async () => {
    try {
      await fetch("http://127.0.0.1:9/never");
      return "no error";
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
  expect(result).toBe("Failed to fetch");
  await expect(banner(page)).toHaveCount(0);
});

for (const scheme of ["dark", "light"] as const) {
  test(`the banner has no accessibility violations in the ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await openChat(page, `Banner a11y ${scheme}`);
    await page.route(API, REFUSED);
    await page.getByLabel("Question").fill("Are you there?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(banner(page)).toBeVisible();
    await page.addStyleTag({ content: "*, *::before, *::after { animation: none !important; transition: none !important; }" });
    await page.waitForTimeout(150);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
