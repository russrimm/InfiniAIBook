import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deriveJob, startRun, type JobFields } from "@/lib/jobslist";
import { reconcileStalledPodcast } from "@/lib/podcaststore";
import { cancelTrainingRender, readTraining, writeTraining } from "@/lib/trainingbuild";
import { reconcileStalledVideo, setProgress } from "@/lib/videobuild";
import { reconcileStalledClip } from "@/lib/videoclipstore";
import { resetNotebooks, seedArtifact, seedNotebook } from "./routehelpers";

/** What the Jobs list reads: the stored body of one artifact. */
const body = (id: string) =>
  JSON.parse((db.prepare("SELECT content FROM artifacts WHERE id = ?").get(id) as unknown as { content: string }).content) as Record<string, unknown> &
    JobFields;

const jobOf = (id: string, type: string, live = false) =>
  deriveJob({ id, type, title: "T", createdAt: 1, fields: body(id) }, live);

let notebook = "";
beforeEach(() => {
  resetNotebooks();
  notebook = seedNotebook();
});

describe("builds record when and how they ended", () => {
  it("a whiteboard or motion build keeps its start and stamps its end on the final stage", () => {
    const id = seedArtifact(notebook, "video", { progress: { stage: "script", done: 0, total: 3 } }, "Video");
    setProgress(id, { progress: { stage: "artwork", done: 0, total: 3 }, run: startRun(1000) });
    expect(body(id).run).toEqual({ startedAt: 1000 });
    expect(jobOf(id, "video", true)?.state).toBe("running");

    setProgress(id, { progress: { stage: "artwork", done: 2, total: 3 } });
    expect(body(id).run).toEqual({ startedAt: 1000 });

    setProgress(id, { progress: { stage: "done", done: 1, total: 1 } });
    expect(body(id).run).toMatchObject({ startedAt: 1000, outcome: "done", endedAt: expect.any(Number) });
    expect(jobOf(id, "video")?.state).toBe("done");

    setProgress(id, { progress: { stage: "artwork", done: 0, total: 3 }, run: startRun(2000) });
    expect(body(id).run).toEqual({ startedAt: 2000 });
    setProgress(id, { progress: { stage: "failed", done: 0, total: 3, note: "The image service is busy." } });
    expect(body(id).run).toMatchObject({ startedAt: 2000, outcome: "failed" });
    expect(jobOf(id, "video")).toMatchObject({ state: "failed", message: "The image service is busy." });

    setProgress(id, { progress: { stage: "cancelled", done: 0, total: 3 } });
    expect(body(id).run).toMatchObject({ outcome: "cancelled" });
  });

  it("a stalled whiteboard build is marked interrupted for good", () => {
    const id = seedArtifact(
      notebook,
      "video",
      { run: { startedAt: 1 }, heartbeatAt: Date.now() - 10 * 60_000, progress: { stage: "narration", done: 1, total: 3 } },
      "Video",
    );
    expect(reconcileStalledVideo(id)).toBe(true);
    expect(body(id).run).toMatchObject({ startedAt: 1, outcome: "interrupted" });
    expect((body(id).progress as { stage: string }).stage).toBe("failed");
    expect(jobOf(id, "video")?.state).toBe("interrupted");
  });

  it("a training render records its start, its end, a cancel, and a refused submission", () => {
    const id = seedArtifact(
      notebook,
      "training",
      { title: "T", sections: [{ title: "a", text: "hello" }], progress: { stage: "transcript" } },
      "Training",
    );
    writeTraining(id, { run: startRun(5000), progress: { stage: "submitting" } as never });
    expect(readTraining(id)!.run).toEqual({ startedAt: 5000 });
    expect(jobOf(id, "training")?.state).toBe("running");

    writeTraining(id, { progress: { stage: "done" } as never });
    expect(readTraining(id)!.run).toMatchObject({ startedAt: 5000, outcome: "done" });

    writeTraining(id, { run: startRun(6000), progress: { stage: "rendering" } as never });
    expect(cancelTrainingRender(id)).toBe(true);
    expect(readTraining(id)!.run).toMatchObject({ startedAt: 6000, outcome: "cancelled" });
    expect(jobOf(id, "training")).toMatchObject({ state: "cancelled", message: expect.stringContaining("Render cancelled") });

    writeTraining(id, { run: startRun(7000), progress: { stage: "rendering" } as never });
    writeTraining(id, { progress: { stage: "failed", note: "Azure Speech refused the job." } as never });
    expect(jobOf(id, "training")).toMatchObject({ state: "failed", message: "Azure Speech refused the job." });
  });

  it("a narration that died with its process is marked interrupted, keeping its script", () => {
    const id = seedArtifact(
      notebook,
      "podcast",
      { title: "Episode", stage: "narrating", narratingAt: Date.now() - 30 * 60_000, run: { startedAt: 9 }, turns: [] },
      "Episode",
    );
    expect(reconcileStalledPodcast(id)).toBe(true);
    expect(body(id).run).toMatchObject({ startedAt: 9, outcome: "interrupted" });
    expect(jobOf(id, "podcast")?.state).toBe("interrupted");
  });

  it("a clip run that died with its process is marked interrupted, with the clips that had finished kept", () => {
    const id = seedArtifact(
      notebook,
      "clip",
      {
        title: "Clips",
        createdAt: 1,
        run: { startedAt: 1 },
        clips: [
          { index: 0, prompt: "a", variant: 1, status: "completed" },
          { index: 1, prompt: "b", variant: 1, status: "in_progress" },
        ],
        progress: { stage: "generating", done: 1, failed: 0, total: 2 },
      },
      "Clips",
    );
    reconcileStalledClip(id);
    expect(body(id).run).toMatchObject({ startedAt: 1, outcome: "interrupted" });
    const job = jobOf(id, "clip")!;
    expect(job.state).toBe("interrupted");
    expect(job.message).toContain("1 of 2 clips finished");
  });
});
