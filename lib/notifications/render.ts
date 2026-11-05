import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { notificationTemplates, type NotificationPayload, type workshops } from "@/lib/db/schema";
import type { WorkshopSettings } from "@/lib/domain/workshop-settings";
import type { Channel, NotificationEvent } from "./events";
import { isCampaignEvent } from "./events";
import { links, appUrl } from "./links";
import {
  DEFAULT_TEMPLATES,
  emailHtml,
  renderTemplate,
  templateKeyFor,
  type Template,
  type TemplateChannel,
  type TemplateKey,
  type TemplateLanguage,
  type TemplateVars,
} from "./templates";
import { translateTemplate } from "./translate";

type Workshop = typeof workshops.$inferSelect;

export type MessageInput = {
  notificationId: string;
  event: NotificationEvent;
  payload: NotificationPayload;
  channel: Channel;
  /** Customer's preferred language (any supported code). */
  language: string;
  /** Machine translation allowed (plan feature + model configured). */
  translate: boolean;
  workshop: Workshop;
  settings: WorkshopSettings;
  customer: { id: string; name: string };
  job: {
    id: string;
    startsAt: Date;
    vehicleMake: string;
    vehicleModel: string;
    licensePlate: string;
  } | null;
  vehicle: { make: string; model: string; licensePlate: string | null } | null;
  /** Booked services (DE and EN names). */
  services: { nameDe: string; nameEn: string }[];
};

export type RenderedMessage = {
  /** Language actually used (falls back to English if a translation fails). */
  language: string;
  subject: string | null;
  text: string;
  html?: string;
  headers?: Record<string, string>;
};

const UI = {
  de: { unsubscribe: "Benachrichtigungen abbestellen", smsStop: "Abmelden" },
  en: { unsubscribe: "Unsubscribe from these messages", smsStop: "Unsubscribe" },
};

export function intlLocale(language: string): string {
  if (language === "de") return "de-DE";
  if (language === "en") return "en-GB";
  if (language === "sr") return "sr-Latn";
  return Intl.DateTimeFormat.supportedLocalesOf([language]).length ? language : "en-GB";
}

/** Booking page of the workshop website, optionally with a service preselected. */
export function bookingUrl(workshop: Workshop, serviceSlug?: string): string {
  const base = (workshop.websiteUrl ?? appUrl()).replace(/\/$/, "");
  return `${base}/termin${serviceSlug ? `?leistung=${encodeURIComponent(serviceSlug)}` : ""}`;
}

export function buildVars(input: MessageInput, language: string, serviceLabel: string): TemplateVars {
  const { workshop, job, vehicle, payload } = input;
  const tz = workshop.timezone;
  const locale = intlLocale(language);
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: tz, ...o }).format(d);
  const dateOnly = (d: Date) => fmt(d, { day: "2-digit", month: "2-digit", year: "numeric" });
  const timeOnly = (d: Date) => fmt(d, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const plainDate = (iso: string) => dateOnly(new Date(`${iso}T12:00:00Z`));

  const vars: TemplateVars = {
    kunde: input.customer.name,
    werkstatt: workshop.name,
    werkstatt_telefon: workshop.phone ?? "",
    werkstatt_adresse: [workshop.street, [workshop.postalCode, workshop.city].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", "),
    fahrzeug: job ? `${job.vehicleMake} ${job.vehicleModel}` : vehicle ? `${vehicle.make} ${vehicle.model}` : "",
    kennzeichen: job?.licensePlate ?? vehicle?.licensePlate ?? "",
    leistung: serviceLabel,
    storno_stunden: String(input.settings.cancellationPolicy?.freeCancellationHours ?? 24),
  };

  if (job) {
    vars.wochentag = fmt(job.startsAt, { weekday: "long" });
    vars.datum = dateOnly(job.startsAt);
    vars.uhrzeit = timeOnly(job.startsAt);
    vars.termin_link = links.appointment(job.id, job.startsAt);
  }
  if (payload.previousStartsAt) {
    const prev = new Date(payload.previousStartsAt);
    vars.alter_termin = `${fmt(prev, { weekday: "long" })}, ${dateOnly(prev)}, ${timeOnly(prev)}`;
  }
  if (input.event === "review_request") vars.bewertungs_link = links.click(input.notificationId);
  if (isCampaignEvent(input.event)) vars.buchungs_link = links.click(input.notificationId);
  else vars.buchungs_link = bookingUrl(workshop);
  if (payload.huDate) vars.hu_monat = fmt(new Date(`${payload.huDate}T12:00:00Z`), { month: "long", year: "numeric" });
  if (payload.lastServiceDate) vars.letzte_inspektion = plainDate(payload.lastServiceDate);
  if (input.event === "deposit_request" && job && payload.depositId && payload.depositCents !== undefined) {
    vars.anzahlung_link = links.deposit(payload.depositId, job.startsAt);
    vars.anzahlung_betrag = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(payload.depositCents / 100);
  }
  if (input.event === "approval_request" && job) {
    vars.freigabe_link = links.approval(job.id);
    vars.anzahl_befunde = String(payload.findingCount ?? 1);
  }
  return vars;
}

