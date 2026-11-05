import { getDb } from "@/lib/db/client";
import { handleCallEvent, workshopForNumber } from "@/lib/phone/agent";
import { twiml, verifyTwilioSignature } from "@/lib/phone/providers/twilio";
import { appUrl } from "@/lib/notifications/links";
import { featuresOf } from "@/lib/workshops/features";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";

export const maxDuration = 60;

/**
 * Twilio voice webhook: the first request of a call has no SpeechResult
 * (greeting), every <Gather> posts back here with the recognized speech.
 * Configure the number's "A call comes in" URL to this route.
 */
export async function POST(request: Request) {
  const base = `${appUrl()}/api/phone/v1/twilio/voice`;
  // Twilio signs the exact URL it called, query string included.
  const url = new URL(request.url).search ? `${base}${new URL(request.url).search}` : base;
  const params = new URLSearchParams(await request.text());
  if (!verifyTwilioSignature(url, params, request.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }
  const db = getDb();
  const workshop = await workshopForNumber(db, params.get("To"));
  const callId = params.get("CallSid") ?? "";
  if (!workshop || !callId) {
    return new Response('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', { headers: { "Content-Type": "text/xml" } });
  }
  const features = await featuresOf(db, workshop);
  // The first request of a call starts it; <Gather> posts back with ?turn=1
  // (SpeechResult is missing when the caller said nothing).
  const isTurn = new URL(request.url).searchParams.get("turn") === "1";
  const reply = await handleCallEvent(
    db,
    workshop,
    features,
    isTurn
      ? { type: "speech", provider: "twilio", callId, text: params.get("SpeechResult") }
      : { type: "start", provider: "twilio", callId, from: params.get("From"), to: params.get("To") }
  );
  dispatchSoon(workshop.id);
  return twiml(reply, `${base}?turn=1`);
}
