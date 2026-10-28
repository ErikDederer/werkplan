import type { Metadata } from "next";
import { CampaignsView } from "@/components/kampagnen/campaigns-view";
import { getCampaignOverview } from "@/lib/repositories/campaigns";
import { getCurrentFeatures } from "@/lib/repositories/workshops";

export const metadata: Metadata = {
  title: "Kampagnen",
  description: "HU-Erinnerung, saisonaler Reifenwechsel und Inspektion: automatische Anlässe mit Erfolgsmessung.",
};

export default async function KampagnenPage() {
  const features = await getCurrentFeatures();
  if (!features.has("campaigns")) {
    return (
      <div className="p-4 sm:p-6">
        <h1 className="font-heading text-2xl font-semibold">Kampagnen</h1>
        <p className="mt-4 rounded-lg border p-6 text-sm text-muted-foreground">
          Kampagnen sind ab dem Tarif „Pro“ enthalten.
        </p>
      </div>
    );
  }
  return <CampaignsView campaigns={await getCampaignOverview()} />;
}
