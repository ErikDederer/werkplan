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

function revalidateAfterInboxChange() {
  revalidatePath("/anfragen");
  revalidatePath("/kalender");
  revalidatePath("/auftraege");
  revalidatePath("/auslastung");
}

export async function acceptBookingRequestAction(
  requestId: string
): Promise<ActionResult<Job>> {
  await requireStaff();
  try {
    const job = await acceptBookingRequest(requestId);
    revalidateAfterInboxChange();
    return { ok: true, data: job };
  } catch (err) {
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
