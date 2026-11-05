import type { Metadata } from "next";
import Link from "next/link";
import { PhoneIncoming } from "lucide-react";
import { StatusBadge } from "@/components/status/status-badge";
import { languageLabel } from "@/components/ai/transcript";
import { listCalls } from "@/lib/repositories/phone";
import { CALL_OUTCOME_LABELS, CALL_OUTCOME_TONE } from "@/lib/domain/phone-labels";

export const metadata: Metadata = {
  title: "Telefonassistent – Anrufe",
  description: "Anrufe des KI-Telefonassistenten mit Ergebnis, Sprache, Zusammenfassung und Transkript.",
};

const time = (d: Date) => d.toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

export default async function CallsPage() {
  const calls = await listCalls();
  if (calls.length === 0) {
    return <p className="text-sm text-muted-foreground">Noch keine Anrufe. Probieren Sie den Simulator aus.</p>;
  }
  return (
    <ul className="divide-y rounded-lg border">
      {calls.map((c) => {
        const minutes = c.endedAt ? Math.max(1, Math.round((c.endedAt.getTime() - c.startedAt.getTime()) / 60_000)) : null;
        return (
          <li key={c.id}>
            <Link href={`/telefon/${c.id}`} className="flex items-start gap-3 p-4 hover:bg-muted/40 focus-visible:bg-muted/40">
              <PhoneIncoming className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {time(c.startedAt)}
                  {c.outcome && <StatusBadge tone={CALL_OUTCOME_TONE[c.outcome]} label={CALL_OUTCOME_LABELS[c.outcome]} />}
                  {c.status === "active" && <StatusBadge tone="warning" label="läuft" />}
                  {c.provider === "mock" && <span className="text-xs font-normal text-muted-foreground">Simulation</span>}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {c.fromNumber ?? "Nummer unterdrückt"} · {languageLabel(c.language)}
                  {minutes ? ` · ${minutes} Min.` : ""}
                </span>
                {c.summaryDe && <span className="block text-sm">{c.summaryDe}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
