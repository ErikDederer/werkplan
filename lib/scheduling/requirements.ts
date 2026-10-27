import type { BayType } from "./types";

export type ServiceRequirement = {
  id: string;
  durationMinutes: number;
  bufferMinutes: number;
  requiredBayType: BayType | null;
  requiredSkill: string | null;
};

export type BookingRequirements = {
  serviceIds: string[];
  /** Mechanic + bay are busy for this long… */
  durationMinutes: number;
  /** …plus this much cleanup/handover time afterwards. */
  bufferMinutes: number;
  bayType: BayType | null;
  /** One mechanic does the whole job, so they need every skill. */
  skills: string[];
};

/**
 * A lift can host anything a tyre or work station can (wheels off, A/C,
 * diagnosis), so combining services escalates to the most capable bay
 * type any of them needs. An alignment stand is only used if nothing
 * needs a lift — a combination of both is booked on the lift and the
 * alignment done as a separate job.
 */
const BAY_PRIORITY: BayType[] = [
  "hebebuehne",
  "achsvermessung",
  "reifenmontage",
  "arbeitsplatz",
];

export function computeRequirements(
  services: ServiceRequirement[]
): BookingRequirements {
  if (services.length === 0) {
    throw new Error("Mindestens eine Leistung ist erforderlich.");
  }
  const bayTypes = new Set(
    services.map((s) => s.requiredBayType).filter((t): t is BayType => !!t)
  );
  const skills = [
    ...new Set(
      services.map((s) => s.requiredSkill).filter((s): s is string => !!s)
    ),
  ];
  return {
    serviceIds: services.map((s) => s.id),
    durationMinutes: services.reduce((sum, s) => sum + s.durationMinutes, 0),
    bufferMinutes: Math.max(...services.map((s) => s.bufferMinutes)),
    bayType: BAY_PRIORITY.find((t) => bayTypes.has(t)) ?? null,
    skills,
  };
}
