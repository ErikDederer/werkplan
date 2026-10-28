"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleSlash } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveNotificationSettingsAction } from "@/lib/actions/notifications";
import type { NotificationSettings } from "@/lib/domain/workshop-settings";
import { CHANNEL_LABELS, EVENT_DESCRIPTIONS, EVENT_LABELS, type Channel } from "@/lib/notifications/events";
import type { NotificationSettingsView } from "@/lib/repositories/notifications";

type EventKey = keyof NotificationSettings["events"];
const EVENT_KEYS = Object.keys(EVENT_LABELS).filter((k) => !k.startsWith("campaign_")) as EventKey[];
const CHANNELS: Channel[] = ["email", "sms", "whatsapp"];
const PROVIDERS: Record<Channel, string> = { email: "Resend", sms: "Twilio", whatsapp: "WhatsApp Cloud API (Meta)" };

export function NotificationSettingsForm({ initial }: { initial: NotificationSettingsView }) {
  const router = useRouter();
  const [settings, setSettings] = useState<NotificationSettings>(initial.notifications);
  const [reviewUrl, setReviewUrl] = useState(initial.googleReviewUrl ?? "");
  const [pending, start] = useTransition();

  const setEvent = (key: EventKey, patch: Partial<NotificationSettings["events"][EventKey]>) =>
    setSettings((s) => ({ ...s, events: { ...s.events, [key]: { ...s.events[key], ...patch } } }));

  function setChannelAt(key: EventKey, index: number, value: string) {
    const current = [...settings.events[key].channels];
    const next = current.slice(0, index);
    if (value) next.push(value as Channel);
    // Keep later choices that are still distinct.
    for (const c of current.slice(index + 1)) if (value !== c && !next.includes(c)) next.push(c);
    if (next.length) setEvent(key, { channels: [...new Set(next)] });
  }

  return (
    <form
      className="max-w-3xl space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveNotificationSettingsAction({ notifications: settings, googleReviewUrl: reviewUrl || null });
          if (r.ok) {
            toast.success("Einstellungen gespeichert.");
            router.refresh();
          } else toast.error(r.message);
        });
      }}
    >
      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Versand</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {CHANNELS.map((c) => (
            <li key={c} className="flex items-center justify-between gap-3 p-3">
              <span>
                <span className="font-medium">{CHANNEL_LABELS[c]}</span>
                <span className="block text-xs text-muted-foreground">{PROVIDERS[c]}</span>
              </span>
              {initial.providers[c] ? (
                <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" aria-hidden /> Verbunden
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <CircleSlash className="size-4" aria-hidden /> Nicht eingerichtet – Versand wird simuliert
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="space-y-1.5">
          <Label htmlFor="delivery-mode">Modus</Label>
          <select
            id="delivery-mode"
            value={settings.deliveryMode}
            onChange={(e) => setSettings((s) => ({ ...s, deliveryMode: e.target.value as "mock" | "live" }))}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm sm:w-80"
          >
            <option value="live">Echt senden (über die verbundenen Anbieter)</option>
            <option value="mock">Nur simulieren – nichts verlässt das System</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Simulierte Nachrichten erscheinen vollständig im Postausgang. Die Demo-Werkstatt sendet immer simuliert.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Ruhezeiten</h2>
        <p className="text-sm text-muted-foreground">
          Erinnerungen, Bewertungsanfragen und Kampagnen werden in dieser Zeit zurückgehalten und morgens gesendet.
          Bestätigungen und Statusmeldungen gehen sofort raus.
        </p>
        <div className="flex items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="quiet-start">Ab</Label>
            <Input id="quiet-start" type="time" value={settings.quietHours.start} className="w-32"
              onChange={(e) => setSettings((s) => ({ ...s, quietHours: { ...s.quietHours, start: e.target.value } }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quiet-end">Bis</Label>
            <Input id="quiet-end" type="time" value={settings.quietHours.end} className="w-32"
              onChange={(e) => setSettings((s) => ({ ...s, quietHours: { ...s.quietHours, end: e.target.value } }))} />
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Nachrichten und Kanäle</h2>
        <p className="text-sm text-muted-foreground">
          Es wird der erste Kanal genutzt, über den der Kunde erreichbar ist und eingewilligt hat. SMS und WhatsApp
          nur mit Einwilligung; E-Mails zum Termin sind Teil der Vertragsabwicklung.
        </p>
        <ul className="divide-y rounded-lg border">
          {EVENT_KEYS.map((key) => {
            const ev = settings.events[key];
            return (
              <li key={key} className="space-y-2 p-3">
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" checked={ev.enabled}
                    onChange={(e) => setEvent(key, { enabled: e.target.checked })} />
                  <span>
                    <span className="block text-sm font-medium">{EVENT_LABELS[key]}</span>
                    <span className="block text-xs text-muted-foreground">{EVENT_DESCRIPTIONS[key]}</span>
                  </span>
                </label>
                {ev.enabled && (
                  <div className="flex flex-wrap gap-2 pl-7">
                    {[0, 1, 2].map((i) => (
                      <select
                        key={i}
                        aria-label={`${EVENT_LABELS[key]}: Kanal ${i + 1}`}
                        value={ev.channels[i] ?? ""}
                        disabled={i > ev.channels.length}
                        onChange={(e) => setChannelAt(key, i, e.target.value)}
                        className="h-8 rounded-md border bg-background px-2 text-sm disabled:opacity-50"
                      >
                        {i > 0 && <option value="">{i === 1 ? "kein Ausweichkanal" : "—"}</option>}
                        {CHANNELS.filter((c) => c === ev.channels[i] || !ev.channels.slice(0, i).includes(c)).map((c) => (
                          <option key={c} value={c}>{`${i + 1}. ${CHANNEL_LABELS[c]}`}</option>
                        ))}
                      </select>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">Google-Bewertungen</h2>
        <div className="space-y-1.5">
          <Label htmlFor="review-url">Link zu Ihrem Google-Unternehmensprofil (Bewertung schreiben)</Label>
          <Input id="review-url" type="url" inputMode="url" placeholder="https://g.page/r/…/review" value={reviewUrl}
            onChange={(e) => setReviewUrl(e.target.value)} />
          <p className="text-xs text-muted-foreground">Ohne Link werden keine Bewertungsanfragen gesendet.</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Online absagen oder verschieben können Kunden bis {initial.freeCancellationHours} Stunden vor dem Termin
          (Stornobedingungen der Werkstatt).
        </p>
      </section>

      <Button type="submit" disabled={pending}>Einstellungen speichern</Button>
    </form>
  );
}
