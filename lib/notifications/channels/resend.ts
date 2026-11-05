import "server-only";
import type { ChannelAdapter, OutgoingMessage, SendResult } from "./types";
import { deliveryError } from "./types";

/**
 * E-mail via Resend (REST). EMAIL_FROM is the verified sender address,
 * e.g. "termine@werkplan.example"; the display name is the workshop's.
 * Resend offers an EU region (eu-west-1) for the sending domain.
 */
export class ResendEmailAdapter implements ChannelAdapter {
  readonly channel = "email" as const;
  readonly provider = "resend";

  static isConfigured(): boolean {
    return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  }

  async send(message: OutgoingMessage): Promise<SendResult> {
    const address = process.env.EMAIL_FROM!.replace(/^.*<([^>]+)>.*$/, "$1");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": message.idempotencyKey,
      },
      body: JSON.stringify({
        from: `${message.fromName.replace(/["<>]/g, "")} <${address}>`,
        to: [message.to],
        subject: message.subject ?? "",
        text: message.text,
        html: message.html,
        reply_to: message.replyTo ?? undefined,
        headers: message.headers,
        attachments: message.attachments?.map((a) => ({
          filename: a.filename,
          content: Buffer.from(a.content, "utf8").toString("base64"),
          content_type: a.contentType,
        })),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw deliveryError("Resend", res.status, await res.text());
    const data = (await res.json()) as { id?: string };
    return { providerMessageId: data.id ?? null };
  }
}
