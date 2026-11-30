import { expect, test } from "@playwright/test";

// Throwaway: proves the aggregate e2e check fails when a shard fails.
test("forced failure", async () => {
  expect(1).toBe(2);
});

