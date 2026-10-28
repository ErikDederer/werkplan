import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { NotificationRow } from "@/components/nachrichten/notification-list";
import {
  CHANNEL_LABELS,
  EVENT_LABELS,
  NOTIFICATION_EVENTS,
  STATUS_LABELS,
  type NotificationEvent,
  type NotificationStatus,
} from "@/lib/notifications/events";
import { getNotificationStats, listNotifications } from "@/lib/repositories/notifications";
import { getCurrentWorkshop } from "@/lib/repositories/workshops";

export const metadata: Metadata = {
  title: "Postausgang",
  description: "Alle automatischen Kundennachrichten mit Status, Kanal und Text.",
};

const STATUSES: NotificationStatus[] = ["sent", "queued", "failed", "skipped", "cancelled"];
const PAGE = 50;

const percent = (v: number | null) => (v == null ? "–" : `${Math.round(v * 100)} %`);

type Props = { searchParams: Promise<{ status?: string; event?: string; q?: string; before?: string }> };

export default async function PostausgangPage({ searchParams }: Props) {
  const params = await searchParams;
  const status = STATUSES.includes(params.status as NotificationStatus) ? (params.status as NotificationStatus) : undefined;
  const event = (NOTIFICATION_EVENTS as readonly string[]).includes(params.event ?? "") ? (params.event as NotificationEvent) : undefined;
  const search = params.q?.trim() || undefined;

  const [workshop, stats, items] = await Promise.all([
    getCurrentWorkshop(),
    getNotificationStats(30),
    listNotifications({ status, event, search, before: params.before }, PAGE),
  ]);
  const last = items.at(-1);
  const nextBefore = items.length === PAGE && last ? (last.sentAt ?? last.scheduledFor) : null;
  const query = (extra: Record<string, string>) =>
    `?${new URLSearchParams({ ...(status ? { status } : {}), ...(event ? { event } : {}), ...(search ? { q: search } : {}), ...extra })}`;

  return (
    <div className="space-y-6">
      <section aria-labelledby="stats-h">
        <h2 id="stats-h" className="sr-only">Statistik der letzten 30 Tage</h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border p-4">
            <dt className="text-xs text-muted-foreground">Gesendet (30 Tage)</dt>
            <dd className="mt-1 font-heading text-2xl font-semibold tabular-nums">{stats.sent}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">
              {(["email", "sms", "whatsapp"] as const).map((c) => `${CHANNEL_LABELS[c]} ${stats.byChannel[c]}`).join(" · ")}
            </dd>
          </div>
          <div className="rounded-lg border p-4">
            <dt className="text-xs text-muted-foreground">Termine per Link bestätigt</dt>
            <dd className="mt-1 font-heading text-2xl font-semibold tabular-nums">{percent(stats.reminderConfirmRate)}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">der erinnerten Kunden</dd>
          </div>
          <div className="rounded-lg border p-4">
            <dt className="text-xs text-muted-foreground">Bewertungslink geöffnet</dt>
            <dd className="mt-1 font-heading text-2xl font-semibold tabular-nums">{percent(stats.reviewClickRate)}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">der Bewertungsanfragen</dd>
          </div>
          <div className="rounded-lg border p-4">
            <dt className="text-xs text-muted-foreground">Nicht zugestellt</dt>
            <dd className="mt-1 font-heading text-2xl font-semibold tabular-nums">{stats.failed + stats.skipped}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">
              {stats.failed} Fehler · {stats.skipped} ohne Kontakt/Einwilligung · {stats.queued} geplant
            </dd>
          </div>
        </dl>
        {stats.byEvent.length > 0 && (
          <details className="mt-3 rounded-lg border">
            <summary className="cursor-pointer px-4 py-2 text-sm font-medium">Nach Nachrichtenart</summary>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="px-4 py-2 font-medium">Nachricht</th><th className="px-2 py-2 text-right font-medium">Gesendet</th><th className="px-2 py-2 text-right font-medium">Übersprungen</th><th className="px-4 py-2 text-right font-medium">Fehler</th></tr>
              </thead>
              <tbody className="divide-y">
                {stats.byEvent.map((e) => (
                  <tr key={e.event}>
                    <td className="px-4 py-2">{EVENT_LABELS[e.event]}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{e.sent}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{e.skipped}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{e.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>

      <section aria-labelledby="log-h" className="space-y-3">
        <h2 id="log-h" className="font-heading text-lg font-semibold">Postausgang</h2>
        <form className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end" role="search">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Status
            <select name="status" defaultValue={status ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground">
              <option value="">Alle</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Nachricht
            <select name="event" defaultValue={event ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground">
              <option value="">Alle</option>
              {NOTIFICATION_EVENTS.map((e) => <option key={e} value={e}>{EVENT_LABELS[e]}</option>)}
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground sm:max-w-64">
            Suche
            <input name="q" defaultValue={search ?? ""} placeholder="Kunde, Kennzeichen, Empfänger" className="h-9 rounded-md border bg-background px-3 text-sm text-foreground" />
          </label>
          <button type="submit" className={buttonVariants({ size: "sm", variant: "secondary" })}>Filtern</button>
        </form>

        {items.length === 0 ? (
          <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Keine Nachrichten für diese Auswahl.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((n) => <NotificationRow key={n.id} n={n} timezone={workshop.timezone} />)}
          </ul>
        )}
        <div className="flex gap-2">
          {params.before && <Link href={query({})} className={buttonVariants({ variant: "ghost", size: "sm" })}>Neueste</Link>}
          {nextBefore && <Link href={query({ before: nextBefore })} className={buttonVariants({ variant: "outline", size: "sm" })}>Ältere anzeigen</Link>}
        </div>
      </section>
    </div>
  );
}
