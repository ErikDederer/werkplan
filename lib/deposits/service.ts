import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { customers, deposits, jobServices, jobs, notifications, services, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import type { Feature } from "@/lib/domain/features";
import { appUrl, links, verifyLinkToken } from "@/lib/notifications/links";
import { getPaymentProvider, PaymentError } from "@/lib/payments";
import { utcToZoned } from "@/lib/scheduling/time";
import { depositAmount } from "./amount";

/**
 * Deposits (phase 7). Online bookings (website, AI chat, phone) of
 * services with a deposit – or by customers with repeated no-shows – get a
 * deposit row and a payment link through the outbox. What happens to the
 * money on cancellation is decided by a DB trigger (same rules for every
 * client); refunds run here through the payment adapter.
 */

type Workshop = typeof workshops.$inferSelect;

export async function requireDepositFor(
  db: Db,
  workshop: Workshop,
  features: Set<Feature>,
  jobId: string
): Promise<{ amountCents: number; payUrl: string } | null> {
  if (!features.has("deposits")) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job?.customerId) return null;
  const [customer] = await db.select().from(customers).where(eq(customers.id, job.customerId));
  const svc = await db
    .select({ deposit: services.depositCents })
    .from(jobServices)
    .innerJoin(services, eq(services.id, jobServices.serviceId))
    .where(eq(jobServices.jobId, jobId));
  const settings = parseWorkshopSettings(workshop.settings).deposits;
  const amount = depositAmount({
    serviceDeposits: svc.map((s) => s.deposit),
    noShowCount: customer?.noShowCount ?? 0,
    noShowThreshold: settings.noShowThreshold,
    noShowDepositCents: settings.noShowDepositCents,
  });
  if (!amount) return null;
  const [row] = await db
    .insert(deposits)
    .values({ workshopId: workshop.id, jobId, customerId: job.customerId, amountCents: amount.amountCents, reason: amount.reason })
    .onConflictDoNothing()
    .returning();
  if (!row) return null;
  await db
    .insert(notifications)
    .values({
      workshopId: workshop.id,
      customerId: job.customerId,
      jobId,
      vehicleId: job.vehicleId,
      event: "deposit_request",
      dedupeKey: `deposit:${row.id}`,
      payload: { startsAt: job.startsAt.toISOString(), depositId: row.id },
    })
    .onConflictDoNothing();
  return { amountCents: row.amountCents, payUrl: links.deposit(row.id, job.startsAt) };
}

export type DepositView = {
  id: string;
  token: string;
  status: typeof deposits.$inferSelect["status"];
  amountCents: number;
  reason: "service" | "no_show_history";
  language: "de" | "en";
  workshop: { name: string; phone: string | null };
  appointment: string;
  services: string[];
  freeCancellationHours: number;
  policyText: string | null;
  payWithinHours: number;
  mode: "mock" | "live";
};

async function loadDeposit(db: Db, token: string) {
  const link = verifyLinkToken(token, "deposit");
  if (!link) return null;
  const [row] = await db
    .select({ deposit: deposits, job: jobs, workshop: workshops, lang: customers.preferredLanguage, email: customers.email })
    .from(deposits)
    .innerJoin(jobs, eq(jobs.id, deposits.jobId))
    .innerJoin(workshops, eq(workshops.id, deposits.workshopId))
    .leftJoin(customers, eq(customers.id, deposits.customerId))
    .where(eq(deposits.id, link.id));
  return row ?? null;
}

export async function loadDepositView(db: Db, token: string): Promise<DepositView | null> {
  const row = await loadDeposit(db, token);
  if (!row) return null;
  const settings = parseWorkshopSettings(row.workshop.settings);
  const language = row.lang === "de" ? "de" : "en";
  const names = await db
    .select({ de: services.nameDe, en: services.nameEn })
    .from(jobServices)
    .innerJoin(services, eq(services.id, jobServices.serviceId))
    .where(eq(jobServices.jobId, row.job.id));
  const locale = language === "de" ? "de-DE" : "en-GB";
  return {
    id: row.deposit.id,
    token,
    status: row.deposit.status,
    amountCents: row.deposit.amountCents,
    reason: row.deposit.reason,
    language,
    workshop: { name: row.workshop.name, phone: row.workshop.phone },
    appointment: new Intl.DateTimeFormat(locale, { timeZone: row.workshop.timezone, dateStyle: "full", timeStyle: "short" }).format(row.job.startsAt),
    services: names.map((n) => (language === "de" ? n.de : n.en)),
    freeCancellationHours: settings.cancellationPolicy?.freeCancellationHours ?? 24,
    policyText: settings.cancellationPolicy ? (language === "de" ? settings.cancellationPolicy.textDe : settings.cancellationPolicy.textEn) : null,
    payWithinHours: settings.deposits.payWithinHours,
    mode: settings.deposits.mode,
  };
}

