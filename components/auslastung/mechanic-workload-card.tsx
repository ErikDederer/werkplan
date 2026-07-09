import { CapacityBar } from "@/components/auslastung/capacity-bar";
import { StatusBadge } from "@/components/status/status-badge";
import { formatDayLabel } from "@/lib/domain/calendar";
import { utilizationTone } from "@/lib/domain/status-styles";
import { mechanicLoadsForDate } from "@/lib/domain/workload";
import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

export function MechanicWorkloadCard({
  mechanic,
  weekJobs,
  days,
}: {
  mechanic: Mechanic;
  weekJobs: JobWithParts[];
  days: string[];
}) {
  const dailyLoads = days.map((date) => ({
    date,
    ...mechanicLoadsForDate(weekJobs, [mechanic], date)[0],
  }));

  const weekBooked = dailyLoads.reduce((sum, d) => sum + d.bookedHours, 0);
  const weekCapacity = mechanic.dailyCapacityHours * days.length;
  const weekRatio = weekCapacity > 0 ? weekBooked / weekCapacity : 0;

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className="flex size-8 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ backgroundColor: mechanic.colorHex }}
          >
            {mechanic.initials}
          </span>
          <div>
            <p className="text-sm font-semibold">{mechanic.name}</p>
            <p className="text-xs text-muted-foreground">
              {mechanic.skills.join(", ")}
            </p>
          </div>
        </div>
        <StatusBadge
          tone={utilizationTone(weekRatio)}
          label={`${Math.round(weekRatio * 100)}% ausgelastet`}
        />
      </div>

      <div className="space-y-1.5">
        {dailyLoads.map((d) => (
          <CapacityBar
            key={d.date}
            label={formatDayLabel(d.date).slice(0, 2)}
            bookedHours={d.bookedHours}
            capacityHours={mechanic.dailyCapacityHours}
          />
        ))}
      </div>
    </div>
  );
}
