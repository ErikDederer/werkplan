"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { JobCard } from "@/components/kalender/job-card";
import { DroppableSlot } from "@/components/kalender/droppable-slot";
import { JobDrawer } from "@/components/kalender/job-drawer";
import { WeekNav } from "@/components/shared/week-nav";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatDayLabel,
  formatFullDayLabel,
  todayISO,
  weekdayDates,
} from "@/lib/domain/calendar";
import { mechanicLoadsForDate } from "@/lib/domain/workload";
import { assignMechanicAction, rescheduleJobAction } from "@/lib/actions/jobs";
import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

export function CalendarView({
  initialJobs,
  mechanics,
  mondayISO,
  slots,
}: {
  initialJobs: JobWithParts[];
  mechanics: Mechanic[];
  mondayISO: string;
  /** Row labels from the workshop's opening hours. */
  slots: string[];
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initialJobs);
  const [syncedJobs, setSyncedJobs] = useState(initialJobs);
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const [mobileDayIndex, setMobileDayIndex] = useState(0);

  // Reset local optimistic state when fresh server data arrives (e.g. after
  // router.refresh()) — the render-time equivalent of a props->state effect.
  if (initialJobs !== syncedJobs) {
    setSyncedJobs(initialJobs);
    setJobs(initialJobs);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 8 },
    })
  );

  const days = weekdayDates(mondayISO);
  const openJob = jobs.find((j) => j.id === openJobId) ?? null;

  function jobsFor(date: string, slot: string) {
    return jobs.filter((j) => j.date === date && j.slot === slot);
  }

  function handleAssign(jobId: string, mechanicId: string | null) {
    const previous = jobs;
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, mechanicId } : j))
    );
    assignMechanicAction(jobId, mechanicId).then((result) => {
      if (result.ok) {
        toast.success("Mechaniker zugewiesen.");
        router.refresh();
      } else {
        setJobs(previous);
        toast.error(result.message);
      }
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const [date, slot] = String(over.id).split("|");
    const job = jobs.find((j) => j.id === active.id);
    if (!job || (job.date === date && job.slot === slot)) return;

    const previous = jobs;
    setJobs((prev) =>
      prev.map((j) => (j.id === job.id ? { ...j, date, slot } : j))
    );
    rescheduleJobAction(job.id, date, slot).then((result) => {
      if (result.ok) {
        toast.success(`${job.licensePlate} verschoben auf ${slot} Uhr.`);
        router.refresh();
      } else {
        setJobs(previous);
        toast.error(result.message);
      }
    });
  }

  function renderDayColumn(date: string) {
    return (
      <div key={date} className="min-w-0 flex-1">
        {slots.map((slot) => {
          const slotJobs = jobsFor(date, slot);
          return (
            <div key={slot} className="flex gap-1.5 border-b border-dashed py-0.5">
              <span className="w-9 shrink-0 pt-1.5 text-[10px] text-muted-foreground">
                {slot}
              </span>
              <div className="min-w-0 flex-1">
                <DroppableSlot id={`${date}|${slot}`}>
                  {slotJobs.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      mechanic={mechanics.find((m) => m.id === job.mechanicId)}
                      mechanicsWithLoad={mechanicLoadsForDate(jobs, mechanics, date)}
                      onAssignMechanic={(mechanicId) =>
                        handleAssign(job.id, mechanicId)
                      }
                      onOpen={() => setOpenJobId(job.id)}
                    />
                  ))}
                </DroppableSlot>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <WeekNav mondayISO={mondayISO} basePath="/kalender" />
      </div>

      <DndContext id="kalender-dnd" sensors={sensors} onDragEnd={handleDragEnd}>
        {/* Desktop: 5-column week grid */}
        <div className="hidden overflow-x-auto rounded-lg border lg:block">
          <div className="flex min-w-[900px]">
            {days.map((date) => (
              <div
                key={date}
                className={cn(
                  "flex-1 border-l first:border-l-0",
                  date === todayISO() && "bg-primary/5"
                )}
              >
                <div className="border-b bg-muted/40 px-2 py-2 text-center text-xs font-semibold">
                  {formatDayLabel(date)}
                </div>
                <div className="px-1.5 py-1">{renderDayColumn(date)}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Mobile: single day view with day tabs */}
        <div className="lg:hidden">
          <div className="mb-2 flex gap-1 overflow-x-auto">
            {days.map((date, i) => (
              <Button
                key={date}
                size="sm"
                variant={i === mobileDayIndex ? "default" : "outline"}
                className="shrink-0"
                onClick={() => setMobileDayIndex(i)}
              >
                {formatDayLabel(date)}
              </Button>
            ))}
          </div>
          <p className="mb-2 text-sm font-medium text-muted-foreground">
            {formatFullDayLabel(days[mobileDayIndex])}
          </p>
          <div className="rounded-lg border px-1.5 py-1">
            {renderDayColumn(days[mobileDayIndex])}
          </div>
        </div>
      </DndContext>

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
