"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useDialog } from "./useDialog";
import { studioIcon, studioLabel } from "@/lib/studio";
import { STATE_LABEL, formatAgo, formatElapsed, jobKey, type JobEntry, type JobState } from "@/lib/jobslist";

const BADGE: Record<JobState, string> = {
  running: "border-[var(--border-strong)] bg-well text-[var(--accent)]",
  done: "border-emerald-900/60 bg-emerald-950/30 text-emerald-300",
  failed: "border-red-900/60 bg-red-950/30 text-red-300",
  interrupted: "border-amber-900/50 bg-amber-950/25 text-amber-100",
  cancelled: "border-[var(--border)] bg-well text-[var(--muted)]",
};

const MESSAGE: Record<JobState, string> = {
  running: "text-[var(--muted)]",
  done: "text-[var(--muted)]",
  failed: "text-red-300",
  interrupted: "text-amber-100",
  cancelled: "text-[var(--muted)]",
};

/** One sentence a screen reader says when a job changes state while the panel is open. */
const announce = (job: JobEntry): string => {
  const what = `${studioLabel(job.kind)} “${job.title}”`;
  switch (job.state) {
    case "done":
      return `${what} is ready.`;
    case "failed":
      return `${what} failed.`;
    case "cancelled":
      return `${what} was cancelled.`;
    case "interrupted":
      return `${what} was interrupted.`;
    default:
      return `${what} is running.`;
  }
};

