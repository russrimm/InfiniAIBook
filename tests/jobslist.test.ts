import { describe, expect, it } from "vitest";
import {
  deriveJob,
  endRun,
  formatAgo,
  formatElapsed,
  jobKey,
  plainMessage,
  pollDelay,
  recentJobs,
  runningCount,
  startRun,
  type JobEntry,
  type JobFields,
} from "@/lib/jobslist";

const T = 1_700_000_000_000;
const row = (type: string, fields: JobFields, over: Partial<{ id: string; title: string; createdAt: number }> = {}) => ({
  id: over.id ?? "job-1",
  type,
  title: over.title ?? "My video",
  createdAt: over.createdAt ?? T,
  fields,
});

describe("deriveJob: whiteboard and motion videos", () => {
  it.each(["video", "motion"])("reports a %s that is being built, with the step and a percent", (type) => {
    const job = deriveJob(
      row(type, { run: { startedAt: T + 1000 }, progress: { stage: "artwork", done: 3, total: 6 } }),
      true,
    )!;
    expect(job).toMatchObject({ kind: type, state: "running", startedAt: T + 1000, step: "Drawing the scenes (3 of 6)", percent: 28 });
    expect(job.finishedAt).toBeUndefined();
  });

  it("moves through narration and rendering, using the motion renderer's own percent", () => {
    expect(deriveJob(row("video", { progress: { stage: "narration", done: 2, total: 4 } }), true)).toMatchObject({
      step: "Recording the narration (2 of 4)",
      percent: 63,
    });
    expect(deriveJob(row("motion", { progress: { stage: "rendering", done: 50, total: 100 } }), true)).toMatchObject({
      step: "Putting the video together (50%)",
      percent: 85,
    });
    expect(deriveJob(row("video", { progress: { stage: "rendering", done: 0, total: 1 } }), true)).toMatchObject({
      step: "Putting the video together",
    });
  });

  it("says interrupted, not running, when the row claims a build that this process no longer has", () => {
    const job = deriveJob(row("video", { heartbeatAt: T + 5000, progress: { stage: "narration", done: 1, total: 4 } }), false)!;
    expect(job.state).toBe("interrupted");
    expect(job.finishedAt).toBe(T + 5000);
    expect(job.message).toContain("server restarted");
    expect(job.percent).toBeUndefined();
  });

  it("keeps saying interrupted after the stall check has marked the row failed", () => {
    const job = deriveJob(
      row("video", {
        run: { startedAt: T, endedAt: T + 90_000, outcome: "interrupted" },
        progress: { stage: "failed", done: 0, total: 4, note: "The build stopped before it finished — usually because the server restarted. Generate the video again to retry." },
      }),
      false,
    )!;
    expect(job).toMatchObject({ state: "interrupted", finishedAt: T + 90_000 });
  });

  it("reports done, failed with the stored reason, and cancelled", () => {
    const done = deriveJob(row("video", { run: { startedAt: T, endedAt: T + 4000, outcome: "done" }, progress: { stage: "done", done: 1, total: 1, note: "The music could not be mixed in." } }), false)!;
    expect(done).toMatchObject({ state: "done", finishedAt: T + 4000, message: "The music could not be mixed in." });
    const failed = deriveJob(row("video", { progress: { stage: "failed", done: 0, total: 3, note: "The image service refused the request." }, heartbeatAt: T + 9 }), false)!;
    expect(failed).toMatchObject({ state: "failed", message: "The image service refused the request." });
    const cancelled = deriveJob(row("motion", { progress: { stage: "cancelled", done: 0, total: 3 } }), false)!;
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.message).toMatch(/cancelled/i);
  });

  it("is not a job while the script waits for review", () => {
    expect(deriveJob(row("video", { progress: { stage: "script", done: 0, total: 6 } }), false)).toBeNull();
    expect(deriveJob(row("video", {}), false)).toBeNull();
  });
});

