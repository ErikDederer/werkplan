"use client";

import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { saveServiceAction } from "@/lib/actions/master-data";
import {
  BAY_TYPE_LABELS,
  SERVICE_CATEGORY_LABELS,
  SKILL_SUGGESTIONS,
} from "@/lib/domain/labels";
import { serviceSchema, type ServiceValues } from "@/lib/validations/master-data";
import type { Service } from "@/lib/repositories/types";

const centsToInput = (cents: number | null) =>
  cents === null ? "" : String(cents / 100).replace(".", ",");

function defaults(service: Service | null): ServiceValues {
  return {
    nameDe: service?.nameDe ?? "",
    nameEn: service?.nameEn ?? "",
    descriptionDe: service?.descriptionDe ?? "",
    descriptionEn: service?.descriptionEn ?? "",
    category: service?.category ?? "wartung",
    durationMinutes: service?.durationMinutes ?? 60,
    bufferMinutes: service?.bufferMinutes ?? 10,
    priceMin: service ? centsToInput(service.priceMinCents) : "",
    priceMax: service ? centsToInput(service.priceMaxCents) : "",
    requiredBayType: service?.requiredBayType ?? "hebebuehne",
    requiredSkill: service?.requiredSkill ?? "",
    onlineBookable: service?.onlineBookable ?? true,
    active: service?.active ?? true,
  };
}

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null;
}

export function ServiceDialog({
  service,
  open,
  onOpenChange,
}: {
  /** null = create a new service */
  service: Service | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<ServiceValues>({
    resolver: zodResolver(serviceSchema),
    values: defaults(service),
  });

  async function onSubmit(values: ServiceValues) {
    const result = await saveServiceAction(service?.id ?? null, values);
    if (result.ok) {
      toast.success(service ? "Leistung gespeichert." : "Leistung angelegt.");
      onOpenChange(false);
      router.refresh();
    } else {
      toast.error(result.message);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{service ? "Leistung bearbeiten" : "Neue Leistung"}</DialogTitle>
          <DialogDescription>
            Dauer, Arbeitsplatz und Qualifikation bestimmen, welche Termine die
            Online-Buchung und der Assistent anbieten.
          </DialogDescription>
        </DialogHeader>

        <form id="service-form" onSubmit={handleSubmit(onSubmit)} className="grid gap-4 py-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="nameDe">Name (Deutsch)</Label>
              <Input id="nameDe" {...register("nameDe")} />
              <FieldError message={errors.nameDe?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nameEn">Name (Englisch)</Label>
              <Input id="nameEn" {...register("nameEn")} />
              <FieldError message={errors.nameEn?.message} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="descriptionDe">Beschreibung für Kunden</Label>
            <Textarea id="descriptionDe" rows={2} {...register("descriptionDe")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="descriptionEn">Beschreibung (Englisch)</Label>
            <Textarea id="descriptionEn" rows={2} {...register("descriptionEn")} />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Kategorie</Label>
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {(v: keyof typeof SERVICE_CATEGORY_LABELS) => SERVICE_CATEGORY_LABELS[v]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(SERVICE_CATEGORY_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="durationMinutes">Dauer (Min.)</Label>
              <Input id="durationMinutes" type="number" min={5} step={5} {...register("durationMinutes")} />
              <FieldError message={errors.durationMinutes?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bufferMinutes">Puffer (Min.)</Label>
              <Input id="bufferMinutes" type="number" min={0} step={5} {...register("bufferMinutes")} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="priceMin">Preis ab (€)</Label>
              <Input id="priceMin" inputMode="decimal" placeholder="89" {...register("priceMin")} />
              <FieldError message={errors.priceMin?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="priceMax">Preis bis (€, optional)</Label>
              <Input id="priceMax" inputMode="decimal" placeholder="139" {...register("priceMax")} />
              <FieldError message={errors.priceMax?.message} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Benötigter Arbeitsplatz</Label>
              <Controller
                control={control}
                name="requiredBayType"
                render={({ field }) => (
                  <Select
                    value={field.value || "none"}
                    onValueChange={(v) => field.onChange(v === "none" ? "" : v)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {(v: string) =>
                          v === "none" ? "Keiner" : BAY_TYPE_LABELS[v as keyof typeof BAY_TYPE_LABELS]
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Keiner</SelectItem>
                      {Object.entries(BAY_TYPE_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="requiredSkill">Qualifikation</Label>
              <Input
                id="requiredSkill"
                list="skill-suggestions"
                placeholder="leer = jeder Mechaniker"
                {...register("requiredSkill")}
              />
              <datalist id="skill-suggestions">
                {SKILL_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <Controller
              control={control}
              name="onlineBookable"
              render={({ field }) => (
                <Label className="flex items-center gap-2 font-normal">
                  <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                  Online buchbar
                </Label>
              )}
            />
            <Controller
              control={control}
              name="active"
              render={({ field }) => (
                <Label className="flex items-center gap-2 font-normal">
                  <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                  Aktiv
                </Label>
              )}
            />
          </div>
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button type="submit" form="service-form" disabled={isSubmitting}>
            {isSubmitting ? "Wird gespeichert…" : "Speichern"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
