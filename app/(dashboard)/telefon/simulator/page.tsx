import type { Metadata } from "next";
import { CallSimulator } from "@/components/telefon/call-simulator";
import { getPhoneSettings } from "@/lib/repositories/phone";

export const metadata: Metadata = {
  title: "Telefonassistent – Simulator",
  description: "Anruf beim KI-Telefonassistenten per Text simulieren – derselbe Ablauf wie ein echter Anruf.",
};

export default async function SimulatorPage() {
  const settings = await getPhoneSettings();
  return (
    <div className="space-y-4">
      {!settings.enabled && (
        <p role="status" className="rounded-lg border border-amber-600/30 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          Der Assistent ist in den Einstellungen ausgeschaltet – Anrufe werden dann sofort weitergeleitet oder abgewiesen.
        </p>
      )}
      <CallSimulator defaultFrom="+49 151 23456781" />
    </div>
  );
}
