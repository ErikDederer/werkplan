"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/actions/jobs";
import { createService, updateService } from "@/lib/repositories/services";
import {
  addAbsence,
  addBay,
  addClosure,
  removeAbsence,
  removeClosure,
  setBayActive,
  setMechanicSchedule,
  setMechanicSkills,
  setOpeningHours,
} from "@/lib/repositories/resources";
import { updateVehicle } from "@/lib/repositories/customers";
import {
  absenceSchema,
  baySchema,
  closureSchema,
  mechanicSkillsSchema,
  serviceSchema,
  slugify,
  toCents,
  vehicleSchema,
  weeklyScheduleSchema,
  type ServiceValues,
  type VehicleValues,
} from "@/lib/validations/master-data";

const INVALID = { ok: false as const, message: "Bitte überprüfen Sie Ihre Angaben." };
const uuid = z.uuid();

async function run(label: string, paths: string[], fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn();
    for (const p of paths) revalidatePath(p);
    return { ok: true, data: undefined };
  } catch (err) {
    console.error(`[${label}]`, err);
    return { ok: false, message: "Speichern fehlgeschlagen. Bitte erneut versuchen." };
  }
}

// --- Leistungen -------------------------------------------------------------

export async function saveServiceAction(id: string | null, values: ServiceValues): Promise<ActionResult> {
  await requireStaff();
  const parsed = serviceSchema.safeParse(values);
  if (!parsed.success || (id && !uuid.safeParse(id).success)) return INVALID;
  const v = parsed.data;
  const input = {
    nameDe: v.nameDe,
    nameEn: v.nameEn,
    descriptionDe: v.descriptionDe || null,
    descriptionEn: v.descriptionEn || null,
    category: v.category,
    durationMinutes: v.durationMinutes,
    bufferMinutes: v.bufferMinutes,
    priceMinCents: toCents(v.priceMin),
    priceMaxCents: v.priceMax ? toCents(v.priceMax) : null,
    requiredBayType: v.requiredBayType || null,
    requiredSkill: v.requiredSkill || null,
    onlineBookable: v.onlineBookable,
    active: v.active,
  };
  return run("saveServiceAction", ["/leistungen"], async () => {
    if (id) await updateService(id, input);
    else await createService(input, `${slugify(v.nameDe)}-${Date.now().toString(36).slice(-4)}`);
  });
}

// --- Mechaniker ------------------------------------------------------------

export async function saveMechanicScheduleAction(mechanicId: string, schedule: unknown): Promise<ActionResult> {
  await requireStaff();
  const parsed = weeklyScheduleSchema.safeParse(schedule);
  if (!parsed.success || !uuid.safeParse(mechanicId).success) {
    return { ok: false, message: parsed.error?.issues[0]?.message ?? INVALID.message };
  }
  return run("saveMechanicScheduleAction", ["/ressourcen", "/auslastung"], () =>
    setMechanicSchedule(mechanicId, parsed.data)
  );
}

export async function saveMechanicSkillsAction(mechanicId: string, skills: string[]): Promise<ActionResult> {
  await requireStaff();
  const parsed = mechanicSkillsSchema.safeParse({ mechanicId, skills });
  if (!parsed.success) return INVALID;
  return run("saveMechanicSkillsAction", ["/ressourcen"], () =>
    setMechanicSkills(parsed.data.mechanicId, parsed.data.skills)
  );
}

export async function addAbsenceAction(values: unknown): Promise<ActionResult> {
  await requireStaff();
  const parsed = absenceSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  return run("addAbsenceAction", ["/ressourcen"], () => addAbsence(parsed.data));
}

export async function removeAbsenceAction(id: string): Promise<ActionResult> {
  await requireStaff();
  if (!uuid.safeParse(id).success) return INVALID;
  return run("removeAbsenceAction", ["/ressourcen"], () => removeAbsence(id));
}

// --- Arbeitsplätze ----------------------------------------------------------

export async function addBayAction(values: unknown): Promise<ActionResult> {
  await requireStaff();
  const parsed = baySchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  return run("addBayAction", ["/ressourcen"], () => addBay(parsed.data));
}

export async function setBayActiveAction(id: string, active: boolean): Promise<ActionResult> {
  await requireStaff();
  if (!uuid.safeParse(id).success) return INVALID;
  return run("setBayActiveAction", ["/ressourcen"], () => setBayActive(id, active));
}

// --- Öffnungszeiten ----------------------------------------------------------

export async function saveOpeningHoursAction(schedule: unknown): Promise<ActionResult> {
  await requireStaff();
  const parsed = weeklyScheduleSchema.safeParse(schedule);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  return run("saveOpeningHoursAction", ["/ressourcen", "/kalender"], () => setOpeningHours(parsed.data));
}

export async function addClosureAction(values: unknown): Promise<ActionResult> {
  await requireStaff();
  const parsed = closureSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  return run("addClosureAction", ["/ressourcen"], () => addClosure(parsed.data));
}

export async function removeClosureAction(id: string): Promise<ActionResult> {
  await requireStaff();
  if (!uuid.safeParse(id).success) return INVALID;
  return run("removeClosureAction", ["/ressourcen"], () => removeClosure(id));
}

// --- Fahrzeuge ---------------------------------------------------------------

export async function saveVehicleAction(id: string, values: VehicleValues): Promise<ActionResult> {
  await requireStaff();
  const parsed = vehicleSchema.safeParse(values);
  if (!parsed.success || !uuid.safeParse(id).success) return INVALID;
  const v = parsed.data;
  return run("saveVehicleAction", ["/kunden"], () =>
    updateVehicle(id, {
      licensePlate: v.licensePlate,
      make: v.make,
      model: v.model,
      vin: v.vin || null,
      hsn: v.hsn || null,
      tsn: v.tsn || null,
      modelYear: v.modelYear ? Number(v.modelYear) : null,
      firstRegistration: v.firstRegistration || null,
      nextHuDate: v.nextHuDate || null,
      mileageKm: v.mileageKm ? Number(v.mileageKm) : null,
    })
  );
}
