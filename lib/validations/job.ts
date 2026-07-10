import { z } from "zod";
import { SERVICES } from "@/lib/domain/services";

const serviceIds = SERVICES.map((s) => s.id) as [string, ...string[]];

export const newJobSchema = z.object({
  customerName: z.string().trim().min(2, "Bitte geben Sie den Namen ein."),
  customerPhone: z
    .string()
    .trim()
    .min(6, "Bitte geben Sie eine Telefonnummer ein."),
  vehicleMake: z.string().trim().min(1, "Bitte geben Sie die Marke an."),
  vehicleModel: z.string().trim().min(1, "Bitte geben Sie das Modell an."),
  vehicleHsn: z.string().trim().max(4).optional().or(z.literal("")),
  vehicleTsn: z.string().trim().max(3).optional().or(z.literal("")),
  licensePlate: z
    .string()
    .trim()
    .min(4, "Bitte geben Sie ein gültiges Kennzeichen an.")
    .transform((v) => v.toUpperCase()),
  mileageKm: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d+$/.test(v), "Bitte geben Sie eine gültige Zahl ein.")
    .optional()
    .or(z.literal("")),
  serviceType: z.enum(serviceIds, {
    message: "Bitte wählen Sie eine Leistung aus.",
  }),
  date: z.string().min(1, "Bitte wählen Sie ein Datum aus."),
  slot: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "Bitte geben Sie eine Uhrzeit an (HH:MM)."),
  mechanicId: z.string().optional(),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export type NewJobValues = z.infer<typeof newJobSchema>;
