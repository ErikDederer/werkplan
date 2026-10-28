"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, ChevronDown, KeyRound, Mail, MessageCircle, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status/status-badge";
import { checkInJobAction } from "@/lib/actions/jobs";
import { getJobNotificationsAction } from "@/lib/actions/notifications";
import {
  EVENT_LABELS,
  SKIP_REASON_LABELS,
  STATUS_LABELS,
  type Channel,
  type SkipReason,
} from "@/lib/notifications/events";
import type { NotificationListItem } from "@/lib/repositories/notifications";
import type { JobWithParts } from "@/lib/repositories/types";

const ICONS: Record<Channel, typeof Mail> = { email: Mail, sms: MessageSquare, whatsapp: MessageCircle };

const time = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Job drawer: vehicle check-in, customer confirmation and the messages sent for this job. */
export function JobCommunication({ job }: { job: JobWithParts }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationListItem[] | null>(null);
  const [pending, start] = useTransition();
  const canCheckIn = !job.checkedInAt && (job.status === "angenommen" || job.status === "wartet_auf_teile");

  function load() {
    start(async () => {
      const r = await getJobNotificationsAction(job.id);
      if (r.ok) setItems(r.data);
      else toast.error(r.message);
    });
  }

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {job.customerConfirmedAt && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            <CalendarCheck className="size-3.5" aria-hidden />
            Vom Kunden bestätigt · {time(job.customerConfirmedAt)}
          </span>
        )}
        {job.checkedInAt && (
          <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">
            <KeyRound className="size-3.5" aria-hidden />
            Fahrzeug angenommen · {time(job.checkedInAt)}
          </span>
        )}
      </div>
      {canCheckIn && (
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await checkInJobAction(job.id);
              if (r.ok) {
                toast.success("Fahrzeug angenommen – der Kunde wird informiert.");
                setItems(null);
                router.refresh();
              } else toast.error(r.message);
            })
          }
        >
          <KeyRound className="size-3.5" aria-hidden />
          Fahrzeug angenommen
        </Button>
      )}

      <div className="rounded-lg border">
        <button
          type="button"
          className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            if (!open && items === null) load();
          }}
        >
          Nachrichten an den Kunden
          <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} aria-hidden />
        </button>
        {open && (
          <div className="border-t px-3 py-2">
            {items === null ? (
              <p className="text-sm text-muted-foreground">Wird geladen…</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Noch keine Nachrichten zu diesem Auftrag.</p>
            ) : (
              <ol className="space-y-2">
                {items.map((n) => {
                  const Icon = n.channel ? ICONS[n.channel] : null;
                  return (
                    <li key={n.id} className="flex items-start gap-2 text-sm">
                      <span className="mt-0.5 w-4 shrink-0 text-muted-foreground">
                        {Icon && <Icon className="size-4" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block">{EVENT_LABELS[n.event]}</span>
                        <span className="block text-xs text-muted-foreground">
                          {time(n.sentAt ?? n.scheduledFor)}
                          {n.recipient ? ` · ${n.recipient}` : ""}
                          {n.skipReason ? ` · ${SKIP_REASON_LABELS[n.skipReason as SkipReason] ?? n.skipReason}` : ""}
                        </span>
                      </span>
                      <StatusBadge
                        tone={n.status === "sent" ? "good" : n.status === "failed" ? "critical" : n.status === "queued" ? "warning" : "neutral"}
                        label={STATUS_LABELS[n.status]}
                      />
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
