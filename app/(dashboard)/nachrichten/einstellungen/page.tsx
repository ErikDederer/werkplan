import type { Metadata } from "next";
import { NotificationSettingsForm } from "@/components/nachrichten/settings-form";
import { getNotificationSettings } from "@/lib/repositories/notifications";

export const metadata: Metadata = {
  title: "Nachrichten-Einstellungen",
  description: "Kanäle, Ruhezeiten und Versandanbieter für Kundennachrichten.",
};

export default async function EinstellungenPage() {
  return <NotificationSettingsForm initial={await getNotificationSettings()} />;
}
