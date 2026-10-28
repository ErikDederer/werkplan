import { utcToZoned, zonedToUtc, addDays } from "@/lib/scheduling/time";
import type { Channel, SkipReason } from "./events";

/**
 * Who may be contacted on which channel. Pure, so the rules are testable.
 *
 * - E-mail, transactional: contract basis (Art. 6 (1) b DSGVO) – allowed
 *   unless the customer unsubscribed.
 * - SMS/WhatsApp, transactional: needs the opt-in from the booking.
 * - Anything marketing: needs an active marketing opt-in for that channel.
 * - An unsubscribed channel is off regardless of consent.
 */
export type Reachability = {
  email: string | null;
  phone: string | null;
  optedOut: readonly string[];
  /** Active consents as "channel:purpose". */
  consents: ReadonlySet<string>;
};

export type ChannelChoice =
  | { ok: true; channel: Channel; recipient: string }
  | { ok: false; reason: SkipReason };

export function chooseChannel(
  preference: readonly Channel[],
  purpose: "transactional" | "marketing",
  who: Reachability
): ChannelChoice {
  let reason: SkipReason = "no_contact";
  // Most specific reason wins when nothing works: opted out > no consent > no contact.
  const rank: Record<string, number> = { no_contact: 0, no_consent: 1, opted_out: 2 };
  const note = (r: SkipReason) => {
    if (rank[r] > rank[reason]) reason = r;
  };

  for (const channel of preference) {
    const recipient = channel === "email" ? who.email : who.phone;
    if (!recipient) {
      note("no_contact");
      continue;
    }
    if (who.optedOut.includes(channel)) {
      note("opted_out");
      continue;
    }
    const needsConsent = purpose === "marketing" || channel !== "email";
    if (needsConsent && !who.consents.has(`${channel}:${purpose}`)) {
      note("no_consent");
      continue;
    }
    return { ok: true, channel, recipient };
  }
  return { ok: false, reason };
}

/**
 * Next allowed send time if `now` is within quiet hours (workshop-local,
 * e.g. 20:00–08:00), otherwise null (send now).
 */
export function quietHoursDelay(
  now: Date,
  timezone: string,
  quiet: { start: string; end: string }
): Date | null {
  const local = utcToZoned(now, timezone);
  const t = local.time;
  const overnight = quiet.start > quiet.end;
  const inQuiet = overnight ? t >= quiet.start || t < quiet.end : t >= quiet.start && t < quiet.end;
  if (!inQuiet) return null;
  const day = overnight && t >= quiet.start ? addDays(local.date, 1) : local.date;
  return zonedToUtc(day, quiet.end, timezone);
}

/** Retry backoff: 2, 4, 8, 16 minutes; give up after 5 attempts. */
export const MAX_ATTEMPTS = 5;
export function retryDelayMinutes(attempt: number): number {
  return 2 ** Math.min(attempt, 4);
}
