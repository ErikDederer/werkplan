"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, Download, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deleteEstimateAction, saveEstimateAction } from "@/lib/actions/estimates";
import type { EstimateItem } from "@/lib/db/schema";
import { estimateTotals, formatEuro } from "@/lib/estimates/totals";

type EditorEstimate = {
  id: string;
  number: string;
  status: "draft" | "final";
  customerName: string | null;
  vehicleLabel: string | null;
  licensePlate: string | null;
  problemDescription: string | null;
  items: EstimateItem[];
  notes: string | null;
  vatRate: number;
  validUntil: string | null;
  createdByAi: boolean;
};

const toEuro = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const fromEuro = (v: string) => Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100) || 0;

export function EstimateEditor({
  estimate,
  catalog,
}: {
  estimate: EditorEstimate;
  catalog: { id: string; name: string; priceCents: number; durationMinutes: number }[];
}) {
  const [items, setItems] = useState(estimate.items);
  const [prices, setPrices] = useState(estimate.items.map((i) => toEuro(i.unitPriceCents)));
  const [notes, setNotes] = useState(estimate.notes ?? "");
  const [problem, setProblem] = useState(estimate.problemDescription ?? "");
  const [validUntil, setValidUntil] = useState(estimate.validUntil ?? "");
  const [status, setStatus] = useState(estimate.status);
  const [pending, start] = useTransition();
  const totals = estimateTotals(items, estimate.vatRate);

  function update(index: number, patch: Partial<EstimateItem>) {
    setItems(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  }

  function add(serviceId: string) {
    const s = catalog.find((c) => c.id === serviceId);
    const item: EstimateItem = s
      ? { kind: "service", serviceId: s.id, description: s.name, quantity: 1, unitPriceCents: s.priceCents, durationMinutes: s.durationMinutes }
      : { kind: "part", serviceId: null, description: "", quantity: 1, unitPriceCents: 0, durationMinutes: null };
    setItems([...items, item]);
    setPrices([...prices, toEuro(item.unitPriceCents)]);
  }

  function remove(index: number) {
    setItems(items.filter((_, i) => i !== index));
    setPrices(prices.filter((_, i) => i !== index));
  }

  function save(nextStatus = status, thenOpenPdf = false) {
    start(async () => {
      const r = await saveEstimateAction(estimate.id, {
        items,
        notes: notes || null,
        problemDescription: problem || null,
        validUntil: validUntil || null,
        status: nextStatus,
      });
      if (!r.ok) return void toast.error(r.message);
      setStatus(nextStatus);
      toast.success("Gespeichert.");
      if (thenOpenPdf) window.open(`/api/estimates/${estimate.id}/pdf`, "_blank", "noopener");
    });
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <Link href="/kostenvoranschlaege" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Alle Kostenvoranschläge
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Kostenvoranschlag {estimate.number}</h1>
          <p className="text-sm text-muted-foreground">
            {[estimate.customerName, estimate.vehicleLabel, estimate.licensePlate].filter(Boolean).join(" · ") || "ohne Fahrzeug"}
          </p>
          {estimate.createdByAi && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Bot className="size-3.5" aria-hidden /> Positionen von der KI aus dem Katalog vorgeschlagen – bitte prüfen.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending} onClick={() => save(status, true)} className="gap-1.5">
            <Download className="size-4" aria-hidden /> PDF
          </Button>
          {status === "draft" ? (
            <Button disabled={pending} onClick={() => save("final")}>Als fertig markieren</Button>
          ) : (
            <Button variant="outline" disabled={pending} onClick={() => save("draft")}>Wieder bearbeiten</Button>
          )}
        </div>
      </header>

      <div className="space-y-1.5">
        <Label htmlFor="kv-problem">Anliegen des Kunden</Label>
        <Textarea id="kv-problem" rows={2} value={problem} onChange={(e) => setProblem(e.target.value)} />
      </div>

      <section aria-labelledby="kv-items" className="space-y-3">
        <h2 id="kv-items" className="font-heading text-lg font-semibold">Positionen</h2>
        {items.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Positionen.</p>}
        <ol className="space-y-3">
          {items.map((item, i) => (
            <li key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_5rem_7rem_7rem_auto] sm:items-end">
              <div className="space-y-1">
                <Label htmlFor={`d-${i}`} className="text-xs">
                  {item.kind === "service" ? "Leistung" : "Teil / Sonstiges"} {i + 1}
                </Label>
                <Input id={`d-${i}`} value={item.description} onChange={(e) => update(i, { description: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`q-${i}`} className="text-xs">Menge</Label>
                <Input
                  id={`q-${i}`}
                  inputMode="decimal"
                  value={String(item.quantity).replace(".", ",")}
                  onChange={(e) => update(i, { quantity: Number(e.target.value.replace(",", ".")) || 0 })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`p-${i}`} className="text-xs">Einzelpreis €</Label>
                <Input
                  id={`p-${i}`}
                  inputMode="decimal"
                  value={prices[i]}
                  onChange={(e) => {
                    setPrices(prices.map((p, j) => (j === i ? e.target.value : p)));
                    update(i, { unitPriceCents: fromEuro(e.target.value) });
                  }}
                />
              </div>
              <p className="text-right text-sm font-medium tabular-nums sm:pb-2">
                {formatEuro(Math.round(item.quantity * item.unitPriceCents))}
              </p>
              <Button variant="ghost" size="icon" aria-label={`Position ${i + 1} entfernen`} onClick={() => remove(i)}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Leistung aus dem Katalog hinzufügen"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value=""
            onChange={(e) => e.target.value && add(e.target.value)}
          >
            <option value="">+ Leistung aus dem Katalog…</option>
            {catalog.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({formatEuro(s.priceCents)})</option>
            ))}
          </select>
          <Button variant="outline" size="sm" className="gap-1" onClick={() => add("")}>
            <Plus className="size-3.5" aria-hidden /> Teil / freie Position
          </Button>
        </div>
      </section>

      <dl className="ml-auto max-w-xs space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">Summe netto</dt><dd className="tabular-nums">{formatEuro(totals.netCents)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">MwSt. {estimate.vatRate} %</dt><dd className="tabular-nums">{formatEuro(totals.vatCents)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Gesamt</dt><dd className="tabular-nums">{formatEuro(totals.grossCents)}</dd></div>
        {totals.durationMinutes > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground"><dt>Arbeitszeit ca.</dt><dd>{(totals.durationMinutes / 60).toFixed(1).replace(".", ",")} Std.</dd></div>
        )}
      </dl>

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <div className="space-y-1.5">
          <Label htmlFor="kv-notes">Hinweise für den Kunden</Label>
          <Textarea id="kv-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="kv-valid">Gültig bis</Label>
          <Input id="kv-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <form action={deleteEstimateAction.bind(null, estimate.id)}>
          <Button type="submit" variant="ghost" className="text-destructive">Löschen</Button>
        </form>
        <Button disabled={pending} onClick={() => save()}>Speichern</Button>
      </div>
    </div>
  );
}
