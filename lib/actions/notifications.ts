"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { getStaffScope } from "@/lib/db/staff-client";
import { notificationSettingsSchema } from "@/lib/domain/workshop-settings";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/notifications/templates";
import {
  listNotificationsForJob,
  resetTemplate,
  retryNotification,
  saveNotificationSettings,
  saveTemplate,
  type NotificationListItem,
} from "@/lib/repositories/notifications";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import type { ActionResult } from "./jobs";

async function requireNotifications() {
  await requireStaff();
  if (!(await getCurrentFeatures()).has("notifications")) {
    throw new Error("Benachrichtigungen sind in Ihrem Tarif nicht enthalten.");
  }
}

const templateSchema = z.object({
  key: z.enum(TEMPLATE_KEYS as [TemplateKey, ...TemplateKey[]]),
  channel: z.enum(["email", "sms"]),
  language: z.enum(["de", "en"]),
  subject: z.string().trim().max(200).nullable(),
  body: z.string().trim().min(10, "Der Text ist zu kurz.").max(5000),
});

export async function saveTemplateAction(values: z.input<typeof templateSchema>): Promise<ActionResult> {
  try {
    await requireNotifications();
    const parsed = templateSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Ungültige Vorlage." };
    if (parsed.data.channel === "email" && !parsed.data.subject) {
      return { ok: false, message: "E-Mails brauchen einen Betreff." };
    }
    await saveTemplate(parsed.data);
    revalidatePath("/nachrichten/vorlagen");
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Vorlage konnte nicht gespeichert werden." };
  }
}

export async function resetTemplateAction(
  key: TemplateKey,
  channel: "email" | "sms",
  language: "de" | "en"
): Promise<ActionResult> {
  try {
    await requireNotifications();
    await resetTemplate(key, channel, language);
    revalidatePath("/nachrichten/vorlagen");
    return { ok: true, data: undefined };
  } catch {
    return { ok: false, message: "Vorlage konnte nicht zurückgesetzt werden." };
  }
}

const settingsSchema = z.object({
  notifications: notificationSettingsSchema,
  googleReviewUrl: z.union([z.url(), z.literal("")]).nullable(),
});

export async function saveNotificationSettingsAction(values: z.input<typeof settingsSchema>): Promise<ActionResult> {
  try {
    await requireNotifications();
    const parsed = settingsSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Bitte überprüfen Sie Ihre Angaben." };
    await saveNotificationSettings({
      notifications: parsed.data.notifications,
      googleReviewUrl: parsed.data.googleReviewUrl || null,
    });
    revalidatePath("/nachrichten", "layout");
    return { ok: true, data: undefined };
  } catch {
    return { ok: false, message: "Einstellungen konnten nicht gespeichert werden." };
  }
}

export async function retryNotificationAction(id: string): Promise<ActionResult> {
  try {
    await requireNotifications();
    await retryNotification(id);
    dispatchSoon((await getStaffScope()).workshopId);
    revalidatePath("/nachrichten");
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Erneuter Versand fehlgeschlagen." };
  }
}

export async function getJobNotificationsAction(jobId: string): Promise<ActionResult<NotificationListItem[]>> {
  try {
    await requireStaff();
    return { ok: true, data: await listNotificationsForJob(jobId) };
  } catch {
    return { ok: false, message: "Nachrichten konnten nicht geladen werden." };
  }
}
