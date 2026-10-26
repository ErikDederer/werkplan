import type { BayType, ServiceCategory } from "@/lib/repositories/types";

export const SERVICE_CATEGORY_LABELS: Record<ServiceCategory, string> = {
  wartung: "Wartung",
  reifen: "Reifen",
  bremsen: "Bremsen",
  pruefung: "HU/AU & Prüfung",
  klima: "Klima",
  diagnose: "Diagnose",
  motor: "Motor & Abgas",
  fahrwerk: "Fahrwerk",
  elektrik: "Elektrik",
  karosserie: "Karosserie & Glas",
};

export const BAY_TYPE_LABELS: Record<BayType, string> = {
  hebebuehne: "Hebebühne",
  reifenmontage: "Reifenmontage",
  achsvermessung: "Achsvermessung",
  arbeitsplatz: "Arbeitsplatz",
};

/** ISO weekday (1 = Monday) → label. */
export const WEEKDAY_LABELS: Record<number, string> = {
  1: "Montag",
  2: "Dienstag",
  3: "Mittwoch",
  4: "Donnerstag",
  5: "Freitag",
  6: "Samstag",
  7: "Sonntag",
};

export const WEEKDAY_SHORT: Record<number, string> = {
  1: "Mo",
  2: "Di",
  3: "Mi",
  4: "Do",
  5: "Fr",
  6: "Sa",
  7: "So",
};

export const ABSENCE_REASON_LABELS = {
  urlaub: "Urlaub",
  krank: "Krank",
  schulung: "Schulung",
  sonstiges: "Sonstiges",
} as const;

export type AbsenceReason = keyof typeof ABSENCE_REASON_LABELS;

/** Customer languages the AI agent supports (see docs/languages.md). */
export const LANGUAGE_LABELS: Record<string, string> = {
  de: "Deutsch",
  en: "Englisch",
  tr: "Türkisch",
  ru: "Russisch",
  uk: "Ukrainisch",
  pl: "Polnisch",
  ar: "Arabisch",
  ro: "Rumänisch",
  it: "Italienisch",
  el: "Griechisch",
  hr: "Kroatisch",
  sr: "Serbisch",
  bs: "Bosnisch",
  bg: "Bulgarisch",
  sq: "Albanisch",
  fa: "Persisch",
  ku: "Kurdisch (Kurmandschi)",
  vi: "Vietnamesisch",
  es: "Spanisch",
  fr: "Französisch",
};

export const SKILL_SUGGESTIONS = [
  "Motor",
  "Elektrik",
  "Reifen",
  "Bremsen",
  "Fahrwerk",
  "Klimaservice",
  "HU/AU",
  "Hochvolt",
];
