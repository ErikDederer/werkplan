import "server-only";
import type { Channel } from "../events";
import { MockAdapter } from "./mock";
import { ResendEmailAdapter } from "./resend";
import { TwilioSmsAdapter } from "./twilio";
import type { ChannelAdapter } from "./types";
import { WhatsAppCloudAdapter } from "./whatsapp";

export type { ChannelAdapter, OutgoingMessage } from "./types";
export { PermanentDeliveryError } from "./types";

const REAL = {
  email: ResendEmailAdapter,
  sms: TwilioSmsAdapter,
  whatsapp: WhatsAppCloudAdapter,
} as const;

/** Whether a real provider is configured for the channel (shown in settings). */
export function isProviderConfigured(channel: Channel): boolean {
  return REAL[channel].isConfigured();
}

/**
 * Real provider only if the workshop sends live AND the provider is
 * configured; everything else is simulated. Demo workshops are 'mock', so
 * invented demo numbers are never texted.
 */
export function getAdapter(channel: Channel, deliveryMode: "mock" | "live"): ChannelAdapter {
  if (deliveryMode === "live" && isProviderConfigured(channel)) return new REAL[channel]();
  return new MockAdapter(channel);
}
