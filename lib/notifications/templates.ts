import type { NotificationEvent } from "./events";

/**
 * Message templates. Built-in DE/EN texts below; a workshop can override
 * each one in WerkPlan (notification_templates). Other customer languages
 * are machine-translated from the German text (lib/notifications/translate.ts).
 *
 * Placeholders are {{name}}. Every value is language-neutral (names,
 * numbers, dates formatted for the customer's locale, links) so that a
 * translated template only ever contains template text, never customer data.
 */

/** Tyre campaigns have one text per season. */
export type TemplateKey =
  | Exclude<NotificationEvent, "campaign_tyres">
  | "campaign_tyres_spring"
  | "campaign_tyres_autumn";

export type TemplateChannel = "email" | "sms";
export type TemplateLanguage = "de" | "en";

export type Template = { subject: string | null; body: string };

export const PLACEHOLDERS = {
  kunde: "Name des Kunden",
  werkstatt: "Name der Werkstatt",
  werkstatt_telefon: "Telefonnummer der Werkstatt",
  werkstatt_adresse: "Anschrift der Werkstatt",
  leistung: "Gebuchte Leistung(en)",
  wochentag: "Wochentag des Termins",
  datum: "Datum des Termins",
  uhrzeit: "Uhrzeit des Termins",
  alter_termin: "Bisheriger Termin (bei Verschiebung)",
  fahrzeug: "Marke und Modell",
  kennzeichen: "Kennzeichen",
  storno_stunden: "Kostenfrei absagen bis … Stunden vorher",
  termin_link: "Link: Termin bestätigen, verschieben, absagen",
  bewertungs_link: "Link zur Google-Bewertung",
  buchungs_link: "Link zur Online-Buchung",
  hu_monat: "Monat der fälligen HU",
  letzte_inspektion: "Datum der letzten Inspektion",
  freigabe_link: "Link: Zusatzarbeiten ansehen und freigeben",
  anzahl_befunde: "Anzahl der Positionen zur Freigabe",
  chat_link: "Link zum Chat in der Sprache des Anrufers",
  anzahlung_betrag: "Betrag der Anzahlung",
  anzahlung_link: "Link: Anzahlung bezahlen",
  woche: "Berichtswoche",
  empfehlungen: "Empfehlungen der KI (Liste)",
  dashboard_link: "Link zur Analyse in WerkPlan",
} as const;

export type Placeholder = keyof typeof PLACEHOLDERS;
export type TemplateVars = Partial<Record<Placeholder, string>>;

/** Placeholders each template may use (shown in the editor, checked on save). */
const COMMON: Placeholder[] = ["kunde", "werkstatt", "werkstatt_telefon", "werkstatt_adresse", "fahrzeug", "kennzeichen"];
const APPOINTMENT: Placeholder[] = [...COMMON, "leistung", "wochentag", "datum", "uhrzeit"];

export const TEMPLATE_PLACEHOLDERS: Record<TemplateKey, Placeholder[]> = {
  booking_confirmation: [...APPOINTMENT, "storno_stunden", "termin_link"],
  booking_rescheduled: [...APPOINTMENT, "alter_termin", "storno_stunden", "termin_link"],
  booking_cancelled: [...APPOINTMENT, "buchungs_link"],
  reminder: [...APPOINTMENT, "storno_stunden", "termin_link"],
  vehicle_received: [...COMMON, "leistung"],
  ready_for_pickup: [...COMMON, "leistung"],
  review_request: [...COMMON, "bewertungs_link"],
  campaign_hu: [...COMMON, "hu_monat", "buchungs_link"],
  campaign_tyres_spring: [...COMMON, "buchungs_link"],
  campaign_tyres_autumn: [...COMMON, "buchungs_link"],
  campaign_service: [...COMMON, "letzte_inspektion", "buchungs_link"],
  approval_request: [...COMMON, "freigabe_link", "anzahl_befunde"],
  phone_chat_link: ["werkstatt", "werkstatt_telefon", "chat_link"],
  deposit_request: [...APPOINTMENT, "storno_stunden", "anzahlung_betrag", "anzahlung_link"],
  weekly_digest: ["werkstatt", "woche", "empfehlungen", "dashboard_link"],
};

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  booking_confirmation: "Terminbestätigung",
  booking_rescheduled: "Termin verschoben",
  booking_cancelled: "Termin storniert",
  reminder: "Erinnerung 24 h vorher",
  vehicle_received: "Fahrzeug angenommen",
  ready_for_pickup: "Abholbereit",
  review_request: "Bewertungsanfrage",
  campaign_hu: "Kampagne HU/AU",
  campaign_tyres_spring: "Kampagne Sommerreifen (Frühjahr)",
  campaign_tyres_autumn: "Kampagne Winterreifen (Herbst)",
  campaign_service: "Kampagne Inspektion",
  approval_request: "Freigabe Zusatzarbeiten",
  phone_chat_link: "Chat-Link nach Anruf",
  deposit_request: "Anzahlung anfordern",
  weekly_digest: "Wochenbericht an die Werkstatt",
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATE_LABELS) as TemplateKey[];

