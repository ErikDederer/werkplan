"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveCancellationSettingsAction, saveServiceDepositAction } from "@/lib/actions/deposits";
import type { DepositSettings } from "@/lib/domain/workshop-settings";

type Policy = { freeCancellationHours: number; textDe: string; textEn: string };

export function CancellationSettingsForm({
  policy: initialPolicy,
  deposits: initialDeposits,
  services,
  stripeConfigured,
}: {
  policy: Policy;
  deposits: DepositSettings;
  services: { id: string; name: string; durationMinutes: number; depositCents: number | null }[];
  stripeConfigured: boolean;
}) {
  const [policy, setPolicy] = useState(initialPolicy);
  const [dep, setDep] = useState(initialDeposits);
  const [amounts, setAmounts] = useState(Object.fromEntries(services.map((s) => [s.id, s.depositCents ? String(s.depositCents / 100) : ""])));
  const [pending, start] = useTransition();

  return (
    <div className="max-w-3xl space-y-10">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveCancellationSettingsAction({ cancellationPolicy: policy, deposits: dep });
            if (r.ok) toast.success("Gespeichert.");
            else toast.error(r.message);
          });
        }}
      >
        <section className="space-y-3">
          <h2 className="font-heading text-lg font-semibold">Stornobedingungen</h2>
          <div className="max-w-56 space-y-1.5">
            <Label htmlFor="free-hours">Kostenfrei absagen bis (Stunden vorher)</Label>
            <Input id="free-hours" type="number" min={0} max={168} value={policy.freeCancellationHours} onChange={(e) => setPolicy({ ...policy, freeCancellationHours: Number(e.target.value) })} />
          </div>
          <p className="text-xs text-muted-foreground">
            Gilt für Online-Absagen und Verschiebungen über den Kundenlink, für die Erstattung von Anzahlungen und steht in
            Bestätigungen, Erinnerungen und beim KI-Assistenten.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="policy-de">Text für Kunden (Deutsch)</Label>
            <Textarea id="policy-de" rows={2} value={policy.textDe} onChange={(e) => setPolicy({ ...policy, textDe: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="policy-en">Text für Kunden (Englisch)</Label>
            <Textarea id="policy-en" rows={2} value={policy.textEn} onChange={(e) => setPolicy({ ...policy, textEn: e.target.value })} />
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="font-heading text-lg font-semibold">Anzahlungen</h2>
          <p className="rounded-lg border px-4 py-3 text-sm">
            Zahlungsanbieter: {dep.mode === "mock" ? "Testmodus (es wird nichts abgebucht)" : stripeConfigured ? "Stripe (live)" : "Stripe nicht konfiguriert – Testmodus aktiv"}.
            Webhook: <code className="text-xs">/api/webhooks/stripe</code> (Ereignis checkout.session.completed).
          </p>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Modus</legend>
            {(["live", "mock"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="radio" name="dep-mode" checked={dep.mode === m} onChange={() => setDep({ ...dep, mode: m })} />
                {m === "live" ? "Echte Zahlungen über Stripe" : "Testmodus (Demo, Schulung)"}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ns-threshold">Anzahlung ab … Nichterscheinen</Label>
              <Input id="ns-threshold" type="number" min={1} max={10} value={dep.noShowThreshold} onChange={(e) => setDep({ ...dep, noShowThreshold: Number(e.target.value) })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ns-amount">Betrag dann (€)</Label>
              <Input id="ns-amount" inputMode="decimal" value={String(dep.noShowDepositCents / 100)} onChange={(e) => setDep({ ...dep, noShowDepositCents: Math.round(Number(e.target.value.replace(",", ".")) * 100) || 0 })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-within">Zahlen innerhalb (Std.)</Label>
              <Input id="pay-within" type="number" min={1} max={168} value={dep.payWithinHours} onChange={(e) => setDep({ ...dep, payWithinHours: Number(e.target.value) })} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Rechtzeitig abgesagt → Anzahlung wird automatisch erstattet. Später abgesagt oder nicht erschienen → einbehalten.
            Unbezahlte Anzahlungen stornieren den Termin nicht automatisch; der Auftrag zeigt „Anzahlung offen“.
          </p>
        </section>
        <Button type="submit" disabled={pending}>Speichern</Button>
      </form>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Anzahlung pro Leistung</h2>
        <p className="text-sm text-muted-foreground">Für lange oder teure Arbeiten. Leer = keine Anzahlung. Gilt für Online-Buchungen (Website, KI-Chat, Telefon).</p>
        <ul className="divide-y rounded-lg border">
          {services.map((s) => (
            <li key={s.id} className="flex items-center gap-3 p-3 text-sm">
              <span className="flex-1">
                {s.name}
                <span className="block text-xs text-muted-foreground">{s.durationMinutes} Min.</span>
              </span>
              <label className="sr-only" htmlFor={`dep-${s.id}`}>Anzahlung {s.name} in Euro</label>
              <Input
                id={`dep-${s.id}`}
                inputMode="decimal"
                className="w-24"
                placeholder="–"
                value={amounts[s.id]}
                onChange={(e) => setAmounts({ ...amounts, [s.id]: e.target.value })}
                onBlur={() =>
                  start(async () => {
                    const v = amounts[s.id].trim();
                    const cents = v ? Math.round(Number(v.replace(",", ".")) * 100) : null;
                    const r = await saveServiceDepositAction(s.id, cents);
                    if (!r.ok) toast.error(r.message);
                  })
                }
              />
              <span className="text-muted-foreground">€</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
