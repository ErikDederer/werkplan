"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarOff, Clock, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ScheduleEditor,
  summarizeSchedule,
  type WeekSchedule,
} from "@/components/ressourcen/schedule-editor";
import {
  addAbsenceAction,
  addBayAction,
  addClosureAction,
  removeAbsenceAction,
  removeClosureAction,
  saveMechanicScheduleAction,
  saveMechanicSkillsAction,
  saveOpeningHoursAction,
  setBayActiveAction,
} from "@/lib/actions/master-data";
import type { ActionResult } from "@/lib/actions/jobs";
import { formatDateDE } from "@/lib/domain/format";
import {
  ABSENCE_REASON_LABELS,
  BAY_TYPE_LABELS,
  SKILL_SUGGESTIONS,
  type AbsenceReason,
} from "@/lib/domain/labels";
import type { Bay, Closure, MechanicResource } from "@/lib/repositories/resources";
import type { BayType } from "@/lib/repositories/types";
import { cn } from "@/lib/utils";

function useMutation() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function mutate(action: () => Promise<ActionResult>, success: string, after?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(success);
        after?.();
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }
  return { pending, mutate };
}

function formatRange(from: string, to: string) {
  return from === to ? formatDateDE(from) : `${formatDateDE(from)} – ${formatDateDE(to)}`;
}

// --- Mechaniker --------------------------------------------------------------

