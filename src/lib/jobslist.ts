/**
 * The Jobs list: what a notebook is building right now, and what finished,
 * failed or stopped lately.
 *
 * Every long build keeps its state on its artifact row (a stage, a progress
 * count, a note) and registers in this process while it runs. This turns one
 * row, plus "is it still registered", into one entry, so the list survives a
 * page reload and says "interrupted" after a server restart instead of
 * spinning forever. Pure, so the same rules run in the endpoint, the tests and
 * the browser; nothing here reads the database.
 */
import type { RunRecord } from "./types";

export type JobKind = "video" | "motion" | "training" | "clip" | "podcast";
export type JobState = "running" | "done" | "failed" | "cancelled" | "interrupted";

const KINDS: readonly string[] = ["video", "motion", "training", "clip", "podcast"];
export const isJobKind = (type: string): type is JobKind => KINDS.includes(type);

/** What the Jobs panel needs about one build, and nothing else. */
export type JobEntry = {
  /** The artifact id, which is also the id Cancel and Open use. */
  id: string;
  kind: JobKind;
  title: string;
  state: JobState;
  /** Milliseconds since the epoch, by the server's clock. */
  startedAt: number;
  finishedAt?: number;
  /** Whole percent when the build can say how far along it is. */
  percent?: number;
  /** What it is doing now, in plain words. */
  step?: string;
  /** Extra context, such as a note about a wait. */
  detail?: string;
  /** Why it failed or stopped, or a note about a finished result. */
  message?: string;
  /**
   * What Retry does for a failed or interrupted job: "again" runs it again with
   * the settings saved on the item; "open" opens the item so it can be started
   * from its own editor, because those settings cannot be replayed from here.
   */
  retry?: "again" | "open";
};

export type JobsReply = {
  jobs: JobEntry[];
  running: number;
  /** The server's clock when the reply was made, so elapsed time ignores clock drift. */
  serverTime: number;
};

/** The artifact fields a build keeps its state in; whatever a row lacks is simply absent. */
export type JobFields = {
  progress?: {
    stage?: string;
    done?: number;
    total?: number;
    note?: string | null;
    renderPct?: number;
    clips?: { status?: string }[];
  } | null;
  /** Audio overviews keep their stage at the top level. */
  stage?: string | null;
  narratingAt?: number | null;
  heartbeatAt?: number | null;
  run?: RunRecord | null;
  renderedAt?: number | null;
  note?: string | null;
  /** Video clips: when the run was created. */
  createdAt?: number | null;
  /** Video clips: one entry per clip. */
  clips?: { status?: string; progress?: number; error?: string; note?: string }[] | null;
  /** Whether the saved script that a whiteboard or motion video is built from is still there. */
  hasPlan?: boolean;
  /** Video clips: the options they were made with. */
  options?: { reference?: boolean } | null;
};

export type JobRow = { id: string; type: string; title: string; createdAt: number; fields: JobFields };

/** How long a finished job stays listed, and the most the list ever holds. */
export const RECENT_MS = 24 * 60 * 60_000;
export const MAX_JOBS = 30;

/** Marks a build as started now; replaces any earlier record, so a retry begins clean. */
export const startRun = (now = Date.now()): RunRecord => ({ startedAt: now });

/** Marks a build as ended, keeping when it started. */
export const endRun = (
  previous: RunRecord | null | undefined,
  outcome: NonNullable<RunRecord["outcome"]>,
  now = Date.now(),
): RunRecord => ({ startedAt: previous?.startedAt ?? now, endedAt: now, outcome });

