"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScanLine } from "lucide-react";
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
import { confirmScanAction, scanRegistrationAction } from "@/lib/actions/documents";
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
  scanEnabled = false,
}: {
  vehicle: Vehicle | null;
  onOpenChange: (open: boolean) => void;
  scanEnabled?: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [scanning, startScan] = useTransition();
  const {
    register,
    setValue,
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
    if (result.ok && scanId) {
      await confirmScanAction(scanId, vehicle.id, {
        licensePlate: values.licensePlate, vin: values.vin || null, hsn: values.hsn || null, tsn: values.tsn || null,
        make: values.make, model: values.model, firstRegistration: values.firstRegistration || null,
      });
      setScanId(null);
    }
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
        {scanEnabled && (
          <div className="rounded-lg border border-dashed p-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Foto der Zulassungsbescheinigung"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                startScan(async () => {
                  const form = new FormData();
                  form.append("file", file);
                  const r = await scanRegistrationAction(form);
                  if (!r.ok) return void toast.error(r.message);
                  setScanId(r.data.scanId);
                  if (r.data.message) toast.warning(r.data.message);
                  const f = r.data.fields;
                  const set = (k: keyof VehicleValues, v: string | null | undefined) =>
                    v ? setValue(k, v, { shouldDirty: true, shouldValidate: true }) : undefined;
                  set("licensePlate", f.licensePlate);
                  set("vin", f.vin);
                  set("make", f.make);
                  set("model", f.model);
                  set("hsn", f.hsn);
                  set("tsn", f.tsn);
                  set("firstRegistration", f.firstRegistration);
                  set("nextHuDate", f.nextHuDate);
                  if (r.data.status === "extracted") toast.success("Daten übernommen – bitte prüfen und speichern.");
                });
              }}
            />
            <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={scanning} onClick={() => fileRef.current?.click()}>
              <ScanLine className="size-4" aria-hidden />
              {scanning ? "Wird gelesen…" : "Fahrzeugschein scannen"}
            </Button>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Foto von Teil I: Die KI liest FIN, HSN/TSN, Marke, Modell, Erstzulassung und Kennzeichen. Bitte vor dem
              Speichern prüfen. Das Bild wird nach der Aufbewahrungsfrist gelöscht.
            </p>
          </div>
        )}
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
