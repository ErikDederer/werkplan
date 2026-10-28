import { randomUUID } from "node:crypto";
import type { Channel } from "../events";
import type { ChannelAdapter, OutgoingMessage, SendResult } from "./types";

/**
 * Accepts every message without contacting anyone. The rendered text is
 * stored in the notification log, so WerkPlan's Postausgang shows exactly
 * what a customer would have received. Used in development, tests, demo
 * workshops and whenever a provider isn't configured.
 */
export class MockAdapter implements ChannelAdapter {
  readonly provider = "mock";
  constructor(readonly channel: Channel) {}

  async send(message: OutgoingMessage): Promise<SendResult> {
    if (process.env.NOTIFICATIONS_MOCK_LOG === "1") {
      console.info(`[mock-${this.channel}] → ${message.to}\n${message.subject ?? ""}\n${message.text}`);
    }
    return { providerMessageId: `mock-${randomUUID()}` };
  }
}