const SECRETISH = /\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_.-]+)/g;
const WINDOWS_PATH = /\b[A-Za-z]:[\\/][^\s"'<>|]*/g;
const UNIX_PATH = /(^|[\s("'=])\/(?:[\w.-]+\/)+[\w.-]*/g;

/**
 * A stored error turned into something safe and short to show: no file system
 * paths, no keys or tokens, one line, at most 280 characters.
 */
export function plainMessage(text: unknown, max = 280): string | undefined {
  if (typeof text !== "string") return undefined;
  let out = text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer …")
    .replace(/\b(api[-_ ]?key|key|token|secret|password)\s*[:=]\s*\S+/gi, "$1 …")
    .replace(SECRETISH, "…")
    .replace(WINDOWS_PATH, "…")
    .replace(UNIX_PATH, "$1…")
    .replace(/\s+/g, " ")
    .trim();
  if (!out) return undefined;
  if (out.length > max) out = `${out.slice(0, max - 1).trimEnd()}…`;
  return out;
}

const FAILED_DEFAULT = "It stopped with an error. Open it to check the settings, then try again.";
const CANCELLED_DEFAULT = "You cancelled this. Nothing more will be charged for it.";
const interrupted = (kind: JobKind): string =>
  kind === "clip"
    ? "The server restarted while this was being made, so it stopped. The provider may still have billed for clips it had started. Try again when you are ready."
    : "The server restarted while this was being made, so it stopped. Try again to start it over.";

const clampPercent = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));
const count = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

type Core = Pick<JobEntry, "id" | "kind" | "title">;

function make(
  core: Core,
  state: JobState,
  startedAt: number,
  endedAt: number,
  extra: Partial<Pick<JobEntry, "percent" | "step" | "detail" | "message">> = {},
): JobEntry {
  const entry: JobEntry = { ...core, state, startedAt };
  if (state !== "running") entry.finishedAt = Math.max(startedAt, endedAt);
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== "") (entry as Record<string, unknown>)[key] = value;
  }
  return entry;
}

const BUILDING = new Set(["planning", "artwork", "narration", "rendering"]);

function videoStep(p: NonNullable<JobFields["progress"]>): { step: string; percent?: number } {
  const done = count(p.done);
  const total = count(p.total);
  const of = total > 0 ? ` (${Math.min(done, total)} of ${total})` : "";
  switch (p.stage) {
    case "planning":
      return { step: "Planning the script", percent: 3 };
    case "artwork":
      return { step: `Drawing the scenes${of}`, percent: total > 0 ? (done / total) * 55 : 3 };
    case "narration":
      return { step: `Recording the narration${of}`, percent: total > 0 ? 55 + (done / total) * 15 : 55 };
    default:
      // The motion renderer reports a percent out of 100; the whiteboard one does not report.
      return total === 100
        ? { step: `Putting the video together (${clampPercent(done)}%)`, percent: 70 + (done / 100) * 29 }
        : { step: "Putting the video together", percent: 70 };
  }
}

function fromVideo(row: JobRow, kind: JobKind, live: boolean): JobEntry | null {
  const f = row.fields;
  const core = { id: row.id, kind, title: row.title };
  const stage = f.progress?.stage;
  const startedAt = f.run?.startedAt ?? row.createdAt;
  const endedAt = f.run?.endedAt ?? f.heartbeatAt ?? startedAt;
  if (stage && BUILDING.has(stage)) {
    if (!live) return make(core, "interrupted", startedAt, f.heartbeatAt ?? startedAt, { message: interrupted(kind) });
    const { step, percent } = videoStep(f.progress!);
    return make(core, "running", startedAt, endedAt, { step, percent: percent === undefined ? undefined : clampPercent(percent) });
  }
  const note = plainMessage(f.progress?.note);
  if (stage === "done") return make(core, "done", startedAt, endedAt, { message: note });
  if (stage === "failed") {
    if (f.run?.outcome === "interrupted") return make(core, "interrupted", startedAt, endedAt, { message: interrupted(kind) });
    return make(core, "failed", startedAt, endedAt, { message: note ?? FAILED_DEFAULT });
  }
  if (stage === "cancelled") return make(core, "cancelled", startedAt, endedAt, { message: note ?? CANCELLED_DEFAULT });
  return null;
}

const TRAINING_RUNNING = new Set(["submitting", "submitted", "rendering", "downloading", "composing"]);