describe("deriveJob: training videos", () => {
  it("shows presenter clips and the compose percent while rendering", () => {
    const clips = [{ status: "done" }, { status: "cached" }, { status: "rendering" }, { status: "pending" }];
    expect(deriveJob(row("training", { run: { startedAt: T }, progress: { stage: "rendering", clips } }), false)).toMatchObject({
      state: "running",
      step: "Rendering the presenter clips (2 of 4)",
      percent: 33,
    });
    expect(deriveJob(row("training", { progress: { stage: "composing", renderPct: 50 } }), false)).toMatchObject({
      state: "running",
      step: "Putting the video together (50%)",
      percent: 80,
    });
  });

  it("keeps a render at Azure running after a restart, because the next read re-attaches to it", () => {
    expect(deriveJob(row("training", { progress: { stage: "submitted" } }), false)?.state).toBe("running");
  });

  it("carries a wait note as detail", () => {
    const job = deriveJob(row("training", { progress: { stage: "submitting", note: "Azure Speech is rate limiting new avatar jobs." } }), false)!;
    expect(job.detail).toBe("Azure Speech is rate limiting new avatar jobs.");
  });

  it("reports a finished render, a failed one, and a cancel that returned the video to its transcript", () => {
    const done = deriveJob(row("training", { run: { startedAt: T, endedAt: T + 60_000, outcome: "done" }, renderedAt: T + 59_000, progress: { stage: "done" } }), false)!;
    expect(done).toMatchObject({ state: "done", finishedAt: T + 60_000 });
    const failed = deriveJob(row("training", { run: { startedAt: T, endedAt: T + 100, outcome: "failed" }, progress: { stage: "failed", note: "Azure did not finish the render within 90 minutes. Try again." } }), false)!;
    expect(failed).toMatchObject({ state: "failed", message: "Azure did not finish the render within 90 minutes. Try again." });
    const cancelled = deriveJob(row("training", { run: { startedAt: T, endedAt: T + 100, outcome: "cancelled" }, progress: { stage: "transcript", note: "Render cancelled. Nothing more will be charged for it; render again when you are ready." } }), false)!;
    expect(cancelled).toMatchObject({ state: "cancelled", message: expect.stringContaining("Render cancelled") });
  });

  it("reports a refused submission on a video that already had a render as failed, not done", () => {
    const job = deriveJob(
      row("training", { run: { startedAt: T, endedAt: T + 50, outcome: "failed" }, renderedAt: T - 1000, progress: { stage: "done", note: "Azure Speech is not configured." } }),
      false,
    )!;
    expect(job.state).toBe("failed");
  });

  it("is not a job when it was never rendered", () => {
    expect(deriveJob(row("training", { progress: { stage: "transcript" } }), false)).toBeNull();
  });
});

describe("deriveJob: audio overviews", () => {
  it("is running while narrating and registered, interrupted when not", () => {
    const fields = { stage: "narrating", narratingAt: T + 10, run: { startedAt: T + 10 } };
    expect(deriveJob(row("podcast", fields), true)).toMatchObject({ state: "running", step: "Recording the voices", startedAt: T + 10 });
    expect(deriveJob(row("podcast", fields), false)).toMatchObject({ state: "interrupted" });
  });

  it("uses the run record for how a narration ended", () => {
    const base = { stage: "script", run: { startedAt: T, endedAt: T + 30_000 } };
    expect(deriveJob(row("podcast", { ...base, run: { ...base.run, outcome: "failed" }, note: "The speech service is busy." }), false)).toMatchObject({
      state: "failed",
      message: "The speech service is busy.",
    });
    expect(deriveJob(row("podcast", { ...base, run: { ...base.run, outcome: "cancelled" } }), false)?.state).toBe("cancelled");
    expect(deriveJob(row("podcast", { ...base, run: { ...base.run, outcome: "interrupted" } }), false)?.state).toBe("interrupted");
    expect(deriveJob(row("podcast", { stage: "done", run: { ...base.run, outcome: "done" } }), false)).toMatchObject({ state: "done", finishedAt: T + 30_000 });
  });

  it("is not a job for an overview that was only scripted, or narrated before runs were recorded", () => {
    expect(deriveJob(row("podcast", { stage: "script" }), false)).toBeNull();
    expect(deriveJob(row("podcast", { stage: "done" }), false)).toBeNull();
  });
});

