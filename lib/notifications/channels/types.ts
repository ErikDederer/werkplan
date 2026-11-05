import type { Channel } from "../events";

export type OutgoingMessage = {
  to: string;
  /** E-mail only. */
  subject?: string | null;
  text: string;
  html?: string;
  /** Sender display name (the workshop). */
  fromName: string;
  replyTo?: string | null;
  /** Unsubscribe headers (RFC 8058) etc., e-mail only. */
  headers?: Record<string, string>;
  /** Stable per notification so a retried send isn't delivered twice where the provider supports it. */
  idempotencyKey: string;
  /** Customer language, for providers that need it (WhatsApp templates). */
  language: string;
  /** E-mail only, e.g. the .ics of a calendar export. */
  attachments?: { filename: string; contentType: string; content: string }[];
};

export type SendResult = { providerMessageId: string | null };

/** A provider behind one channel. Real implementations never run in tests or mock mode. */
export interface ChannelAdapter {
  readonly channel: Channel;
  readonly provider: string;
  send(message: OutgoingMessage): Promise<SendResult>;
}

/** The provider rejected the message for good (invalid number, blocked address): don't retry. */
export class PermanentDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentDeliveryError";
  }
}

/** HTTP status → retry or give up. 408/429/5xx are worth another attempt. */
export function deliveryError(provider: string, status: number, detail: string): Error {
  const message = `${provider} ${status}: ${detail.slice(0, 300)}`;
  return status >= 400 && status < 500 && status !== 408 && status !== 429
    ? new PermanentDeliveryError(message)
    : new Error(message);
}
