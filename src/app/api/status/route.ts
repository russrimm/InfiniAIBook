import { ok, fail } from "@/lib/http";
import { fullStatus, quickStatus } from "@/lib/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What is set up and what is not, for the Status page. Without a query it
 * answers at once from settings and the database. With `?probe=1` it also asks
 * the model service for its models and starts Python, ffmpeg and HyperFrames,
 * which takes a few seconds. No keys or tokens are ever included.
 */
export async function GET(req: Request) {
  try {
    const probe = new URL(req.url).searchParams.get("probe") === "1";
    return ok(probe ? await fullStatus() : quickStatus());
  } catch (e) {
    return fail(e);
  }
}
