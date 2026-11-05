/**
 * Customer message events. Job events are enqueued by database triggers
 * (supabase/migrations/20261028100000_notifications.sql), campaign events
 * by lib/notifications/campaigns.ts.
 */
export const NOTIFICATION_EVENTS = [
  "booking_confirmation",
  "booking_rescheduled",
  "booking_cancelled",
  "reminder",
  "vehicle_received",
  "ready_for_pickup",
  "review_request",
  "campaign_hu",
  "campaign_tyres",
  "campaign_service",
  "approval_request",
  "phone_chat_link",
  "deposit_request",
  "weekly_digest",
  "calendar_export",
] as const;

export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export type TransactionalEvent = Exclude<NotificationEvent, `campaign_${string}`>;
export type CampaignEvent = Extract<NotificationEvent, `campaign_${string}`>;
export type CampaignKind = "hu" | "tyres" | "service";

export const CHANNELS = ["email", "sms", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

export type NotificationStatus = "queued" | "sending" | "sent" | "failed" | "skipped" | "cancelled";

/** Sent to a recipient in the payload, not to a customer record (no consent lookup; requested by the person). */
export const DIRECT_EVENTS: readonly NotificationEvent[] = ["phone_chat_link", "weekly_digest", "calendar_export"];

export function isCampaignEvent(event: NotificationEvent): event is CampaignEvent {
  return event.startsWith("campaign_");
}

export function campaignOf(event: CampaignEvent): CampaignKind {
  return event.slice("campaign_".length) as CampaignKind;
}

/** Legal basis: transactional = contract (Art. 6 (1) b), campaigns need opt-in (Art. 6 (1) a, § 7 UWG). */
export function purposeOf(event: NotificationEvent): "transactional" | "marketing" {
  return isCampaignEvent(event) ? "marketing" : "transactional";
}

/**
 * Messages a customer triggers or waits for go out immediately; scheduled
 * ones (reminders, review requests, campaigns) wait for daytime.
 */
export function respectsQuietHours(event: NotificationEvent): boolean {
  return event === "reminder" || event === "review_request" || isCampaignEvent(event);
}

export const EVENT_LABELS: Record<NotificationEvent, string> = {
  booking_confirmation: "Terminbestätigung",
  booking_rescheduled: "Termin verschoben",
  booking_cancelled: "Termin storniert",
  reminder: "Erinnerung 24 h vorher",
  vehicle_received: "Fahrzeug angenommen",
  ready_for_pickup: "Abholbereit",
  review_request: "Bewertungsanfrage",
  campaign_hu: "Kampagne HU/AU",
  campaign_tyres: "Kampagne Reifenwechsel",
  campaign_service: "Kampagne Inspektion",
  approval_request: "Freigabe Zusatzarbeiten",
  phone_chat_link: "Chat-Link nach Anruf",
  deposit_request: "Anzahlung anfordern",
  weekly_digest: "Wochenbericht an die Werkstatt",
  calendar_export: "Kalender-Export (Termin ans eigene System)",
};

export const EVENT_DESCRIPTIONS: Record<NotificationEvent, string> = {
  booking_confirmation: "Sofort nach jeder Buchung – online, per KI-Chat, Telefon oder im Kalender.",
  booking_rescheduled: "Wenn ein Termin auf eine andere Zeit verschoben wird.",
  booking_cancelled: "Wenn ein Termin storniert wird.",
  reminder: "24 Stunden vor dem Termin, mit Links zum Bestätigen, Verschieben und Absagen.",
  vehicle_received: "Sobald das Fahrzeug angenommen oder die Arbeit begonnen wird.",
  ready_for_pickup: "Sobald der Auftrag auf „Fertig“ gesetzt wird.",
  review_request: "2 Stunden nach der Abholung, höchstens alle 180 Tage pro Kunde.",
  campaign_hu: "Vor dem HU-Termin des Fahrzeugs.",
  campaign_tyres: "Im Frühjahr und Herbst an Kunden mit Reifenwechsel in der Vorsaison.",
  campaign_service: "Wenn die letzte Inspektion nach Zeit oder Kilometern fällig ist.",
  approval_request: "Wenn der Meister Befunde aus der Fahrzeugannahme zur Freigabe schickt (Link mit Fotos, Preis und Freigabe pro Position).",
  phone_chat_link: "Wenn der Telefonassistent eine Sprache nicht gut genug sprechen kann und der Anrufer lieber schreibt: SMS mit Link zum Chat in seiner Sprache.",
  deposit_request: "Direkt nach einer Online-Buchung mit Anzahlung (lange/teure Leistungen oder wiederholtes Nichterscheinen): Zahlungslink und Stornobedingungen.",
  weekly_digest: "Montags an die E-Mail-Adresse der Werkstatt: Kennzahlen der Vorwoche und 3–5 KI-Empfehlungen (nur Aggregate, keine Kundendaten).",
  calendar_export: "Bei jeder neuen, verschobenen oder stornierten Buchung an die Kalender-Adresse der Werkstatt, mit .ics-Anhang (Kalender-Anbindung).",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "E-Mail",
  sms: "SMS",
  whatsapp: "WhatsApp",
};

export const STATUS_LABELS: Record<NotificationStatus, string> = {
  queued: "Geplant",
  sending: "Wird gesendet",
  sent: "Gesendet",
  failed: "Fehlgeschlagen",
  skipped: "Übersprungen",
  cancelled: "Verworfen",
};

export type SkipReason =
  | "no_contact"
  | "no_consent"
  | "opted_out"
  | "event_disabled"
  | "feature_disabled"
  | "outdated"
  | "no_review_url"
  | "recently_asked"
  | "no_customer"
  | "job_cancelled"
  | "rescheduled"
  | "nothing_to_approve"
  | "deposit_settled";

export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  no_contact: "Keine passende Kontaktangabe",
  no_consent: "Keine Einwilligung für diesen Kanal",
  opted_out: "Kunde hat sich abgemeldet",
  event_disabled: "Nachricht in den Einstellungen deaktiviert",
  feature_disabled: "Funktion im Tarif nicht enthalten",
  outdated: "Termin hat sich inzwischen geändert",
  no_review_url: "Kein Google-Bewertungslink hinterlegt",
  recently_asked: "In den letzten 180 Tagen bereits gefragt",
  no_customer: "Kein Kunde verknüpft",
  job_cancelled: "Termin storniert",
  rescheduled: "Termin verschoben",
  nothing_to_approve: "Keine offenen Befunde mehr zur Freigabe",
  deposit_settled: "Anzahlung bereits bezahlt oder hinfällig",
};
