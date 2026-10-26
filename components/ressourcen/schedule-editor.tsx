"use client";

import { useState } from "react";
import { Copy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WEEKDAY_LABELS, WEEKDAY_SHORT } from "@/lib/domain/labels";
import type { TimeWindow } from "@/lib/repositories/resources";

export type WeekSchedule = { weekday: number; windows: TimeWindow[] }[];

/** "Mo–Fr 08:00–12:00, 13:00–17:00 · Sa 08:00–12:00" */
export function summarizeSchedule(schedule: WeekSchedule): string {
  const key = (d: WeekSchedule[number]) => d.windows.map((w) => `${w.start}–${w.end}`).join(", ");
  const groups: { from: number; to: number; text: string }[] = [];
  for (const day of schedule) {
    const text = key(day);
    if (!text) continue;
    const last = groups.at(-1);
    if (last && last.text === text && last.to === day.weekday - 1) last.to = day.weekday;
    else groups.push({ from: day.weekday, to: day.weekday, text });
  }
  if (groups.length === 0) return "Keine Zeiten hinterlegt";
  return groups
    .map((g) =>
      `${WEEKDAY_SHORT[g.from]}${g.to !== g.from ? `–${WEEKDAY_SHORT[g.to]}` : ""} ${g.text}`
    )
    .join(" · ");
}

export function ScheduleEditor({
  title,
  description,
  initial,
  open,
  onOpenChange,
  onSave,
}: {
  title: string;
  description: string;
  initial: WeekSchedule;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolves to an error message, or null on success. */
  onSave: (schedule: WeekSchedule) => Promise<string | null>;
}) {
  const [days, setDays] = useState<WeekSchedule>(initial);
  const [syncedInitial, setSyncedInitial] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Fresh server data (after save/refresh) replaces local edits.
  if (initial !== syncedInitial) {
    setSyncedInitial(initial);
    setDays(initial);
  }

  function update(weekday: number, windows: TimeWindow[]) {
    setDays((prev) => prev.map((d) => (d.weekday === weekday ? { ...d, windows } : d)));
  }

  function copyMondayToWeekdays() {
    const monday = days.find((d) => d.weekday === 1)?.windows ?? [];
    setDays((prev) =>
      prev.map((d) => (d.weekday >= 2 && d.weekday <= 5 ? { ...d, windows: monday.map((w) => ({ ...w })) } : d))
    );
  }

  async function save() {
    setSaving(true);
    const message = await onSave(days);
    setSaving(false);
    setError(message);
    if (!message) onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setDays(initial);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="divide-y">
          {days.map((day) => (
            <fieldset key={day.weekday} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start">
              <legend className="w-28 shrink-0 pt-1.5 text-sm font-medium sm:float-left">
                {WEEKDAY_LABELS[day.weekday]}
              </legend>
              <div className="flex flex-1 flex-col gap-1.5">
                {day.windows.length === 0 && (
                  <p className="pt-1.5 text-sm text-muted-foreground">geschlossen / frei</p>
                )}
                {day.windows.map((w, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <Input
                      type="time"
                      step={900}
                      value={w.start}
                      aria-label={`${WEEKDAY_LABELS[day.weekday]} Beginn ${i + 1}`}
                      onChange={(e) =>
                        update(day.weekday, day.windows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))
                      }
                      className="w-28"
                    />
                    <span aria-hidden>–</span>
                    <Input
                      type="time"
                      step={900}
                      value={w.end}
                      aria-label={`${WEEKDAY_LABELS[day.weekday]} Ende ${i + 1}`}
                      onChange={(e) =>
                        update(day.weekday, day.windows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))
                      }
                      className="w-28"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Zeitfenster entfernen"
                      onClick={() => update(day.weekday, day.windows.filter((_, j) => j !== i))}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                ))}
                {day.windows.length < 3 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="w-fit gap-1"
                    onClick={() => {
                      const last = day.windows.at(-1);
                      update(day.weekday, [
                        ...day.windows,
                        last ? { start: last.end, end: last.end } : { start: "08:00", end: "17:00" },
                      ]);
                    }}
                  >
                    <Plus className="size-3" />
                    Zeitfenster
                  </Button>
                )}
              </div>
            </fieldset>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={copyMondayToWeekdays}>
            <Copy className="size-3.5" />
            Montag auf Di–Fr übertragen
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Abbrechen
            </Button>
            <Button type="button" onClick={save} disabled={saving}>
              {saving ? "Wird gespeichert…" : "Speichern"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
