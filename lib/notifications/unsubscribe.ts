import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { communicationConsents, customers, notifications, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import type { Channel } from "./events";
import { verifyLinkToken } from "./links";
import { bookingUrl } from "./render";

export type UnsubscribeView = {
  workshopName: string;
  channel: Channel;
  language: "de" | "en";
  alreadyUnsubscribed: boolean;
};

export async function loadUnsubscribe(db: Db, token: string): Promise<UnsubscribeView | null> {
  const link = verifyLinkToken(token, "unsubscribe");
  if (!link?.channel) return null;
  const [row] = await db
    .select({ opted: customers.optedOutChannels, language: customers.preferredLanguage, workshopName: workshops.name })
    .from(customers)
    .innerJoin(workshops, eq(workshops.id, customers.workshopId))
    .where(eq(customers.id, link.id));
  if (!row) return null;
  return {
    workshopName: row.workshopName,
    channel: link.channel,
    language: row.language === "de" ? "de" : "en",
    alreadyUnsubscribed: row.opted.includes(link.channel),
  };
}

/**
 * One-click unsubscribe (page button or RFC 8058 POST): the channel is
 * blocked for this customer and every active consent on it is revoked
 * with a timestamp. Idempotent.
 */
export async function unsubscribe(db: Db, token: string): Promise<boolean> {
  const link = verifyLinkToken(token, "unsubscribe");
  if (!link?.channel) return false;
  const channel = link.channel;
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(customers)
      .set({
        optedOutChannels: sql`(select array_agg(distinct c) from unnest(array_append(${customers.optedOutChannels}, ${channel})) c)`,
      })
      .where(eq(customers.id, link.id))
      .returning({ id: customers.id });
    if (updated.length === 0) return false;
    await tx
      .update(communicationConsents)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(communicationConsents.customerId, link.id),
          eq(communicationConsents.channel, channel),
          isNull(communicationConsents.revokedAt)
        )
      );
    return true;
  });
}

/**
 * Tracked link from a campaign or review request: records the first click
 * and returns where to send the customer.
 */
export async function resolveClick(db: Db, token: string): Promise<string | null> {
  const link = verifyLinkToken(token, "click");
  if (!link) return null;
  const [row] = await db
    .select({ n: notifications, workshop: workshops })
    .from(notifications)
    .innerJoin(workshops, eq(workshops.id, notifications.workshopId))
    .where(eq(notifications.id, link.id));
  if (!row) return null;
  await db
    .update(notifications)
    .set({ clickedAt: new Date() })
    .where(and(eq(notifications.id, link.id), isNull(notifications.clickedAt)));
  if (row.n.event === "review_request") {
    return parseWorkshopSettings(row.workshop.settings).googleReviewUrl ?? null;
  }
  return bookingUrl(row.workshop, row.n.payload.serviceSlug);
}
