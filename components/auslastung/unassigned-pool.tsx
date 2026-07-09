"use client";

import { Button } from "@/components/ui/button";
import { formatDayLabel } from "@/lib/domain/calendar";
import { pickLeastLoadedMechanic } from "@/lib/domain/workload";
import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

export function UnassignedPool({
  unassignedJobs,
  mechanics,
  weekJobs,
  onAssign,
}: {
  unassignedJobs: JobWithParts[];
  mechanics: Mechanic[];
  weekJobs: JobWithParts[];
  onAssign: (jobId: string, mechanicId: string) => void;
}) {
  if (unassignedJobs.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        Alle Aufträge dieser Woche sind einem Mechaniker zugewiesen.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Datum</th>
            <th className="px-3 py-2 font-medium">Kennzeichen</th>
            <th className="px-3 py-2 font-medium">Leistung</th>
            <th className="px-3 py-2 font-medium">Kunde</th>
            <th className="px-3 py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {unassignedJobs.map((job) => {
            const suggestion = pickLeastLoadedMechanic(job, mechanics, weekJobs);
            return (
              <tr key={job.id} className="border-t">
                <td className="px-3 py-2 tabular-nums">
                  {formatDayLabel(job.date)}, {job.slot}
                </td>
                <td className="px-3 py-2 font-medium">{job.licensePlate}</td>
                <td className="px-3 py-2">{job.serviceLabel}</td>
                <td className="px-3 py-2 text-muted-foreground">
                  {job.customerName}
                </td>
                <td className="px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!suggestion}
                    onClick={() =>
                      suggestion && onAssign(job.id, suggestion.id)
                    }
                  >
                    {suggestion
                      ? `Zuweisen: ${suggestion.name.split(" ")[0]}`
                      : "Kein Mechaniker qualifiziert"}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
