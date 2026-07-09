import type { Metadata } from "next";
import { CalendarView } from "@/components/kalender/calendar-view";
import { listJobsInRange } from "@/lib/repositories/jobs";
import { listMechanics } from "@/lib/repositories/mechanics";
import { addDaysISO, mondayOf, todayISO } from "@/lib/domain/calendar";

export const metadata: Metadata = {
  title: "Kalender",
  description: "Wochenkalender aller Werkstatt-Aufträge mit Drag & Drop.",
};

export default async function KalenderPage({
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
    <CalendarView initialJobs={jobs} mechanics={mechanics} mondayISO={mondayISO} />
  );
}
