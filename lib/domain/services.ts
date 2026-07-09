/**
 * Same slugs and durations as the booking site's lib/site-config.ts
 * services — shared contract via booking_requests.service_type.
 */
export const SERVICES = [
  { id: "oelwechsel", label: "Ölwechsel", durationMinutes: 30 },
  { id: "inspektion", label: "Inspektion", durationMinutes: 90 },
  { id: "reifenwechsel", label: "Reifenwechsel", durationMinutes: 30 },
  { id: "bremsen-check", label: "Bremsen-Check", durationMinutes: 20 },
  {
    id: "hu-au-vorbereitung",
    label: "HU/AU-Vorbereitung",
    durationMinutes: 60,
  },
  { id: "klimaservice", label: "Klimaservice", durationMinutes: 45 },
] as const;

export type ServiceId = (typeof SERVICES)[number]["id"];

/** Skill a mechanic needs to be "qualified" for a service; null = any mechanic. */
export const SERVICE_REQUIRED_SKILL: Record<ServiceId, string | null> = {
  oelwechsel: "Motor",
  inspektion: null,
  reifenwechsel: "Reifen",
  "bremsen-check": "Bremsen",
  "hu-au-vorbereitung": "HU/AU",
  klimaservice: "Klimaservice",
};

export function serviceLabelFor(serviceType: string): string {
  return SERVICES.find((s) => s.id === serviceType)?.label ?? serviceType;
}

export function serviceDurationFor(serviceType: string): number {
  return (
    SERVICES.find((s) => s.id === serviceType)?.durationMinutes ?? 30
  );
}
