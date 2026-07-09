import type { Metadata } from "next";
import { AuftraegeView } from "@/components/auftraege/auftraege-view";
import { listAllJobs } from "@/lib/repositories/jobs";
import { listMechanics } from "@/lib/repositories/mechanics";

export const metadata: Metadata = {
  title: "Aufträge",
  description: "Alle Werkstatt-Aufträge mit Suche, Filtern und Sortierung.",
};

export default async function AuftraegePage() {
  const [jobs, mechanics] = await Promise.all([
    listAllJobs(),
    listMechanics(),
  ]);

  return <AuftraegeView initialJobs={jobs} mechanics={mechanics} />;
}
