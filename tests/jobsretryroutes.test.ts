import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as renderPOST } from "@/app/api/video/[id]/render/route";
import { POST as narratePOST } from "@/app/api/podcast/[id]/narrate/route";
import { db } from "@/lib/db";
import { endJob, startJob } from "@/lib/jobs";
import { idCtx, request, resetNotebooks, seedArtifact, seedNotebook } from "./routehelpers";

const mocks = vi.hoisted(() => ({ buildVideo: vi.fn(), synthesizeDialogue: vi.fn() }));

// Nothing here may reach an image or speech service.
vi.mock("@/lib/videobuild", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/videobuild")>()),
  buildVideo: mocks.buildVideo,
}));
vi.mock("@/lib/speech", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/speech")>()),
  synthesizeDialogue: mocks.synthesizeDialogue,
}));

const registered: [string, AbortSignal][] = [];
const register = (id: string) => void registered.push([id, startJob(id)]);

beforeEach(() => {
  resetNotebooks();
  vi.clearAllMocks();
  mocks.buildVideo.mockResolvedValue(undefined);
  mocks.synthesizeDialogue.mockRejectedValue(new Error("The speech service is busy."));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  for (const [id, signal] of registered.splice(0)) endJob(id, signal);
});

const bodyOf = (id: string) =>
  JSON.parse((db.prepare("SELECT content FROM artifacts WHERE id = ?").get(id) as unknown as { content: string }).content) as Record<string, unknown>;

describe("starting a whiteboard video again after a restart", () => {
  const seedBuilding = () =>
    seedArtifact(
      seedNotebook(),
      "video",
      {
        plan: { scenes: [{ title: "One", caption: "c", narration: "n", imagePrompt: "p" }] },
        voice: "Ava",
        heartbeatAt: Date.now(),
        progress: { stage: "artwork", done: 1, total: 1 },
      },
      "Video",
    );

  it("starts a build whose row still says it is running when nothing is running it", async () => {
    const id = seedBuilding();
    const res = await renderPOST(request(`/api/video/${id}/render`, "POST"), idCtx(id));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(mocks.buildVideo).toHaveBeenCalledTimes(1));
    expect(bodyOf(id).run).toMatchObject({ startedAt: expect.any(Number) });
    expect((bodyOf(id).run as { outcome?: string }).outcome).toBeUndefined();
  });

  it("still refuses to start a second build while one is really running", async () => {
    const id = seedBuilding();
    register(id);
    const res = await renderPOST(request(`/api/video/${id}/render`, "POST"), idCtx(id));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This video is already being built." });
    expect(mocks.buildVideo).not.toHaveBeenCalled();
  });
});

describe("narrating an audio overview again after a restart", () => {
  const seedNarrating = () =>
    seedArtifact(
      seedNotebook(),
      "podcast",
      {
        title: "Episode",
        stage: "narrating",
        narratingAt: Date.now(),
        run: { startedAt: Date.now() - 1000 },
        turns: [{ speaker: "a", text: "Hello there.", at: 0 }],
        voices: { a: "Ava", b: "Andrew" },
      },
      "Episode",
    );

  it("lets a narration that nothing is running start again, and records how that ended", async () => {
    const id = seedNarrating();
    const res = await narratePOST(request(`/api/podcast/${id}/narrate`, "POST"), idCtx(id));
    expect(res.status).not.toBe(409);
    expect(mocks.synthesizeDialogue).toHaveBeenCalledTimes(1);
    expect(bodyOf(id).run).toMatchObject({ outcome: "failed" });
    expect(bodyOf(id).note).toBe("The speech service is busy.");
  });

  it("still refuses while a narration is really running", async () => {
    const id = seedNarrating();
    register(id);
    const res = await narratePOST(request(`/api/podcast/${id}/narrate`, "POST"), idCtx(id));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This overview is already being narrated." });
    expect(mocks.synthesizeDialogue).not.toHaveBeenCalled();
  });
});
