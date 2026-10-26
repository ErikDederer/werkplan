import type { JobStatus, PartStatus } from "@/lib/repositories/types";

/** Fixed status palette — never themed, always paired with an icon + label. */
export const STATUS_COLORS = {
  good: "#0ca30c",
  warning: "#fab219",
  serious: "#ec835a",
  critical: "#d03b3b",
  neutral: "#6b7280",
} as const;

export type StatusTone = keyof typeof STATUS_COLORS;

export const JOB_STATUS_TONE: Record<JobStatus, StatusTone> = {
  angenommen: "neutral",
  wartet_auf_teile: "warning",
  in_arbeit: "neutral",
  fertig: "good",
  abgeholt: "good",
  storniert: "neutral",
};

export const PART_STATUS_TONE: Record<PartStatus, StatusTone> = {
  benoetigt: "critical",
  bestellt: "warning",
  geliefert: "good",
};

/** green <70%, yellow 70–95%, red >95% utilization, per the workload view spec. */
export function utilizationTone(ratio: number): StatusTone {
  if (ratio > 0.95) return "critical";
  if (ratio >= 0.7) return "warning";
  return "good";
}
