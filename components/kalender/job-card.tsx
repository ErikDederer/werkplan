"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { CalendarCheck, ChevronDown, TriangleAlert } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

export function JobCard({
  job,
  mechanic,
  mechanicsWithLoad,
  onAssignMechanic,
  onOpen,
}: {
  job: JobWithParts;
  mechanic: Mechanic | undefined;
  mechanicsWithLoad: { mechanic: Mechanic; bookedHours: number }[];
  onAssignMechanic: (mechanicId: string | null) => void;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: job.id, data: { job } });

  const partsMissing = job.parts.some((p) => p.status !== "geliefert");

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        "group relative rounded-md border bg-card px-2 py-1.5 text-xs shadow-sm transition-opacity",
        isDragging && "z-50 opacity-50"
      )}
    >
      <div
        {...listeners}
        {...attributes}
        onClick={onOpen}
        className="cursor-grab pr-5 active:cursor-grabbing"
        role="button"
        tabIndex={0}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 font-medium tabular-nums">
            {job.slot}
            {job.createdByAi && (
              <span
                className="rounded-sm bg-accent px-1 text-[9px] font-semibold uppercase text-accent-foreground"
                title="Vom KI-Assistenten gebucht"
              >
                KI
              </span>
            )}
            {job.customerConfirmedAt && (
              <CalendarCheck
                className="size-3 text-emerald-600"
                aria-label="Vom Kunden bestätigt"
              />
            )}
          </span>
          {partsMissing && (
            <TriangleAlert
              className="size-3.5 shrink-0 text-[#fab219]"
              aria-label="Teile fehlen"
            />
          )}
        </div>
        <p className="mt-0.5 truncate font-semibold">{job.licensePlate}</p>
        <p className="truncate text-muted-foreground">{job.serviceLabel}</p>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full hover:bg-muted"
          onClick={(e: React.MouseEvent) => e.stopPropagation()}
        >
          {mechanic ? (
            <span
              className="flex size-4 items-center justify-center rounded-full text-[8px] font-bold text-white"
              style={{ backgroundColor: mechanic.colorHex }}
              title={mechanic.name}
            >
              {mechanic.initials}
            </span>
          ) : (
            <span className="flex size-4 items-center justify-center rounded-full border border-dashed border-muted-foreground">
              <ChevronDown className="size-2.5 text-muted-foreground" />
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Mechaniker zuweisen</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => onAssignMechanic(null)}>
            Nicht zugewiesen
          </DropdownMenuItem>
          {mechanicsWithLoad.map(({ mechanic: m, bookedHours }) => (
            <DropdownMenuItem key={m.id} onClick={() => onAssignMechanic(m.id)}>
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: m.colorHex }}
              />
              {m.name} – {bookedHours.toFixed(1)}/{m.dailyCapacityHours} h
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
