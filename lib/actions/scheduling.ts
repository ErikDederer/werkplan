"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { getFreeSlotsForDay, getNextFreeSlots } from "@/lib/repositories/scheduling";
import { addDays } from "@/lib/scheduling/time";
import type { SlotSuggestion } from "@/lib/repositories/types";
import type { ActionResult } from "@/lib/actions/jobs";

const querySchema = z.object({
  serviceId: z.uuid(),
  date: z.iso.date(),
});

/** Free starts on `date`, plus the next free start if that day is full. */
export async function getFreeSlotsAction(
  serviceId: string,
  date: string
): Promise<ActionResult<{ slots: SlotSuggestion[]; next: SlotSuggestion | null }>> {
  await requireStaff();
  const parsed = querySchema.safeParse({ serviceId, date });
  if (!parsed.success) return { ok: false, message: "Ungültige Anfrage." };
  try {
    const slots = await getFreeSlotsForDay([serviceId], date);
    const next = slots.length
      ? null
      : ((await getNextFreeSlots([serviceId], addDays(date, 1), 1))[0] ?? null);
    return { ok: true, data: { slots, next } };
  } catch (err) {
    console.error("[getFreeSlotsAction]", err);
    return { ok: false, message: "Freie Termine konnten nicht geladen werden." };
  }
}
