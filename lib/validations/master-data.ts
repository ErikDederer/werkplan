import { z } from "zod";

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit im Format HH:MM");

const euros = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d+([.,]\d{1,2})?$/.test(v), "Bitte einen Betrag in Euro angeben.");

export const serviceSchema = z
  .object({
    nameDe: z.string().trim().min(2, "Bitte einen Namen angeben.").max(120),
    nameEn: z.string().trim().min(2, "Bitte einen englischen Namen angeben.").max(120),
    descriptionDe: z.string().trim().max(500).optional().or(z.literal("")),
    descriptionEn: z.string().trim().max(500).optional().or(z.literal("")),
    category: z.enum([
      "wartung", "reifen", "bremsen", "pruefung", "klima",
      "diagnose", "motor", "fahrwerk", "elektrik", "karosserie",
    ]),
    durationMinutes: z.coerce.number().int().min(5, "Mindestens 5 Minuten.").max(1440),
    bufferMinutes: z.coerce.number().int().min(0).max(240),
    priceMin: euros.refine((v) => v !== "", "Bitte einen Mindestpreis angeben."),
    priceMax: euros,
    requiredBayType: z
      .enum(["hebebuehne", "reifenmontage", "achsvermessung", "arbeitsplatz"])
      .or(z.literal("")),
    requiredSkill: z.string().trim().max(40).optional().or(z.literal("")),
    onlineBookable: z.boolean(),
    active: z.boolean(),
  })
  .refine(
    (v) => v.priceMax === "" || toCents(v.priceMax) >= toCents(v.priceMin),
    { path: ["priceMax"], message: "Höchstpreis muss über dem Mindestpreis liegen." }
  );

export type ServiceValues = z.input<typeof serviceSchema>;

/** "89" / "89,50" → 8900 / 8950. */
export function toCents(euroString: string): number {
  return Math.round(Number(euroString.replace(",", ".")) * 100);
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const timeWindow = z
  .object({ start: time, end: time })
  .refine((w) => w.end > w.start, { message: "Ende muss nach Beginn liegen." });

/** Per ISO weekday: zero, one or two windows (e.g. with lunch break), not overlapping. */
export const weeklyScheduleSchema = z
  .array(z.object({ weekday: z.number().int().min(1).max(7), windows: z.array(timeWindow).max(3) }))
  .refine(
    (days) =>
      days.every((d) => {
        const sorted = [...d.windows].sort((a, b) => a.start.localeCompare(b.start));
        return sorted.every((w, i) => i === 0 || sorted[i - 1].end <= w.start);
      }),
    { message: "Zeitfenster eines Tages dürfen sich nicht überschneiden." }
  );

export type WeeklySchedule = z.infer<typeof weeklyScheduleSchema>;

export const absenceSchema = z
  .object({
    mechanicId: z.uuid(),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    reason: z.enum(["urlaub", "krank", "schulung", "sonstiges"]),
    note: z.string().trim().max(200).optional().or(z.literal("")),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Ende vor Beginn." });

export const closureSchema = z
  .object({
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    reason: z.string().trim().min(2, "Bitte einen Grund angeben.").max(120),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Ende vor Beginn." });

export const baySchema = z.object({
  name: z.string().trim().min(2, "Bitte einen Namen angeben.").max(60),
  bayType: z.enum(["hebebuehne", "reifenmontage", "achsvermessung", "arbeitsplatz"]),
});

export const mechanicSkillsSchema = z.object({
  mechanicId: z.uuid(),
  skills: z.array(z.string().trim().min(2).max(40)).max(12),
});

export const vehicleSchema = z.object({
  licensePlate: z.string().trim().min(4, "Bitte ein Kennzeichen angeben.").max(12),
  make: z.string().trim().min(1, "Bitte die Marke angeben.").max(60),
  model: z.string().trim().min(1, "Bitte das Modell angeben.").max(60),
  vin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || /^[A-HJ-NPR-Z0-9]{17}$/.test(v), "Die FIN hat 17 Zeichen (ohne I, O, Q).")
    .optional()
    .or(z.literal("")),
  hsn: z.string().trim().refine((v) => v === "" || /^\d{4}$/.test(v), "HSN: 4 Ziffern").optional().or(z.literal("")),
  tsn: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || /^[A-Z0-9]{3}$/.test(v), "TSN: 3 Zeichen")
    .optional()
    .or(z.literal("")),
  modelYear: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{4}$/.test(v) && +v >= 1950 && +v <= 2100), "Baujahr ungültig")
    .optional()
    .or(z.literal("")),
  firstRegistration: z.iso.date().optional().or(z.literal("")),
  nextHuDate: z.iso.date().optional().or(z.literal("")),
  mileageKm: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{1,7}$/.test(v), "Bitte eine Zahl angeben.")
    .optional()
    .or(z.literal("")),
});

export type VehicleValues = z.input<typeof vehicleSchema>;
