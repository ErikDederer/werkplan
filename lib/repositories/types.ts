export type JobStatus =
  | "angenommen"
  | "wartet_auf_teile"
  | "in_arbeit"
  | "fertig"
  | "abgeholt";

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
  status: JobStatus;
  mechanicId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type JobWithParts = Job & { parts: JobPart[] };

export type BookingRequestStatus = "neu" | "angenommen" | "abgelehnt";

export type BookingRequest = {
  id: string;
  customerName: string;
  phone: string;
  email: string;
  vehicleMake: string;
  vehicleModel: string;
  licensePlate: string;
  mileageKm: number;
  serviceType: string;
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
  notes?: string | null;
};
