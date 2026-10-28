/**
 * Pure helpers behind the assistant's tools (unit-tested without a DB).
 */

type SearchableService = {
  nameDe: string;
  nameEn: string;
  descriptionDe: string | null;
  category: string;
};

/**
 * Symptom vocabulary → category, so "es quietscht beim Bremsen" finds the
 * brake services even though no service is called "quietschen". The model
 * is told to search with German keywords, whatever language the customer
 * writes in.
 */
const SYMPTOMS: [RegExp, string][] = [
  [/quietsch|schleif|brems|bremse|pedal/, "bremsen"],
  [/reifen|räder|rad\b|winterreifen|sommerreifen|profil|platten|wuchten/, "reifen"],
  [/klima|kühlt|kalt|warm|lüftung|beschlag/, "klima"],
  [/tüv|hu\b|au\b|hauptuntersuchung|plakette|abgasuntersuchung/, "pruefung"],
  [/öl|inspektion|wartung|service|scheckheft|filter|winter-?check/, "wartung"],
  [/kontrollleuchte|motorleuchte|warnleuchte|fehler|diagnose|ruckelt|stottert|leistung/, "diagnose"],
  [/batterie|springt nicht an|starthilfe|licht|elektrik/, "elektrik"],
  [/stoßdämpfer|achs|spur|lenkung|zieht|fahrwerk|poltert|klopft/, "fahrwerk"],
  [/zahnriemen|auspuff|motor|laut|dröhnt|wasserpumpe/, "motor"],
  [/steinschlag|scheibe|riss|delle|kratzer/, "karosserie"],
];

/** Catalog services ranked by keyword overlap and symptom category; empty if nothing matches. */
export function scoreServices<T extends SearchableService>(services: T[], query: string): T[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const words = q.split(/[^\p{L}\p{N}/-]+/u).filter((w) => w.length >= 3);
  const categories = new Set(SYMPTOMS.filter(([re]) => re.test(q)).map(([, c]) => c));

  return services
    .map((s) => {
      const haystack = `${s.nameDe} ${s.nameEn} ${s.descriptionDe ?? ""}`.toLowerCase();
      let score = categories.has(s.category) ? 2 : 0;
      for (const w of words) if (haystack.includes(w)) score += 3;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);
}

export function filterTimeOfDay<T extends { time: string }>(
  slots: T[],
  timeOfDay: "any" | "morning" | "afternoon"
): T[] {
  if (timeOfDay === "any") return slots;
  return slots.filter((s) => (timeOfDay === "morning" ? s.time < "12:00" : s.time >= "12:00"));
}

/** Same wording as the website: "kostenlos", "29 €", "89–139 €", "ab 29 €". */
export function priceRangeText(minCents: number, maxCents: number | null): string {
  const e = (c: number) => Math.round(c / 100);
  if (minCents === 0 && !maxCents) return "kostenlos";
  if (maxCents === null) return `ab ${e(minCents)} €`;
  if (maxCents === minCents) return `${e(minCents)} €`;
  return `${e(minCents)}–${e(maxCents)} €`;
}

const WEEKDAYS_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** "2026-11-03" → "Dienstag, 03.11.2026" (host-timezone independent). */
export function dayLabelDe(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = WEEKDAYS_DE[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`;
}

/** "2026-11-03", "10:00" → "Dienstag, 03.11., 10:00 Uhr". */
export function slotLabelDe(date: string, time: string): string {
  return `${dayLabelDe(date).slice(0, -4)}, ${time} Uhr`;
}