describe("deriveJob: video clips", () => {
  const clips = (...status: string[]) => status.map((s) => ({ status: s, ...(s === "in_progress" ? { progress: 40, note: "Waiting to retry." } : {}) }));

  it("shows how many clips are ready and the average progress", () => {
    const job = deriveJob(
      row("clip", { createdAt: T + 7, progress: { stage: "generating", done: 1, total: 3 }, clips: clips("completed", "in_progress", "queued") }),
      true,
    )!;
    expect(job).toMatchObject({ state: "running", startedAt: T + 7, step: "1 of 3 clips ready", percent: 47, detail: "Waiting to retry." });
  });

  it("is interrupted when it claims to be generating but nothing is running", () => {
    expect(deriveJob(row("clip", { progress: { stage: "generating", total: 2 }, clips: clips("queued", "queued") }), false)?.state).toBe("interrupted");
  });

  it("mentions the clips that finished when the restart came part way", () => {
    const job = deriveJob(
      row("clip", { run: { startedAt: T, endedAt: T + 99, outcome: "interrupted" }, progress: { stage: "partial", total: 3 }, clips: clips("completed", "failed", "failed") }),
      false,
    )!;
    expect(job.state).toBe("interrupted");
    expect(job.message).toContain("1 of 3 clips finished");
  });

  it("calls a partly successful run done and says what did not make it", () => {
    const job = deriveJob(
      row("clip", { run: { startedAt: T, endedAt: T + 5, outcome: "done" }, progress: { stage: "partial", total: 2 }, clips: [{ status: "completed" }, { status: "failed", error: "The prompt was refused." }] }),
      false,
    )!;
    expect(job).toMatchObject({ state: "done", message: "1 of 2 clips finished; 1 did not. The prompt was refused." });
  });

  it("reports failed with the first error, and cancelled", () => {
    expect(deriveJob(row("clip", { progress: { stage: "failed", total: 1 }, clips: [{ status: "failed", error: "Quota exceeded." }] }), false)).toMatchObject({ state: "failed", message: "Quota exceeded." });
    expect(deriveJob(row("clip", { progress: { stage: "cancelled", total: 1 }, clips: clips("cancelled") }), false)?.state).toBe("cancelled");
  });
});

describe("deriveJob: other artifacts", () => {
  it("ignores formats that are not long builds", () => {
    expect(deriveJob(row("report", { progress: { stage: "rendering" } }), true)).toBeNull();
  });
});

describe("deriveJob: what Retry does", () => {
  const failedVideo = (fields: JobFields = {}) => row("video", { progress: { stage: "failed", done: 0, total: 3 }, ...fields });

  it("replays a whiteboard or motion video that still has its script, and opens one that does not", () => {
    expect(deriveJob(failedVideo({ hasPlan: true }), false)?.retry).toBe("again");
    expect(deriveJob(row("motion", { hasPlan: true, progress: { stage: "artwork" } }), false)).toMatchObject({ state: "interrupted", retry: "again" });
    expect(deriveJob(failedVideo({ hasPlan: false }), false)?.retry).toBe("open");
    expect(deriveJob(failedVideo(), false)?.retry).toBe("open");
  });

  it("replays an audio overview, opens a training video, and replays clips unless they start from a picture", () => {
    expect(deriveJob(row("podcast", { stage: "script", run: { startedAt: 1, outcome: "failed" } }), false)?.retry).toBe("again");
    expect(deriveJob(row("training", { progress: { stage: "failed" } }), false)?.retry).toBe("open");
    const clip = (options: JobFields["options"]) =>
      row("clip", { options, progress: { stage: "failed", total: 1 }, clips: [{ status: "failed", error: "No." }] });
    expect(deriveJob(clip({}), false)?.retry).toBe("again");
    expect(deriveJob(clip({ reference: true }), false)?.retry).toBe("open");
  });

  it("offers Retry only for a job that failed or was interrupted", () => {
    expect(deriveJob(row("video", { hasPlan: true, progress: { stage: "done", done: 1, total: 1 } }), false)?.retry).toBeUndefined();
    expect(deriveJob(row("video", { hasPlan: true, progress: { stage: "cancelled", done: 0, total: 3 } }), false)?.retry).toBeUndefined();
    expect(deriveJob(row("video", { hasPlan: true, progress: { stage: "narration", done: 1, total: 3 } }), true)?.retry).toBeUndefined();
  });
});

