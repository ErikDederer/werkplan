import type { Metadata } from "next";
import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { loadDepositView } from "@/lib/deposits/service";
import { mockPayAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Testzahlung (Demo)",
  description: "Simulierte Zahlung der Anzahlung – es wird nichts abgebucht.",
};

/** Mock checkout for demo workshops: stands in for Stripe Checkout, charges nothing. */
export default async function MockCheckoutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await loadDepositView(getDb(), token);
  if (!view || view.mode !== "mock" || view.status !== "pending") {
    return (
      <CustomerShell workshopName={view?.workshop.name ?? null} lang="de">
        <h1 className="font-heading text-2xl font-semibold">Testzahlung nicht möglich</h1>
        <p className="mt-3 text-muted-foreground">Diese Anzahlung ist bereits erledigt oder der Link ist ungültig.</p>
      </CustomerShell>
    );
  }
  const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(view.amountCents / 100);
  return (
    <CustomerShell workshopName={view.workshop.name} lang="de">
      <p className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Demo · Testmodus</p>
      <h1 className="mt-3 font-heading text-2xl font-semibold">Testzahlung</h1>
      <p className="mt-3 text-muted-foreground">
        Hier stünde im Live-Betrieb die Bezahlseite von Stripe. In der Demo wird nichts abgebucht – mit dem Button
        wird die Anzahlung von {amount} als bezahlt markiert, genau wie nach einer echten Zahlung.
      </p>
      <form action={mockPayAction.bind(null, token)} className="mt-6">
        <Button type="submit" size="lg" className="w-full gap-2">
          <CreditCard className="size-4" aria-hidden /> Testzahlung über {amount} bestätigen
        </Button>
      </form>
    </CustomerShell>
  );
}
