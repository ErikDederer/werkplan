import type { Metadata } from "next";
import { CheckCircle2, CreditCard, Phone } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { loadDepositView } from "@/lib/deposits/service";
import { cn } from "@/lib/utils";
import { payAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Anzahlung für Ihren Termin",
  description: "Anzahlung für einen Werkstatttermin bezahlen.",
};

const COPY = {
  de: {
    title: "Anzahlung für Ihren Termin",
    invalid: "Dieser Link ist ungültig oder abgelaufen. Bitte rufen Sie uns an.",
    amount: "Anzahlung",
    appointment: "Termin",
    service: "Leistung",
    whyService: "Für diese Leistung bitten wir um eine Anzahlung. Sie wird mit der Rechnung verrechnet.",
    whyHistory: "Für Ihre Buchung bitten wir um eine Anzahlung. Sie wird mit der Rechnung verrechnet.",
    policy: (h: number) => `Bis ${h} Stunden vor dem Termin können Sie kostenfrei absagen – die Anzahlung wird dann vollständig erstattet. Bei späterer Absage oder Nichterscheinen behalten wir sie ein.`,
    within: (h: number) => `Bitte innerhalb von ${h} Stunden bezahlen.`,
    pay: "Jetzt bezahlen",
    secure: "Sichere Zahlung über Stripe (Karte, Apple Pay, Google Pay, SEPA je nach Verfügbarkeit).",
    demo: "Demo: Es wird nichts abgebucht – Sie landen auf einer Testzahlungsseite.",
    paid: "Danke! Die Anzahlung ist eingegangen.",
    paidPending: "Danke! Die Zahlung wird bestätigt, das dauert meist nur einen Moment.",
    refunded: "Die Anzahlung wurde erstattet.",
    refundPending: "Der Termin wurde rechtzeitig abgesagt – die Anzahlung wird erstattet.",
    forfeited: "Die Anzahlung wurde gemäß den Stornobedingungen einbehalten.",
    cancelled: "Der Termin wurde abgesagt; es ist keine Zahlung mehr nötig.",
    error: "Die Zahlung konnte gerade nicht gestartet werden. Bitte versuchen Sie es erneut oder rufen Sie uns an.",
    questions: "Fragen? Rufen Sie uns an:",
  },
  en: {
    title: "Deposit for your appointment",
    invalid: "This link is invalid or has expired. Please give us a call.",
    amount: "Deposit",
    appointment: "Appointment",
    service: "Service",
    whyService: "We ask for a deposit for this service. It is deducted from your invoice.",
    whyHistory: "We ask for a deposit for your booking. It is deducted from your invoice.",
    policy: (h: number) => `You can cancel free of charge up to ${h} hours before the appointment and the deposit is refunded in full. If you cancel later or do not show up, it is retained.`,
    within: (h: number) => `Please pay within ${h} hours.`,
    pay: "Pay now",
    secure: "Secure payment via Stripe (card, Apple Pay, Google Pay, SEPA where available).",
    demo: "Demo: nothing is charged – you will see a test payment page.",
    paid: "Thank you! We received your deposit.",
    paidPending: "Thank you! Your payment is being confirmed, this usually takes a moment.",
    refunded: "The deposit has been refunded.",
    refundPending: "The appointment was cancelled in time – the deposit will be refunded.",
    forfeited: "The deposit was retained according to the cancellation policy.",
    cancelled: "The appointment was cancelled; no payment is needed.",
    error: "The payment could not be started. Please try again or give us a call.",
    questions: "Questions? Call us:",
  },
};

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; error?: string }> };

export default async function DepositPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { ok, error } = await searchParams;
  const view = await loadDepositView(getDb(), token);
  if (!view) {
    return (
      <CustomerShell workshopName={null} lang="de">
        <h1 className="font-heading text-2xl font-semibold">{COPY.de.title}</h1>
        <p className="mt-3 text-muted-foreground">{COPY.de.invalid}</p>
        <p className="mt-2 text-sm text-muted-foreground" lang="en">{COPY.en.invalid}</p>
      </CustomerShell>
    );
  }
  const t = COPY[view.language];
  const amount = new Intl.NumberFormat(view.language === "de" ? "de-DE" : "en-GB", { style: "currency", currency: "EUR" }).format(view.amountCents / 100);
  const state =
    view.status === "paid" ? t.paid
    : view.status === "pending" && ok === "paid" ? t.paidPending
    : view.status === "refunded" ? t.refunded
    : view.status === "refund_pending" ? t.refundPending
    : view.status === "forfeited" ? t.forfeited
    : view.status === "cancelled" ? t.cancelled
    : null;

  return (
    <CustomerShell workshopName={view.workshop.name} lang={view.language}>
      <h1 className="font-heading text-2xl font-semibold">{t.title}</h1>
      {state && (
        <p role="status" className="mt-6 flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {state}
        </p>
      )}
      {error && view.status === "pending" && (
        <p role="alert" className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{t.error}</p>
      )}
      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border bg-background p-4 text-sm">
        <dt className="text-muted-foreground">{t.appointment}</dt><dd>{view.appointment}</dd>
        {view.services.length > 0 && (<><dt className="text-muted-foreground">{t.service}</dt><dd>{view.services.join(", ")}</dd></>)}
        <dt className="text-muted-foreground">{t.amount}</dt><dd className="text-lg font-semibold">{amount}</dd>
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">{view.reason === "service" ? t.whyService : t.whyHistory}</p>
      <p className="mt-2 text-sm text-muted-foreground">{view.policyText ?? t.policy(view.freeCancellationHours)}</p>
      {view.status === "pending" && ok !== "paid" && (
        <form action={payAction.bind(null, token)} className="mt-6 space-y-2">
          <p className="text-sm font-medium">{t.within(view.payWithinHours)}</p>
          <Button type="submit" size="lg" className="w-full gap-2">
            <CreditCard className="size-4" aria-hidden /> {t.pay} · {amount}
          </Button>
          <p className="text-xs text-muted-foreground">{view.mode === "mock" ? t.demo : t.secure}</p>
        </form>
      )}
      {view.workshop.phone && (
        <div className="mt-10 rounded-lg border bg-background p-4 text-sm">
          <p className="text-muted-foreground">{t.questions}</p>
          <a href={`tel:${view.workshop.phone}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2 gap-2")}>
            <Phone className="size-4" aria-hidden /> {view.workshop.phone}
          </a>
        </div>
      )}
    </CustomerShell>
  );
}
