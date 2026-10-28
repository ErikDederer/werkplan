"use server";

import { requireStaff } from "@/lib/auth/session";

import { revalidatePath } from "next/cache";
import {
  addJobPart,
  assignMechanic,
  checkInJob,
  getJob,
  removeJobPart,
  rescheduleJob,
  updateJobNotes,
  updateJobStatus,
  updatePartStatus,
} from "@/lib/repositories/jobs";
import type { Job, JobPart, JobStatus, PartStatus } from "@/lib/repositories/types";
import { newJobSchema, type NewJobValues } from "@/lib/validations/job";
import { isOverlapError, OVERLAP_MESSAGE } from "@/lib/db/errors";
import { getStaffScope } from "@/lib/db/staff-client";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import {
  bookAppointment,
  SlotUnavailableError,
  UnknownServiceError,
} from "@/lib/scheduling/booking";

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; message: string };

function revalidateJobViews() {
  revalidatePath("/kalender");
  revalidatePath("/auftraege");
  revalidatePath("/auslastung");
}

/** Job changes may have queued customer messages (DB triggers): send them now. */
async function afterCustomerVisibleChange() {
  revalidateJobViews();
  const { workshopId } = await getStaffScope();
  dispatchSoon(workshopId);
}

export async function createJobAction(
  values: NewJobValues
): Promise<ActionResult<Job>> {
  await requireStaff();
  const parsed = newJobSchema.safeParse(values);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Bitte überprüfen Sie Ihre Angaben.",
    };
  }
  const v = parsed.data;

  let job: Job | null;
  try {
    const { db, workshopId } = await getStaffScope();
    const booked = await bookAppointment(db, {
      workshopId,
      serviceIds: [v.serviceId],
      startsAt: new Date(v.startsAt),
      customer: { name: v.customerName, phone: v.customerPhone },
      vehicle: {
        licensePlate: v.licensePlate,
        make: v.vehicleMake,
        model: v.vehicleModel,
        hsn: v.vehicleHsn || null,
        tsn: v.vehicleTsn || null,
        mileageKm: v.mileageKm ? Number(v.mileageKm) : null,
      },
      notes: v.notes || null,
      source: "manual",
      actor: "staff",
      mechanicId: v.mechanicId || null,
    });
    job = await getJob(booked.jobId);
  } catch (err) {
    if (err instanceof SlotUnavailableError || err instanceof UnknownServiceError) {
      return { ok: false, message: err.message };
    }
    if (isOverlapError(err)) return { ok: false, message: OVERLAP_MESSAGE };
    console.error("[createJobAction]", err);
    return { ok: false, message: "Auftrag konnte nicht angelegt werden." };
  }
  if (!job) return { ok: false, message: "Auftrag konnte nicht angelegt werden." };

  await afterCustomerVisibleChange();
  return { ok: true, data: job };
}

export async function updateJobStatusAction(
  jobId: string,
  status: JobStatus
): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await updateJobStatus(jobId, status);
    await afterCustomerVisibleChange();
    return { ok: true, data: job };
  } catch (err) {
    console.error("[updateJobStatusAction]", err);
    return { ok: false, message: "Status konnte nicht geändert werden." };
  }
}

export async function rescheduleJobAction(
  jobId: string,
  date: string,
  slot: string
): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await rescheduleJob(jobId, date, slot);
    await afterCustomerVisibleChange();
    return { ok: true, data: job };
  } catch (err) {
    if (isOverlapError(err)) return { ok: false, message: OVERLAP_MESSAGE };
    console.error("[rescheduleJobAction]", err);
    return { ok: false, message: "Termin konnte nicht verschoben werden." };
  }
}

/** "Fahrzeug angenommen": the car is at the workshop; the customer is told. */
export async function checkInJobAction(jobId: string): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await checkInJob(jobId);
    await afterCustomerVisibleChange();
    return { ok: true, data: job };
  } catch (err) {
    console.error("[checkInJobAction]", err);
    return { ok: false, message: "Annahme konnte nicht gespeichert werden." };
  }
}

export async function assignMechanicAction(
  jobId: string,
  mechanicId: string | null
): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await assignMechanic(jobId, mechanicId);
    revalidateJobViews();
    return { ok: true, data: job };
  } catch (err) {
    if (isOverlapError(err)) return { ok: false, message: OVERLAP_MESSAGE };
    console.error("[assignMechanicAction]", err);
    return { ok: false, message: "Mechaniker konnte nicht zugewiesen werden." };
  }
}

export async function updateJobNotesAction(
  jobId: string,
  notes: string
): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await updateJobNotes(jobId, notes || null);
    revalidateJobViews();
    return { ok: true, data: job };
  } catch (err) {
    console.error("[updateJobNotesAction]", err);
    return { ok: false, message: "Notiz konnte nicht gespeichert werden." };
  }
}

export async function updatePartStatusAction(
  partId: string,
  status: PartStatus
): Promise<ActionResult<JobPart>> {
  await requireStaff();
  try {
    const part = await updatePartStatus(partId, status);
    revalidateJobViews();
    return { ok: true, data: part };
  } catch (err) {
    console.error("[updatePartStatusAction]", err);
    return { ok: false, message: "Teilestatus konnte nicht geändert werden." };
  }
}

export async function addJobPartAction(
  jobId: string,
  name: string,
  etaDate?: string
): Promise<ActionResult<JobPart>> {
  await requireStaff();
  if (!name.trim()) {
    return { ok: false, message: "Bitte geben Sie einen Namen an." };
  }
  try {
    const part = await addJobPart(jobId, name.trim(), etaDate || null);
    revalidateJobViews();
    return { ok: true, data: part };
  } catch (err) {
    console.error("[addJobPartAction]", err);
    return { ok: false, message: "Ersatzteil konnte nicht hinzugefügt werden." };
  }
}

export async function removeJobPartAction(
  partId: string
): Promise<ActionResult<undefined>> {
  await requireStaff();
  try {
    await removeJobPart(partId);
    revalidateJobViews();
    return { ok: true, data: undefined };
  } catch (err) {
    console.error("[removeJobPartAction]", err);
    return { ok: false, message: "Ersatzteil konnte nicht entfernt werden." };
  }
}
