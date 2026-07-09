import { AlertTriangle, CheckCircle2, Circle, Clock } from "lucide-react";
import { STATUS_COLORS, type StatusTone } from "@/lib/domain/status-styles";
import { cn } from "@/lib/utils";

const ICONS: Record<StatusTone, typeof Circle> = {
  good: CheckCircle2,
  warning: Clock,
  serious: AlertTriangle,
  critical: AlertTriangle,
  neutral: Circle,
};

export function StatusBadge({
  tone,
  label,
  className,
}: {
  tone: StatusTone;
  label: string;
  className?: string;
}) {
  const Icon = ICONS[tone];
  const color = STATUS_COLORS[tone];
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className
      )}
      style={{
        color,
        borderColor: `${color}40`,
        backgroundColor: `${color}14`,
      }}
    >
      <Icon className="size-3" />
      {label}
    </span>
  );
}
