import type { Metadata } from "next";
import { AuslastungView } from "@/components/auslastung/auslastung-view";
import { listJobsInRange } from "@/lib/repositories/jobs";
import { listMechanics } from "@/lib/repositories/mechanics";
import { addDaysISO, mondayOf, todayISO } from "@/lib/domain/calendar";

export const metadata: Metadata = {
  title: "Auslastung",
  description: "Mechaniker-Auslastung pro Wochentag und nicht zugewiesene Aufträge.",
};

export default async function AuslastungPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string }>;
}) {
  const { start } = await searchParams;
  const mondayISO = mondayOf(start || todayISO());
  const rangeEndExclusive = addDaysISO(mondayISO, 7);

  const [jobs, mechanics] = await Promise.all([
    listJobsInRange(mondayISO, rangeEndExclusive),
    listMechanics(),
  ]);

  return (
    <AuslastungView initialJobs={jobs} mechanics={mechanics} mondayISO={mondayISO} />
  );
}
