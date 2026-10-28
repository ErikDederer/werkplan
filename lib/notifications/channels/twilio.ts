import "server-only";
import type { ChannelAdapter, OutgoingMessage, SendResult } from "./types";
import { deliveryError } from "./types";

/**
 * SMS via Twilio Programmable Messaging. Sender is a Messaging Service
 * (TWILIO_MESSAGING_SERVICE_SID, recommended: alphanumeric sender ID for
 * Germany) or a number (TWILIO_FROM).
 */
export class TwilioSmsAdapter implements ChannelAdapter {
  readonly channel = "sms" as const;
  readonly provider = "twilio";

  static isConfigured(): boolean {
    return Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM)
    );
  }

  async send(message: OutgoingMessage): Promise<SendResult> {
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const form = new URLSearchParams({ To: message.to, Body: message.text });
    if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
    else form.set("From", process.env.TWILIO_FROM!);

    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw deliveryError("Twilio", res.status, await res.text());
    const data = (await res.json()) as { sid?: string };
    return { providerMessageId: data.sid ?? null };
  }
}
