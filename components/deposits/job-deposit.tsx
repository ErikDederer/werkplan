"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status/status-badge";
import { getJobDepositAction, markNoShowAction, type JobDepositInfo } from "@/lib/actions/deposits";
import type { JobWithParts } from "@/lib/repositories/types";

const STATUS: Record<string, { label: string; tone: "good" | "warning" | "critical" | "neutral" }> = {
  pending: { label: "offen", tone: "warning" },
  paid: { label: "bezahlt", tone: "good" },
  refund_pending: { label: "wird erstattet", tone: "neutral" },
  refunded: { label: "erstattet", tone: "neutral" },
  forfeited: { label: "einbehalten", tone: "critical" },
  cancelled: { label: "entfallen", tone: "neutral" },
};

const euro = (c: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(c / 100);

/** Job drawer: deposit state, customer's no-show history, "Nicht erschienen". */
export function JobDeposit({ job }: { job: JobWithParts }) {
  const router = useRouter();
  const [info, setInfo] = useState<JobDepositInfo | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    getJobDepositAction(job.id).then((r) => r.ok && setInfo(r.data));
  }, [job.id, job.status, job.noShowAt]);

  const canMarkNoShow =
    !job.noShowAt && !job.checkedInAt && new Date(job.startsAt) < new Date() &&
    (job.status === "angenommen" || job.status === "wartet_auf_teile");

  function noShow(undo: boolean) {
    start(async () => {
      const r = await markNoShowAction(job.id, undo);
      if (!r.ok) return void toast.error(r.message);
      toast.success(undo ? "Markierung zurückgenommen." : "Als nicht erschienen markiert – Anzahlung wird einbehalten.");
      router.refresh();
    });
  }

  if (!info) return null;
  const d = info.deposit;
  if (!d && !canMarkNoShow && !job.noShowAt && info.noShowCount === 0) return null;

  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm">
      {d && (
        <p className="flex flex-wrap items-center gap-2">
          <Banknote className="size-4 text-muted-foreground" aria-hidden />
          Anzahlung {euro(d.amountCents)}
          <StatusBadge tone={STATUS[d.status]?.tone ?? "neutral"} label={STATUS[d.status]?.label ?? d.status} />
          {d.reason === "no_show_history" && <span className="text-xs text-muted-foreground">(wegen früherer Nichterscheinen)</span>}
        </p>
      )}
      {d?.payUrl && (
        <a href={d.payUrl} target="_blank" rel="noreferrer" className="block text-xs text-primary underline-offset-4 hover:underline">
          Zahlungsseite des Kunden öffnen
        </a>
      )}
      {info.noShowCount > 0 && (
        <p className="flex items-center gap-2 text-xs text-red-800 dark:text-red-300">
          <UserX className="size-3.5" aria-hidden />
          Kunde ist {info.noShowCount}× nicht erschienen
        </p>
      )}
      {job.noShowAt ? (
        <div className="flex items-center justify-between gap-2">
          <StatusBadge tone="critical" label="Nicht erschienen" />
          <Button size="xs" variant="ghost" disabled={pending} onClick={() => noShow(true)}>Zurücknehmen</Button>
        </div>
      ) : canMarkNoShow ? (
        <Button size="sm" variant="outline" className="w-full gap-1.5" disabled={pending} onClick={() => noShow(false)}>
          <UserX className="size-3.5" aria-hidden /> Nicht erschienen
        </Button>
      ) : null}
    </section>
  );
}
