"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, Check, ChevronDown, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status/status-badge";
import { Transcript, languageLabel } from "@/components/ai/transcript";
import { resolveHandoffAction } from "@/lib/actions/conversations";
import type { ConversationView } from "@/lib/repositories/conversations";

function HandoffCard({ handoff }: { handoff: ConversationView }) {
  const router = useRouter();
  const [showTranscript, setShowTranscript] = useState(false);
  const [pending, startTransition] = useTransition();
  const when = new Date(handoff.lastMessageAt).toLocaleString("de-DE", {
    weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });

  return (
    <article className="rounded-lg border bg-card p-4">
      <header className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{handoff.customerName ?? "Name nicht angegeben"}</p>
          <p className="text-xs text-muted-foreground">
            {when} · Sprache: {languageLabel(handoff.language)}
          </p>
        </div>
        {handoff.handoffUrgency === "urgent" ? (
          <StatusBadge tone="critical" label="Dringend" />
        ) : (
          <StatusBadge tone="neutral" label="Rückruf" />
        )}
      </header>

      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {handoff.customerPhone && (
          <a href={`tel:${handoff.customerPhone.replace(/\s/g, "")}`} className="flex items-center gap-1.5 hover:underline">
            <Phone className="size-3.5 text-muted-foreground" aria-hidden />
            {handoff.customerPhone}
          </a>
        )}
        {handoff.customerEmail && (
          <a href={`mailto:${handoff.customerEmail}`} className="flex items-center gap-1.5 hover:underline">
            <Mail className="size-3.5 text-muted-foreground" aria-hidden />
            {handoff.customerEmail}
          </a>
        )}
      </div>

      {handoff.handoffReasonDe && <p className="text-sm font-medium">{handoff.handoffReasonDe}</p>}
      {handoff.summaryDe && <p className="mt-1 text-sm text-muted-foreground">{handoff.summaryDe}</p>}

      {showTranscript && (
        <div className="mt-3 border-t pt-3">
          <Transcript entries={handoff.transcript} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" className="gap-1" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
          Gesprächsverlauf
          <ChevronDown className={showTranscript ? "size-3.5 rotate-180" : "size-3.5"} aria-hidden />
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await resolveHandoffAction(handoff.id);
              if (result.ok) {
                toast.success("Als erledigt markiert.");
                router.refresh();
              } else {
                toast.error(result.message);
              }
            })
          }
        >
          <Check className="size-3.5" aria-hidden />
          Erledigt
        </Button>
      </div>
    </article>
  );
}

/** Customers the AI assistant handed over to the team for a callback. */
export function HandoffList({ handoffs }: { handoffs: ConversationView[] }) {
  if (handoffs.length === 0) return null;
  return (
    <section className="px-4 pt-4 sm:px-6 sm:pt-6" aria-labelledby="handoffs-heading">
      <h2 id="handoffs-heading" className="mb-3 flex items-center gap-2 font-heading text-lg font-semibold">
        <Bot className="size-5 text-muted-foreground" aria-hidden />
        Rückrufwünsche aus KI-Chat und KI-Telefon
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {handoffs.map((h) => (
          <HandoffCard key={h.id} handoff={h} />
        ))}
      </div>
    </section>
  );
}
