import type { Metadata } from "next";
import { PhoneSettingsForm } from "@/components/telefon/phone-settings-form";
import { getPhoneSettings } from "@/lib/repositories/phone";
import { isTwilioVoiceConfigured } from "@/lib/phone/providers/twilio";

export const metadata: Metadata = {
  title: "Telefonassistent – Einstellungen",
  description: "Wann der KI-Telefonassistent abnimmt, Begrüßung und Weiterleitungsnummer.",
};

export default async function PhoneSettingsPage() {
  return <PhoneSettingsForm initial={await getPhoneSettings()} voiceConfigured={isTwilioVoiceConfigured()} />;
}
