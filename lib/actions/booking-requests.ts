"use server";

import { requireStaff } from "@/lib/auth/session";

import { revalidatePath } from "next/cache";
import {
  acceptBookingRequest,
  declineBookingRequest,
} from "@/lib/repositories/booking-requests";
import type { Job } from "@/lib/repositories/types";
import type { ActionResult } from "@/lib/actions/jobs";
import { isOverlapError, OVERLAP_MESSAGE } from "@/lib/db/errors";
import { SlotUnavailableError, UnknownServiceError } from "@/lib/scheduling/booking";
import { RequestNotFoundError } from "@/lib/scheduling/accept-request";
import { getStaffScope } from "@/lib/db/staff-client";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";

function revalidateAfterInboxChange() {
  revalidatePath("/anfragen");
  revalidatePath("/kalender");
  revalidatePath("/auftraege");
  revalidatePath("/auslastung");
}

/** Accepts at the requested time, or at `startsAt` (ISO) if staff picked an alternative. */
export async function acceptBookingRequestAction(
  requestId: string,
  startsAt?: string
): Promise<ActionResult<Job>> {
  await requireStaff();
  const at = startsAt ? new Date(startsAt) : undefined;
  if (at && Number.isNaN(at.getTime())) {
    return { ok: false, message: "Ungültiger Termin." };
  }
  try {
    const job = await acceptBookingRequest(requestId, at);
    revalidateAfterInboxChange();
    dispatchSoon((await getStaffScope()).workshopId);
    return { ok: true, data: job };
  } catch (err) {
    if (err instanceof SlotUnavailableError || err instanceof UnknownServiceError || err instanceof RequestNotFoundError) {
      return { ok: false, message: err.message };
    }
    if (isOverlapError(err)) return { ok: false, message: OVERLAP_MESSAGE };
    console.error("[acceptBookingRequestAction]", err);
    return { ok: false, message: "Anfrage konnte nicht angenommen werden." };
  }
}

export async function declineBookingRequestAction(
  requestId: string
): Promise<ActionResult<undefined>> {
  await requireStaff();
  try {
    await declineBookingRequest(requestId);
    revalidateAfterInboxChange();
    return { ok: true, data: undefined };
  } catch (err) {
    console.error("[declineBookingRequestAction]", err);
    return { ok: false, message: "Anfrage konnte nicht abgelehnt werden." };
  }
}
