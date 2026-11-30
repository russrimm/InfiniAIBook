import { describe, expect, it } from "vitest";
import { jobsTitle, nextNotices, noticeText, type NoticeMemory } from "@/lib/jobsnotify";
import { jobKey, type JobEntry } from "@/lib/jobslist";

const job = (id: string, state: JobEntry["state"], over: Partial<JobEntry> = {}): JobEntry => ({
  id,
  kind: "training",
  title: `Title ${id}`,
  state,
  startedAt: 1000,
  ...(state === "running" ? {} : { finishedAt: 5000 }),
  ...over,
});

const nobody = () => false;

describe("nextNotices", () => {
  it("announces nothing the first time a notebook is looked at, and remembers what it saw", () => {
    const jobs = [job("a", "done"), job("b", "failed"), job("c", "running")];
    const { notices, memory } = nextNotices(null, jobs, nobody);
    expect(notices).toEqual([]);
    expect(memory.running).toEqual(["c"]);
    expect(memory.seen).toEqual([jobKey(jobs[0]), jobKey(jobs[1])]);
  });

  it("announces a job that was running and has ended, once", () => {
    let memory: NoticeMemory = nextNotices(null, [job("a", "running")], nobody).memory;
    const ended = [job("a", "done")];
    const first = nextNotices(memory, ended, nobody);
    expect(first.notices.map((n) => n.job.id)).toEqual(["a"]);
    expect(first.notices[0].key).toBe(jobKey(ended[0]));
    memory = first.memory;
    // The next poll, a reload and a second tab all see the same list and say nothing.
    expect(nextNotices(memory, ended, nobody).notices).toEqual([]);
    expect(nextNotices(memory, [...ended], nobody).notices).toEqual([]);
  });

  it("announces a job that ended while the page was closed, because it was running when it was last seen", () => {
    const remembered: NoticeMemory = { seen: [], running: ["a"] };
    expect(nextNotices(remembered, [job("a", "done")], nobody).notices).toHaveLength(1);
  });

  it("keeps history quiet: an ended job that was never seen running is not news", () => {
    const remembered: NoticeMemory = { seen: [], running: [] };
    expect(nextNotices(remembered, [job("old", "done"), job("older", "failed")], nobody).notices).toEqual([]);
  });

  it("says nothing about a job the person is looking at, and does not bring it up later", () => {
    const memory: NoticeMemory = { seen: [], running: ["a", "b"] };
    const ended = [job("a", "done"), job("b", "failed")];
    const first = nextNotices(memory, ended, (j) => j.id === "a");
    expect(first.notices.map((n) => n.job.id)).toEqual(["b"]);
    expect(nextNotices({ seen: first.memory.seen, running: ["a", "b"] }, ended, nobody).notices).toEqual([]);
  });

  it("covers every way a job can end", () => {
    const memory: NoticeMemory = { seen: [], running: ["a", "b", "c", "d"] };
    const states: JobEntry["state"][] = ["done", "failed", "cancelled", "interrupted"];
    const { notices } = nextNotices(memory, ["a", "b", "c", "d"].map((id, i) => job(id, states[i])), nobody);
    expect(notices.map((n) => n.job.state)).toEqual(states);
  });

  it("treats a run of the same item as news again, and a repeat of the same outcome as not", () => {
    const first = job("a", "failed", { finishedAt: 5000 });
    let memory = nextNotices({ seen: [], running: ["a"] }, [first], nobody).memory;
    expect(memory.seen).toContain(jobKey(first));
    memory = nextNotices(memory, [job("a", "running", { startedAt: 9000 })], nobody).memory;
    expect(memory.running).toEqual(["a"]);
    const again = job("a", "done", { startedAt: 9000, finishedAt: 12_000 });
    expect(nextNotices(memory, [again], nobody).notices).toHaveLength(1);
  });

  it("keeps only the newest outcomes in memory", () => {
    const many = Array.from({ length: 260 }, (_, i) => job(`j${i}`, "done", { finishedAt: 5000 + i }));
    const { memory } = nextNotices({ seen: [], running: [] }, many, nobody);
    expect(memory.seen).toHaveLength(200);
    expect(memory.seen.at(-1)).toBe(jobKey(many[259]));
  });
});

describe("noticeText", () => {
  it("uses the format and the title, and for a failure the first sentence of the reason", () => {
    expect(noticeText(job("a", "done", { title: "Onboarding" }), "Training video")).toEqual({
      headline: "Training video is ready",
      subject: "Onboarding",
    });
    expect(noticeText(job("a", "failed", { message: "The image service refused the request. Shorten the script and try again." }), "Whiteboard video")).toMatchObject({
      headline: "Whiteboard video failed",
      reason: "The image service refused the request.",
    });
    expect(noticeText(job("a", "cancelled"), "Video clip").headline).toBe("Video clip was cancelled");
    expect(noticeText(job("a", "interrupted"), "Audio overview").headline).toBe("Audio overview was interrupted by a restart");
    expect(noticeText(job("a", "failed", { message: "x".repeat(300) }), "Video clip").reason!.length).toBe(140);
    expect(noticeText(job("a", "failed"), "Video clip").reason).toBeUndefined();
  });
});

describe("jobsTitle", () => {
  it("leaves the title alone, or puts a count in front", () => {
    expect(jobsTitle("Garden — App", 0, 0)).toBe("Garden — App");
    expect(jobsTitle("Garden — App", 2, 0)).toBe("(2 running) Garden — App");
    expect(jobsTitle("Garden — App", 0, 1)).toBe("(1 finished) Garden — App");
    expect(jobsTitle("Garden — App", 1, 3)).toBe("(1 running, 3 finished) Garden — App");
  });
});