function trainingStep(p: NonNullable<JobFields["progress"]>): { step: string; percent?: number } {
  const clips = p.clips ?? [];
  const finished = clips.filter((c) => c.status === "done" || c.status === "cached").length;
  switch (p.stage) {
    case "submitting":
      return { step: "Sending the transcript to Azure", percent: 5 };
    case "submitted":
      return clips.length
        ? { step: `Waiting for the presenter clips (${finished} of ${clips.length})`, percent: 8 + (finished / clips.length) * 50 }
        : { step: "Waiting for Azure to start", percent: 10 };
    case "rendering":
      return clips.length
        ? { step: `Rendering the presenter clips (${finished} of ${clips.length})`, percent: 8 + (finished / clips.length) * 50 }
        : { step: "Azure is rendering the presenter" };
    case "downloading":
      return { step: "Downloading the video", percent: 90 };
    default: {
      const pct = clampPercent(count(p.renderPct));
      return { step: `Putting the video together (${pct}%)`, percent: 60 + (pct / 100) * 39 };
    }
  }
}

function fromTraining(row: JobRow): JobEntry | null {
  const f = row.fields;
  const core = { id: row.id, kind: "training" as const, title: row.title };
  const p = f.progress;
  const stage = p?.stage;
  const startedAt = f.run?.startedAt ?? row.createdAt;
  const endedAt = f.run?.endedAt ?? f.renderedAt ?? f.heartbeatAt ?? startedAt;
  const note = plainMessage(p?.note);
  // A render happens at Azure, so a row left mid-render by a restart is still
  // being worked on: the next read re-attaches to it rather than giving up.
  if (stage && TRAINING_RUNNING.has(stage)) {
    const { step, percent } = trainingStep(p!);
    return make(core, "running", startedAt, endedAt, {
      step,
      percent: percent === undefined ? undefined : clampPercent(percent),
      detail: note,
    });
  }
  const outcome = f.run?.outcome;
  if (outcome === "interrupted") return make(core, "interrupted", startedAt, endedAt, { message: note ?? interrupted("training") });
  if (stage === "failed" || outcome === "failed") return make(core, "failed", startedAt, endedAt, { message: note ?? FAILED_DEFAULT });
  if (outcome === "cancelled") return make(core, "cancelled", startedAt, endedAt, { message: note ?? CANCELLED_DEFAULT });
  if (stage === "done" && (outcome === "done" || f.renderedAt)) return make(core, "done", startedAt, endedAt, { message: note });
  return null;
}

function fromPodcast(row: JobRow, live: boolean): JobEntry | null {
  const f = row.fields;
  const core = { id: row.id, kind: "podcast" as const, title: row.title };
  const startedAt = f.run?.startedAt ?? f.narratingAt ?? row.createdAt;
  const endedAt = f.run?.endedAt ?? startedAt;
  const note = plainMessage(f.note);
  if (f.stage === "narrating") {
    if (!live) return make(core, "interrupted", startedAt, endedAt, { message: interrupted("podcast") });
    return make(core, "running", startedAt, endedAt, { step: "Recording the voices" });
  }
  switch (f.run?.outcome) {
    case "interrupted":
      return make(core, "interrupted", startedAt, endedAt, { message: interrupted("podcast") });
    case "failed":
      return make(core, "failed", startedAt, endedAt, { message: note ?? FAILED_DEFAULT });
    case "cancelled":
      return make(core, "cancelled", startedAt, endedAt, { message: note ?? CANCELLED_DEFAULT });
    case "done":
      return make(core, "done", startedAt, endedAt, { message: note });
    default:
      return null;
  }
}

const CLIP_TERMINAL = new Set(["completed", "failed", "cancelled"]);

