"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Megaphone, Send, Snowflake, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { runCampaignAction, saveCampaignSettingsAction } from "@/lib/actions/campaigns";
import { formatEuro } from "@/lib/domain/format";
import { CHANNEL_LABELS, type CampaignKind, type Channel } from "@/lib/notifications/events";
import type { CampaignOverview } from "@/lib/repositories/campaigns";

const META: Record<CampaignKind, { title: string; text: string; icon: typeof Megaphone }> = {
  hu: {
    title: "HU/AU-Erinnerung",
    text: "Kunden, deren Hauptuntersuchung bald fällig ist, bekommen eine Erinnerung mit Buchungslink.",
    icon: CalendarClock,
  },
  tyres: {
    title: "Saisonaler Reifenwechsel",
    text: "Im Frühjahr und Herbst an Bestandskunden, die in dieser Saison noch keinen Termin haben.",
    icon: Snowflake,
  },
  service: {
    title: "Inspektion fällig",
    text: "Wenn die letzte Inspektion nach Zeit oder geschätztem Kilometerstand fällig ist.",
    icon: Wrench,
  },
};

const CHANNELS: Channel[] = ["email", "sms", "whatsapp"];
const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export function CampaignsView({ campaigns }: { campaigns: CampaignOverview[] }) {
  return (
    <div className="p-4 sm:p-6">
      <h1 className="font-heading text-2xl font-semibold">Kampagnen</h1>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Automatische Anlässe, die Termine bringen. Angeschrieben werden nur Kunden mit Werbe-Einwilligung für den
        jeweiligen Kanal; jeder Anlass geht höchstens einmal pro Kunde raus. Läuft täglich um 7:30 Uhr.
      </p>
      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        {campaigns.map((c) => <CampaignCard key={c.kind} campaign={c} />)}
      </div>
    </div>
  );
}

