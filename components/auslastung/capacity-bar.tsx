import { STATUS_COLORS, utilizationTone } from "@/lib/domain/status-styles";

export function CapacityBar({
  label,
  bookedHours,
  capacityHours,
}: {
  label: string;
  bookedHours: number;
  capacityHours: number;
}) {
  const ratio = capacityHours > 0 ? bookedHours / capacityHours : 0;
  const tone = utilizationTone(ratio);
  const pct = Math.min(100, Math.round(ratio * 100));

  return (
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
        {label}
      </span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, backgroundColor: STATUS_COLORS[tone] }}
        />
      </div>
      <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {bookedHours.toFixed(1)}/{capacityHours}h
      </span>
    </div>
  );
}
