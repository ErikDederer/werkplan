import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { aiDigests } from "@/lib/db/schema";
import { loadAnalytics } from "@/lib/analytics/load";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import { BarList, Heatmap, StatTile } from "@/components/analytik/charts";
import { DigestCard } from "@/components/analytik/digest-card";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Analyse",
  description: "Auslastung, Umsatz nach Kategorien, Nichterscheinen, Buchungsquellen, Freigabequote und KI-Wochenbericht.",
};

const PERIODS = [
  { weeks: 1, label: "7 Tage" },
  { weeks: 4, label: "4 Wochen" },
  { weeks: 12, label: "12 Wochen" },
];

const CATEGORY_DE: Record<string, string> = {
  wartung: "Wartung", reifen: "Reifen", bremsen: "Bremsen", pruefung: "HU/AU", klima: "Klima",
  diagnose: "Diagnose", motor: "Motor", fahrwerk: "Fahrwerk", elektrik: "Elektrik", karosserie: "Karosserie", sonstiges: "Sonstiges",
};
const SOURCE_DE: Record<string, string> = { manual: "Manuell / Telefon Team", website: "Website-Formular", ai_chat: "KI-Chat", phone: "KI-Telefon", mobile: "App" };

const euro = (c: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(c / 100);
const pctText = (v: number) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ zeitraum?: string }> }) {
  const { zeitraum } = await searchParams;
  const weeks = PERIODS.find((p) => String(p.weeks) === zeitraum)?.weeks ?? 4;
  const [features, workshop, { db, workshopId }] = await Promise.all([getCurrentFeatures(), getCurrentWorkshop(), getStaffScope()]);
  if (!features.has("analytics")) {
    return (
      <div className="p-4 sm:p-6">
        <h1 className="font-heading text-2xl font-semibold">Analyse</h1>
        <p className="mt-4 rounded-lg border p-6 text-sm text-muted-foreground">Die Analyse ist im Tarif Pro und AI enthalten.</p>
      </div>
    );
  }
  const today = utcToZoned(new Date(), workshop.timezone).date;
  const to = addDays(today, -1);
  const from = addDays(today, -7 * weeks);
  const [a, [digest]] = await Promise.all([
    loadAnalytics(db, workshopId, from, to),
    db.select().from(aiDigests).where(eq(aiDigests.workshopId, workshopId)).orderBy(desc(aiDigests.weekStart)).limit(1),
  ]);
  const de = (d: string) => d.split("-").reverse().join(".");

  return (
    <div className="space-y-8 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Analyse</h1>
          <p className="mt-1 text-sm text-muted-foreground">{de(from)} – {de(to)} · Umsatz als Untergrenze aus den Katalogpreisen abgeschlossener Aufträge</p>
        </div>
        <nav aria-label="Zeitraum" className="flex gap-1 rounded-lg border p-1">
          {PERIODS.map((p) => (
            <Link
              key={p.weeks}
              href={`/analytik?zeitraum=${p.weeks}`}
              aria-current={p.weeks === weeks ? "page" : undefined}
              className={cn("rounded-md px-3 py-1 text-sm", p.weeks === weeks ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Auslastung Mechaniker" value={pctText(a.totals.utilizationPct)} hint={`${a.totals.appointments} Termine, ${a.totals.completed} abgeschlossen`} />
        <StatTile label="Umsatz (ab)" value={euro(a.totals.revenueMinCents)} hint="abgeschlossene Aufträge" />
        <StatTile label="Nichterscheinen" value={pctText(a.noShows.pct)} hint={`${a.noShows.count} von ${a.noShows.base} fälligen Terminen`} />
        <StatTile label="Freigabequote Zusatzarbeiten" value={pctText(a.approvals.pct)} hint={`${a.approvals.approved} freigegeben, ${a.approvals.declined} abgelehnt, ${a.approvals.open} offen · ${euro(a.approvals.approvedRevenueMinCents)} ab`} />
      </div>

      <DigestCard
        enabled={features.has("ai_digest")}
        digest={digest ? { weekLabel: `${de(digest.weekStart)}–${de(addDays(digest.weekStart, 6))}`, recommendations: digest.recommendations, createdAt: digest.createdAt.toISOString(), model: digest.model } : null}
      />

      <section aria-labelledby="heat-h" className="space-y-3">
        <h2 id="heat-h" className="font-heading text-lg font-semibold">Auslastung nach Wochentag und Uhrzeit</h2>
        <Heatmap cells={a.heatmap} weekdays={a.weekdaysShown} hours={a.hoursShown} />
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="mech-h" className="space-y-3">
          <h2 id="mech-h" className="font-heading text-lg font-semibold">Mechaniker</h2>
          <BarList caption="Auslastung je Mechaniker in Prozent" max={100} format={pctText}
            rows={a.mechanics.map((m) => ({ label: m.name, value: m.pct, detail: `${m.bookedHours} von ${m.capacityHours} Std.` }))} />
        </section>
        <section aria-labelledby="bay-h" className="space-y-3">
          <h2 id="bay-h" className="font-heading text-lg font-semibold">Hebebühnen und Plätze</h2>
          <BarList caption="Belegung je Arbeitsplatz in Prozent der Öffnungszeit" max={100} format={pctText}
            rows={a.bays.map((b) => ({ label: b.name, value: b.pct, detail: `${b.bookedHours} Std. belegt` }))} />
        </section>
        <section aria-labelledby="rev-h" className="space-y-3">
          <h2 id="rev-h" className="font-heading text-lg font-semibold">Umsatz nach Kategorie</h2>
          <BarList caption="Umsatz-Untergrenze je Leistungskategorie" format={euro}
            rows={a.revenueByCategory.map((r) => ({ label: CATEGORY_DE[r.category] ?? r.category, value: r.cents, detail: `${r.jobs} Aufträge` }))} />
        </section>
        <section aria-labelledby="src-h" className="space-y-3">
          <h2 id="src-h" className="font-heading text-lg font-semibold">Buchungsquellen</h2>
          <BarList caption="Anteil der Termine je Buchungsquelle" max={100} format={pctText}
            rows={a.sources.map((s) => ({ label: SOURCE_DE[s.source] ?? s.source, value: s.pct, detail: `${s.count} Termine` }))} />
        </section>
      </div>

      <details className="rounded-lg border p-4 text-sm">
        <summary className="cursor-pointer font-medium">Tabelle: Auslastung nach Wochentag</summary>
        <table className="mt-3 w-full max-w-sm text-left">
          <thead><tr><th scope="col">Wochentag</th><th scope="col" className="text-right">Auslastung</th></tr></thead>
          <tbody>
            {a.byWeekday.map((d) => (
              <tr key={d.weekday}><td>{["", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"][d.weekday]}</td><td className="text-right tabular-nums">{pctText(d.pct)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
