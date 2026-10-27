"use client";

import { useState, useTransition } from "react";
import { Bot, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Transcript, languageLabel } from "@/components/ai/transcript";
import { getJobConversationAction } from "@/lib/actions/conversations";
import type { ConversationView } from "@/lib/repositories/conversations";

/** Job drawer section for jobs the AI assistant booked: German summary, customer language, original transcript. */
export function JobConversation({ jobId }: { jobId: string }) {
  const [conversation, setConversation] = useState<ConversationView | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function toggle() {
    if (open) return setOpen(false);
    setOpen(true);
    if (conversation !== undefined) return;
    startLoading(async () => {
      const result = await getJobConversationAction(jobId);
      if (result.ok) setConversation(result.data);
      else setError(result.message);
    });
  }

  return (
    <section className="rounded-lg border border-dashed p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Bot className="size-4 text-muted-foreground" aria-hidden />
          Vom KI-Assistenten gebucht
        </p>
        <Button size="xs" variant="ghost" className="gap-1" onClick={toggle} aria-expanded={open}>
          Gespräch
          <ChevronDown className={open ? "size-3 rotate-180" : "size-3"} aria-hidden />
        </Button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          {loading && <p className="text-sm text-muted-foreground">Wird geladen…</p>}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {conversation === null && (
            <p className="text-sm text-muted-foreground">
              Kein Gesprächsverlauf mehr vorhanden (nach 90 Tagen bzw. beim Demo-Reset gelöscht).
            </p>
          )}
          {conversation && (
            <>
              <p className="text-xs text-muted-foreground">
                Sprache des Kunden: {languageLabel(conversation.language)} · Folgenachrichten gehen
                in dieser Sprache raus.
              </p>
              {conversation.summaryDe && (
                <p className="rounded-md bg-muted/50 px-2 py-1.5 text-sm">{conversation.summaryDe}</p>
              )}
              <Transcript entries={conversation.transcript} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
