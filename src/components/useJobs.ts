"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { JSONReplyError, readJSONReply } from "@/lib/jsonreply";
import { jobKey, pollDelay, type JobEntry, type JobsReply } from "@/lib/jobslist";
import { addKeys, browserStore, dismissedKey, readKeys } from "@/lib/jobsstore";

/** Requests closer together than this are merged into one, so many callers can ask for a refresh. */
const MIN_GAP_MS = 1500;

/** A background tab is only checked this often, and only while something runs. */
const HIDDEN_POLL_MS = 15_000;

/** How long Retry waits for a start-up failure before treating a long job as started. */
const STARTED_AFTER_MS = 2000;

/** What changes when a job moves: used to ease the polling off while nothing does. */
const signature = (jobs: JobEntry[]): string =>
  jobs.map((j) => `${j.id}|${j.state}|${j.percent ?? ""}|${j.step ?? ""}`).join(";");

const cancelUrl = (job: JobEntry): string =>
  job.kind === "clip" ? `/api/videoclip/${job.id}/cancel` : `/api/jobs/${job.id}/cancel`;

/**
 * The notebook's jobs, kept fresh without wasting requests.
 *
 * The list is read from one small endpoint. While something runs it is checked
 * every three seconds, easing off to ten while nothing changes, and every 15
 * seconds in a background tab (so the tab title and browser notifications still
 * report a finish); when nothing runs it is not polled at all. Anything that
 * starts or finishes a build asks for a refresh instead of polling on its own,
 * so cards that already poll their own artifact are not duplicated.
 */
