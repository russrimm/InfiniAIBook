"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { studioLabel } from "@/lib/studio";
import type { JobEntry } from "@/lib/jobslist";
import { nextNotices, noticeText } from "@/lib/jobsnotify";
import { browserStore, noticesKey, readMemory, writeMemory } from "@/lib/jobsstore";
import { showBrowserNotification } from "./useBrowserNotify";

export type JobToast = {
  key: string;
  job: JobEntry;
  headline: string;
  subject: string;
  reason?: string;
};

/** The most toasts on screen; older outcomes stay in the Jobs panel. */
const MAX_TOASTS = 3;

/**
 * Tells the person when a job they were waiting on ends, once.
 *
 * `looking` says whether they are already looking at a job (its result is open,
 * or the Jobs panel is), which means no toast. What was announced is remembered
 * per notebook, so a reload does not repeat it. Also keeps a count of jobs that
 * ended while the tab was hidden (for the tab title), and fires a browser
 * notification for those when the person opted in.
 */
export function useJobNotices({
  notebookId,
  jobs,
  loaded,
  looking,
  notifyOn,
}: {
  notebookId: string;
  jobs: JobEntry[];
  loaded: boolean;
  looking: (job: JobEntry) => boolean;
  notifyOn: boolean;
}) {
  const [toasts, setToasts] = useState<JobToast[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [finishedAway, setFinishedAway] = useState(0);
  const lookingRef = useRef(looking);
  useEffect(() => {
    lookingRef.current = looking;
  });

  useEffect(() => {
    if (!loaded) return;
    const store = browserStore();
    const key = noticesKey(notebookId);
    const { notices, memory } = nextNotices(readMemory(store, key), jobs, (job) => lookingRef.current(job));
    writeMemory(store, key, memory);
    if (!notices.length) return;
    const made = notices.map(({ key: k, job }) => ({ key: k, job, ...noticeText(job, studioLabel(job.kind)) }));
    setToasts((prev) => [...made.reverse(), ...prev].slice(0, MAX_TOASTS));
    setAnnouncement(made.map((t) => `${t.headline}: ${t.subject}.`).join(" "));
    if (document.hidden) {
      setFinishedAway((n) => n + made.length);
      if (notifyOn) for (const t of made) showBrowserNotification(t.headline, t.subject, t.key);
    }
  }, [jobs, loaded, notebookId, notifyOn]);

  // Coming back to the tab is the acknowledgement for everything that ended meanwhile.
  useEffect(() => {
    const seen = () => {
      if (!document.hidden) setFinishedAway(0);
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);

  const dismiss = useCallback((key: string) => setToasts((prev) => prev.filter((t) => t.key !== key)), []);
  const dismissJob = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.job.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);

  return { toasts, announcement, finishedAway, dismiss, dismissJob, clear };
}