function CampaignCard({ campaign }: { campaign: CampaignOverview }) {
  const router = useRouter();
  const meta = META[campaign.kind];
  const Icon = meta.icon;
  const [settings, setSettings] = useState(campaign.settings);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(settings) !== JSON.stringify(campaign.settings);
  const reachable = campaign.audience.filter((a) => a.reachable);
  const set = (patch: Record<string, unknown>) => setSettings((s) => ({ ...s, ...patch }) as typeof s);
  const toggleChannel = (c: Channel) => {
    const has = settings.channels.includes(c);
    const next = has ? settings.channels.filter((x) => x !== c) : CHANNELS.filter((x) => x === c || settings.channels.includes(x));
    if (next.length) set({ channels: next });
  };

  function save(next = settings) {
    start(async () => {
      const r = await saveCampaignSettingsAction(campaign.kind, next);
      if (r.ok) {
        toast.success("Gespeichert.");
        router.refresh();
      } else toast.error(r.message);
    });
  }

  function send() {
    start(async () => {
      const r = await runCampaignAction(campaign.kind);
      setConfirming(false);
      if (r.ok) {
        toast.success(r.data.enqueued ? `${r.data.enqueued} Nachrichten werden gesendet.` : "Alle Kunden wurden bereits angeschrieben.");
        router.refresh();
      } else toast.error(r.message);
    });
  }

  return (
    <article className="flex flex-col rounded-lg border bg-card">
      <header className="flex items-start justify-between gap-3 border-b p-4">
        <div className="flex gap-3">
          <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div>
            <h2 className="font-heading font-semibold">{meta.title}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{meta.text}</p>
          </div>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <input
            type="checkbox"
            role="switch"
            className="size-4 accent-primary"
            checked={settings.enabled}
            disabled={pending}
            onChange={(e) => {
              const next = { ...settings, enabled: e.target.checked };
              setSettings(next);
              save(next);
            }}
          />
          {settings.enabled ? "Aktiv" : "Aus"}
        </label>
      </header>

      <div className="space-y-4 p-4">
        <dl className="grid grid-cols-4 gap-2 text-center">
          {[
            ["Gesendet", campaign.stats.sent],
            ["Geklickt", campaign.stats.clicked],
            ["Gebucht", campaign.stats.booked],
          ].map(([label, value]) => (
            <div key={label} className="rounded-md bg-muted/40 px-1 py-2">
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="font-heading text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
          <div className="rounded-md bg-muted/40 px-1 py-2">
            <dt className="text-[11px] text-muted-foreground">Umsatz ab</dt>
            <dd className="font-heading text-lg font-semibold tabular-nums">{formatEuro(campaign.stats.revenueCents).replace(/,00/, "")}</dd>
          </div>
        </dl>
        <p className="-mt-2 text-[11px] text-muted-foreground">
          Letzte 90 Tage · „Gebucht“: passende Leistung innerhalb von 30 Tagen nach der Nachricht gebucht.
        </p>

        <fieldset className="space-y-3" disabled={pending}>
          <legend className="sr-only">Einstellungen</legend>
          {campaign.kind === "hu" && "leadDays" in settings && (
            <NumberField id="hu-lead" label="Tage vor Fälligkeit" value={settings.leadDays} min={7} max={90}
              onChange={(v) => set({ leadDays: v })} />
          )}
          {campaign.kind === "tyres" && "springStart" in settings && (
            <div className="grid grid-cols-3 gap-2">
              <TextField id="ty-spring" label="Frühjahr ab (MM-TT)" value={settings.springStart} onChange={(v) => set({ springStart: v })} />
              <TextField id="ty-autumn" label="Herbst ab (MM-TT)" value={settings.autumnStart} onChange={(v) => set({ autumnStart: v })} />
              <NumberField id="ty-window" label="Dauer (Tage)" value={settings.windowDays} min={1} max={60} onChange={(v) => set({ windowDays: v })} />
            </div>
          )}
          {campaign.kind === "service" && "intervalMonths" in settings && (
            <div className="grid grid-cols-2 gap-2">
              <NumberField id="sv-months" label="Intervall (Monate)" value={settings.intervalMonths} min={6} max={36} onChange={(v) => set({ intervalMonths: v })} />
              <NumberField id="sv-km" label="oder Kilometer" value={settings.intervalKm} min={5000} max={50000} step={1000} onChange={(v) => set({ intervalKm: v })} />
            </div>
          )}
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Kanäle (in dieser Reihenfolge)</p>
            <div className="flex flex-wrap gap-3">
              {CHANNELS.map((c) => (
                <label key={c} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={settings.channels.includes(c)}
                    onChange={() => toggleChannel(c)} />
                  {CHANNEL_LABELS[c]}
                </label>
              ))}
            </div>
          </div>
          {dirty && <Button size="sm" variant="secondary" onClick={() => save()}>Änderungen speichern</Button>}
        </fieldset>

        {campaign.season && (
          <p className="text-sm text-muted-foreground">
            {campaign.season.active
              ? `${campaign.season.active.season === "spring" ? "Frühjahrsaktion" : "Herbstaktion"} läuft bis ${ddmm(campaign.season.active.end)}`
              : `Nächste Aktion ab ${ddmm(campaign.season.next.start)} (${campaign.season.next.season === "spring" ? "Sommerreifen" : "Winterreifen"})`}
          </p>
        )}
      </div>

      <div className="mt-auto space-y-3 border-t p-4">
        <p className="text-sm">
          <span className="font-semibold tabular-nums">{campaign.audience.length}</span> fällig ·{" "}
          <span className="font-semibold tabular-nums">{reachable.length}</span> mit Einwilligung erreichbar
        </p>
        {campaign.audience.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Empfänger anzeigen</summary>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-sm">
              {campaign.audience.map((a) => (
                <li key={a.dedupeKey} className={a.reachable ? "" : "text-muted-foreground"}>
                  {a.customerName} · {a.vehicle}
                  {a.licensePlate ? ` (${a.licensePlate})` : ""} · {a.detail}
                  {!a.reachable && " · keine Einwilligung"}
                </li>
              ))}
            </ul>
          </details>
        )}
        {campaign.lastRun && (
          <p className="text-xs text-muted-foreground">
            Zuletzt {campaign.lastRun.trigger === "manual" ? "manuell" : "automatisch"} am{" "}
            {new Date(campaign.lastRun.at).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}{" "}
            · {campaign.lastRun.enqueued} neu angeschrieben
          </p>
        )}
        {confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">An {reachable.length} Kunden senden?</span>
            <Button size="sm" onClick={send} disabled={pending}>Ja, senden</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>Abbrechen</Button>
          </div>
        ) : (
          <Button size="sm" className="gap-1.5" disabled={pending || !settings.enabled || dirty || reachable.length === 0}
            onClick={() => setConfirming(true)}>
            <Send className="size-3.5" aria-hidden />
            Jetzt senden
          </Button>
        )}
        {!settings.enabled && <p className="text-xs text-muted-foreground">Zum Senden zuerst aktivieren.</p>}
      </div>
    </article>
  );
}

function NumberField({ id, label, value, min, max, step = 1, onChange }: {
  id: string; label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Input id={id} type="number" inputMode="numeric" value={value} min={min} max={max} step={step}
        onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function TextField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Input id={id} value={value} pattern="\d{2}-\d{2}" onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