export function useJobs(notebookId: string) {
  const [reply, setReply] = useState<JobsReply | null>(null);
  const [cancelling, setCancelling] = useState<ReadonlySet<string>>(new Set());
  const [cancelErrors, setCancelErrors] = useState<Readonly<Record<string, string>>>({});
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  const [retryErrors, setRetryErrors] = useState<Readonly<Record<string, string>>>({});
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const skew = useRef(0);
  const attempt = useRef(0);
  const lastSignature = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastStart = useRef(0);
  const inFlight = useRef(false);
  const again = useRef(false);
  const alive = useRef(true);
  const running = useRef(false);
  const fetchNow = useRef<() => Promise<void>>(async () => {});

  const scheduleNext = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!alive.current || !running.current) return;
    const wait = document.hidden ? Math.max(HIDDEN_POLL_MS, pollDelay(attempt.current)) : pollDelay(attempt.current);
    timer.current = setTimeout(() => void fetchNow.current(), wait);
  }, []);

  // Held in a ref so the timers and listeners below always call the latest one.
  useEffect(() => {
    fetchNow.current = async () => {
      if (!alive.current) return;
      if (inFlight.current) {
        again.current = true;
        return;
      }
      inFlight.current = true;
      lastStart.current = Date.now();
      try {
        const res = await fetch(`/api/notebooks/${notebookId}/jobs`, { cache: "no-store" });
        if (res.ok && alive.current) {
          const body = (await res.json()) as JobsReply;
          skew.current = body.serverTime - Date.now();
          running.current = body.running > 0;
          const next = signature(body.jobs);
          attempt.current = next === lastSignature.current ? attempt.current + 1 : 0;
          lastSignature.current = next;
          setReply(body);
        }
      } catch {
        // A dropped connection is reported by the server banner; the next round tries again.
        attempt.current += 1;
      } finally {
        inFlight.current = false;
        if (again.current) {
          again.current = false;
          void fetchNow.current();
        } else {
          scheduleNext();
        }
      }
    };
  }, [notebookId, scheduleNext]);

  /** Ask for a fresh list soon. Safe to call often. */
  const refresh = useCallback(() => {
    if (!alive.current) return;
    const wait = MIN_GAP_MS - (Date.now() - lastStart.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void fetchNow.current(), Math.max(0, wait));
  }, []);

  useEffect(() => {
    alive.current = true;
    void fetchNow.current();
    const wake = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [notebookId, refresh]);

  useEffect(() => {
    setDismissed(new Set(readKeys(browserStore(), dismissedKey(notebookId))));
  }, [notebookId]);

  const jobs = reply?.jobs ?? [];

  // A cancel is over once the job has left "running".
  useEffect(() => {
    if (!reply) return;
    const live = new Set(reply.jobs.filter((j) => j.state === "running").map((j) => j.id));
    setCancelling((prev) => (prev.size && [...prev].some((id) => !live.has(id)) ? new Set([...prev].filter((id) => live.has(id))) : prev));
  }, [reply]);

  const cancel = useCallback(async (job: JobEntry) => {
    setCancelling((prev) => new Set(prev).add(job.id));
    setCancelErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== job.id)));
    const stop = (message: string) => {
      setCancelling((prev) => new Set([...prev].filter((id) => id !== job.id)));
      setCancelErrors((prev) => ({ ...prev, [job.id]: message }));
    };
    try {
      const res = await fetch(cancelUrl(job), { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { cancelled?: boolean; error?: string };
      if (!res.ok) stop(body.error || "Could not cancel that. Try again.");
      else if (body.cancelled === false) stop("It had already stopped, so there was nothing to cancel.");
    } catch (e) {
      stop(e instanceof Error ? e.message : "Could not cancel that. Try again.");
    } finally {
      void fetchNow.current();
    }
  }, []);

  /**
   * Run a failed or interrupted job again from what its item saved: a
   * whiteboard or motion video renders its saved script, an audio overview
   * narrates its saved script, and a clip set makes the clips that did not
   * finish as a new set. (Jobs whose `retry` is "open" are opened by the caller.)
   * Returns once the job has started or failed to start; a long narration is
   * not waited for.
   */
  const retry = useCallback(async (job: JobEntry) => {
    setRetrying((prev) => new Set(prev).add(job.id));
    setRetryErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== job.id)));
    const stop = (message?: string) => {
      setRetrying((prev) => new Set([...prev].filter((id) => id !== job.id)));
      if (message) setRetryErrors((prev) => ({ ...prev, [job.id]: message }));
    };
    const failure = (e: unknown) => (e instanceof Error ? e.message : "Could not start that again. Open it and try from there.");
    try {
      if (job.kind === "video" || job.kind === "motion") {
        await readJSONReply(await fetch(`/api/video/${job.id}/render`, { method: "POST" }), "Could not start that again.");
      } else if (job.kind === "podcast") {
        // Narration runs for minutes inside this request: wait only long enough to learn it did not start.
        const narrating = fetch(`/api/podcast/${job.id}/narrate`, { method: "POST" })
          .then((res) => readJSONReply(res, "Narration failed."))
          .then(() => undefined, (e: unknown) => (e instanceof JSONReplyError && e.code === "cancelled" ? undefined : failure(e)));
        const early = await Promise.race([narrating, new Promise<"started">((r) => setTimeout(() => r("started"), STARTED_AFTER_MS))]);
        if (early !== "started") {
          if (early) throw new Error(early);
        } else {
          void narrating.then((late) => {
            if (late) setRetryErrors((prev) => ({ ...prev, [job.id]: late }));
            void fetchNow.current();
          });
        }
      } else if (job.kind === "clip") {
        const res = await fetch(`/api/artifacts/${job.id}`);
        if (!res.ok) throw new Error("Could not read that clip set. Open it and try from there.");
        const art = (await res.json()) as {
          notebookId: string;
          title?: string;
          content: {
            sourceIds?: string[];
            options?: { aspect?: string; duration?: number; resolution?: string; variants?: number };
            clips?: { prompt: string; status: string }[];
          };
        };
        const clips = art.content.clips ?? [];
        const missing = clips.filter((c) => c.status !== "completed");
        const prompts = [...new Set((missing.length ? missing : clips).map((c) => c.prompt))];
        await readJSONReply(
          await fetch("/api/videoclip", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              notebookId: art.notebookId,
              sourceIds: art.content.sourceIds,
              prompts,
              ...art.content.options,
              ...(art.title ? { title: art.title } : {}),
            }),
          }),
          "Could not start the clips again.",
        );
      }
      stop();
    } catch (e) {
      stop(failure(e));
    } finally {
      void fetchNow.current();
    }
  }, []);

  const dismiss = useCallback(
    (entries: JobEntry[]) => {
      const keys = entries.filter((j) => j.state !== "running").map(jobKey);
      if (keys.length) setDismissed(new Set(addKeys(browserStore(), dismissedKey(notebookId), keys)));
    },
    [notebookId],
  );

  const visible = jobs.filter((j) => j.state === "running" || !dismissed.has(jobKey(j)));
  const now = useCallback(() => Date.now() + skew.current, []);

  return {
    /** Every job the server listed, dismissed or not. */
    jobs,
    /** The ones to show: running, and finished ones not dismissed. */
    visible,
    running: reply?.running ?? 0,
    loaded: reply !== null,
    /** The server's current time, so elapsed times ignore this device's clock. */
    now,
    refresh,
    cancel,
    retry,
    dismiss,
    cancelling,
    cancelErrors,
    retrying,
    retryErrors,
  };
}
