"use client";

import { useMemo, useState } from "react";
import { ArrowUpDown, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "@/components/status/status-badge";
import { JobDrawer } from "@/components/kalender/job-drawer";
import { formatDayLabel } from "@/lib/domain/calendar";
import { JOB_STATUS_LABELS, JOB_STATUS_ORDER } from "@/lib/repositories/types";
import { JOB_STATUS_TONE } from "@/lib/domain/status-styles";
import { mechanicLoadsForDate } from "@/lib/domain/workload";
import type { JobStatus, JobWithParts, Mechanic } from "@/lib/repositories/types";

export function AuftraegeView({
  initialJobs,
  mechanics,
}: {
  initialJobs: JobWithParts[];
  mechanics: Mechanic[];
}) {
  const [jobs, setJobs] = useState(initialJobs);
  const [syncedJobs, setSyncedJobs] = useState(initialJobs);
  if (initialJobs !== syncedJobs) {
    setSyncedJobs(initialJobs);
    setJobs(initialJobs);
  }
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<JobStatus | "all">("all");
  const [mechanicFilter, setMechanicFilter] = useState<string>("all");
  const [partsMissingOnly, setPartsMissingOnly] = useState(false);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [openJobId, setOpenJobId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = jobs.filter((j) => {
      if (
        q &&
        !j.licensePlate.toLowerCase().includes(q) &&
        !j.customerName.toLowerCase().includes(q)
      )
        return false;
      if (statusFilter !== "all" && j.status !== statusFilter) return false;
      if (mechanicFilter === "unassigned" && j.mechanicId) return false;
      if (
        mechanicFilter !== "all" &&
        mechanicFilter !== "unassigned" &&
        j.mechanicId !== mechanicFilter
      )
        return false;
      if (partsMissingOnly && !j.parts.some((p) => p.status !== "geliefert"))
        return false;
      return true;
    });
    result = [...result].sort((a, b) => {
      const cmp = (a.date + a.slot).localeCompare(b.date + b.slot);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return result;
  }, [jobs, search, statusFilter, mechanicFilter, partsMissingOnly, sortDir]);

  const openJob = jobs.find((j) => j.id === openJobId) ?? null;

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Suche nach Kennzeichen oder Kunde…"
          className="w-56"
        />
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as JobStatus | "all")}
        >
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Status">
              {(value: string) =>
                value === "all"
                  ? "Alle Status"
                  : JOB_STATUS_LABELS[value as JobStatus]
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle Status</SelectItem>
            {JOB_STATUS_ORDER.map((s) => (
              <SelectItem key={s} value={s}>
                {JOB_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={mechanicFilter}
          onValueChange={(v) => setMechanicFilter(v ?? "all")}
        >
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Mechaniker">
              {(value: string) => {
                if (value === "all") return "Alle Mechaniker";
                if (value === "unassigned") return "Nicht zugewiesen";
                return mechanics.find((m) => m.id === value)?.name ?? value;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle Mechaniker</SelectItem>
            <SelectItem value="unassigned">Nicht zugewiesen</SelectItem>
            {mechanics.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant={partsMissingOnly ? "default" : "outline"}
          size="sm"
          onClick={() => setPartsMissingOnly((v) => !v)}
          className="gap-1.5"
        >
          <TriangleAlert className="size-3.5" />
          Teile fehlen
        </Button>
        <p className="ml-auto text-sm text-muted-foreground">
          {filtered.length} Auftrag{filtered.length === 1 ? "" : "träge"}
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">
                <button
                  type="button"
                  onClick={() =>
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                  }
                  className="flex items-center gap-1 hover:text-foreground"
                >
                  Datum <ArrowUpDown className="size-3" />
                </button>
              </th>
              <th className="px-3 py-2 font-medium">Kennzeichen</th>
              <th className="px-3 py-2 font-medium">Kunde</th>
              <th className="px-3 py-2 font-medium">Leistung</th>
              <th className="px-3 py-2 font-medium">Mechaniker</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Teile</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((job) => {
              const mechanic = mechanics.find((m) => m.id === job.mechanicId);
              const partsMissing = job.parts.some(
                (p) => p.status !== "geliefert"
              );
              return (
                <tr
                  key={job.id}
                  onClick={() => setOpenJobId(job.id)}
                  className="cursor-pointer border-t hover:bg-muted/30"
                >
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {formatDayLabel(job.date)}, {job.slot}
                  </td>
                  <td className="px-3 py-2 font-medium">{job.licensePlate}</td>
                  <td className="px-3 py-2">{job.customerName}</td>
                  <td className="px-3 py-2">{job.serviceLabel}</td>
                  <td className="px-3 py-2">
                    {mechanic ? (
                      <span className="flex items-center gap-1.5">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: mechanic.colorHex }}
                        />
                        {mechanic.name}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        Nicht zugewiesen
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      tone={JOB_STATUS_TONE[job.status]}
                      label={JOB_STATUS_LABELS[job.status]}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {partsMissing && (
                      <TriangleAlert
                        className="size-4 text-[#fab219]"
                        aria-label="Teile fehlen"
                      />
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-10 text-center text-muted-foreground"
                >
                  Keine Aufträge gefunden.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <JobDrawer
        job={openJob}
        mechanicsWithLoad={
          openJob ? mechanicLoadsForDate(jobs, mechanics, openJob.date) : []
        }
        open={openJobId !== null}
        onOpenChange={(next) => {
          if (!next) setOpenJobId(null);
        }}
      />
    </div>
  );
}
