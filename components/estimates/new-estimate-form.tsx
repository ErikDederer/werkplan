"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createEstimateAction } from "@/lib/actions/estimates";

export function NewEstimateForm({ vehicles, aiEnabled }: { vehicles: { id: string; label: string }[]; aiEnabled: boolean }) {
  const router = useRouter();
  const [vehicleId, setVehicleId] = useState("");
  const [problem, setProblem] = useState("");
  const [useAi, setUseAi] = useState(aiEnabled);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createEstimateAction({ vehicleId: vehicleId || null, jobId: null, problem, useAi });
          if (!r.ok) return void toast.error(r.message);
          if (useAi && !r.data.aiUsed) toast.warning("Kein KI-Entwurf möglich – bitte Positionen selbst hinzufügen.");
          router.push(`/kostenvoranschlaege/${r.data.id}`);
        });
      }}
    >
      <h2 className="font-heading text-lg font-semibold">Neuer Kostenvoranschlag</h2>
      <div className="space-y-1.5">
        <Label htmlFor="kv-vehicle">Fahrzeug</Label>
        <select
          id="kv-vehicle"
          value={vehicleId}
          onChange={(e) => setVehicleId(e.target.value)}
          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        >
          <option value="">– ohne Fahrzeug –</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="kv-problem">Problembeschreibung</Label>
        <Textarea
          id="kv-problem"
          rows={3}
          value={problem}
          onChange={(e) => setProblem(e.target.value)}
          placeholder="z. B. Quietschen beim Bremsen, Lenkrad vibriert ab 100 km/h, Inspektion fällig"
        />
      </div>
      {aiEnabled && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={useAi} onCheckedChange={(v) => setUseAi(v === true)} />
          Positionen per KI aus dem Leistungskatalog vorschlagen
        </label>
      )}
      <Button type="submit" disabled={pending || (useAi && !problem.trim())} className="gap-2">
        {useAi && <Sparkles className="size-4" aria-hidden />}
        {pending ? (useAi ? "KI erstellt Entwurf…" : "Wird angelegt…") : "Anlegen"}
      </Button>
    </form>
  );
}
