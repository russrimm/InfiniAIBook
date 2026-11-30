"use client";

import type { JobToast } from "./useJobNotices";

/**
 * Non-blocking notices for jobs that ended while the person was elsewhere.
 *
 * The words are spoken once by an always-present polite live region (new
 * content in a region that already exists is what screen readers pick up
 * reliably); the visible toasts carry the actions and never take focus.
 */
export default function JobToasts({
  toasts,
  announcement,
  onOpen,
  onViewJobs,
  onDismiss,
}: {
  toasts: JobToast[];
  announcement: string;
  onOpen: (toast: JobToast) => void;
  onViewJobs: (toast: JobToast) => void;
  onDismiss: (toast: JobToast) => void;
}) {
  return (
    <>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="jobs-announcer">
        {announcement}
      </p>
      {toasts.length > 0 && (
        <div
          data-testid="job-toasts"
          className="pointer-events-none fixed bottom-20 left-1/2 z-[60] flex w-[min(30rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col gap-2 sm:bottom-28"
        >
          {toasts.map((toast) => {
            const good = toast.job.state === "done";
            const bad = toast.job.state === "failed";
            return (
              <div
                key={toast.key}
                data-testid="job-toast"
                data-job-state={toast.job.state}
                className={`fade-up pointer-events-auto flex items-center gap-3 rounded-2xl border py-2 pr-2 pl-4 shadow-xl ${
                  bad ? "border-red-900/60 bg-red-950/40" : "border-[var(--border)] bg-[var(--panel)]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className={`text-[13px] font-medium ${bad ? "text-red-200" : ""}`}>{toast.headline}</p>
                  <p className="truncate text-[11px] text-[var(--muted)]">{toast.subject}</p>
                  {toast.reason && <p className="mt-0.5 line-clamp-2 text-[11px] text-red-300">{toast.reason}</p>}
                </div>
                {good ? (
                  <button
                    type="button"
                    className="btn btn-primary shrink-0 !px-3 !py-1.5 !text-xs max-md:!min-h-11"
                    aria-label={`Open ${toast.subject}`}
                    onClick={() => onOpen(toast)}
                  >
                    Open
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn shrink-0 !px-3 !py-1.5 !text-xs max-md:!min-h-11"
                    onClick={() => onViewJobs(toast)}
                  >
                    View in Jobs
                  </button>
                )}
                <button
                  type="button"
                  className="btn shrink-0 !px-3 !py-1.5 !text-xs max-md:!min-h-11"
                  aria-label={`Dismiss notice: ${toast.headline}, ${toast.subject}`}
                  onClick={() => onDismiss(toast)}
                >
                  Dismiss
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