/** "Jetzt bezahlen": Stripe Checkout URL, or the mock checkout page. */
export async function startCheckout(db: Db, token: string): Promise<string | null> {
  const row = await loadDeposit(db, token);
  if (!row || row.deposit.status !== "pending" || row.job.status === "storniert") return null;
  const settings = parseWorkshopSettings(row.workshop.settings).deposits;
  const provider = getPaymentProvider(settings.mode, `${appUrl()}/d/${token}/testzahlung`);
  const local = utcToZoned(row.job.startsAt, row.workshop.timezone);
  const { url, sessionId } = await provider.createCheckout({
    amountCents: row.deposit.amountCents,
    description: `Anzahlung Werkstatttermin ${local.date.split("-").reverse().join(".")} ${local.time} – ${row.workshop.name}`,
    customerEmail: row.email,
    successUrl: `${appUrl()}/d/${token}?ok=paid`,
    cancelUrl: `${appUrl()}/d/${token}`,
    depositId: row.deposit.id,
  });
  await db.update(deposits).set({ provider: provider.name, checkoutSessionId: sessionId }).where(eq(deposits.id, row.deposit.id));
  return url;
}

/** Mock checkout: only for workshops in mock mode. */
export async function confirmMockPayment(db: Db, token: string): Promise<boolean> {
  const row = await loadDeposit(db, token);
  if (!row || row.deposit.status !== "pending") return false;
  if (parseWorkshopSettings(row.workshop.settings).deposits.mode !== "mock") return false;
  await markPaid(db, row.deposit.id, `mock_pi_${row.deposit.id.slice(0, 8)}`, "mock");
  return true;
}

export async function markPaid(db: Db, depositId: string, paymentRef: string, provider: "stripe" | "mock") {
  const updated = await db
    .update(deposits)
    .set({ status: "paid", paidAt: new Date(), paymentRef, provider, lastError: null })
    .where(and(eq(deposits.id, depositId), eq(deposits.status, "pending")))
    .returning({ jobId: deposits.jobId });
  // Paid after the job was cancelled meanwhile: refund right away.
  if (updated.length) {
    const [job] = await db.select({ status: jobs.status }).from(jobs).where(eq(jobs.id, updated[0].jobId));
    if (job?.status === "storniert") {
      await db.update(deposits).set({ status: "refund_pending" }).where(eq(deposits.id, depositId));
    }
  }
}

/** Stripe webhook: checkout.session.completed → paid. */
export async function handleStripeEvent(db: Db, event: { type: string; data: { object: Record<string, unknown> } }) {
  if (event.type !== "checkout.session.completed") return;
  const session = event.data.object as { metadata?: { deposit_id?: string }; payment_intent?: string; payment_status?: string };
  const id = session.metadata?.deposit_id;
  if (!id || session.payment_status !== "paid" || typeof session.payment_intent !== "string") return;
  await markPaid(db, id, session.payment_intent, "stripe");
}

/** Executes refunds the cancellation trigger marked as due. */
export async function runRefunds(db: Db): Promise<{ refunded: number; failed: number }> {
  const due = await db
    .select({ deposit: deposits })
    .from(deposits)
    .where(inArray(deposits.status, ["refund_pending"]))
    .limit(50);
  let refunded = 0;
  let failed = 0;
  for (const { deposit } of due) {
    // Refund through whoever took the money; mock payments need no call.
    const provider = getPaymentProvider(deposit.provider === "stripe" ? "live" : "mock", "");
    try {
      if (deposit.provider === "stripe" && deposit.paymentRef) {
        await provider.refund(deposit.paymentRef, deposit.amountCents, `refund-${deposit.id}`);
      }
      await db.update(deposits).set({ status: "refunded", refundedAt: new Date(), lastError: null }).where(eq(deposits.id, deposit.id));
      refunded++;
    } catch (err) {
      failed++;
      await db
        .update(deposits)
        .set({ lastError: err instanceof PaymentError ? err.message.slice(0, 300) : String(err).slice(0, 300) })
        .where(eq(deposits.id, deposit.id));
    }
  }
  return { refunded, failed };
}