async function storedTemplate(
  db: Db,
  workshopId: string,
  key: TemplateKey,
  channel: TemplateChannel,
  language: TemplateLanguage
): Promise<Template> {
  const [row] = await db
    .select({ subject: notificationTemplates.subject, body: notificationTemplates.body })
    .from(notificationTemplates)
    .where(
      and(
        eq(notificationTemplates.workshopId, workshopId),
        eq(notificationTemplates.event, key),
        eq(notificationTemplates.channel, channel),
        eq(notificationTemplates.language, language)
      )
    );
  return row ?? DEFAULT_TEMPLATES[key][language][channel];
}

/**
 * Template for the customer's language: the workshop's own text (or the
 * built-in one) in DE/EN; other languages are translated from German when
 * allowed, otherwise English.
 */
export async function resolveTemplate(
  db: Db,
  workshopId: string,
  key: TemplateKey,
  channel: TemplateChannel,
  language: string,
  translate: boolean
): Promise<{ template: Template; language: string }> {
  if (language === "de" || language === "en") {
    return { template: await storedTemplate(db, workshopId, key, channel, language), language };
  }
  if (translate) {
    const source = await storedTemplate(db, workshopId, key, channel, "de");
    const translated = await translateTemplate(db, workshopId, language, source);
    if (translated) return { template: translated, language };
  }
  return { template: await storedTemplate(db, workshopId, key, channel, "en"), language: "en" };
}

/** Short UI strings (unsubscribe labels, service names) in the message language. */
async function phrase(db: Db, workshopId: string, de: string, en: string, language: string): Promise<string> {
  if (language === "de") return de;
  if (language === "en") return en;
  const t = await translateTemplate(db, workshopId, language, { subject: null, body: de });
  return t?.body ?? en;
}

export async function renderMessage(db: Db, input: MessageInput): Promise<RenderedMessage> {
  const key = templateKeyFor(input.event, input.payload);
  const templateChannel: TemplateChannel = input.channel === "email" ? "email" : "sms";
  const { template, language } = await resolveTemplate(
    db, input.workshop.id, key, templateChannel, input.language, input.translate
  );

  const names = await Promise.all(
    input.services.map((s) => phrase(db, input.workshop.id, s.nameDe, s.nameEn, language))
  );
  const vars = buildVars(input, language, names.join(", "));
  const subject = template.subject ? renderTemplate(template.subject, vars) : null;
  let text = renderTemplate(template.body, vars);

  const ui = language === "de" || language === "en" ? UI[language] : null;
  const unsubscribeUrl = links.unsubscribe(input.customer.id, input.channel);

  if (input.channel === "email") {
    const label = ui?.unsubscribe ?? (await phrase(db, input.workshop.id, UI.de.unsubscribe, UI.en.unsubscribe, language));
    const oneClick = `${appUrl()}/api/public/unsubscribe/${unsubscribeUrl.split("/u/")[1]}`;
    const w = input.workshop;
    const footer = [w.legalName || w.name, [w.street, [w.postalCode, w.city].filter(Boolean).join(" ")].filter(Boolean).join(", "), w.phone]
      .filter(Boolean)
      .join(" · ");
    return {
      language,
      subject,
      text: `${text}\n\n${label}: ${unsubscribeUrl}`,
      html: emailHtml({ text, workshopName: w.name, footer, unsubscribeUrl, unsubscribeLabel: label }),
      headers: {
        "List-Unsubscribe": `<${oneClick}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    };
  }

  // SMS/WhatsApp: marketing must carry an opt-out (§ 7 (3) UWG); transactional stays short.
  if (isCampaignEvent(input.event)) {
    const stop = ui?.smsStop ?? (await phrase(db, input.workshop.id, UI.de.smsStop, UI.en.smsStop, language));
    text = `${text}\n${stop}: ${unsubscribeUrl}`;
  }
  return { language, subject: null, text };
}
