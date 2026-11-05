import { z } from "zod";
import { getStaff } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { handleCallEvent } from "@/lib/phone/agent";
import { voiceFor } from "@/lib/phone/voices";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import { loadWorkshopWithFeatures } from "@/lib/workshops/features";

export const maxDuration = 60;

const body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), callId: z.string().min(8).max(64), from: z.string().max(30).nullable() }),
  z.object({ type: z.literal("speech"), callId: z.string().min(8).max(64), text: z.string().max(1000).nullable() }),
  z.object({ type: z.literal("hangup"), callId: z.string().min(8).max(64) }),
]);

/**
 * Mock voice provider for the WerkPlan call simulator: the same call flow
 * as the Twilio webhook, with text instead of audio. Staff only; the
 * answer also names the voice Twilio would use.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const db = getDb();
  const loaded = await loadWorkshopWithFeatures(db, staff.workshopId);
  if (!loaded) return Response.json({ error: "not_found" }, { status: 404 });
  const e = parsed.data;
  // Simulator call ids are namespaced per workshop so they can't touch another tenant's call.
  const callId = `${staff.workshopId.slice(0, 8)}-${e.callId}`;
  const reply = await handleCallEvent(
    db,
    loaded.workshop,
    loaded.features,
    e.type === "start"
      ? { type: "start", provider: "mock", callId, from: e.from, to: null }
      : e.type === "speech"
        ? { type: "speech", provider: "mock", callId, text: e.text }
        : { type: "hangup", provider: "mock", callId }
  );
  if (reply.action !== "listen" && reply.callRowId) {
    await handleCallEvent(db, loaded.workshop, loaded.features, { type: "hangup", provider: "mock", callId });
  }
  dispatchSoon(staff.workshopId);
  return Response.json({ ...reply, voice: voiceFor(reply.language) }, { headers: { "Cache-Control": "no-store" } });
}
