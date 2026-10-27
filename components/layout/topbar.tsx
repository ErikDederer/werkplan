import { getTodayKpis } from "@/lib/repositories/jobs";
import { listMechanics } from "@/lib/repositories/mechanics";
import { listServices } from "@/lib/repositories/services";
import { NewJobDialog } from "@/components/jobs/new-job-dialog";
import { todayISO } from "@/lib/domain/calendar";

function StatTile({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="font-heading text-2xl font-semibold text-foreground">
        {value}
      </dd>
    </div>
  );
}

export async function Topbar() {
  const today = todayISO();
  const [kpis, mechanics, services] = await Promise.all([
    getTodayKpis(today),
    listMechanics(),
    listServices(),
  ]);

  const todayLabel = new Date(`${today}T00:00:00`).toLocaleDateString(
    "de-DE",
    { weekday: "long", day: "numeric", month: "long" }
  );

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b bg-background/95 px-4 py-3 backdrop-blur sm:px-6">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
        <p className="text-sm text-muted-foreground">{todayLabel}</p>
        <dl className="flex gap-8">
          <StatTile label="Aufträge heute" value={kpis.jobsToday} />
          <StatTile label="Teile fehlen" value={kpis.missingParts} />
          <StatTile
            label="Freie Kapazität"
            value={`${kpis.freeCapacityHours.toFixed(1)} h`}
          />
        </dl>
      </div>
      <NewJobDialog mechanics={mechanics} services={services} />
    </header>
  );
}
