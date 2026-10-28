import type { ReactNode } from "react";
import { NachrichtenTabs } from "@/components/nachrichten/nachrichten-tabs";
import { getCurrentFeatures } from "@/lib/repositories/workshops";

export default async function NachrichtenLayout({ children }: { children: ReactNode }) {
  const features = await getCurrentFeatures();
  return (
    <div className="p-4 sm:p-6">
      <h1 className="font-heading text-2xl font-semibold">Nachrichten an Kunden</h1>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Bestätigungen, Erinnerungen und Statusmeldungen gehen automatisch raus – per E-Mail, SMS oder WhatsApp,
        in der Sprache des Kunden und nur mit passender Einwilligung.
      </p>
      <div className="mt-5">
        <NachrichtenTabs />
      </div>
      <div className="mt-6">
        {features.has("notifications") ? (
          children
        ) : (
          <p className="rounded-lg border p-6 text-sm text-muted-foreground">
            Automatische Kundennachrichten sind in Ihrem Tarif nicht enthalten.
          </p>
        )}
      </div>
    </div>
  );
}
