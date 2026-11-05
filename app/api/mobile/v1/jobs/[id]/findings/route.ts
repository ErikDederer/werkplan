import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { authenticateMember, preflight } from "@/lib/mobile-api/auth";
import { mobileRoute, noStore } from "@/lib/mobile-api/handler";
import { createFinding, listFindings, processFinding } from "@/lib/inspection/service";
import { ApiError } from "@/lib/public-api/auth";

export const OPTIONS = preflight;
// STT + AI text run after the response.
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

const id = z.uuid();

export async function GET(request: Request, { params }: Ctx) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "digital_inspection");
    const jobId = id.parse((await params).id);
    return Response.json({ findings: await listFindings(getDb(), actor.workshopId, jobId) }, { headers: noStore });
  });
}

/**
 * multipart/form-data: urgency (red|yellow|green), note?, photos (0–6
 * images), audio? (voice note). Returns 201 with the finding id; the
 * transcript and customer text follow within seconds.
 */
export async function POST(request: Request, { params }: Ctx) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "digital_inspection");
    const jobId = id.parse((await params).id);
    const form = await request.formData().catch(() => {
      throw new ApiError(400, "invalid_body", "Erwartet multipart/form-data.");
    });
    const urgency = z.enum(["red", "yellow", "green"]).parse(form.get("urgency"));
    const noteRaw = form.get("note");
    const note = typeof noteRaw === "string" && noteRaw.trim() ? noteRaw.trim().slice(0, 2000) : null;
    const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    const audioRaw = form.get("audio");
    const audio = audioRaw instanceof File && audioRaw.size > 0 ? audioRaw : null;

    const db = getDb();
    const findingId = await createFinding(db, actor, jobId, { urgency, note, photos, audio });
    after(() => processFinding(db, findingId, actor.features));
    return Response.json({ id: findingId }, { status: 201, headers: noStore });
  });
}
