import type { JobSource } from "@/lib/db/schema";
import type { Plan } from "@/lib/domain/features";

export type { JobSource };

export type JobStatus =
  | "angenommen"
  | "wartet_auf_teile"
  | "in_arbeit"
  | "fertig"
  | "abgeholt"
  | "storniert";

/** The status stepper's pipeline; "storniert" is a terminal side state, not a step. */
export const JOB_STATUS_ORDER: JobStatus[] = [
  "angenommen",
  "wartet_auf_teile",
  "in_arbeit",
  "fertig",
  "abgeholt",
];

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  angenommen: "Angenommen",
  wartet_auf_teile: "Wartet auf Teile",
  in_arbeit: "In Arbeit",
  fertig: "Fertig",
  abgeholt: "Abgeholt",
  storniert: "Storniert",
};

export type PartStatus = "benoetigt" | "bestellt" | "geliefert";

export const PART_STATUS_ORDER: PartStatus[] = [
  "benoetigt",
  "bestellt",
  "geliefert",
];

export const PART_STATUS_LABELS: Record<PartStatus, string> = {
  benoetigt: "Benötigt",
  bestellt: "Bestellt",
  geliefert: "Geliefert",
};

export type Mechanic = {
  id: string;
  name: string;
  initials: string;
  colorHex: string;
  skills: string[];
  dailyCapacityHours: number;
};

export type JobPart = {
  id: string;
  jobId: string;
  name: string;
  status: PartStatus;
  etaDate: string | null;
};

export type Job = {
  id: string;
  customerName: string;
  customerPhone: string;
  vehicleMake: string;
  vehicleModel: string;
  licensePlate: string;
  vehicleHsn: string | null;
  vehicleTsn: string | null;
  mileageKm: number | null;
  serviceType: string;
  serviceLabel: string;
  date: string; // YYYY-MM-DD
  slot: string; // HH:MM
  durationMinutes: number;
  startsAt: string; // ISO instant; date/slot are its workshop-local mirror
  endsAt: string;
  status: JobStatus;
  mechanicId: string | null;
  bayId: string | null;
  customerId: string | null;
  vehicleId: string | null;
  source: JobSource;
  createdByAi: boolean;
  checkedInAt: string | null;
  customerConfirmedAt: string | null;
  /** "Nicht erschienen" (phase 7); status is 'storniert' then. */
  noShowAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type JobWithParts = Job & { parts: JobPart[] };

export type BookingRequestStatus = "neu" | "angenommen" | "abgelehnt" | "gebucht";

export type BookingRequest = {
  id: string;
  customerName: string;
  phone: string;
  email: string | null;
  preferredLanguage: string;
  vehicleMake: string;
  vehicleModel: string;
  licensePlate: string;
  mileageKm: number | null;
  serviceId: string | null;
  serviceType: string;
  startsAt: string | null;
  requestedDate: string;
  requestedSlot: string;
  durationMinutes: number;
  note: string | null;
  status: BookingRequestStatus;
  source: string;
  createdAt: string;
};

export type NewJobInput = {
  customerName: string;
  customerPhone: string;
  vehicleMake: string;
  vehicleModel: string;
  licensePlate: string;
  vehicleHsn?: string | null;
  vehicleTsn?: string | null;
  mileageKm?: number | null;
  serviceType: string;
  serviceLabel: string;
  date: string;
  slot: string;
  durationMinutes: number;
  mechanicId?: string | null;
  bayId?: string | null;
  customerId?: string | null;
  vehicleId?: string | null;
  bufferMinutes?: number;
  source?: JobSource;
  createdByAi?: boolean;
  notes?: string | null;
};

export type Workshop = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  phone: string | null;
  email: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  plan: Plan;
  bookingMode: "instant" | "request";
  slotStepMinutes: number;
  minLeadMinutes: number;
  bookingHorizonDays: number;
};

export type BayType = "hebebuehne" | "reifenmontage" | "achsvermessung" | "arbeitsplatz";

export type ServiceCategory =
  | "wartung"
  | "reifen"
  | "bremsen"
  | "pruefung"
  | "klima"
  | "diagnose"
  | "motor"
  | "fahrwerk"
  | "elektrik"
  | "karosserie";

export type Service = {
  id: string;
  slug: string;
  nameDe: string;
  nameEn: string;
  descriptionDe: string | null;
  descriptionEn: string | null;
  category: ServiceCategory;
  durationMinutes: number;
  bufferMinutes: number;
  priceMinCents: number;
  priceMaxCents: number | null;
  requiredBayType: BayType | null;
  requiredSkill: string | null;
  onlineBookable: boolean;
  active: boolean;
  sortOrder: number;
};

/** A bookable start for staff UIs (serializable across the server-action boundary). */
export type SlotSuggestion = {
  date: string;
  time: string;
  startsAt: string;
  mechanicIds: string[];
};
