"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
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
import { Label } from "@/components/ui/label";
import { saveVehicleAction } from "@/lib/actions/master-data";
import { vehicleSchema, type VehicleValues } from "@/lib/validations/master-data";
import type { Vehicle } from "@/lib/repositories/customers";

const FIELDS: { name: keyof VehicleValues; label: string; type?: string; placeholder?: string; inputMode?: "numeric" }[] = [
  { name: "licensePlate", label: "Kennzeichen", placeholder: "BS-AB 123" },
  { name: "vin", label: "FIN (Fahrzeug-Identnummer)", placeholder: "17 Zeichen" },
  { name: "make", label: "Marke" },
  { name: "model", label: "Modell" },
  { name: "hsn", label: "HSN (Feld 2.1)", inputMode: "numeric" },
  { name: "tsn", label: "TSN (Feld 2.2)" },
  { name: "modelYear", label: "Baujahr", inputMode: "numeric" },
  { name: "firstRegistration", label: "Erstzulassung", type: "date" },
  { name: "nextHuDate", label: "Nächste HU", type: "date" },
  { name: "mileageKm", label: "Kilometerstand", inputMode: "numeric" },
];

export function VehicleDialog({
  vehicle,
  onOpenChange,
}: {
  vehicle: Vehicle | null;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VehicleValues>({
    resolver: zodResolver(vehicleSchema),
    values: {
      licensePlate: vehicle?.licensePlate ?? "",
      vin: vehicle?.vin ?? "",
      make: vehicle?.make ?? "",
      model: vehicle?.model ?? "",
      hsn: vehicle?.hsn ?? "",
      tsn: vehicle?.tsn ?? "",
      modelYear: vehicle?.modelYear ? String(vehicle.modelYear) : "",
      firstRegistration: vehicle?.firstRegistration ?? "",
      nextHuDate: vehicle?.nextHuDate ?? "",
      mileageKm: vehicle?.mileageKm != null ? String(vehicle.mileageKm) : "",
    },
  });

  async function onSubmit(values: VehicleValues) {
    if (!vehicle) return;
    const result = await saveVehicleAction(vehicle.id, values);
    if (result.ok) {
      toast.success("Fahrzeug gespeichert.");
      onOpenChange(false);
      router.refresh();
    } else {
      toast.error(result.message);
    }
  }

  return (
    <Dialog open={!!vehicle} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Fahrzeug bearbeiten</DialogTitle>
          <DialogDescription>
            Daten aus der Zulassungsbescheinigung Teil I. Die nächste HU steuert die
            HU-Erinnerungen.
          </DialogDescription>
        </DialogHeader>
        <form id="vehicle-form" onSubmit={handleSubmit(onSubmit)} className="grid gap-3 py-2 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.name} className={f.name === "vin" ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
              <Label htmlFor={`v-${f.name}`}>{f.label}</Label>
              <Input
                id={`v-${f.name}`}
                type={f.type ?? "text"}
                inputMode={f.inputMode}
                placeholder={f.placeholder}
                className={f.name === "vin" ? "font-mono uppercase" : undefined}
                {...register(f.name)}
              />
              {errors[f.name] && <p className="text-xs text-destructive">{errors[f.name]?.message}</p>}
            </div>
          ))}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button type="submit" form="vehicle-form" disabled={isSubmitting}>
            {isSubmitting ? "Wird gespeichert…" : "Speichern"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
