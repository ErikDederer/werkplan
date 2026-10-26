"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { newJobSchema, type NewJobValues } from "@/lib/validations/job";
import { createJobAction } from "@/lib/actions/jobs";
import { getFreeSlotsAction } from "@/lib/actions/scheduling";
import { formatDayLabel, todayISO } from "@/lib/domain/calendar";
import type {
  Mechanic,
  Service,
  SlotSuggestion,
} from "@/lib/repositories/types";
import { HsnTsnLookup } from "@/components/jobs/hsn-tsn-lookup";

export function NewJobDialog({
  mechanics,
  services,
}: {
  mechanics: Mechanic[];
  services: Service[];
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [slots, setSlots] = useState<SlotSuggestion[]>([]);
  const [nextSlot, setNextSlot] = useState<SlotSuggestion | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [loadingSlots, startLoadingSlots] = useTransition();

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<NewJobValues>({
    resolver: zodResolver(newJobSchema),
    defaultValues: {
      customerName: "",
      customerPhone: "",
      vehicleMake: "",
      vehicleModel: "",
      vehicleHsn: "",
      vehicleTsn: "",
      mileageKm: "",
      licensePlate: "",
      serviceId: services[0]?.id ?? "",
      date: todayISO(),
      startsAt: "",
      mechanicId: "",
      notes: "",
    },
  });

  const hsn = watch("vehicleHsn") ?? "";
  const tsn = watch("vehicleTsn") ?? "";
  const serviceId = watch("serviceId");
  const date = watch("date");
  const startsAt = watch("startsAt");
  const chosenSlot = slots.find((s) => s.startsAt === startsAt);
  const freeMechanics = chosenSlot
    ? mechanics.filter((m) => chosenSlot.mechanicIds.includes(m.id))
    : [];

  // Ask the slot engine whenever service or day changes while open.
  useEffect(() => {
    if (!open || !serviceId || !date) return;
    startLoadingSlots(async () => {
      const result = await getFreeSlotsAction(serviceId, date);
      setValue("startsAt", "");
      setValue("mechanicId", "");
      if (result.ok) {
        setSlots(result.data.slots);
        setNextSlot(result.data.next);
        setSlotError(null);
      } else {
        setSlots([]);
        setNextSlot(null);
        setSlotError(result.message);
      }
    });
  }, [open, serviceId, date, setValue]);

  async function onSubmit(values: NewJobValues) {
    const result = await createJobAction(values);
    if (result.ok) {
      toast.success("Auftrag wurde angelegt.");
      setOpen(false);
      reset();
      router.refresh();
    } else {
      toast.error(result.message);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button size="sm" className="gap-1.5">
            <Plus className="size-4" />
            Neuer Auftrag
          </Button>
        }
      />
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Neuer Auftrag</DialogTitle>
          <DialogDescription>
            Legen Sie einen Auftrag manuell an, z. B. für einen Anruf oder
            Laufkunden.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="grid gap-4 py-2"
          id="new-job-form"
        >
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="customerName">Kunde</Label>
              <Input id="customerName" {...register("customerName")} />
              {errors.customerName && (
                <p className="text-xs text-destructive">
                  {errors.customerName.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="customerPhone">Telefon</Label>
              <Input id="customerPhone" {...register("customerPhone")} />
              {errors.customerPhone && (
                <p className="text-xs text-destructive">
                  {errors.customerPhone.message}
                </p>
              )}
            </div>
          </div>

          <HsnTsnLookup
            hsn={hsn}
            tsn={tsn}
            onHsnChange={(v) => setValue("vehicleHsn", v)}
            onTsnChange={(v) => setValue("vehicleTsn", v)}
            onDecoded={(result) => {
              setValue("vehicleMake", result.make);
              setValue("vehicleModel", result.model);
            }}
          />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="vehicleMake">Marke</Label>
              <Input id="vehicleMake" {...register("vehicleMake")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vehicleModel">Modell</Label>
              <Input id="vehicleModel" {...register("vehicleModel")} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="licensePlate">Kennzeichen</Label>
              <Input
                id="licensePlate"
                placeholder="BS-AB 123"
                {...register("licensePlate")}
              />
              {errors.licensePlate && (
                <p className="text-xs text-destructive">
                  {errors.licensePlate.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mileageKm">Kilometerstand</Label>
              <Input
                id="mileageKm"
                inputMode="numeric"
                placeholder="km"
                {...register("mileageKm")}
              />
              {errors.mileageKm && (
                <p className="text-xs text-destructive">
                  {errors.mileageKm.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Leistung</Label>
            <Controller
              control={control}
              name="serviceId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Leistung wählen">
                      {(value: string) => {
                        const s = services.find((s) => s.id === value);
                        return s ? `${s.nameDe} · ${s.durationMinutes} Min.` : value;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.nameDe} · {s.durationMinutes} Min.
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.serviceId && (
              <p className="text-xs text-destructive">
                {errors.serviceId.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="date">Datum</Label>
              <Input id="date" type="date" {...register("date")} />
            </div>
            <div className="space-y-1.5">
              <Label>Freier Termin</Label>
              <Controller
                control={control}
                name="startsAt"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      setValue("mechanicId", "");
                    }}
                    disabled={loadingSlots || slots.length === 0}
                  >
                    <SelectTrigger className="w-full" aria-busy={loadingSlots}>
                      <SelectValue
                        placeholder={
                          loadingSlots
                            ? "Wird geprüft…"
                            : slots.length
                              ? "Uhrzeit wählen"
                              : "Keine freien Termine"
                        }
                      >
                        {(value: string) => {
                          const s = slots.find((s) => s.startsAt === value);
                          return s ? `${s.time} Uhr` : "";
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {slots.map((s) => (
                        <SelectItem key={s.startsAt} value={s.startsAt}>
                          {s.time} Uhr · {s.mechanicIds.length} frei
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          {!loadingSlots && slots.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2 text-sm">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <CalendarClock className="size-4" aria-hidden />
                {slotError ??
                  (nextSlot
                    ? `Nächster freier Termin: ${formatDayLabel(nextSlot.date)}, ${nextSlot.time} Uhr`
                    : "In den nächsten zwei Wochen ist nichts frei.")}
              </span>
              {nextSlot && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setValue("date", nextSlot.date)}
                >
                  Übernehmen
                </Button>
              )}
            </div>
          )}
          {errors.startsAt && (
            <p className="-mt-2 text-xs text-destructive">
              {errors.startsAt.message}
            </p>
          )}

          <div className="space-y-1.5">
            <Label>Mechaniker</Label>
            <Controller
              control={control}
              name="mechanicId"
              render={({ field }) => (
                <Select
                  value={field.value || "auto"}
                  onValueChange={(v) => field.onChange(v === "auto" ? "" : v)}
                  disabled={!chosenSlot}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Automatisch zuweisen">
                      {(value: string) =>
                        mechanics.find((m) => m.id === value)?.name ??
                        "Automatisch (geringste Auslastung)"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">
                      Automatisch (geringste Auslastung)
                    </SelectItem>
                    {freeMechanics.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <p className="text-xs text-muted-foreground">
              Hebebühne bzw. Arbeitsplatz wird passend zur Leistung reserviert.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notes">Notizen</Label>
            <Textarea id="notes" rows={2} {...register("notes")} />
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
          >
            Abbrechen
          </Button>
          <Button type="submit" form="new-job-form" disabled={isSubmitting}>
            {isSubmitting ? "Wird angelegt…" : "Auftrag anlegen"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
