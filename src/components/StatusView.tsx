"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { levelWord, reportText, type Level, type StatusItem, type StatusReport } from "@/lib/statusreport";

const BADGE: Record<Level, string> = {
  ok: "border-[var(--border-strong)] text-emerald-300",
  warn: "border-amber-900/60 bg-amber-950/25 text-amber-200",
  problem: "border-red-900/60 bg-red-950/30 text-red-300",
  off: "border-[var(--border)] text-[var(--muted)]",
};

function Badge({ item }: { item: StatusItem }) {
  if (item.pending) {
    return (
      <span className="inline-flex w-[4.5rem] shrink-0 items-center justify-center self-start rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
        Checking
      </span>
    );
  }
  return (
    <span
      className={`inline-flex w-[4.5rem] shrink-0 items-center justify-center self-start rounded-full border px-2 py-0.5 text-[11px] font-medium ${BADGE[item.level]}`}
    >
      {levelWord(item.level)}
    </span>
  );
}

function Summary({ report, running }: { report: StatusReport | null; running: boolean }) {
  if (!report) {
    return (
      <p role="status" className="rounded-xl border border-[var(--border)] px-4 py-3 text-[13px] text-[var(--muted)]">
        Checking your setup…
      </p>
    );
  }
  const { problems, warnings } = report;
  if (problems > 0) {
    return (
      <p role="status" className="rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-[13px] text-red-300">
        {problems === 1 ? "1 thing needs attention" : `${problems} things need attention`}
        {warnings > 0 ? ` and ${warnings} worth a look` : ""}. The fix for each one is under it.
      </p>
    );
  }
  if (warnings > 0) {
    return (
      <p role="status" className="rounded-xl border border-amber-900/50 bg-amber-950/25 px-4 py-3 text-[13px] text-amber-100">
        Working, with {warnings === 1 ? "1 thing" : `${warnings} things`} worth a look. The fix is under each one.
      </p>
    );
  }
  return (
    <p role="status" className="rounded-xl border border-[var(--border-strong)] px-4 py-3 text-[13px]">
      {running ? "Still running the slower checks… " : ""}
      Everything that is set up is working. Items marked Off are optional features you have not turned on.
    </p>
  );
}

export default function StatusView() {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(true);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  /** Only the newest run may write its answer; an older one finishing late is ignored. */
  const latest = useRef(0);

  const run = useCallback(async () => {
    const mine = ++latest.current;
    setRunning(true);
    setError(null);
    try {
      const quick = await fetch("/api/status", { cache: "no-store" });
      if (!quick.ok) throw new Error(((await quick.json().catch(() => ({}))) as { error?: string }).error || "Could not read the status.");
      const first = (await quick.json()) as StatusReport;
      if (latest.current === mine) setReport(first);
      const full = await fetch("/api/status?probe=1", { cache: "no-store" });
      if (!full.ok) throw new Error(((await full.json().catch(() => ({}))) as { error?: string }).error || "The slower checks failed.");
      const second = (await full.json()) as StatusReport;
      if (latest.current === mine) setReport(second);
    } catch (e) {
      if (latest.current === mine) setError(e instanceof Error ? e.message : "Could not read the status.");
    } finally {
      if (latest.current === mine) setRunning(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const copy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(reportText(report));
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(null), 4000);
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-6 py-10">
      <header className="mb-6 flex flex-wrap items-center gap-3">
        <Link
          href="/"
          aria-label="Back to notebooks"
          title="Back to notebooks"
          className="rounded-lg px-2 py-1 text-sm text-[var(--muted)] transition hover:bg-hover hover:text-[var(--fg)]"
        >
          ←
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Status</h1>
        <div className="ml-auto flex items-center gap-2">
          <button className="btn" onClick={() => void run()} disabled={running}>
            {running ? "Checking…" : "Run checks again"}
          </button>
          <button className="btn" onClick={() => void copy()} disabled={!report}>
            Copy report
          </button>
        </div>
      </header>
      <p className="mb-5 text-[13px] text-[var(--muted)]">
        What is set up, what is missing, and how to fix it. Nothing here shows a key or a password.
      </p>

      {copied && (
        <p role="status" className="mb-4 text-[13px] text-[var(--muted)]">
          {copied === "yes" ? "Copied. Paste it into a message or an issue." : "Could not copy. Your browser blocked clipboard access."}
        </p>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-[13px] text-red-300">
          {error}
        </p>
      )}

      <Summary report={report} running={running} />

      {report?.groups.map((g) => (
        <section key={g.id} aria-labelledby={`status-${g.id}`} className="mt-8">
          <h2 id={`status-${g.id}`} className="text-[13px] font-semibold tracking-wide text-[var(--muted)] uppercase">
            {g.title}
          </h2>
          {g.note && <p className="mt-1 text-[11px] text-[var(--muted)]">{g.note}</p>}
          <ul className="mt-3 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {g.items.map((i) => (
              <li key={i.id} className="flex gap-3 px-4 py-3" aria-busy={i.pending || undefined}>
                <Badge item={i} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{i.label}</p>
                  <p className="mt-0.5 text-[13px] break-words text-[var(--muted)]">{i.detail}</p>
                  {i.fix && (
                    <p className="mt-1 text-[11px] break-words text-[var(--fg)]">
                      <span className="font-semibold">{i.level === "ok" ? "Tip: " : "How to fix: "}</span>
                      {i.fix}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {report && (
        <section aria-labelledby="status-errors" className="mt-8">
          <h2 id="status-errors" className="text-[13px] font-semibold tracking-wide text-[var(--muted)] uppercase">
            Recent errors
          </h2>
          {report.recentErrors.length === 0 ? (
            <p className="mt-2 text-[13px] text-[var(--muted)]">None since the app started.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
              {report.recentErrors.map((e, n) => (
                <li key={`${e.at}-${n}`} className="px-4 py-3">
                  <p className="text-[11px] text-[var(--muted)]">
                    {new Date(e.at).toLocaleTimeString()} · HTTP {e.status}
                  </p>
                  <p className="mt-0.5 text-[13px] break-words">{e.message}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
