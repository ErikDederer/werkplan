"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { WeekNav } from "@/components/shared/week-nav";
import { MechanicWorkloadCard } from "@/components/auslastung/mechanic-workload-card";
import { UnassignedPool } from "@/components/auslastung/unassigned-pool";
import { StatusBadge } from "@/components/status/status-badge";
import { weekdayDates } from "@/lib/domain/calendar";
import { utilizationTone } from "@/lib/domain/status-styles";
import { assignMechanicAction } from "@/lib/actions/jobs";
import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

export function AuslastungView({
  initialJobs,
  mechanics,
  mondayISO,
  suggestions,
}: {
  initialJobs: JobWithParts[];
  mechanics: Mechanic[];
  mondayISO: string;
  /** jobId → free, qualified mechanic at the job's time (from the slot engine). */
  suggestions: Record<string, string | null>;
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initialJobs);
  const [syncedJobs, setSyncedJobs] = useState(initialJobs);

  if (initialJobs !== syncedJobs) {
    setSyncedJobs(initialJobs);
    setJobs(initialJobs);
  }

  const days = weekdayDates(mondayISO);
  const unassignedJobs = jobs
    .filter((j) => !j.mechanicId)
    .sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));

  const weekCapacity = mechanics.reduce(
    (sum, m) => sum + m.dailyCapacityHours * days.length,
    0
  );
  const weekBookedMinutes = jobs
    .filter(
      (j) => j.mechanicId && j.status !== "abgeholt" && days.includes(j.date)
    )
    .reduce((sum, j) => sum + j.durationMinutes, 0);
  const weekRatio = weekCapacity > 0 ? weekBookedMinutes / 60 / weekCapacity : 0;

  function handleAssign(jobId: string, mechanicId: string) {
    const previous = jobs;
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, mechanicId } : j))
    );
    assignMechanicAction(jobId, mechanicId).then((result) => {
      if (result.ok) {
        toast.success("Mechaniker zugewiesen.");
        router.refresh();
      } else {
        setJobs(previous);
        toast.error(result.message);
      }
    });
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <WeekNav mondayISO={mondayISO} basePath="/auslastung" />
        <StatusBadge
          tone={utilizationTone(weekRatio)}
          label={`Wochenauslastung: ${Math.round(weekRatio * 100)}%`}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {mechanics.map((mechanic) => (
          <MechanicWorkloadCard
            key={mechanic.id}
            mechanic={mechanic}
            weekJobs={jobs}
            days={days}
          />
        ))}
      </div>

      <div>
        <h2 className="mb-2 font-heading text-lg font-semibold">
          Nicht zugewiesene Aufträge
        </h2>
        <UnassignedPool
          unassignedJobs={unassignedJobs}
          mechanics={mechanics}
          suggestions={suggestions}
          onAssign={handleAssign}
        />
      </div>
    </div>
  );
}
