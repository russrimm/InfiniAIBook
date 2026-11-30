import type { RecentError } from "./errorlog";

/**
 * The shape of the Status report, and the parts of it the browser also uses.
 * Nothing here touches the server (files, the database, child processes), so
 * the Status page can import it; the checks themselves are in status.ts.
 */

export type Level = "ok" | "warn" | "problem" | "off";

export type StatusItem = {
  id: string;
  label: string;
  level: Level;
  detail: string;
  /** What to do about it, when there is something to do. */
  fix?: string;
  /** Still being checked; the page shows "Checking" instead of a level. */
  pending?: boolean;
};

export type StatusGroup = {
  id: string;
  title: string;
  note?: string;
  items: StatusItem[];
};

export type StatusReport = {
  generatedAt: number;
  /** Whether the slow checks (model service, Python, ffmpeg) have run. */
  probed: boolean;
  groups: StatusGroup[];
  problems: number;
  warnings: number;
  recentErrors: RecentError[];
};

export function countIssues(groups: StatusGroup[]): { problems: number; warnings: number } {
  let problems = 0;
  let warnings = 0;
  for (const g of groups) {
    for (const item of g.items) {
      if (item.pending) continue;
      if (item.level === "problem") problems++;
      else if (item.level === "warn") warnings++;
    }
  }
  return { problems, warnings };
}

const LEVEL_WORD: Record<Level, string> = { ok: "OK", warn: "Check", problem: "Problem", off: "Off" };

export const levelWord = (level: Level): string => LEVEL_WORD[level];

/** Plain text for pasting into an issue or a message. */
export function reportText(report: StatusReport): string {
  const lines = [`InfiniAIBook status, ${new Date(report.generatedAt).toISOString()}`, ""];
  for (const g of report.groups) {
    lines.push(g.title.toUpperCase());
    for (const i of g.items) {
      lines.push(`[${i.pending ? "..." : LEVEL_WORD[i.level]}] ${i.label}: ${i.detail}`);
      if (i.fix) lines.push(`      Fix: ${i.fix}`);
    }
    lines.push("");
  }
  if (report.recentErrors.length) {
    lines.push("RECENT ERRORS");
    for (const e of report.recentErrors) lines.push(`${new Date(e.at).toISOString()} (${e.status}) ${e.message}`);
  }
  return lines.join("\n").trimEnd() + "\n";
}