describe("plainMessage", () => {
  it("keeps a plain sentence, collapses whitespace and shortens long text", () => {
    expect(plainMessage("  Quota\n exceeded.  ")).toBe("Quota exceeded.");
    expect(plainMessage("x".repeat(400))!.length).toBe(280);
    expect(plainMessage("   ")).toBeUndefined();
    expect(plainMessage(42)).toBeUndefined();
  });

  it("removes file system paths, keys and tokens", () => {
    expect(plainMessage("ffmpeg failed on C:\\Users\\russ\\AppData\\data\\video\\scene-01.png")).toBe("ffmpeg failed on …");
    expect(plainMessage("Could not write /app/.data/video/work/abc/out.mp4 now")).toBe("Could not write … now");
    expect(plainMessage("401 with Bearer abc.def-123 sent")).toBe("401 with Bearer … sent");
    expect(plainMessage("bad api-key: 0123456789abcdef")).toBe("bad api-key …");
    expect(plainMessage("rejected sk-abcdefghijklmnop1234")).toBe("rejected …");
  });
});

describe("recentJobs", () => {
  const job = (id: string, state: JobEntry["state"], startedAt: number, finishedAt?: number): JobEntry => ({
    id,
    kind: "video",
    title: id,
    state,
    startedAt,
    ...(finishedAt === undefined ? {} : { finishedAt }),
  });
  const NOW = T + 48 * 3_600_000;

  it("lists running jobs first, then the most recently finished, and drops what ended over a day ago", () => {
    const jobs = recentJobs(
      [
        job("old", "done", NOW - 30 * 3_600_000, NOW - 29 * 3_600_000),
        job("done-new", "done", NOW - 3_600_000, NOW - 600_000),
        job("running-old", "running", NOW - 7_200_000),
        job("failed", "failed", NOW - 2_000_000, NOW - 1_000_000),
        job("running-new", "running", NOW - 60_000),
      ],
      NOW,
    );
    expect(jobs.map((j) => j.id)).toEqual(["running-new", "running-old", "done-new", "failed"]);
    expect(runningCount(jobs)).toBe(2);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 50 }, (_, i) => job(`j${i}`, "done", NOW - 1000 - i, NOW - 500 - i));
    expect(recentJobs(many, NOW)).toHaveLength(30);
    expect(recentJobs(many, NOW, { limit: 5 })).toHaveLength(5);
  });
});

describe("run records", () => {
  it("starts clean and keeps the start when it ends", () => {
    expect(startRun(T)).toEqual({ startedAt: T });
    expect(endRun({ startedAt: T }, "failed", T + 9)).toEqual({ startedAt: T, endedAt: T + 9, outcome: "failed" });
    expect(endRun(undefined, "done", T + 9)).toEqual({ startedAt: T + 9, endedAt: T + 9, outcome: "done" });
  });
});

describe("helpers", () => {
  it("makes a key per outcome, so a rerun is a new one", () => {
    const first = { id: "a", state: "done" as const, startedAt: 1, finishedAt: 5 };
    expect(jobKey(first)).toBe("a:done:5");
    expect(jobKey({ ...first, finishedAt: 9 })).not.toBe(jobKey(first));
    expect(jobKey({ id: "a", state: "running", startedAt: 7 })).toBe("a:running:7");
  });

  it("eases the polling off from three to ten seconds", () => {
    expect(pollDelay(0)).toBe(3000);
    expect(pollDelay(1)).toBe(3750);
    expect(pollDelay(3)).toBeGreaterThan(pollDelay(2));
    expect(pollDelay(50)).toBe(10_000);
    expect(pollDelay(-4)).toBe(3000);
  });

  it("formats elapsed time and age", () => {
    expect(formatElapsed(0)).toBe("0 s");
    expect(formatElapsed(45_000)).toBe("45 s");
    expect(formatElapsed(192_000)).toBe("3 min 12 s");
    expect(formatElapsed(3_900_000)).toBe("1 h 05 min");
    expect(formatAgo(10_000)).toBe("just now");
    expect(formatAgo(5 * 60_000)).toBe("5 min ago");
    expect(formatAgo(3 * 3_600_000)).toBe("3 h ago");
    expect(formatAgo(49 * 3_600_000)).toBe("2 days ago");
  });
});
