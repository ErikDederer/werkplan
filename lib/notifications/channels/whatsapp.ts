import "server-only";
import type { ChannelAdapter, OutgoingMessage, SendResult } from "./types";
import { deliveryError } from "./types";

/**
 * WhatsApp Business via the Meta Cloud API. Business-initiated messages
 * must use a pre-approved template; WHATSAPP_TEMPLATE names a utility
 * template with a single body variable ({{1}}) that carries our rendered
 * text, approved once per language.
 */
export class WhatsAppCloudAdapter implements ChannelAdapter {
  readonly channel = "whatsapp" as const;
  readonly provider = "whatsapp_cloud";

  static isConfigured(): boolean {
    return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
  }

  async send(message: OutgoingMessage): Promise<SendResult> {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: message.to.replace(/[^\d]/g, ""),
          type: "template",
          template: {
            name: process.env.WHATSAPP_TEMPLATE || "werkplan_update",
            language: { code: message.language },
            components: [
              {
                type: "body",
                // Template variables may not contain line breaks or tabs.
                parameters: [{ type: "text", text: message.text.replace(/\s*\n+\s*/g, " · ") }],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!res.ok) throw deliveryError("WhatsApp", res.status, await res.text());
    const data = (await res.json()) as { messages?: { id: string }[] };
    return { providerMessageId: data.messages?.[0]?.id ?? null };
  }
}
