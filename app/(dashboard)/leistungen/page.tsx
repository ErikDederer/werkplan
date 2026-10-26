import type { Metadata } from "next";
import { ServicesView } from "@/components/leistungen/services-view";
import { listServices } from "@/lib/repositories/services";

export const metadata: Metadata = {
  title: "Leistungen",
  description: "Leistungskatalog mit Dauer, Preisen, Arbeitsplatz und Qualifikation.",
};

export default async function LeistungenPage() {
  const services = await listServices({ includeInactive: true });
  return <ServicesView services={services} />;
}
