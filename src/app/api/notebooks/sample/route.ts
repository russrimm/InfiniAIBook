import { ok, fail } from "@/lib/http";
import { createSampleNotebook } from "@/lib/sample";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Creates the sample notebook (a few short sources about InfiniAIBook itself,
 * and a note of questions to try), or returns the one that already exists.
 * `201 { id, created: true, warnings }` for a new one, `200` for the existing
 * one. Warnings say why search by meaning is off when no embedding model works.
 */
export async function POST() {
  try {
    const { id, created, warnings } = await createSampleNotebook();
    return ok({ id, created, warnings }, created ? 201 : 200);
  } catch (e) {
    return fail(e);
  }
}
