import type { ReactNode } from "react";
import { TelefonTabs } from "@/components/telefon/telefon-tabs";
import { getCurrentFeatures } from "@/lib/repositories/workshops";

export default async function TelefonLayout({ children }: { children: ReactNode }) {
  const features = await getCurrentFeatures();
  return (
    <div className="p-4 sm:p-6">
      <h1 className="font-heading text-2xl font-semibold">Telefonassistent</h1>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Der KI-Assistent nimmt Anrufe an, stellt sich als KI vor, bucht und verschiebt Termine, beantwortet Fragen und
        verbindet bei Bedarf mit dem Team – in der Sprache des Anrufers.
      </p>
      <div className="mt-5">
        <TelefonTabs />
      </div>
      <div className="mt-6">
        {features.has("ai_phone") ? (
          children
        ) : (
          <p className="rounded-lg border p-6 text-sm text-muted-foreground">Der Telefonassistent ist in Ihrem Tarif nicht enthalten.</p>
        )}
      </div>
    </div>
  );
}
