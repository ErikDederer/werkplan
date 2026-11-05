import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { authenticateMember, preflight } from "@/lib/mobile-api/auth";
import { mobileRoute, noStore } from "@/lib/mobile-api/handler";
import { createVoiceNote, listVoiceNotes, processVoiceNote } from "@/lib/inspection/service";
import { ApiError } from "@/lib/public-api/auth";

export const OPTIONS = preflight;
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "digital_inspection");
    const jobId = z.uuid().parse((await params).id);
    return Response.json({ voiceNotes: await listVoiceNotes(getDb(), actor.workshopId, jobId) }, { headers: noStore });
  });
}

/** multipart/form-data: audio, durationSeconds?. Transcript + German summary are appended to the job notes. */
export async function POST(request: Request, { params }: Ctx) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "digital_inspection");
    const jobId = z.uuid().parse((await params).id);
    const form = await request.formData().catch(() => {
      throw new ApiError(400, "invalid_body", "Erwartet multipart/form-data.");
    });
    const audio = form.get("audio");
    if (!(audio instanceof File) || audio.size === 0) throw new ApiError(400, "missing_audio", "Keine Aufnahme erhalten.");
    const duration = Number(form.get("durationSeconds"));
    const db = getDb();
    const noteId = await createVoiceNote(db, actor, jobId, audio, Number.isFinite(duration) ? duration : null);
    after(() => processVoiceNote(db, noteId, actor.features, actor.workshop.timezone));
    return Response.json({ id: noteId }, { status: 201, headers: noStore });
  });
}
