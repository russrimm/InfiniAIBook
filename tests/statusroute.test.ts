import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/status/route";
import { request, resetNotebooks, seedNotebook, seedSource } from "./routehelpers";
import type { StatusGroup, StatusItem, StatusReport } from "@/lib/statusreport";

const state = vi.hoisted(() => ({
  provider: "openai" as "openai" | "azure",
  configured: true,
  models: { list: vi.fn() },
}));

vi.mock("@/lib/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai")>();
  return new Proxy(actual, {
    get(target, prop, receiver) {
      if (prop === "PROVIDER") return state.provider;
      if (prop === "providerConfigured") return () => state.configured;
      if (prop === "getClient") return () => ({ models: state.models });
      return Reflect.get(target, prop, receiver);
    },
  });
});

const ENV_KEYS = [
  "AI_API_KEY",
  "OPENAI_API_KEY",
  "AZURE_SPEECH_KEY",
  "AZURE_SPEECH_REGION",
  "INFINIAIBOOK_PASSWORD",
  "INFINIAIBOOK_API_TOKEN",
  "PYTHON_BIN",
  "HYPERFRAMES_BIN",
  "AI_IMAGE_MODEL",
  "AZURE_OPENAI_IMAGE_DEPLOYMENT",
  "AI_TRANSCRIPTION_MODEL",
  "DAILY_BUDGET_USD",
  "AI_MODEL",
  "AI_EMBEDDING_MODEL",
];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

beforeEach(() => {
  resetNotebooks();
  state.provider = "openai";
  state.configured = true;
  state.models.list.mockReset().mockResolvedValue({ data: [{ id: "gpt-4o" }, { id: "text-embedding-3-small" }] });
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.HYPERFRAMES_BIN = "hyperframes-stand-in";
  process.env.PYTHON_BIN = "definitely-not-a-real-python-xyz";
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const get = async (query = "") => {
  const res = await GET(request(`/api/status${query}`));
  expect(res.status).toBe(200);
  return (await res.json()) as StatusReport;
};
const group = (r: StatusReport, id: string): StatusGroup => r.groups.find((g) => g.id === id)!;
const item = (r: StatusReport, id: string): StatusItem =>
  r.groups.flatMap((g) => g.items).find((i) => i.id === id)!;

describe("GET /api/status", () => {
  it("answers at once from settings and the database, with the slow checks marked as pending", async () => {
    const nb = seedNotebook("Garden");
    seedSource(nb, { title: "Beds", chunks: ["24 raised beds in April."], embedding: [1, 0, 0], embedModel: "old-model" });
    process.env.AI_MODEL = "my-chat";
    process.env.AI_EMBEDDING_MODEL = "new-embed";

    const r = await get();
    expect(r.probed).toBe(false);
    expect(group(r, "tools").items.every((i) => i.pending)).toBe(true);
    expect(item(r, "chat").detail).toContain("my-chat");
    expect(item(r, "database").detail).toMatch(/1 notebook, 1 source, 1 searchable passage/);
    // The one stored vector was made by another model than the current one.
    expect(item(r, "embeddings")).toMatchObject({ level: "warn" });
    expect(item(r, "embeddings").detail).toMatch(/1 passage of 1 were embedded with a different model/);
    expect(item(r, "embeddings").fix).toContain("/reembed");
    expect(r.warnings).toBeGreaterThanOrEqual(1);
  });

  it("calls a missing provider a problem and says how to fix it", async () => {
    state.configured = false;
    const r = await get();
    expect(item(r, "provider")).toMatchObject({ level: "problem" });
    expect(item(r, "provider").fix).toMatch(/AZURE_OPENAI_ENDPOINT|AI_PROVIDER/);
    expect(item(r, "provider").fix).toContain(".env.local");
    expect(r.problems).toBeGreaterThanOrEqual(1);
  });

  it("lists optional features as Off with the variable that turns them on, and as OK once set", async () => {
    let r = await get();
    expect(item(r, "transcription")).toMatchObject({ level: "off" });
    expect(item(r, "transcription").fix).toMatch(/AI_TRANSCRIPTION_MODEL/);
    expect(item(r, "speech")).toMatchObject({ level: "off" });
    expect(item(r, "speech").fix).toContain("AZURE_SPEECH_REGION");
    expect(item(r, "video")).toMatchObject({ level: "off" });

    process.env.AI_TRANSCRIPTION_MODEL = "whisper-1";
    process.env.AZURE_SPEECH_REGION = "eastus2";
    process.env.AZURE_SPEECH_KEY = "speech-secret-value-0000";
    r = await get();
    expect(item(r, "transcription")).toMatchObject({ level: "ok" });
    expect(item(r, "speech")).toMatchObject({ level: "ok" });
    expect(item(r, "speech").detail).toContain("eastus2");
  });

  it("shows the daily budget and warns as it is used up", async () => {
    process.env.DAILY_BUDGET_USD = "0";
    expect(item(await get(), "budget")).toMatchObject({ level: "ok" });
    process.env.DAILY_BUDGET_USD = "25";
    const r = await get();
    expect(item(r, "budget").detail).toMatch(/\$0\.00 of \$25\.00/);
  });

  it("never includes a key, a token or the password anywhere in the report", async () => {
    process.env.AI_API_KEY = "sentinel-api-key-1111";
    process.env.OPENAI_API_KEY = "sentinel-openai-key-2222";
    process.env.AZURE_SPEECH_KEY = "sentinel-speech-key-3333";
    process.env.INFINIAIBOOK_PASSWORD = "sentinel-password-4444";
    process.env.INFINIAIBOOK_API_TOKEN = "sentinel-token-5555";
    const quick = JSON.stringify(await get());
    const full = JSON.stringify(await get("?probe=1"));
    for (const secret of ["sentinel-api-key", "sentinel-openai-key", "sentinel-speech-key", "sentinel-password", "sentinel-token"]) {
      expect(quick).not.toContain(secret);
      expect(full).not.toContain(secret);
    }
  });

  describe("with the slow checks", () => {
    it("reports a reachable provider and a missing Python as optional", async () => {
      const r = await get("?probe=1");
      expect(r.probed).toBe(true);
      expect(item(r, "connection")).toMatchObject({ level: "ok" });
      expect(item(r, "connection").detail).toMatch(/lists 2 models/);
      expect(group(r, "tools").items.some((i) => i.pending)).toBe(false);
      expect(item(r, "python")).toMatchObject({ level: "off" });
      expect(item(r, "python").detail).toContain("definitely-not-a-real-python-xyz");
      expect(item(r, "python").fix).toContain("PYTHON_BIN");
      expect(item(r, "ffmpeg")).toMatchObject({ level: "off" });
      expect(item(r, "hyperframes")).toMatchObject({ level: "ok" });
      // The connection row sits right under the provider row.
      const models = group(r, "models").items.map((i) => i.id);
      expect(models.indexOf("connection")).toBe(models.indexOf("provider") + 1);
    });

    it("turns a provider failure into a problem with the reason and a fix", async () => {
      state.models.list.mockRejectedValue(Object.assign(new Error("401 Incorrect API key"), { status: 401 }));
      const r = await get("?probe=1");
      expect(item(r, "connection")).toMatchObject({ level: "problem" });
      expect(item(r, "connection").fix).toContain(".env.local");
      expect(r.problems).toBeGreaterThanOrEqual(1);
    });

    it("does not call the provider when none is set up", async () => {
      state.configured = false;
      const r = await get("?probe=1");
      expect(item(r, "connection")).toMatchObject({ level: "off" });
      expect(state.models.list).not.toHaveBeenCalled();
    });
  });
});
