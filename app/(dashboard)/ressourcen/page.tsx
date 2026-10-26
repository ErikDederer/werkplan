import type { Metadata } from "next";
import { ResourcesView } from "@/components/ressourcen/resources-view";
import {
  getOpeningHours,
  listBays,
  listClosures,
  listMechanicResources,
} from "@/lib/repositories/resources";
import { getCurrentWorkshop } from "@/lib/repositories/workshops";
import { utcToZoned } from "@/lib/scheduling/time";

export const metadata: Metadata = {
  title: "Ressourcen",
  description: "Mechaniker mit Arbeitszeiten und Abwesenheiten, Arbeitsplätze und Öffnungszeiten.",
};

export default async function RessourcenPage() {
  const workshop = await getCurrentWorkshop();
  const today = utcToZoned(new Date(), workshop.timezone).date;
  const [mechanics, bays, hours, closures] = await Promise.all([
    listMechanicResources(today),
    listBays(),
    getOpeningHours(),
    listClosures(today),
  ]);

  return (
    <ResourcesView mechanics={mechanics} bays={bays} hours={hours} closures={closures} today={today} />
  );
}
