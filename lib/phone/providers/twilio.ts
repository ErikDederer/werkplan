import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CallReply } from "../agent";
import { recognizerFor, voiceFor } from "../voices";

/**
 * Twilio Programmable Voice: inbound calls hit /api/phone/v1/twilio/voice
 * (form-encoded); we answer with TwiML. <Gather input="speech"> does the
 * speech recognition, <Say> the voice – both in the caller's language from
 * the voice matrix. Requests are verified with X-Twilio-Signature.
 */

export function isTwilioVoiceConfigured(): boolean {
  return Boolean(process.env.TWILIO_AUTH_TOKEN);
}

/** https://www.twilio.com/docs/usage/security#validating-requests */
export function verifyTwilioSignature(url: string, params: URLSearchParams, signature: string | null): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token || !signature) return false;
  const data = [...params.keys()].sort().reduce((acc, k) => acc + k + params.getAll(k).join(""), url);
  const expected = createHmac("sha1", token).update(data).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

export function twiml(reply: CallReply, actionUrl: string): Response {
  const voice = voiceFor(reply.language);
  const say = reply.say ? `<Say voice="${voice.voice}" language="${voice.locale}">${xml(reply.say)}</Say>` : "";
  let body: string;
  if (reply.action === "transfer" && reply.transferTo) {
    body = `${say}<Dial>${xml(reply.transferTo)}</Dial>`;
  } else if (reply.action === "hangup") {
    body = `${say}<Hangup/>`;
  } else {
    const rec = recognizerFor(reply.listenLanguage ?? reply.language);
    body =
      `<Gather input="speech" action="${xml(actionUrl)}" method="POST" language="${rec.locale}" speechModel="${rec.model}" speechTimeout="2" timeout="6" actionOnEmptyResult="true">${say}</Gather>`;
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
    headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" },
  });
}
