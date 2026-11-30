import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listJobs } from "@/app/api/notebooks/[id]/jobs/route";
import { proxy } from "@/proxy";
import { endJob, startJob } from "@/lib/jobs";
import { idCtx, request, resetNotebooks, seedArtifact, seedNotebook } from "./routehelpers";

const mocks = vi.hoisted(() => ({ resume: vi.fn() }));

// A real resume would start watching an Azure render that does not exist.
vi.mock("@/lib/trainingbuild", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/trainingbuild")>()),
  resumeStalledTrainings: mocks.resume,
}));

const registered: [string, AbortSignal][] = [];
const register = (id: string) => void registered.push([id, startJob(id)]);

beforeEach(() => {
  resetNotebooks();
  vi.clearAllMocks();
});

afterEach(() => {
  for (const [id, signal] of registered.splice(0)) endJob(id, signal);
  delete process.env.INFINIAIBOOK_PASSWORD;
});

const jobs = async (notebookId: string) => (await (await listJobs(request("/x"), idCtx(notebookId))).json()) as {
  jobs: { id: string; kind: string; state: string; title: string; message?: string; step?: string }[];
  running: number;
  serverTime: number;
};

describe("GET /api/notebooks/[id]/jobs", () => {
  it("returns 404 for an unknown notebook", async () => {
    const res = await listJobs(request("/x"), idCtx("missing"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("returns an empty list, a count and the server's clock for a notebook with no builds", async () => {
    const id = seedNotebook();
    seedArtifact(id, "report", { title: "A report", markdown: "x" }, "A report");
    const before = Date.now();
    const body = await jobs(id);
    expect(body.jobs).toEqual([]);
    expect(body.running).toBe(0);
    expect(body.serverTime).toBeGreaterThanOrEqual(before);
  });

  it("lists running, interrupted and finished builds of this notebook, newest first, and nothing else", async () => {
    const id = seedNotebook();
    const other = seedNotebook("Another");
    const now = Date.now();
    const live = seedArtifact(
      id,
      "video",
      { run: { startedAt: now - 60_000 }, heartbeatAt: now, progress: { stage: "artwork", done: 2, total: 4 } },
      "Whiteboard walk-through",
    );
    register(live);
    const dead = seedArtifact(id, "motion", { heartbeatAt: now - 5000, progress: { stage: "narration", done: 1, total: 4 } }, "Motion explainer");
    const done = seedArtifact(
      id,
      "training",
      { run: { startedAt: now - 300_000, endedAt: now - 120_000, outcome: "done" }, renderedAt: now - 120_000, progress: { stage: "done" } },
      "Onboarding training",
    );
    seedArtifact(id, "video", { progress: { stage: "script", done: 0, total: 4 } }, "Waiting for review");
    seedArtifact(other, "video", { progress: { stage: "artwork", done: 0, total: 4 } }, "Someone else's");

    const body = await jobs(id);
    expect(body.jobs.map((j) => [j.id, j.state])).toEqual([
      [live, "running"],
      [dead, "interrupted"],
      [done, "done"],
    ]);
    expect(body.running).toBe(1);
    expect(body.jobs[0]).toMatchObject({ kind: "video", title: "Whiteboard walk-through", step: "Drawing the scenes (2 of 4)" });
  });

  it("reads audio narration and video clips from their own fields", async () => {
    const id = seedNotebook();
    const now = Date.now();
    const narrating = seedArtifact(id, "podcast", { stage: "narrating", narratingAt: now - 1000, run: { startedAt: now - 1000 }, turns: [{ text: "secret script" }] }, "Episode");
    register(narrating);
    const clip = seedArtifact(
      id,
      "clip",
      {
        createdAt: now - 20_000,
        run: { startedAt: now - 20_000 },
        progress: { stage: "generating", done: 0, failed: 0, total: 2 },
        clips: [
          { index: 0, prompt: "a private prompt", status: "in_progress", progress: 50 },
          { index: 1, prompt: "another", status: "queued" },
        ],
      },
      "Two clips",
    );
    const body = await jobs(id);
    expect(body.jobs.find((j) => j.id === narrating)).toMatchObject({ kind: "podcast", state: "running", step: "Recording the voices" });
    expect(body.jobs.find((j) => j.id === clip)).toMatchObject({ kind: "clip", state: "interrupted" });
  });

  it("returns only what the list shows: no bodies, prompts, scripts or file paths", async () => {
    const id = seedNotebook();
    seedArtifact(
      id,
      "video",
      {
        plan: { scenes: [{ narration: "SECRET NARRATION" }] },
        progress: { stage: "failed", done: 0, total: 1, note: "ffmpeg could not read C:\\Users\\russ\\AppData\\data\\video\\scene-01.png" },
        heartbeatAt: Date.now(),
      },
      "Broken",
    );
    const res = await listJobs(request("/x"), idCtx(id));
    const text = await res.text();
    expect(text).not.toContain("SECRET NARRATION");
    expect(text).not.toContain("AppData");
    const [job] = (JSON.parse(text) as { jobs: Record<string, unknown>[] }).jobs;
    expect(Object.keys(job).sort()).toEqual(["finishedAt", "id", "kind", "message", "retry", "startedAt", "state", "title"]);
    expect(job.retry).toBe("again");
    expect(job.message).toBe("ffmpeg could not read …");
  });

  it("skips a row whose body is not valid JSON instead of failing the list", async () => {
    const id = seedNotebook();
    seedArtifact(id, "video", "not json at all", "Corrupt");
    seedArtifact(id, "video", { heartbeatAt: Date.now(), progress: { stage: "cancelled", done: 0, total: 2 } }, "Fine");
    const body = await jobs(id);
    expect(body.jobs.map((j) => j.title)).toEqual(["Fine"]);
  });

  it("lets a render at Azure carry on after a restart by resuming stalled ones for this notebook", async () => {
    const id = seedNotebook();
    await jobs(id);
    expect(mocks.resume).toHaveBeenCalledWith(id);
  });
});

describe("the jobs endpoint behind the access checks", () => {
  const call = (headers: Record<string, string> = {}) =>
    proxy(new NextRequest("http://localhost:3000/api/notebooks/abc/jobs", { headers: { host: "localhost:3000", ...headers } }));

  it("needs the sign-in when a password is set", async () => {
    process.env.INFINIAIBOOK_PASSWORD = "correct horse battery staple";
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "auth" });
  });

  it("refuses a read another site started", async () => {
    const res = await call({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" });
    expect(res.status).toBe(403);
  });

  it("answers an ordinary same-origin read", async () => {
    const res = await call({ "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" });
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});