type TemplateSet = Record<TemplateChannel, Template>;

export const DEFAULT_TEMPLATES: Record<TemplateKey, Record<TemplateLanguage, TemplateSet>> = {
  booking_confirmation: {
    de: {
      email: {
        subject: "Terminbestätigung: {{wochentag}}, {{datum}} um {{uhrzeit}} Uhr",
        body: `Guten Tag {{kunde}},

vielen Dank für Ihre Buchung. Wir haben folgenden Termin für Sie reserviert:

{{leistung}}
{{wochentag}}, {{datum}} um {{uhrzeit}} Uhr
Fahrzeug: {{fahrzeug}} ({{kennzeichen}})

Termin bestätigen, verschieben oder absagen:
{{termin_link}}

Bis {{storno_stunden}} Stunden vorher können Sie kostenfrei absagen oder verschieben.

Bis bald
Ihr Team von {{werkstatt}}
{{werkstatt_adresse}} · Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Ihr Termin am {{datum}} um {{uhrzeit}} Uhr ({{leistung}}) ist bestätigt. Verwalten: {{termin_link}}",
      },
    },
    en: {
      email: {
        subject: "Appointment confirmed: {{wochentag}}, {{datum}} at {{uhrzeit}}",
        body: `Hello {{kunde}},

thank you for your booking. We have reserved the following appointment for you:

{{leistung}}
{{wochentag}}, {{datum}} at {{uhrzeit}}
Vehicle: {{fahrzeug}} ({{kennzeichen}})

Confirm, reschedule or cancel your appointment:
{{termin_link}}

You can cancel or reschedule free of charge up to {{storno_stunden}} hours in advance.

See you soon
Your team at {{werkstatt}}
{{werkstatt_adresse}} · Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Your appointment on {{datum}} at {{uhrzeit}} ({{leistung}}) is confirmed. Manage: {{termin_link}}",
      },
    },
  },
  booking_rescheduled: {
    de: {
      email: {
        subject: "Ihr Termin wurde verschoben: {{wochentag}}, {{datum}} um {{uhrzeit}} Uhr",
        body: `Guten Tag {{kunde}},

Ihr Termin wurde verschoben.

Neu: {{wochentag}}, {{datum}} um {{uhrzeit}} Uhr
Bisher: {{alter_termin}}
{{leistung}} · {{fahrzeug}} ({{kennzeichen}})

Passt der neue Termin nicht? Hier können Sie ihn ändern oder absagen:
{{termin_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Ihr Termin wurde verschoben auf {{datum}}, {{uhrzeit}} Uhr. Ändern/absagen: {{termin_link}}",
      },
    },
    en: {
      email: {
        subject: "Your appointment has been moved: {{wochentag}}, {{datum}} at {{uhrzeit}}",
        body: `Hello {{kunde}},

your appointment has been moved.

New: {{wochentag}}, {{datum}} at {{uhrzeit}}
Previously: {{alter_termin}}
{{leistung}} · {{fahrzeug}} ({{kennzeichen}})

Doesn't the new time suit you? You can change or cancel it here:
{{termin_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Your appointment has been moved to {{datum}}, {{uhrzeit}}. Change/cancel: {{termin_link}}",
      },
    },
  },
  booking_cancelled: {
    de: {
      email: {
        subject: "Ihr Termin am {{datum}} wurde storniert",
        body: `Guten Tag {{kunde}},

Ihr Termin am {{wochentag}}, {{datum}} um {{uhrzeit}} Uhr ({{leistung}}) wurde storniert.

Einen neuen Termin können Sie jederzeit online buchen:
{{buchungs_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Ihr Termin am {{datum}} um {{uhrzeit}} Uhr wurde storniert. Neuer Termin: {{buchungs_link}}",
      },
    },
    en: {
      email: {
        subject: "Your appointment on {{datum}} has been cancelled",
        body: `Hello {{kunde}},

your appointment on {{wochentag}}, {{datum}} at {{uhrzeit}} ({{leistung}}) has been cancelled.

You can book a new appointment online at any time:
{{buchungs_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Your appointment on {{datum}} at {{uhrzeit}} has been cancelled. Book again: {{buchungs_link}}",
      },
    },
  },
  reminder: {
    de: {
      email: {
        subject: "Erinnerung: Ihr Termin morgen um {{uhrzeit}} Uhr",
        body: `Guten Tag {{kunde}},

wir erinnern Sie an Ihren Termin morgen:

{{leistung}}
{{wochentag}}, {{datum}} um {{uhrzeit}} Uhr
Fahrzeug: {{fahrzeug}} ({{kennzeichen}})

Bitte bestätigen Sie kurz, ob es dabei bleibt – oder verschieben bzw. sagen Sie ab:
{{termin_link}}

Ihr Team von {{werkstatt}}
{{werkstatt_adresse}} · Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Erinnerung an Ihren Termin morgen, {{datum}}, {{uhrzeit}} Uhr. Bestätigen, verschieben oder absagen: {{termin_link}}",
      },
    },
    en: {
      email: {
        subject: "Reminder: your appointment tomorrow at {{uhrzeit}}",
        body: `Hello {{kunde}},

this is a reminder of your appointment tomorrow:

{{leistung}}
{{wochentag}}, {{datum}} at {{uhrzeit}}
Vehicle: {{fahrzeug}} ({{kennzeichen}})

Please confirm that you're coming – or reschedule or cancel:
{{termin_link}}

Your team at {{werkstatt}}
{{werkstatt_adresse}} · Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Reminder of your appointment tomorrow, {{datum}}, {{uhrzeit}}. Confirm, reschedule or cancel: {{termin_link}}",
      },
    },
  },
  vehicle_received: {
    de: {
      email: {
        subject: "Ihr {{fahrzeug}} ist bei uns",
        body: `Guten Tag {{kunde}},

wir haben Ihren {{fahrzeug}} ({{kennzeichen}}) angenommen und kümmern uns jetzt um: {{leistung}}.

Sobald alles fertig ist, melden wir uns wieder.

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Ihr {{fahrzeug}} ({{kennzeichen}}) ist bei uns angekommen. Wir melden uns, sobald er fertig ist.",
      },
    },
    en: {
      email: {
        subject: "Your {{fahrzeug}} has arrived",
        body: `Hello {{kunde}},

we have received your {{fahrzeug}} ({{kennzeichen}}) and are now taking care of: {{leistung}}.

We'll let you know as soon as everything is done.

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Your {{fahrzeug}} ({{kennzeichen}}) has arrived. We'll let you know when it's ready.",
      },
    },
  },
  ready_for_pickup: {
    de: {
      email: {
        subject: "Ihr {{fahrzeug}} ist abholbereit",
        body: `Guten Tag {{kunde}},

gute Nachrichten: Ihr {{fahrzeug}} ({{kennzeichen}}) ist fertig und kann während unserer Öffnungszeiten abgeholt werden.

{{werkstatt}}
{{werkstatt_adresse}} · Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Ihr {{fahrzeug}} ({{kennzeichen}}) ist fertig und kann abgeholt werden. Bis gleich!",
      },
    },
    en: {
      email: {
        subject: "Your {{fahrzeug}} is ready for pickup",
        body: `Hello {{kunde}},

good news: your {{fahrzeug}} ({{kennzeichen}}) is ready and can be picked up during our opening hours.

{{werkstatt}}
{{werkstatt_adresse}} · Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Your {{fahrzeug}} ({{kennzeichen}}) is ready for pickup. See you soon!",
      },
    },
  },
  review_request: {
    de: {
      email: {
        subject: "Wie zufrieden waren Sie mit uns?",
        body: `Guten Tag {{kunde}},

vielen Dank, dass Sie Ihren {{fahrzeug}} zu uns gebracht haben. Wenn Sie zufrieden waren, freuen wir uns sehr über eine kurze Bewertung bei Google – das dauert keine Minute:

{{bewertungs_link}}

Und wenn etwas nicht gepasst hat, rufen Sie uns bitte direkt an: {{werkstatt_telefon}}.

Herzliche Grüße
Ihr Team von {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Danke für Ihren Besuch! Über eine kurze Google-Bewertung freuen wir uns sehr: {{bewertungs_link}}",
      },
    },
    en: {
      email: {
        subject: "How satisfied were you with us?",
        body: `Hello {{kunde}},

thank you for bringing your {{fahrzeug}} to us. If you were happy with our work, we'd really appreciate a short Google review – it takes less than a minute:

{{bewertungs_link}}

And if anything wasn't right, please call us directly: {{werkstatt_telefon}}.

Kind regards
Your team at {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Thank you for your visit! We'd appreciate a short Google review: {{bewertungs_link}}",
      },
    },
  },
  campaign_hu: {
    de: {
      email: {
        subject: "HU/AU für Ihren {{fahrzeug}} im {{hu_monat}} fällig",
        body: `Guten Tag {{kunde}},

laut unseren Unterlagen ist die Hauptuntersuchung (HU/AU) für Ihren {{fahrzeug}} ({{kennzeichen}}) im {{hu_monat}} fällig.

Bei uns ist der Prüfingenieur direkt im Haus – auf Wunsch bereiten wir Ihr Fahrzeug vorher vor. Hier können Sie einen Termin buchen:
{{buchungs_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Die HU für Ihren {{fahrzeug}} ({{kennzeichen}}) ist im {{hu_monat}} fällig. Termin buchen: {{buchungs_link}}",
      },
    },
    en: {
      email: {
        subject: "MOT (HU/AU) for your {{fahrzeug}} due in {{hu_monat}}",
        body: `Hello {{kunde}},

according to our records, the general inspection (HU/AU) for your {{fahrzeug}} ({{kennzeichen}}) is due in {{hu_monat}}.

The inspector comes to our workshop, and we can prepare your vehicle beforehand if you like. Book an appointment here:
{{buchungs_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: The MOT (HU) for your {{fahrzeug}} ({{kennzeichen}}) is due in {{hu_monat}}. Book: {{buchungs_link}}",
      },
    },
  },
  campaign_tyres_spring: {
    de: {
      email: {
        subject: "Zeit für die Sommerreifen",
        body: `Guten Tag {{kunde}},

die Tage werden wärmer – Zeit, die Sommerreifen auf Ihren {{fahrzeug}} zu montieren. Wir prüfen dabei Profil und Luftdruck und lagern Ihre Winterreifen auf Wunsch ein.

Jetzt Termin sichern, bevor es voll wird:
{{buchungs_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Zeit für die Sommerreifen! Jetzt Termin für Ihren {{fahrzeug}} sichern: {{buchungs_link}}",
      },
    },
    en: {
      email: {
        subject: "Time for your summer tyres",
        body: `Hello {{kunde}},

the days are getting warmer – time to fit the summer tyres on your {{fahrzeug}}. We'll check tread and pressure and can store your winter tyres if you like.

Book now before it gets busy:
{{buchungs_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Time for summer tyres! Book an appointment for your {{fahrzeug}}: {{buchungs_link}}",
      },
    },
  },
  campaign_tyres_autumn: {
    de: {
      email: {
        subject: "Zeit für die Winterreifen",
        body: `Guten Tag {{kunde}},

der erste Frost kommt bestimmt – Zeit, die Winterreifen auf Ihren {{fahrzeug}} zu montieren (Faustregel: von O bis O, Oktober bis Ostern). Wir prüfen dabei Profil und Luftdruck und lagern Ihre Sommerreifen auf Wunsch ein.

Jetzt Termin sichern, bevor es voll wird:
{{buchungs_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Zeit für die Winterreifen! Jetzt Termin für Ihren {{fahrzeug}} sichern: {{buchungs_link}}",
      },
    },
    en: {
      email: {
        subject: "Time for your winter tyres",
        body: `Hello {{kunde}},

the first frost is on its way – time to fit the winter tyres on your {{fahrzeug}}. We'll check tread and pressure and can store your summer tyres if you like.

Book now before it gets busy:
{{buchungs_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Time for winter tyres! Book an appointment for your {{fahrzeug}}: {{buchungs_link}}",
      },
    },
  },
  campaign_service: {
    de: {
      email: {
        subject: "Inspektion für Ihren {{fahrzeug}} fällig",
        body: `Guten Tag {{kunde}},

die letzte Inspektion Ihres {{fahrzeug}} ({{kennzeichen}}) war am {{letzte_inspektion}}. Nach Zeit bzw. Kilometerstand ist jetzt die nächste fällig – regelmäßige Wartung erhält die Herstellergarantie und vermeidet teure Folgeschäden.

Termin online buchen:
{{buchungs_link}}

Ihr Team von {{werkstatt}}
Tel. {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Für Ihren {{fahrzeug}} ({{kennzeichen}}) ist die nächste Inspektion fällig. Termin buchen: {{buchungs_link}}",
      },
    },
    en: {
      email: {
        subject: "Service due for your {{fahrzeug}}",
        body: `Hello {{kunde}},

the last service of your {{fahrzeug}} ({{kennzeichen}}) was on {{letzte_inspektion}}. Based on time or mileage the next one is now due – regular maintenance keeps the manufacturer warranty and avoids costly damage.

Book online:
{{buchungs_link}}

Your team at {{werkstatt}}
Phone {{werkstatt_telefon}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: The next service for your {{fahrzeug}} ({{kennzeichen}}) is due. Book: {{buchungs_link}}",
      },
    },
  },
  approval_request: {
    de: {
      email: {
        subject: "Ihr {{fahrzeug}}: {{anzahl_befunde}} Position(en) zur Freigabe",
        body: `Guten Tag {{kunde}},

bei der Durchsicht Ihres {{fahrzeug}} ({{kennzeichen}}) ist uns etwas aufgefallen. Fotos, eine kurze Erklärung und den Preis finden Sie hier:

{{freigabe_link}}

Bitte geben Sie jede Position frei oder lehnen Sie sie ab – wir arbeiten nur an dem, was Sie freigeben. Bei Fragen rufen Sie uns gern an: {{werkstatt_telefon}}.

Viele Grüße
Ihr Team von {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Bei Ihrem {{fahrzeug}} ({{kennzeichen}}) haben wir {{anzahl_befunde}} Position(en) gefunden. Fotos, Preis und Freigabe: {{freigabe_link}}",
      },
    },
    en: {
      email: {
        subject: "Your {{fahrzeug}}: {{anzahl_befunde}} item(s) awaiting your approval",
        body: `Hello {{kunde}},

while inspecting your {{fahrzeug}} ({{kennzeichen}}) we noticed something. You can see photos, a short explanation and the price here:

{{freigabe_link}}

Please approve or decline each item – we only carry out the work you approve. If you have questions, just call us: {{werkstatt_telefon}}.

Kind regards
Your team at {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: We found {{anzahl_befunde}} item(s) on your {{fahrzeug}} ({{kennzeichen}}). Photos, price and approval: {{freigabe_link}}",
      },
    },
  },
  phone_chat_link: {
    de: {
      email: { subject: "Ihr Link zu unserem Chat", body: "Vielen Dank für Ihren Anruf bei {{werkstatt}}. Hier können Sie uns in Ihrer Sprache schreiben:\n{{chat_link}}" },
      sms: { subject: null, body: "{{werkstatt}}: Danke für Ihren Anruf. Schreiben Sie uns hier in Ihrer Sprache: {{chat_link}}" },
    },
    en: {
      email: { subject: "Your link to our chat", body: "Thank you for calling {{werkstatt}}. You can write to us in your language here:\n{{chat_link}}" },
      sms: { subject: null, body: "{{werkstatt}}: Thanks for your call. Write to us in your language here: {{chat_link}}" },
    },
  },
  deposit_request: {
    de: {
      email: {
        subject: "Anzahlung für Ihren Termin am {{datum}}",
        body: `Guten Tag {{kunde}},

für Ihren Termin ({{leistung}}) am {{wochentag}}, {{datum}} um {{uhrzeit}} Uhr bitten wir um eine Anzahlung von {{anzahlung_betrag}}. Sie wird mit der Rechnung verrechnet.

Jetzt sicher bezahlen:
{{anzahlung_link}}

Bis {{storno_stunden}} Stunden vor dem Termin können Sie kostenfrei absagen – die Anzahlung erstatten wir dann vollständig. Bei späterer Absage oder Nichterscheinen behalten wir sie ein.

Viele Grüße
Ihr Team von {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Für Ihren Termin am {{datum}} um {{uhrzeit}} Uhr bitten wir um {{anzahlung_betrag}} Anzahlung (Erstattung bei Absage bis {{storno_stunden}} h vorher): {{anzahlung_link}}",
      },
    },
    en: {
      email: {
        subject: "Deposit for your appointment on {{datum}}",
        body: `Hello {{kunde}},

for your appointment ({{leistung}}) on {{wochentag}}, {{datum}} at {{uhrzeit}} we kindly ask for a deposit of {{anzahlung_betrag}}. It will be deducted from your invoice.

Pay securely now:
{{anzahlung_link}}

You can cancel free of charge up to {{storno_stunden}} hours before the appointment and we refund the deposit in full. If you cancel later or do not show up, the deposit is retained.

Kind regards
Your team at {{werkstatt}}`,
      },
      sms: {
        subject: null,
        body: "{{werkstatt}}: Please pay a {{anzahlung_betrag}} deposit for your appointment on {{datum}} at {{uhrzeit}} (refunded if you cancel {{storno_stunden}} h before): {{anzahlung_link}}",
      },
    },
  },
  weekly_digest: {
    de: {
      email: {
        subject: "{{werkstatt}}: Wochenbericht {{woche}}",
        body: `Guten Morgen,

hier sind die Empfehlungen für diese Woche – berechnet aus den Kennzahlen der Vorwoche ({{woche}}):

{{empfehlungen}}

Alle Zahlen und Diagramme: {{dashboard_link}}

Ihr WerkPlan`,
      },
      sms: { subject: null, body: "{{werkstatt}}: Wochenbericht {{woche}} ist da: {{dashboard_link}}" },
    },
    en: {
      email: {
        subject: "{{werkstatt}}: weekly report {{woche}}",
        body: `Good morning,

here are this week's recommendations, based on last week's figures ({{woche}}):

{{empfehlungen}}

All figures and charts: {{dashboard_link}}

Your WerkPlan`,
      },
      sms: { subject: null, body: "{{werkstatt}}: weekly report {{woche}}: {{dashboard_link}}" },
    },
  },
};





const PLACEHOLDER_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER_RE)].map((m) => m[1]))].sort();
}

/** Unknown or unavailable placeholders render empty; a template never breaks a send. */
export function renderTemplate(text: string, vars: TemplateVars): string {
  return text
    .replace(PLACEHOLDER_RE, (_, name: string) => vars[name as Placeholder] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Placeholders a template uses that it isn't allowed to (for the editor). */
export function invalidPlaceholders(key: TemplateKey, text: string): string[] {
  const allowed = new Set<string>(TEMPLATE_PLACEHOLDERS[key]);
  return placeholdersIn(text).filter((p) => !allowed.has(p));
}

export function templateKeyFor(event: NotificationEvent, payload: { season?: string }): TemplateKey {
  if (event === "campaign_tyres") {
    return payload.season === "spring" ? "campaign_tyres_spring" : "campaign_tyres_autumn";
  }
  return event;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Minimal, client-proof HTML version of a plain-text e-mail: paragraphs,
 * clickable links, workshop footer with the unsubscribe link.
 */
export function emailHtml(opts: {
  text: string;
  workshopName: string;
  footer: string;
  unsubscribeUrl: string;
  unsubscribeLabel: string;
}): string {
  const linkify = (s: string) =>
    escapeHtml(s).replace(
      /https?:\/\/[^\s<]+/g,
      (url) => `<a href="${url}" style="color:#1d4ed8;word-break:break-all">${url}</a>`
    );
  const paragraphs = opts.text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${p.split("\n").map(linkify).join("<br>")}</p>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#f4f4f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e7e5e4;font-weight:bold;font-size:16px">${escapeHtml(opts.workshopName)}</td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.55">${paragraphs}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e7e5e4;font-size:12px;line-height:1.5;color:#78716c">${escapeHtml(opts.footer)}<br><a href="${opts.unsubscribeUrl}" style="color:#78716c">${escapeHtml(opts.unsubscribeLabel)}</a></td></tr>
</table></td></tr></table></body></html>`;
}
