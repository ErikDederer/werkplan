import { z } from "zod";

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
  serviceId: z.uuid({ message: "Bitte wählen Sie eine Leistung aus." }),
  date: z.iso.date({ message: "Bitte wählen Sie ein Datum aus." }),
  // ISO instant of the chosen free slot (from the slot engine).
  startsAt: z.iso.datetime({ message: "Bitte wählen Sie einen freien Termin aus." }),
  // "" = let the engine pick the least loaded qualified mechanic.
  mechanicId: z.uuid().optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export type NewJobValues = z.infer<typeof newJobSchema>;
