import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Channel } from "./events";

/**
 * Signed links for customers without a login: manage an appointment,
 * unsubscribe, tracked campaign/review links. The token is compact binary
 * (fits in an SMS): kind | uuid | expiry | channel, plus a truncated
 * HMAC-SHA256. Nothing is stored server-side; changing
 * LINK_SIGNING_SECRET invalidates all links.
 */

const KINDS = { appointment: 1, unsubscribe: 2, click: 3, approval: 4, deposit: 5, ical: 6 } as const;
export type LinkKind = keyof typeof KINDS;

const CHANNEL_CODES: Record<Channel, number> = { email: 1, sms: 2, whatsapp: 3 };
const SIG_BYTES = 12;
const BODY_BYTES = 1 + 16 + 4 + 1;

function secret(): string {
  const value = process.env.LINK_SIGNING_SECRET;
  if (value) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("LINK_SIGNING_SECRET fehlt – Kundenlinks können nicht signiert werden.");
  }
  return "werkplan-dev-link-secret";
}

const sign = (body: Buffer) => createHmac("sha256", secret()).update(body).digest().subarray(0, SIG_BYTES);

export type LinkPayload = {
  kind: LinkKind;
  id: string;
  expiresAt: Date;
  channel?: Channel;
};

export function createLinkToken({ kind, id, expiresAt, channel }: LinkPayload): string {
  const body = Buffer.alloc(BODY_BYTES);
  body.writeUInt8(KINDS[kind], 0);
  Buffer.from(id.replace(/-/g, ""), "hex").copy(body, 1);
  body.writeUInt32BE(Math.floor(expiresAt.getTime() / 1000), 17);
  body.writeUInt8(channel ? CHANNEL_CODES[channel] : 0, 21);
  return Buffer.concat([body, sign(body)]).toString("base64url");
}

/** Null for anything forged, truncated, expired or of another kind. */
export function verifyLinkToken(token: string, kind: LinkKind, now = new Date()): LinkPayload | null {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length !== BODY_BYTES + SIG_BYTES) return null;
  const body = raw.subarray(0, BODY_BYTES);
  if (!timingSafeEqual(raw.subarray(BODY_BYTES), sign(body))) return null;
  if (body.readUInt8(0) !== KINDS[kind]) return null;
  const expiresAt = new Date(body.readUInt32BE(17) * 1000);
  if (expiresAt <= now) return null;
  const hex = body.subarray(1, 17).toString("hex");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const code = body.readUInt8(21);
  const channel = (Object.entries(CHANNEL_CODES).find(([, c]) => c === code)?.[0] as Channel | undefined) ?? undefined;
  return { kind, id, expiresAt, channel };
}

/** Public base URL of WerkPlan (customer pages live here, not on the workshop site). */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

const DAY = 86_400_000;

export const links = {
  /** Valid until a day after the appointment. */
  appointment: (jobId: string, startsAt: Date) =>
    `${appUrl()}/t/${createLinkToken({ kind: "appointment", id: jobId, expiresAt: new Date(startsAt.getTime() + DAY) })}`,
  /** Valid for two years: an unsubscribe link must keep working. */
  unsubscribe: (customerId: string, channel: Channel, now = new Date()) =>
    `${appUrl()}/u/${createLinkToken({ kind: "unsubscribe", id: customerId, channel, expiresAt: new Date(now.getTime() + 730 * DAY) })}`,
  /** Approval of additional work found during the inspection: 14 days. */
  approval: (jobId: string, now = new Date()) =>
    `${appUrl()}/f/${createLinkToken({ kind: "approval", id: jobId, expiresAt: new Date(now.getTime() + 14 * DAY) })}`,
  /** Deposit payment: valid until a day after the appointment. */
  deposit: (depositId: string, startsAt: Date) =>
    `${appUrl()}/d/${createLinkToken({ kind: "deposit", id: depositId, expiresAt: new Date(startsAt.getTime() + DAY) })}`,
  /** iCal subscription for the workshop's own calendar/DMS: 5 years, revoked by a new feed id. */
  icalFeed: (feedId: string, now = new Date()) =>
    `${appUrl()}/api/connectors/ical/${createLinkToken({ kind: "ical", id: feedId, expiresAt: new Date(now.getTime() + 1826 * DAY) })}.ics`,
  click: (notificationId: string, now = new Date()) =>
    `${appUrl()}/r/${createLinkToken({ kind: "click", id: notificationId, expiresAt: new Date(now.getTime() + 180 * DAY) })}`,
};