function JobRow({
  job,
  now,
  cancelling,
  cancelError,
  retrying,
  retryError,
  onOpen,
  onCancel,
  onRetry,
  onDismiss,
}: {
  job: JobEntry;
  now: number;
  cancelling: boolean;
  cancelError?: string;
  retrying: boolean;
  retryError?: string;
  onOpen: (job: JobEntry) => void;
  onCancel: (job: JobEntry) => void;
  onRetry: (job: JobEntry) => void;
  onDismiss: (job: JobEntry) => void;
}) {
  const label = studioLabel(job.kind);
  const running = job.state === "running";
  const ended = job.finishedAt ?? job.startedAt;
  const timing = running
    ? `Started ${formatAgo(now - job.startedAt)} · ${formatElapsed(now - job.startedAt)} so far`
    : job.state === "done"
      ? `Finished ${formatAgo(now - ended)} · took ${formatElapsed(ended - job.startedAt)}`
      : `Stopped ${formatAgo(now - ended)} · ran for ${formatElapsed(ended - job.startedAt)}`;
  const buttonClass = "btn !px-3 !py-1.5 !text-xs max-md:!min-h-11";
  return (
    <li className="rounded-xl border border-[var(--border)] bg-well px-4 py-3" data-job-state={job.state}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 text-lg leading-none">
          {studioIcon(job.kind)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold tracking-widest text-[var(--muted)] uppercase">{label}</p>
          <h3 className="text-[13px] leading-snug font-medium break-words">{job.title}</h3>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${BADGE[job.state]}`}>
          {cancelling ? "Cancelling…" : STATE_LABEL[job.state]}
        </span>
      </div>

      {running && (
        <div className="mt-3">
          <p className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
            <span aria-hidden className="spinner shrink-0" />
            <span>{job.step ?? "Working"}</span>
          </p>
          {job.percent !== undefined && (
            <div
              role="progressbar"
              aria-label={`${label} progress: ${job.title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={job.percent}
              aria-valuetext={`${job.percent}%${job.step ? `, ${job.step}` : ""}`}
              className="mt-2 h-1 overflow-hidden rounded-full bg-track-soft"
            >
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all motion-reduce:transition-none"
                style={{ width: `${job.percent}%` }}
              />
            </div>
          )}
          {job.detail && <p className="mt-2 text-[11px] text-[var(--muted)]">{job.detail}</p>}
        </div>
      )}

      {!running && job.message && <p className={`mt-3 text-[11px] leading-snug ${MESSAGE[job.state]}`}>{job.message}</p>}
      {job.retry && (
        <p className="mt-1 text-[11px] text-[var(--muted)]">
          {job.retry === "again" ? "Retry runs it again with the same settings." : "Retry opens it, where you can start it again."}
        </p>
      )}
      {cancelError && <p className="mt-2 text-[11px] text-amber-100">{cancelError}</p>}
      {retryError && <p className="mt-2 text-[11px] text-red-300">{retryError}</p>}

      <p className="mt-2 text-[11px] text-[var(--muted)]">{timing}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {job.retry && (
          <button
            type="button"
            className={`${buttonClass} btn-primary`}
            aria-label={retrying ? `Retrying ${job.title}` : `Retry ${job.title}`}
            disabled={retrying}
            onClick={() => onRetry(job)}
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
        )}
        <button
          type="button"
          className={`${buttonClass} ${job.state === "done" ? "btn-primary" : ""}`}
          aria-label={`Open result: ${job.title}`}
          onClick={() => onOpen(job)}
        >
          Open result
        </button>
        {running ? (
          <button
            type="button"
            className={buttonClass}
            aria-label={cancelling ? `Cancelling ${job.title}` : `Cancel ${job.title}`}
            disabled={cancelling}
            onClick={() => onCancel(job)}
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
        ) : (
          <button type="button" className={buttonClass} aria-label={`Dismiss ${job.title}`} onClick={() => onDismiss(job)}>
            Dismiss
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Everything this notebook is building or built lately, in one place, whatever
 * screen or dialog started it. Closing the panel never stops a job; Cancel does.
 */
export default function JobsPanel({
  jobs,
  loaded,
  now,
  cancelling,
  cancelErrors,
  retrying,
  retryErrors,
  notify,
  onClose,
  onOpen,
  onCancel,
  onRetry,
  onDismiss,
}: {
  jobs: JobEntry[];
  /** False until the first list has arrived. */
  loaded: boolean;
  /** The server's current time. */
  now: () => number;
  cancelling: ReadonlySet<string>;
  cancelErrors: Readonly<Record<string, string>>;
  retrying: ReadonlySet<string>;
  retryErrors: Readonly<Record<string, string>>;
  /** The opt-in for browser notifications. */
  notify: { supported: boolean; on: boolean; message: string | null; change: (on: boolean) => Promise<void> };
  onClose: () => void;
  onOpen: (job: JobEntry) => void;
  onCancel: (job: JobEntry) => void;
  onRetry: (job: JobEntry) => void;
  onDismiss: (jobs: JobEntry[]) => void;
}) {
  const titleId = useId();
  const notifyHelpId = useId();
  const { dialogRef, backdropProps } = useDialog(onClose);
  const running = jobs.filter((j) => j.state === "running");
  const finished = jobs.filter((j) => j.state !== "running");

  // Elapsed times tick once a second while something runs.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running.length]);

  // Said once per change, not on every poll, and only for jobs seen before.
  const [spoken, setSpoken] = useState("");
  const previous = useRef<Map<string, JobState> | null>(null);
  const key = jobs.map((j) => `${jobKey(j)}`).join(",");
  useEffect(() => {
    const before = previous.current;
    previous.current = new Map(jobs.map((j) => [j.id, j.state]));
    if (!before) return;
    const changed = jobs.find((j) => before.has(j.id) && before.get(j.id) !== j.state);
    if (changed) setSpoken(announce(changed));
    // `jobs` is covered by `key`, which changes exactly when a state does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const nowMs = now();
  const summary = jobs.length
    ? `${running.length} running · ${finished.length} finished`
    : loaded
      ? "Nothing is running right now."
      : "Checking…";

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-6"
      {...backdropProps}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="jobs-panel"
        className="fade-up flex h-full w-full max-w-xl flex-col overflow-hidden border border-[var(--border)] bg-[var(--panel)] outline-none sm:h-auto sm:max-h-[85vh] sm:rounded-2xl"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[15px] font-semibold">
              Jobs
            </h2>
            <p className="text-[11px] text-[var(--muted)]">{summary}</p>
          </div>
          {finished.length > 1 && (
            <button type="button" className="btn !px-2.5 !py-1.5 !text-xs max-md:!min-h-11" onClick={() => onDismiss(finished)}>
              Clear finished
            </button>
          )}
          <button type="button" className="btn !px-2.5 !py-1.5 !text-xs max-md:!min-h-11" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {jobs.length === 0 && !loaded ? (
            <p role="status" className="flex items-center gap-2 px-1 py-6 text-[13px] text-[var(--muted)]">
              <span aria-hidden className="spinner" />
              Loading jobs…
            </p>
          ) : jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center">
              <p className="text-[13px] font-medium">No jobs to show</p>
              <p className="mx-auto mt-1 max-w-sm text-[11px] text-[var(--muted)]">
                Videos, audio narration and video clips appear here while they are being made, and for a day after they finish. Start one from Studio.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {jobs.map((job) => (
                <JobRow
                  key={job.id}
                  job={job}
                  now={nowMs}
                  cancelling={cancelling.has(job.id)}
                  cancelError={cancelErrors[job.id]}
                  retrying={retrying.has(job.id)}
                  retryError={retryErrors[job.id]}
                  onOpen={onOpen}
                  onCancel={onCancel}
                  onRetry={onRetry}
                  onDismiss={(j) => onDismiss([j])}
                />
              ))}
            </ul>
          )}
        </div>

        <footer className="space-y-2 border-t border-[var(--border)] px-5 py-3 text-[11px] text-[var(--muted)]">
          <div>
            <label className="flex items-start gap-2 text-[var(--fg)]">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)] max-md:mt-0 max-md:h-5 max-md:w-5"
                checked={notify.on}
                disabled={!notify.supported}
                aria-describedby={notifyHelpId}
                onChange={(e) => void notify.change(e.target.checked)}
              />
              <span className="text-[13px]">Notify me when jobs finish</span>
            </label>
            <p id={notifyHelpId} className="mt-0.5 pl-6 max-md:pl-7">
              {notify.supported
                ? "Shows a browser notification when a job ends while this tab is in the background. It names only the format and the title."
                : "This browser does not support notifications."}
            </p>
            {notify.message && (
              <p role="status" className="mt-1 pl-6 text-amber-100 max-md:pl-7">
                {notify.message}
              </p>
            )}
          </div>
          <p>
            Closing this panel does not stop anything. Use Cancel on a running job to stop it. Retry runs a job again, and the work that is redone is billed again.
          </p>
        </footer>
        <p role="status" className="sr-only">
          {spoken}
        </p>
      </div>
    </div>
  );
}
