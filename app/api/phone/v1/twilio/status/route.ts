import { getDb } from "@/lib/db/client";
import { handleCallEvent, workshopForNumber } from "@/lib/phone/agent";
import { verifyTwilioSignature } from "@/lib/phone/providers/twilio";
import { appUrl } from "@/lib/notifications/links";
import { featuresOf } from "@/lib/workshops/features";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";

export const maxDuration = 60;

/** Twilio status callback ("completed"): close the call, write the summary, send queued SMS. */
export async function POST(request: Request) {
  const params = new URLSearchParams(await request.text());
  if (!verifyTwilioSignature(`${appUrl()}/api/phone/v1/twilio/status`, params, request.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }
  if (params.get("CallStatus") !== "completed") return new Response(null, { status: 204 });
  const db = getDb();
  const workshop = await workshopForNumber(db, params.get("To"));
  if (workshop) {
    await handleCallEvent(db, workshop, await featuresOf(db, workshop), { type: "hangup", provider: "twilio", callId: params.get("CallSid") ?? "" });
    dispatchSoon(workshop.id);
  }
  return new Response(null, { status: 204 });
}
