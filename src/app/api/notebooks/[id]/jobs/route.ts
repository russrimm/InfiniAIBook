import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { isJobRunning } from "@/lib/jobs";
import { deriveJob, isJobKind, recentJobs, runningCount, type JobEntry, type JobFields, type JobsReply } from "@/lib/jobslist";
import { resumeStalledTrainings } from "@/lib/trainingbuild";
import { isClipRunning } from "@/lib/videoclipstore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Row = { id: string; type: string; title: string; created_at: number; fields: string; plan_type: string | null };

// One json_extract call reads every field the list needs in a single pass over
// the body, so the (large) scripts, transcripts and turns are never shipped or
// parsed here. The order matches FIELD_NAMES.
const FIELD_NAMES = ["progress", "stage", "narratingAt", "heartbeatAt", "run", "renderedAt", "note", "createdAt", "clips", "options"] as const;
const FIELD_PATHS = FIELD_NAMES.map((name) => `'$.${name}'`).join(", ");

function fieldsOf(raw: string): JobFields {
  try {
    const values = JSON.parse(raw) as unknown[];
    const out: Record<string, unknown> = {};
    FIELD_NAMES.forEach((name, i) => {
      if (values[i] !== null && values[i] !== undefined) out[name] = values[i];
    });
    return out as JobFields;
  } catch {
    return {};
  }
}

/**
 * What this notebook is building and what finished lately: audio narration,
 * whiteboard and motion videos, training videos and video clips.
 *
 * Read-only and cheap enough to poll. The state comes from each artifact row
 * and from whether this process still has the build running, so a build a
 * restart ended is reported as interrupted instead of running forever. Only
 * titles, states and short plain-language messages are returned.
 */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const nb = db.prepare("SELECT id FROM notebooks WHERE id = ?").get(id);
    if (!nb) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // An Azure render outlives this process, so one left mid-render by a
    // restart is picked up again here, as the notebook and artifact reads do.
    resumeStalledTrainings(id);

    const rows = db
      .prepare(
        `SELECT id, type, title, created_at, json_extract(content, ${FIELD_PATHS}) AS fields,
                json_type(content, '$.plan') AS plan_type
         FROM artifacts
         WHERE notebook_id = ? AND type IN ('video', 'motion', 'training', 'clip', 'podcast') AND json_valid(content)`
      )
      .all(id) as unknown as Row[];

    const entries: JobEntry[] = [];
    for (const r of rows) {
      if (!isJobKind(r.type)) continue;
      const live = r.type === "clip" ? isClipRunning(r.id) : isJobRunning(r.id);
      const entry = deriveJob(
        { id: r.id, type: r.type, title: r.title, createdAt: r.created_at, fields: { ...fieldsOf(r.fields), hasPlan: r.plan_type === "object" } },
        live,
      );
      if (entry) entries.push(entry);
    }

    const now = Date.now();
    const jobs = recentJobs(entries, now);
    const reply: JobsReply = { jobs, running: runningCount(jobs), serverTime: now };
    return ok(reply);
  } catch (e) {
    return fail(e);
  }
}
