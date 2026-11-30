"use client";

import { JobsIcon } from "./icons";

/**
 * Opens the Jobs panel and, while something is being built, says how many
 * jobs are running. "header" and "studio" are labeled buttons; "mobile" is the
 * icon-only one that appears in the compact header only while a job runs. The
 * spinner stops under reduced motion (see .spinner in globals.css) but the
 * count still says something is running.
 */
export default function JobsButton({
  running,
  onClick,
  variant,
}: {
  running: number;
  onClick: () => void;
  variant: "header" | "studio" | "mobile";
}) {
  const name = running > 0 ? `Jobs, ${running} running` : "Jobs";
  const badge =
    running > 0 ? (
      <span
        data-testid="jobs-badge"
        className="min-w-[1.25rem] rounded-full bg-[var(--accent)] px-1.5 text-center text-[10px] leading-4 font-semibold text-[var(--on-accent)]"
      >
        {running}
      </span>
    ) : null;

  if (variant === "mobile") {
    return (
      <button
        type="button"
        className="btn !min-h-11 !min-w-11 shrink-0 !gap-1.5 !px-2.5"
        aria-label={name}
        title="Jobs (J)"
        onClick={onClick}
      >
        <span aria-hidden className="spinner" />
        <span aria-hidden>{running}</span>
      </button>
    );
  }

  // The name comes from the visible text ("Jobs", then the count), so it
  // always contains what is on screen.
  return (
    <button
      type="button"
      className={`btn shrink-0 !px-2.5 ${variant === "studio" ? "!py-1.5 !text-xs" : "!py-1 !text-[11px]"}`}
      title="Jobs (J): what is running and what finished"
      data-testid={`jobs-button-${variant}`}
      onClick={onClick}
    >
      {running > 0 ? <span aria-hidden className="spinner" /> : <JobsIcon width={14} height={14} />}
      <span>Jobs</span>
      {badge}
      {running > 0 && <span className="sr-only">running</span>}
    </button>
  );
}
