"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { generateDigestNowAction } from "@/lib/actions/analytics";
import type { DigestRecommendation } from "@/lib/db/schema";

export function DigestCard({
  digest,
  enabled,
}: {
  digest: { weekLabel: string; recommendations: DigestRecommendation[]; createdAt: string; model: string | null } | null;
  enabled: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="digest-h" className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="digest-h" className="flex items-center gap-2 font-heading text-lg font-semibold">
          <Sparkles className="size-4 text-muted-foreground" aria-hidden /> KI-Wochenbericht
        </h2>
        {enabled && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await generateDigestNowAction();
                if (r.ok) toast.success("Bericht erstellt und per E-Mail an die Werkstatt verschickt.");
                else toast.error(r.message);
                router.refresh();
              })
            }
          >
            {pending ? "KI wertet aus…" : "Bericht jetzt erstellen"}
          </Button>
        )}
      </div>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">Der KI-Wochenbericht ist im Tarif „AI“ enthalten.</p>
      ) : !digest ? (
        <p className="text-sm text-muted-foreground">Noch kein Bericht. Er kommt jeden Montag automatisch per E-Mail.</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Woche {digest.weekLabel} · erstellt {new Date(digest.createdAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
            {digest.model === "seed" ? " · Demo-Bericht" : ""} · Die KI sieht nur Kennzahlen, keine Kunden- oder Mitarbeiterdaten.
          </p>
          <ol className="space-y-3">
            {digest.recommendations.map((r, i) => (
              <li key={i} className="space-y-0.5">
                <p className="font-medium">{i + 1}. {r.title}</p>
                <p className="text-sm text-muted-foreground">{r.detail}</p>
                {r.metric && <p className="text-xs font-medium text-primary">{r.metric}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
