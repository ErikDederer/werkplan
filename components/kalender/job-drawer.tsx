"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Phone, Plus, Search, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "@/components/status/status-badge";
import { JobConversation } from "@/components/ai/job-conversation";
import { JobCommunication } from "@/components/nachrichten/job-communication";
import { JobFindings } from "@/components/inspection/job-findings";
import { createEstimateForJobAction } from "@/lib/actions/estimates";
import { JobDeposit } from "@/components/deposits/job-deposit";
import { cn } from "@/lib/utils";
import { addDaysISO, formatFullDayLabel, todayISO } from "@/lib/domain/calendar";
import { PART_STATUS_TONE } from "@/lib/domain/status-styles";
import {
  JOB_STATUS_LABELS,
  JOB_STATUS_ORDER,
  PART_STATUS_LABELS,
  PART_STATUS_ORDER,
  type JobWithParts,
  type Mechanic,
  type PartStatus,
} from "@/lib/repositories/types";
import {
  addJobPartAction,
  assignMechanicAction,
  removeJobPartAction,
  updateJobNotesAction,
  updateJobStatusAction,
  updatePartStatusAction,
} from "@/lib/actions/jobs";

export function JobDrawer({
  job,
  mechanicsWithLoad,
  open,
  onOpenChange,
}: {
  job: JobWithParts | null;
  mechanicsWithLoad: { mechanic: Mechanic; bookedHours: number }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notes, setNotes] = useState(job?.notes ?? "");
  const [newPartName, setNewPartName] = useState("");
  const [syncedJobKey, setSyncedJobKey] = useState(`${job?.id}|${job?.notes}`);

  const jobKey = `${job?.id}|${job?.notes}`;
  if (jobKey !== syncedJobKey) {
    setSyncedJobKey(jobKey);
    setNotes(job?.notes ?? "");
  }

  if (!job) return null;

  const partsMissing = job.parts.filter((p) => p.status !== "geliefert");
  const isSoon = job.date === todayISO() || job.date === addDaysISO(todayISO(), 1);
  const showWarning = isSoon && partsMissing.length > 0;

  function runAction<T>(
    promise: Promise<{ ok: true; data: T } | { ok: false; message: string }>,
    successMessage?: string
  ) {
    startTransition(async () => {
      const result = await promise;
      if (result.ok) {
        if (successMessage) toast.success(successMessage);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="font-heading text-xl">
            {job.licensePlate}
          </SheetTitle>
          <SheetDescription>
            {job.vehicleMake} {job.vehicleModel} · {job.serviceLabel} ·{" "}
            {formatFullDayLabel(job.date)}, {job.slot} Uhr
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-6 px-4 pb-6">
          {showWarning && (
            <div className="flex items-start gap-2 rounded-md border border-[#fab21966] bg-[#fab21914] px-3 py-2 text-sm text-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#fab219]" />
              <div>
                <p className="font-semibold">Teile fehlen!</p>
                <p className="text-muted-foreground">
                  Dieser Auftrag ist heute oder morgen fällig, aber{" "}
                  {partsMissing.length}{" "}
                  {partsMissing.length === 1 ? "Ersatzteil ist" : "Ersatzteile sind"}{" "}
                  noch nicht geliefert.
                </p>
              </div>
            </div>
          )}

          <section>
            <p className="mb-1.5 text-sm font-medium">Kunde</p>
            <p className="text-sm">{job.customerName}</p>
            <a
              href={`tel:${job.customerPhone}`}
              className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <Phone className="size-3.5" />
              {job.customerPhone}
            </a>
          </section>

          <JobCommunication key={`${job.id}|${job.checkedInAt}|${job.status}`} job={job} />

          {job.createdByAi && <JobConversation key={job.id} jobId={job.id} />}

          <JobDeposit key={`deposit-${job.id}`} job={job} />

          <JobFindings key={`findings-${job.id}`} jobId={job.id} />

          <form action={createEstimateForJobAction.bind(null, job.id)}>
            <Button type="submit" variant="outline" size="sm" className="w-full">
              Kostenvoranschlag aus diesem Auftrag
            </Button>
          </form>

          <section>
            <p className="mb-1.5 text-sm font-medium">Fahrzeug</p>
            <p className="text-sm">
              {job.vehicleMake} {job.vehicleModel}
            </p>
            <p className="text-sm text-muted-foreground">
              {job.licensePlate}
              {job.mileageKm != null &&
                ` · ${job.mileageKm.toLocaleString("de-DE")} km`}
            </p>
            {job.vehicleHsn && job.vehicleTsn && (
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                KBA-Nummer: HSN: {job.vehicleHsn} / TSN: {job.vehicleTsn}
              </p>
            )}
          </section>

          <section>
            <p className="mb-2 text-sm font-medium">Status</p>
            <ol className="flex items-center gap-1">
              {JOB_STATUS_ORDER.map((status, i) => {
                const currentIndex = JOB_STATUS_ORDER.indexOf(job.status);
                const done = i < currentIndex;
                const active = status === job.status;
                return (
                  <li key={status} className="flex flex-1 items-center gap-1">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        runAction(
                          updateJobStatusAction(job.id, status),
                          `Status: ${JOB_STATUS_LABELS[status]}`
                        )
                      }
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold transition-colors",
                        active &&
                          "border-primary bg-primary text-primary-foreground",
                        done && !active &&
                          "border-primary/40 bg-primary/10 text-primary",
                        !active && !done &&
                          "border-border bg-background text-muted-foreground"
                      )}
                      title={JOB_STATUS_LABELS[status]}
                    >
                      {done ? <Check className="size-3" /> : i + 1}
                    </button>
                    {i < JOB_STATUS_ORDER.length - 1 && (
                      <span
                        className={cn(
                          "h-px flex-1",
                          done ? "bg-primary/40" : "bg-border"
                        )}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 text-sm font-medium text-foreground">
              {JOB_STATUS_LABELS[job.status]}
            </p>
          </section>

          <section>
            <p className="mb-1.5 text-sm font-medium">Mechaniker</p>
            <Select
              value={job.mechanicId ?? "unassigned"}
              onValueChange={(v) =>
                runAction(
                  assignMechanicAction(job.id, v === "unassigned" ? null : v),
                  "Mechaniker zugewiesen"
                )
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(value: string) => {
                    const match = mechanicsWithLoad.find(
                      ({ mechanic: m }) => m.id === value
                    );
                    return match ? match.mechanic.name : "Nicht zugewiesen";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned">Nicht zugewiesen</SelectItem>
                {mechanicsWithLoad.map(({ mechanic: m, bookedHours }) => (
                  <SelectItem key={m.id} value={m.id}>
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: m.colorHex }}
                    />
                    {m.name} – {bookedHours.toFixed(1)}/{m.dailyCapacityHours} h
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>

          <section>
            <p className="mb-1.5 text-sm font-medium">
              Ersatzteile {job.parts.length > 0 && `(${job.parts.length})`}
            </p>
            {job.parts.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Keine Ersatzteile hinterlegt.
              </p>
            )}
            <ul className="space-y-1.5">
              {job.parts.map((part) => (
                <li
                  key={part.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm">{part.name}</p>
                    {part.etaDate && part.status !== "geliefert" && (
                      <p className="text-xs text-muted-foreground">
                        ETA: {formatFullDayLabel(part.etaDate)}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => {
                        const nextIndex =
                          (PART_STATUS_ORDER.indexOf(part.status) + 1) %
                          PART_STATUS_ORDER.length;
                        const next: PartStatus = PART_STATUS_ORDER[nextIndex];
                        runAction(
                          updatePartStatusAction(part.id, next),
                          `${part.name}: ${PART_STATUS_LABELS[next]}`
                        );
                      }}
                    >
                      <StatusBadge
                        tone={PART_STATUS_TONE[part.status]}
                        label={PART_STATUS_LABELS[part.status]}
                      />
                    </button>
                    {part.status === "benoetigt" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        nativeButton={false}
                        render={
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent(
                              `${part.name} ${job.vehicleMake} ${job.vehicleModel} kaufen`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                        aria-label={`${part.name} bei Google suchen`}
                        title="Bei Google suchen"
                      >
                        <Search className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isPending}
                      onClick={() =>
                        runAction(removeJobPartAction(part.id), "Ersatzteil entfernt")
                      }
                      aria-label="Ersatzteil entfernen"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-1.5">
              <Input
                value={newPartName}
                onChange={(e) => setNewPartName(e.target.value)}
                placeholder="Neues Ersatzteil"
                className="h-8 text-sm"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending || !newPartName.trim()}
                onClick={() => {
                  const name = newPartName.trim();
                  setNewPartName("");
                  runAction(addJobPartAction(job.id, name), "Ersatzteil hinzugefügt");
                }}
              >
                <Plus className="size-3.5" />
              </Button>
            </div>
          </section>

          <section>
            <Label htmlFor="job-notes" className="mb-1.5">
              Notizen
            </Label>
            <Textarea
              id="job-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== (job.notes ?? "")) {
                  runAction(updateJobNotesAction(job.id, notes), "Notiz gespeichert");
                }
              }}
            />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
