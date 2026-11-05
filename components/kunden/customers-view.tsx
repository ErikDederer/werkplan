"use client";

import { useMemo, useState } from "react";
import { Car, Mail, MessageSquare, Pencil, Phone, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { StatusBadge } from "@/components/status/status-badge";
import { VehicleDialog } from "@/components/kunden/vehicle-dialog";
import { daysUntil, formatDateDE } from "@/lib/domain/format";
import { LANGUAGE_LABELS } from "@/lib/domain/labels";
import type { CustomerOverview, Vehicle } from "@/lib/repositories/customers";

/** HU due within 60 days → reminder campaign candidate; past → overdue. */
function HuBadge({ date, today }: { date: string | null; today: string }) {
  if (!date) return <span className="text-xs text-muted-foreground">HU unbekannt</span>;
  const days = daysUntil(date, today);
  if (days < 0) return <StatusBadge tone="critical" label={`HU überfällig seit ${formatDateDE(date)}`} />;
  if (days <= 60) return <StatusBadge tone="warning" label={`HU fällig ${formatDateDE(date)}`} />;
  return <span className="text-xs text-muted-foreground">HU {formatDateDE(date)}</span>;
}

const CHANNEL_LABELS: Record<string, string> = { email: "E-Mail", sms: "SMS", whatsapp: "WhatsApp" };
const PURPOSE_LABELS: Record<string, string> = { transactional: "Terminhinweise", marketing: "Angebote & Erinnerungen" };

export function CustomersView({ customers, today, scanEnabled = false }: { customers: CustomerOverview[]; today: string; scanEnabled?: boolean }) {
  const [search, setSearch] = useState("");
  const [huOnly, setHuOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editVehicle, setEditVehicle] = useState<Vehicle | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      const matches =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone?.replace(/\s/g, "").includes(q.replace(/\s/g, "")) ||
        c.vehicles.some((v) => v.licensePlate?.toLowerCase().replace(/[\s-]/g, "").includes(q.replace(/[\s-]/g, "")));
      const huDue = c.vehicles.some((v) => v.nextHuDate && daysUntil(v.nextHuDate, today) <= 60);
      return matches && (!huOnly || huDue);
    });
  }, [customers, search, huOnly, today]);

  const open = customers.find((c) => c.id === openId) ?? null;
  const huDueCount = customers.filter((c) =>
    c.vehicles.some((v) => v.nextHuDate && daysUntil(v.nextHuDate, today) <= 60)
  ).length;

  return (
    <div className="p-4 sm:p-6">
      <h1 className="font-heading text-2xl font-semibold">Kunden & Fahrzeuge</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        {customers.length} Kunden · {huDueCount} mit HU in den nächsten 60 Tagen
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, Telefon oder Kennzeichen…"
          aria-label="Kunden suchen"
          className="w-full sm:w-72"
        />
        <Button size="sm" variant={huOnly ? "default" : "outline"} onClick={() => setHuOnly((v) => !v)} aria-pressed={huOnly}>
          HU fällig
        </Button>
      </div>

      <ul className="divide-y rounded-lg border">
        {filtered.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => setOpenId(c.id)}
              className="flex w-full flex-col gap-1.5 p-3 text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none sm:flex-row sm:items-center sm:gap-4"
            >
              <div className="min-w-0 sm:w-56">
                <p className="flex items-center gap-2 truncate font-medium">
                  {c.name}
                  {c.noShowCount > 0 && (
                    <span
                      className={c.noShowCount >= 2
                        ? "rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-200"
                        : "rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100"}
                      title="Termine ohne Erscheinen"
                    >
                      {c.noShowCount}× nicht erschienen
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {c.phone ?? "—"}
                  {c.preferredLanguage !== "de" && ` · ${LANGUAGE_LABELS[c.preferredLanguage] ?? c.preferredLanguage}`}
                </p>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1">
                {c.vehicles.map((v) => (
                  <span key={v.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium tabular-nums">{v.licensePlate ?? "ohne Kz."}</span>
                    <span className="text-muted-foreground">
                      {v.make} {v.model}
                    </span>
                    <HuBadge date={v.nextHuDate} today={today} />
                  </span>
                ))}
              </div>
              <span className="text-xs text-muted-foreground sm:w-32 sm:text-right">
                {c.lastVisit ? `zuletzt ${formatDateDE(c.lastVisit)}` : "noch kein Besuch"}
              </span>
            </button>
          </li>
        ))}
        {filtered.length === 0 && (
          <li className="p-8 text-center text-sm text-muted-foreground">Keine Kunden gefunden.</li>
        )}
      </ul>

      <Sheet open={!!open} onOpenChange={(next) => !next && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle className="font-heading text-xl">{open.name}</SheetTitle>
                <SheetDescription>
                  {open.jobCount} Aufträge
                  {open.noShowCount > 0 && ` · ${open.noShowCount}× nicht erschienen`}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-6 px-4 pb-6">
                <section className="space-y-1.5 text-sm">
                  {open.phone && (
                    <a href={`tel:${open.phone.replace(/\s/g, "")}`} className="flex items-center gap-2 hover:underline">
                      <Phone className="size-4 text-muted-foreground" aria-hidden />
                      {open.phone}
                    </a>
                  )}
                  {open.email && (
                    <a href={`mailto:${open.email}`} className="flex items-center gap-2 hover:underline">
                      <Mail className="size-4 text-muted-foreground" aria-hidden />
                      {open.email}
                    </a>
                  )}
                  <p className="flex items-center gap-2">
                    <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
                    Kommunikation auf {LANGUAGE_LABELS[open.preferredLanguage] ?? open.preferredLanguage}
                  </p>
                  {open.notes && <p className="rounded-md bg-muted/50 px-2 py-1.5 text-muted-foreground">{open.notes}</p>}
                </section>

                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fahrzeuge</h3>
                  <ul className="space-y-3">
                    {open.vehicles.map((v) => (
                      <li key={v.id} className="rounded-lg border p-3">
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <div>
                            <p className="flex items-center gap-1.5 font-medium">
                              <Car className="size-4 text-muted-foreground" aria-hidden />
                              {v.make} {v.model}
                              {v.modelYear && <span className="font-normal text-muted-foreground">({v.modelYear})</span>}
                            </p>
                            <p className="text-sm tabular-nums">{v.licensePlate}</p>
                          </div>
                          <Button size="icon-sm" variant="ghost" aria-label="Fahrzeug bearbeiten" onClick={() => setEditVehicle(v)}>
                            <Pencil className="size-3.5" />
                          </Button>
                        </div>
                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                          <dt className="text-muted-foreground">FIN</dt>
                          <dd className="truncate font-mono">{v.vin ?? "—"}</dd>
                          <dt className="text-muted-foreground">HSN / TSN</dt>
                          <dd>{v.hsn && v.tsn ? `${v.hsn} / ${v.tsn}` : "—"}</dd>
                          <dt className="text-muted-foreground">Erstzulassung</dt>
                          <dd>{v.firstRegistration ? formatDateDE(v.firstRegistration) : "—"}</dd>
                          <dt className="text-muted-foreground">Kilometerstand</dt>
                          <dd>{v.mileageKm != null ? `${v.mileageKm.toLocaleString("de-DE")} km` : "—"}</dd>
                        </dl>
                        <div className="mt-2">
                          <HuBadge date={v.nextHuDate} today={today} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>

                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Einwilligungen
                  </h3>
                  {open.activeConsents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Keine aktive Einwilligung — nur Anruf bei Rückfragen.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {open.activeConsents.map((k) => (
                        <li key={`${k.channel}-${k.purpose}`} className="flex items-center gap-2">
                          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
                          <Badge variant="secondary">{CHANNEL_LABELS[k.channel] ?? k.channel}</Badge>
                          {PURPOSE_LABELS[k.purpose] ?? k.purpose}
                          <span className="text-xs text-muted-foreground">
                            seit {formatDateDE(k.grantedAt.slice(0, 10))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <VehicleDialog vehicle={editVehicle} scanEnabled={scanEnabled} onOpenChange={(next) => !next && setEditVehicle(null)} />
    </div>
  );
}