function fromClip(row: JobRow, live: boolean): JobEntry | null {
  const f = row.fields;
  const core = { id: row.id, kind: "clip" as const, title: row.title };
  const p = f.progress;
  const stage = p?.stage;
  if (!stage) return null;
  const startedAt = f.run?.startedAt ?? f.createdAt ?? row.createdAt;
  const endedAt = f.run?.endedAt ?? startedAt;
  const clips = f.clips ?? [];
  const total = Math.max(count(p?.total), clips.length);
  const ready = clips.filter((c) => c.status === "completed").length;

  if (stage === "generating") {
    if (!live) return make(core, "interrupted", startedAt, endedAt, { message: interrupted("clip") });
    const points = clips.reduce((sum, c) => sum + (c.status && CLIP_TERMINAL.has(c.status) ? 100 : Math.min(99, count(c.progress))), 0);
    return make(core, "running", startedAt, endedAt, {
      step: total > 0 ? `${ready} of ${total} clip${total === 1 ? "" : "s"} ready` : "Making the clips",
      percent: total > 0 ? clampPercent(points / total) : undefined,
      detail: plainMessage(clips.find((c) => c.status && !CLIP_TERMINAL.has(c.status) && c.note)?.note),
    });
  }
  const firstError = plainMessage(clips.find((c) => c.error)?.error);
  if (f.run?.outcome === "interrupted") {
    return make(core, "interrupted", startedAt, endedAt, {
      message: ready > 0 ? `${ready} of ${total} clips finished before the server restarted. ${interrupted("clip")}` : interrupted("clip"),
    });
  }
  if (stage === "done") return make(core, "done", startedAt, endedAt);
  if (stage === "partial") {
    const failed = Math.max(0, total - ready);
    return make(core, "done", startedAt, endedAt, {
      message: `${ready} of ${total} clips finished; ${failed} did not.${firstError ? ` ${firstError}` : ""}`,
    });
  }
  if (stage === "failed") return make(core, "failed", startedAt, endedAt, { message: firstError ?? FAILED_DEFAULT });
  if (stage === "cancelled") return make(core, "cancelled", startedAt, endedAt, { message: CANCELLED_DEFAULT });
  return null;
}

/**
 * One artifact as a job, or null when it is not one (a script waiting for
 * review, a report, or a build from before runs were recorded that never
 * started). `live` says whether this process still has the build registered:
 * a row that claims to be running while nothing is, is a build a restart ended.
 */
export function deriveJob(row: JobRow, live: boolean): JobEntry | null {
  const entry = deriveEntry(row, live);
  if (entry && (entry.state === "failed" || entry.state === "interrupted")) entry.retry = retryFor(row);
  return entry;
}

/** Whether Retry can replay a job from what its item saved. Training renders are prepared in the browser, so they open the editor. */
function retryFor(row: JobRow): "again" | "open" {
  switch (row.type) {
    case "video":
    case "motion":
      return row.fields.hasPlan ? "again" : "open";
    case "podcast":
      return "again";
    case "clip":
      return row.fields.options?.reference ? "open" : "again";
    default:
      return "open";
  }
}

function deriveEntry(row: JobRow, live: boolean): JobEntry | null {
  switch (row.type) {
    case "video":
    case "motion":
      return fromVideo(row, row.type, live);
    case "training":
      return fromTraining(row);
    case "podcast":
      return fromPodcast(row, live);
    case "clip":
      return fromClip(row, live);
    default:
      return null;
  }
}

/** Running jobs first, then the most recently ended; finished ones older than a day drop off. */
export function recentJobs(entries: JobEntry[], now: number, opts: { windowMs?: number; limit?: number } = {}): JobEntry[] {
  const windowMs = opts.windowMs ?? RECENT_MS;
  const when = (e: JobEntry) => (e.state === "running" ? e.startedAt : (e.finishedAt ?? e.startedAt));
  return entries
    .filter((e) => e.state === "running" || now - when(e) <= windowMs)
    .sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || when(b) - when(a))
    .slice(0, opts.limit ?? MAX_JOBS);
}

export const runningCount = (jobs: JobEntry[]): number => jobs.filter((j) => j.state === "running").length;

/** Identifies one outcome of one job, so "seen" and "dismissed" mean this run and not the next. */
export const jobKey = (j: Pick<JobEntry, "id" | "state" | "startedAt" | "finishedAt">): string =>
  `${j.id}:${j.state}:${j.finishedAt ?? j.startedAt}`;

/** Wait before the next status check while something runs: starts quick, eases off to ten seconds. */
export function pollDelay(attempt: number): number {
  return Math.min(10_000, Math.round(3_000 * 1.25 ** Math.max(0, attempt)));
}

/** "45 s", "3 min 12 s", "1 h 05 min". */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min ${String(total % 60).padStart(2, "0")} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export const STATE_LABEL: Record<JobState, string> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};
