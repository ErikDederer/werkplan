"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import {
  cancelAppointment,
  confirmAppointment,
  loadAppointment,
  rescheduleAppointment,
} from "@/lib/notifications/appointment";
import { dispatchSoon as dispatchForWorkshop } from "@/lib/notifications/dispatch-soon";

/** Send the resulting confirmation right away instead of waiting for the next cron tick. */
async function dispatchSoon(token: string) {
  const view = await loadAppointment(getDb(), token);
  if (view) dispatchForWorkshop(view.workshopId);
}

export async function confirmAction(token: string) {
  const result = await confirmAppointment(getDb(), token);
  redirect(`/t/${token}?${result.ok ? "ok=confirmed" : "error=invalid"}`);
}

export async function cancelAction(token: string) {
  const result = await cancelAppointment(getDb(), token);
  if (result.ok) await dispatchSoon(token);
  redirect(`/t/${token}?${result.ok ? "ok=cancelled" : `error=${result.reason}`}`);
}

export async function moveAction(token: string, startsAt: string) {
  const when = new Date(startsAt);
  if (Number.isNaN(when.getTime())) redirect(`/t/${token}/verschieben?error=slot_taken`);
  const result = await rescheduleAppointment(getDb(), token, when);
  if (result.ok) {
    await dispatchSoon(token);
    redirect(`/t/${token}?ok=moved`);
  }
  redirect(result.reason === "slot_taken" ? `/t/${token}/verschieben?error=slot_taken` : `/t/${token}?error=${result.reason}`);
}
