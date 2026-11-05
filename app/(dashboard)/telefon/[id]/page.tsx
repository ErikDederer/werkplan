import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { Transcript, languageLabel } from "@/components/ai/transcript";
import { StatusBadge } from "@/components/status/status-badge";
import { getCall } from "@/lib/repositories/phone";
import { CALL_OUTCOME_LABELS, CALL_OUTCOME_TONE } from "@/lib/domain/phone-labels";

export const metadata: Metadata = {
  title: "Anruf",
  description: "Zusammenfassung und Transkript eines Anrufs beim KI-Telefonassistenten.",
};

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await getCall(id);
  if (!data) notFound();
  const { call, transcript, handoffReason } = data;
  return (
    <div className="space-y-5">
      <Link href="/telefon" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Alle Anrufe
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-heading text-xl font-semibold">
          Anruf vom {call.startedAt.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}
        </h2>
        {call.outcome && <StatusBadge tone={CALL_OUTCOME_TONE[call.outcome]} label={CALL_OUTCOME_LABELS[call.outcome]} />}
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Anrufer</dt><dd>{call.fromNumber ?? "unterdrückt"}</dd>
        <dt className="text-muted-foreground">Sprache</dt><dd>{languageLabel(call.language)} – Folgenachrichten gehen in dieser Sprache raus</dd>
        <dt className="text-muted-foreground">Anbieter</dt><dd>{call.provider === "mock" ? "Simulator (Text)" : "Twilio"}</dd>
        {handoffReason && (<><dt className="text-muted-foreground">Rückrufgrund</dt><dd>{handoffReason} (siehe Anfragen)</dd></>)}
        {call.jobId && (<><dt className="text-muted-foreground">Auftrag</dt><dd><Link className="text-primary underline-offset-4 hover:underline" href="/auftraege">Im Kalender / unter Aufträge</Link></dd></>)}
      </dl>
      {call.summaryDe && <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{call.summaryDe}</p>}
      <section aria-labelledby="transcript-h" className="space-y-2">
        <h3 id="transcript-h" className="text-sm font-medium">Transkript (Originalsprache)</h3>
        <Transcript entries={transcript} />
      </section>
    </div>
  );
}
