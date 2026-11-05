import { cn } from "@/lib/utils";

/**
 * Small, dependency-free chart pieces for the analytics page (server
 * components). One hue only (the app's primary): magnitude is encoded by
 * length or lightness, never by a rainbow. Every chart has a table view
 * and native hover titles.
 */

export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function BarList({
  rows,
  max,
  format,
  caption,
}: {
  rows: { label: string; value: number; detail?: string }[];
  max?: number;
  format: (v: number) => string;
  caption: string;
}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <figure className="space-y-2">
      <ul className="space-y-1.5" aria-label={caption}>
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(6rem,10rem)_1fr_4.5rem] items-center gap-2 text-sm" title={`${r.label}: ${format(r.value)}${r.detail ? ` · ${r.detail}` : ""}`}>
            <span className="truncate text-muted-foreground">{r.label}</span>
            <span className="h-3 rounded-sm bg-muted" aria-hidden>
              <span className="block h-3 rounded-r-[4px] bg-primary" style={{ width: `${Math.max(0.5, (r.value / top) * 100)}%` }} />
            </span>
            <span className="text-right tabular-nums">{format(r.value)}</span>
          </li>
        ))}
      </ul>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

const WEEKDAYS = ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export function Heatmap({
  cells,
  weekdays,
  hours,
}: {
  cells: { weekday: number; hour: number; pct: number; availableMinutes: number }[];
  weekdays: number[];
  hours: number[];
}) {
  const get = (wd: number, h: number) => cells.find((c) => c.weekday === wd && c.hour === h);
  return (
    <figure className="space-y-3">
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-[2px] text-xs">
          <caption className="sr-only">Auslastung der Mechaniker nach Wochentag und Stunde in Prozent</caption>
          <thead>
            <tr>
              <th scope="col" className="w-8" />
              {hours.map((h) => (
                <th key={h} scope="col" className="px-1 text-center font-normal text-muted-foreground">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weekdays.map((wd) => (
              <tr key={wd}>
                <th scope="row" className="pr-1 text-left font-medium text-muted-foreground">{WEEKDAYS[wd]}</th>
                {hours.map((h) => {
                  const c = get(wd, h);
                  if (!c || c.availableMinutes === 0) return <td key={h} className="size-9 rounded bg-muted/30" aria-label="geschlossen" />;
                  return (
                    <td
                      key={h}
                      title={`${WEEKDAYS[wd]} ${h}–${h + 1} Uhr: ${c.pct.toFixed(0)} % ausgelastet`}
                      className={cn("size-9 rounded text-center tabular-nums", c.pct >= 55 ? "text-primary-foreground" : "text-foreground")}
                      style={{ background: `color-mix(in oklab, var(--primary) ${Math.round(8 + c.pct * 0.92)}%, var(--background))` }}
                    >
                      {Math.round(c.pct)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <figcaption className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>0 %</span>
        <span className="h-2 w-28 rounded-sm" style={{ background: "linear-gradient(to right, color-mix(in oklab, var(--primary) 8%, var(--background)), var(--primary))" }} aria-hidden />
        <span>100 % der Mechaniker-Arbeitszeit verplant</span>
      </figcaption>
    </figure>
  );
}
