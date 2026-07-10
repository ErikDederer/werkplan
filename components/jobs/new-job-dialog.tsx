"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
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
import { SERVICES } from "@/lib/domain/services";
import { SLOTS } from "@/lib/domain/slots";
import { todayISO } from "@/lib/domain/calendar";
import type { Mechanic } from "@/lib/repositories/types";
import { HsnTsnLookup } from "@/components/jobs/hsn-tsn-lookup";

export function NewJobDialog({ mechanics }: { mechanics: Mechanic[] }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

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
      serviceType: SERVICES[0].id,
      date: todayISO(),
      slot: SLOTS[0],
      mechanicId: "",
      notes: "",
    },
  });

  const hsn = watch("vehicleHsn") ?? "";
  const tsn = watch("vehicleTsn") ?? "";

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
              name="serviceType"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Leistung wählen">
                      {(value: string) => {
                        const s = SERVICES.find((s) => s.id === value);
                        return s ? `${s.label} · ${s.durationMinutes} Min.` : value;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICES.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.label} · {s.durationMinutes} Min.
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="date">Datum</Label>
              <Input id="date" type="date" {...register("date")} />
            </div>
            <div className="space-y-1.5">
              <Label>Uhrzeit</Label>
              <Controller
                control={control}
                name="slot"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Uhrzeit">
                        {(value: string) => `${value} Uhr`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {SLOTS.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s} Uhr
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Mechaniker</Label>
            <Controller
              control={control}
              name="mechanicId"
              render={({ field }) => (
                <Select
                  value={field.value || "unassigned"}
                  onValueChange={(v) =>
                    field.onChange(v === "unassigned" ? "" : v)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Nicht zugewiesen">
                      {(value: string) =>
                        mechanics.find((m) => m.id === value)?.name ??
                        "Nicht zugewiesen"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">
                      Nicht zugewiesen
                    </SelectItem>
                    {mechanics.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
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
