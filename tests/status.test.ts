import { beforeEach, describe, expect, it } from "vitest";
import { clearRecentErrors, recentServerErrors, recordServerError, redactSecrets } from "@/lib/errorlog";
import { fail } from "@/lib/http";
import { formatBytes, formatDuration, nodeAtLeast } from "@/lib/status";
import { countIssues, levelWord, reportText, type StatusReport } from "@/lib/statusreport";

describe("formatting", () => {
  it("writes sizes and durations a person can read", () => {
    expect(formatBytes(0)).toBe("0 bytes");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 ** 2)).toBe("5.0 MB");
    expect(formatBytes(120 * 1024 ** 2)).toBe("120 MB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GB");
    expect(formatBytes(-1)).toBe("unknown");
    expect(formatDuration(5)).toBe("5 s");
    expect(formatDuration(125)).toBe("2 min");
    expect(formatDuration(3 * 3600 + 12 * 60)).toBe("3 h 12 min");
    expect(formatDuration(3 * 86400 + 5 * 3600)).toBe("3 days 5 h");
  });

  it("compares Node versions against the minimum", () => {
    expect(nodeAtLeast("22.13.0")).toBe(true);
    expect(nodeAtLeast("22.13.1")).toBe(true);
    expect(nodeAtLeast("24.0.0")).toBe(true);
    expect(nodeAtLeast("22.12.9")).toBe(false);
    expect(nodeAtLeast("20.19.0")).toBe(false);
    expect(nodeAtLeast("22")).toBe(false);
  });
});

describe("the report", () => {
  const report: StatusReport = {
    generatedAt: Date.UTC(2026, 10, 29, 12, 0, 0),
    probed: true,
    problems: 0,
    warnings: 0,
    recentErrors: [{ at: Date.UTC(2026, 10, 29, 11, 59, 0), status: 502, message: "The provider could not be reached." }],
    groups: [
      {
        id: "models",
        title: "Models",
        items: [
          { id: "provider", label: "Model provider", level: "ok", detail: "Azure OpenAI at example.openai.azure.com." },
          { id: "embeddings", label: "Embedding model", level: "warn", detail: "12 passages are stale.", fix: "Re-embed." },
          { id: "connection", label: "Connection", level: "problem", detail: "Unreachable.", fix: "Check the endpoint." },
          { id: "image", label: "Image model", level: "off", detail: "Not set." },
          { id: "python", label: "Python", level: "off", detail: "Checking…", pending: true },
        ],
      },
    ],
  };

  it("counts problems and warnings, and ignores checks that are still running", () => {
    expect(countIssues(report.groups)).toEqual({ problems: 1, warnings: 1 });
    expect(levelWord("ok")).toBe("OK");
    expect(levelWord("off")).toBe("Off");
  });

  it("writes plain text with each fix under its item", () => {
    const text = reportText(report);
    expect(text).toContain("InfiniAIBook status, 2026-11-29T12:00:00.000Z");
    expect(text).toContain("MODELS");
    expect(text).toContain("[OK] Model provider: Azure OpenAI at example.openai.azure.com.");
    expect(text).toContain("[Check] Embedding model: 12 passages are stale.\n      Fix: Re-embed.");
    expect(text).toContain("[Problem] Connection: Unreachable.");
    expect(text).toContain("[...] Python: Checking…");
    expect(text).toContain("RECENT ERRORS");
    expect(text).toContain("(502) The provider could not be reached.");
  });
});

describe("recent errors", () => {
  beforeEach(() => clearRecentErrors());

  it("keeps the newest few, newest first", () => {
    for (let i = 1; i <= 25; i++) recordServerError(500, `failure ${i}`, i);
    const kept = recentServerErrors(100);
    expect(kept).toHaveLength(20);
    expect(kept[0].message).toBe("failure 25");
    expect(recentServerErrors(3).map((e) => e.message)).toEqual(["failure 25", "failure 24", "failure 23"]);
  });

  it("hides keys and tokens that a provider's error text may repeat", () => {
    expect(redactSecrets("Incorrect API key provided: sk-proj-abcdefghijklmnop1234")).not.toMatch(/abcdefghijklmnop/);
    expect(redactSecrets("401 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig")).toBe("401 Authorization: Bearer [hidden]");
    expect(redactSecrets("request failed: api-key=0123456789abcdef0123")).toBe("request failed: api-key=[hidden]");
    expect(redactSecrets("The deployment gpt-4o was not found")).toBe("The deployment gpt-4o was not found");
  });

  it("is filled by the error responses the API sends", async () => {
    const res = fail(new Error("Database is locked, Bearer abcdefgh12345678"));
    expect(res.status).toBe(500);
    const [latest] = recentServerErrors(1);
    expect(latest).toMatchObject({ status: 500, message: "Database is locked, Bearer [hidden]" });

    fail(Object.assign(new Error("401"), { status: 401 }));
    // Cancelled work and bad requests are not failures worth listing.
    const before = recentServerErrors(100).length;
    fail(Object.assign(new Error("stopped"), { name: "AbortError" }));
    expect(recentServerErrors(100)).toHaveLength(before);
  });

  it("ignores empty messages", () => {
    recordServerError(500, "   ");
    expect(recentServerErrors()).toEqual([]);
  });
});
