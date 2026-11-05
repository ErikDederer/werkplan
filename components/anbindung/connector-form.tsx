"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rotateIcalFeedAction, saveConnectorSettingsAction } from "@/lib/actions/connectors";
import type { ConnectorSettings } from "@/lib/domain/workshop-settings";

export function ConnectorForm({ initial, feedUrl }: { initial: ConnectorSettings; feedUrl: string | null }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveConnectorSettingsAction(s);
          if (r.ok) toast.success("Gespeichert.");
          else toast.error(r.message);
          router.refresh();
        });
      }}
    >
      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">iCal-Abo</h2>
        <p className="text-sm text-muted-foreground">
          Für jedes Programm, das Kalender abonnieren kann (Outlook, Google Kalender, Apple Kalender, viele DMS). Termine
          der letzten 30 und nächsten 120 Tage, Änderungen und Stornos werden übernommen. Der Link enthält Kundendaten –
          nur intern weitergeben.
        </p>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={s.ical.enabled} onCheckedChange={(v) => setS({ ...s, ical: { ...s.ical, enabled: v === true } })} />
          iCal-Abo aktiv
        </label>
        {feedUrl && s.ical.enabled && (
          <div className="flex flex-wrap items-center gap-2">
            <Input readOnly value={feedUrl} aria-label="Abo-Adresse" className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => navigator.clipboard.writeText(feedUrl).then(() => toast.success("Kopiert."))}>
              <Copy className="size-3.5" aria-hidden /> Kopieren
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="gap-1"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await rotateIcalFeedAction();
                  toast.success("Neuer Link erzeugt – alte Abos funktionieren nicht mehr.");
                  router.refresh();
                })
              }
            >
              <RefreshCw className="size-3.5" aria-hidden /> Neuen Link erzeugen
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">E-Mail-Export</h2>
        <p className="text-sm text-muted-foreground">
          Jede neue, verschobene oder stornierte Buchung als E-Mail mit Kalenderdatei (.ics, gleiche UID bei Änderungen) –
          z. B. an das Termin-Postfach Ihres Werkstattsystems.
        </p>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={s.email.enabled} onCheckedChange={(v) => setS({ ...s, email: { ...s.email, enabled: v === true } })} />
          E-Mail-Export aktiv
        </label>
        <div className="max-w-md space-y-1.5">
          <Label htmlFor="export-mail">Empfänger</Label>
          <Input id="export-mail" type="email" value={s.email.address} onChange={(e) => setS({ ...s, email: { ...s.email, address: e.target.value } })} placeholder="termine@ihre-werkstatt.de" />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Direkte DMS-Schnittstelle</h2>
        <fieldset className="space-y-1">
          <legend className="sr-only">Werkstattsystem</legend>
          {([
            ["none", "Keine"],
            ["pv_manager", "PV:Manager (PV Automotive) – in Vorbereitung"],
            ["wessels_mueller", "Wessels+Müller – in Vorbereitung"],
          ] as const).map(([v, label]) => (
            <label key={v} className="flex items-center gap-2 text-sm">
              <input type="radio" name="dms" checked={s.dms === v} onChange={() => setS({ ...s, dms: v })} />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Die direkten Schnittstellen sind vorbereitet, aber noch nicht freigeschaltet. Bis dahin protokolliert WerkPlan jeden
          Termin als „nicht übertragen“ – nutzen Sie E-Mail-Export oder iCal parallel.
        </p>
      </section>

      <Button type="submit" disabled={pending}>Speichern</Button>
    </form>
  );
}