function MechanicCard({ mechanic, today }: { mechanic: MechanicResource; today: string }) {
  const router = useRouter();
  const { pending, mutate } = useMutation();
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [newSkill, setNewSkill] = useState("");
  const [absence, setAbsence] = useState({ startsOn: today, endsOn: today, reason: "urlaub" as AbsenceReason });

  function saveSkills(skills: string[]) {
    mutate(() => saveMechanicSkillsAction(mechanic.id, skills), "Qualifikationen gespeichert.");
  }

  return (
    <article className="rounded-lg border bg-card p-4" aria-labelledby={`mech-${mechanic.id}`}>
      <header className="mb-3 flex items-center gap-2.5">
        <span
          className="flex size-9 items-center justify-center rounded-full text-xs font-bold text-white"
          style={{ backgroundColor: mechanic.colorHex }}
          aria-hidden
        >
          {mechanic.initials}
        </span>
        <h3 id={`mech-${mechanic.id}`} className="font-semibold">
          {mechanic.name}
        </h3>
      </header>

      <section className="mb-4">
        <h4 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Qualifikationen
        </h4>
        <div className="flex flex-wrap items-center gap-1.5">
          {mechanic.skills.map((skill) => (
            <Badge key={skill} variant="secondary" className="gap-1 pr-1">
              {skill}
              <button
                type="button"
                className="rounded-full p-0.5 hover:bg-background focus-visible:outline-2"
                aria-label={`${skill} entfernen`}
                disabled={pending}
                onClick={() => saveSkills(mechanic.skills.filter((s) => s !== skill))}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const skill = newSkill.trim();
              if (skill.length < 2) return;
              saveSkills([...mechanic.skills, skill]);
              setNewSkill("");
            }}
          >
            <Input
              value={newSkill}
              onChange={(e) => setNewSkill(e.target.value)}
              list="mechanic-skills"
              placeholder="hinzufügen"
              aria-label={`Qualifikation für ${mechanic.name} hinzufügen`}
              className="h-7 w-28 text-xs"
            />
            <Button type="submit" size="icon-sm" variant="ghost" aria-label="Hinzufügen" disabled={pending}>
              <Plus className="size-3.5" />
            </Button>
          </form>
        </div>
      </section>

      <section className="mb-4">
        <div className="mb-1.5 flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Arbeitszeiten
          </h4>
          <Button size="xs" variant="outline" className="gap-1" onClick={() => setScheduleOpen(true)}>
            <Clock className="size-3" />
            Bearbeiten
          </Button>
        </div>
        <p className="text-sm">{summarizeSchedule(mechanic.schedule)}</p>
      </section>

      <section>
        <h4 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Abwesenheiten
        </h4>
        {mechanic.absences.length === 0 ? (
          <p className="mb-2 text-sm text-muted-foreground">Keine geplant.</p>
        ) : (
          <ul className="mb-2 space-y-1">
            {mechanic.absences.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  <CalendarOff className="mr-1.5 inline size-3.5 text-muted-foreground" aria-hidden />
                  {formatRange(a.startsOn, a.endsOn)} · {ABSENCE_REASON_LABELS[a.reason]}
                  {a.note && <span className="text-muted-foreground"> ({a.note})</span>}
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Abwesenheit löschen"
                  disabled={pending}
                  onClick={() => mutate(() => removeAbsenceAction(a.id), "Abwesenheit gelöscht.")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            mutate(
              () => addAbsenceAction({ mechanicId: mechanic.id, ...absence }),
              "Abwesenheit eingetragen — betroffene Termine werden nicht mehr angeboten."
            );
          }}
        >
          <div className="space-y-1">
            <Label htmlFor={`abs-from-${mechanic.id}`} className="text-xs">Von</Label>
            <Input
              id={`abs-from-${mechanic.id}`}
              type="date"
              value={absence.startsOn}
              onChange={(e) => setAbsence((a) => ({ ...a, startsOn: e.target.value, endsOn: a.endsOn < e.target.value ? e.target.value : a.endsOn }))}
              className="h-8 w-36"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`abs-to-${mechanic.id}`} className="text-xs">Bis</Label>
            <Input
              id={`abs-to-${mechanic.id}`}
              type="date"
              value={absence.endsOn}
              min={absence.startsOn}
              onChange={(e) => setAbsence((a) => ({ ...a, endsOn: e.target.value }))}
              className="h-8 w-36"
            />
          </div>
          <Select value={absence.reason} onValueChange={(v) => setAbsence((a) => ({ ...a, reason: v as AbsenceReason }))}>
            <SelectTrigger className="h-8 w-32" aria-label="Grund">
              <SelectValue>{(v: AbsenceReason) => ABSENCE_REASON_LABELS[v]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ABSENCE_REASON_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            Eintragen
          </Button>
        </form>
      </section>

      <ScheduleEditor
        title={`Arbeitszeiten · ${mechanic.name}`}
        description="Termine werden nur innerhalb dieser Zeiten vergeben. Mittagspause = zwei Zeitfenster."
        initial={mechanic.schedule}
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        onSave={async (schedule) => {
          const result = await saveMechanicScheduleAction(mechanic.id, schedule);
          if (!result.ok) return result.message;
          toast.success("Arbeitszeiten gespeichert.");
          router.refresh();
          return null;
        }}
      />
    </article>
  );
}

// --- Arbeitsplätze -----------------------------------------------------------

function BaysPanel({ bays }: { bays: Bay[] }) {
  const { pending, mutate } = useMutation();
  const [name, setName] = useState("");
  const [bayType, setBayType] = useState<BayType>("hebebuehne");

  return (
    <div className="max-w-2xl">
      <ul className="mb-4 divide-y rounded-lg border">
        {bays.map((bay) => (
          <li key={bay.id} className={cn("flex items-center justify-between gap-3 p-3", !bay.active && "opacity-60")}>
            <div>
              <p className="font-medium">{bay.name}</p>
              <p className="text-xs text-muted-foreground">{BAY_TYPE_LABELS[bay.bayType]}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                mutate(
                  () => setBayActiveAction(bay.id, !bay.active),
                  bay.active ? `${bay.name} außer Betrieb genommen.` : `${bay.name} wieder verfügbar.`
                )
              }
            >
              {bay.active ? "Außer Betrieb nehmen" : "Wieder aktivieren"}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          mutate(() => addBayAction({ name, bayType }), "Arbeitsplatz angelegt.", () => setName(""));
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="bay-name" className="text-xs">Name</Label>
          <Input id="bay-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hebebühne 4" className="h-8 w-48" />
        </div>
        <Select value={bayType} onValueChange={(v) => setBayType(v as BayType)}>
          <SelectTrigger className="h-8 w-44" aria-label="Typ">
            <SelectValue>{(v: BayType) => BAY_TYPE_LABELS[v]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(BAY_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" size="sm" disabled={pending || name.trim().length < 2}>
          Hinzufügen
        </Button>
      </form>
    </div>
  );
}

// --- Öffnungszeiten ----------------------------------------------------------

function HoursPanel({ hours, closures, today }: { hours: WeekSchedule; closures: Closure[]; today: string }) {
  const router = useRouter();
  const { pending, mutate } = useMutation();
  const [editorOpen, setEditorOpen] = useState(false);
  const [closure, setClosure] = useState({ startsOn: today, endsOn: today, reason: "" });

  return (
    <div className="grid max-w-3xl gap-8">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">Öffnungszeiten</h3>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditorOpen(true)}>
            <Clock className="size-3.5" />
            Bearbeiten
          </Button>
        </div>
        <p className="text-sm">{summarizeSchedule(hours)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Gilt für Kalender, Online-Buchung und die Auskünfte des Assistenten.
        </p>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">Schließtage & Betriebsferien</h3>
        {closures.length === 0 ? (
          <p className="mb-3 text-sm text-muted-foreground">Keine geplant.</p>
        ) : (
          <ul className="mb-3 divide-y rounded-lg border">
            {closures.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  <span className="tabular-nums">{formatRange(c.startsOn, c.endsOn)}</span>
                  {c.reason && <span className="text-muted-foreground"> · {c.reason}</span>}
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Schließtag löschen"
                  disabled={pending}
                  onClick={() => mutate(() => removeClosureAction(c.id), "Schließtag gelöscht.")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            mutate(() => addClosureAction(closure), "Schließtag eingetragen.", () =>
              setClosure({ startsOn: today, endsOn: today, reason: "" })
            );
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="closure-from" className="text-xs">Von</Label>
            <Input id="closure-from" type="date" value={closure.startsOn} onChange={(e) => setClosure((c) => ({ ...c, startsOn: e.target.value, endsOn: c.endsOn < e.target.value ? e.target.value : c.endsOn }))} className="h-8 w-36" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="closure-to" className="text-xs">Bis</Label>
            <Input id="closure-to" type="date" min={closure.startsOn} value={closure.endsOn} onChange={(e) => setClosure((c) => ({ ...c, endsOn: e.target.value }))} className="h-8 w-36" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="closure-reason" className="text-xs">Grund</Label>
            <Input id="closure-reason" value={closure.reason} onChange={(e) => setClosure((c) => ({ ...c, reason: e.target.value }))} placeholder="Brückentag" className="h-8 w-44" />
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            Eintragen
          </Button>
        </form>
      </section>

      <ScheduleEditor
        title="Öffnungszeiten"
        description="Online-Termine werden nur innerhalb dieser Zeitfenster angeboten; Aufträge überspannen keine Pause."
        initial={hours}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        onSave={async (schedule) => {
          const result = await saveOpeningHoursAction(schedule);
          if (!result.ok) return result.message;
          toast.success("Öffnungszeiten gespeichert.");
          router.refresh();
          return null;
        }}
      />
    </div>
  );
}

export function ResourcesView({
  mechanics,
  bays,
  hours,
  closures,
  today,
}: {
  mechanics: MechanicResource[];
  bays: Bay[];
  hours: WeekSchedule;
  closures: Closure[];
  today: string;
}) {
  return (
    <div className="p-4 sm:p-6">
      <h1 className="font-heading text-2xl font-semibold">Ressourcen</h1>
      <p className="mb-4 max-w-prose text-sm text-muted-foreground">
        Mechaniker, Arbeitsplätze und Öffnungszeiten bestimmen, welche Termine frei sind.
        Doppelbuchungen schließt die Datenbank aus.
      </p>
      <datalist id="mechanic-skills">
        {SKILL_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <Tabs defaultValue="mechaniker">
        <TabsList>
          <TabsTrigger value="mechaniker">Mechaniker</TabsTrigger>
          <TabsTrigger value="arbeitsplaetze">Arbeitsplätze</TabsTrigger>
          <TabsTrigger value="zeiten">Öffnungszeiten</TabsTrigger>
        </TabsList>
        <TabsContent value="mechaniker" className="pt-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {mechanics.map((m) => (
              <MechanicCard key={m.id} mechanic={m} today={today} />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="arbeitsplaetze" className="pt-4">
          <BaysPanel bays={bays} />
        </TabsContent>
        <TabsContent value="zeiten" className="pt-4">
          <HoursPanel hours={hours} closures={closures} today={today} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
