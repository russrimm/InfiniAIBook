/**
 * When to tell someone a job ended. Pure, so the rules (who gets told, once,
 * and never again after a reload) are tested without a browser.
 *
 * The browser remembers two things per notebook: which outcomes it has dealt
 * with (`seen`) and which jobs it last saw running (`running`). A toast is for a
 * job that was running when we last looked and has ended since, that nobody is
 * looking at. Everything else in the list is history and stays quiet.
 */
import { jobKey, type JobEntry } from "./jobslist";

export type NoticeMemory = { seen: string[]; running: string[] };

export type Notice = { key: string; job: JobEntry };

const SEEN_CAP = 200;

/**
 * Which ended jobs deserve a notice now, and what to remember afterwards.
 *
 * - `memory` null means this browser has never looked at the notebook: every
 *   ended job is history, nothing is announced.
 * - `looking` says whether the person is already looking at that job (its
 *   result is open, or the Jobs panel is); they get no toast for it.
 * Calling again with the same list and the returned memory announces nothing.
 */
export function nextNotices(
  memory: NoticeMemory | null,
  jobs: JobEntry[],
  looking: (job: JobEntry) => boolean,
): { notices: Notice[]; memory: NoticeMemory } {
  const seen = new Set(memory?.seen ?? []);
  const wasRunning = new Set(memory?.running ?? []);
  const notices: Notice[] = [];
  for (const job of jobs) {
    if (job.state === "running") continue;
    const key = jobKey(job);
    if (seen.has(key)) continue;
    seen.add(key);
    if (memory && wasRunning.has(job.id) && !looking(job)) notices.push({ key, job });
  }
  return {
    notices,
    memory: {
      seen: [...seen].slice(-SEEN_CAP),
      running: jobs.filter((j) => j.state === "running").map((j) => j.id),
    },
  };
}

/** The words for a notice or a browser notification: format and title only, never what the job was made from. */
export function noticeText(job: JobEntry, label: string): { headline: string; subject: string; reason?: string } {
  const subject = job.title;
  switch (job.state) {
    case "done":
      return { headline: `${label} is ready`, subject };
    case "failed":
      return { headline: `${label} failed`, subject, reason: firstSentence(job.message) };
    case "cancelled":
      return { headline: `${label} was cancelled`, subject };
    case "interrupted":
      return { headline: `${label} was interrupted by a restart`, subject };
    default:
      return { headline: `${label} is running`, subject };
  }
}

function firstSentence(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const first = /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
  return first.length > 140 ? `${first.slice(0, 139).trimEnd()}…` : first;
}

/** The tab title: the notebook's own, with a count in front while something runs or finished out of sight. */
export function jobsTitle(base: string, running: number, finishedAway: number): string {
  const parts = [running > 0 ? `${running} running` : "", finishedAway > 0 ? `${finishedAway} finished` : ""].filter(Boolean);
  return parts.length ? `(${parts.join(", ")}) ${base}` : base;
}
