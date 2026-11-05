"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { savePhoneSettingsAction } from "@/lib/actions/phone";
import type { PhoneSettings } from "@/lib/domain/workshop-settings";

const MODES: { value: PhoneSettings["answerMode"]; label: string; text: string }[] = [
  { value: "outside_hours", label: "Nur außerhalb der Öffnungszeiten", text: "Während der Öffnungszeiten wird sofort an die Weiterleitungsnummer verbunden." },
  { value: "overflow", label: "Wenn besetzt oder niemand abnimmt", text: "Ihre Telefonanlage leitet bei besetzt/keine Antwort an den Assistenten weiter." },
  { value: "always", label: "Immer", text: "Der Assistent nimmt jeden Anruf an und verbindet bei Bedarf." },
];

export function PhoneSettingsForm({ initial, voiceConfigured }: { initial: PhoneSettings; voiceConfigured: boolean }) {
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof PhoneSettings>(k: K, v: PhoneSettings[K]) => setS({ ...s, [k]: v });

  return (
    <form
      className="max-w-2xl space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePhoneSettingsAction(s);
          if (r.ok) toast.success("Einstellungen gespeichert.");
          else toast.error(r.message);
        });
      }}
    >
      <p className="rounded-lg border px-4 py-3 text-sm">
        Sprachanbieter: {voiceConfigured ? "Twilio (live)" : "nicht verbunden – Anrufe laufen nur im Simulator"}.
        {" "}Webhook für die Twilio-Nummer: <code className="text-xs">/api/phone/v1/twilio/voice</code>, Status-Callback{" "}
        <code className="text-xs">/api/phone/v1/twilio/status</code>.
      </p>
      <label className="flex items-center gap-2 text-sm font-medium">
        <Checkbox checked={s.enabled} onCheckedChange={(v) => set("enabled", v === true)} />
        Telefonassistent aktiv
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Wann nimmt der Assistent ab?</legend>
        {MODES.map((m) => (
          <label key={m.value} className="flex items-start gap-2 text-sm">
            <input type="radio" name="mode" className="mt-1" checked={s.answerMode === m.value} onChange={() => set("answerMode", m.value)} />
            <span>
              <span className="block">{m.label}</span>
              <span className="block text-xs text-muted-foreground">{m.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ph-transfer">Weiterleitung an (Team)</Label>
          <Input id="ph-transfer" inputMode="tel" placeholder="+49 531 …" value={s.transferNumber} onChange={(e) => set("transferNumber", e.target.value)} />
          <p className="text-xs text-muted-foreground">Leer: der Assistent nimmt eine Nachricht auf statt zu verbinden.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ph-number">Rufnummer des Assistenten</Label>
          <Input id="ph-number" inputMode="tel" placeholder="+49 531 …" value={s.number} onChange={(e) => set("number", e.target.value)} />
          <p className="text-xs text-muted-foreground">Die Twilio-Nummer, auf die Anrufe weitergeleitet werden.</p>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ph-greet-de">Begrüßung (Deutsch)</Label>
        <Textarea id="ph-greet-de" rows={2} value={s.greetingDe} onChange={(e) => set("greetingDe", e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ph-greet-en">Begrüßung (Englisch, folgt der deutschen)</Label>
        <Textarea id="ph-greet-en" rows={2} value={s.greetingEn} onChange={(e) => set("greetingEn", e.target.value)} />
        <p className="text-xs text-muted-foreground">Die Begrüßung muss sagen, dass hier eine KI spricht (EU AI Act).</p>
      </div>
      <div className="max-w-40 space-y-1.5">
        <Label htmlFor="ph-max">Max. Gesprächsdauer (Min.)</Label>
        <Input id="ph-max" type="number" min={2} max={30} value={s.maxCallMinutes} onChange={(e) => set("maxCallMinutes", Number(e.target.value))} />
      </div>
      <Button type="submit" disabled={pending}>Speichern</Button>
    </form>
  );
}
