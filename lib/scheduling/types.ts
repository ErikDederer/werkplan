export type BayType =
  | "hebebuehne"
  | "reifenmontage"
  | "achsvermessung"
  | "arbeitsplatz";

/** Wall-clock window on an ISO weekday (1 = Monday), "HH:MM" strings. */
export type WeeklyWindow = { weekday: number; start: string; end: string };

export type DateRange = { startsOn: string; endsOn: string }; // inclusive

/**
 * Everything the slot engine needs for one workshop, loaded once per
 * request. Pure data — the engine never touches the database.
 */
export type SchedulingContext = {
  timezone: string;
  slotStepMinutes: number;
  minLeadMinutes: number;
  bookingHorizonDays: number;
  openingHours: WeeklyWindow[];
  closures: DateRange[];
  mechanics: { id: string; skills: string[] }[];
  shifts: (WeeklyWindow & { mechanicId: string })[];
  absences: (DateRange & { mechanicId: string })[];
  bays: { id: string; bayType: BayType }[];
  /** Existing non-cancelled jobs: [start, blockedUntil) per resource. */
  busy: {
    jobId?: string;
    mechanicId: string | null;
    bayId: string | null;
    start: Date;
    end: Date;
  }[];
};

export type Assignment = { mechanicId: string; bayId: string | null };

export type FreeSlot = {
  date: string; // workshop-local YYYY-MM-DD
  time: string; // workshop-local HH:MM
  startsAt: Date;
  endsAt: Date;
  /** Every free mechanic/bay combination, best candidate first. */
  options: Assignment[];
};
