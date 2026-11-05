"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { resetTemplateAction, saveTemplateAction } from "@/lib/actions/notifications";
import {
  DEFAULT_TEMPLATES,
  PLACEHOLDERS,
  INTERNAL_TEMPLATE_KEYS,
  TEMPLATE_KEYS,
  TEMPLATE_LABELS,
  TEMPLATE_PLACEHOLDERS,
  invalidPlaceholders,
  renderTemplate,
  type TemplateChannel,
  type TemplateKey,
  type TemplateLanguage,
  type TemplateVars,
} from "@/lib/notifications/templates";
import type { TemplateOverride } from "@/lib/repositories/notifications";
import { cn } from "@/lib/utils";

const SAMPLE: Record<TemplateLanguage, TemplateVars> = {
  de: {
    kunde: "Thomas Bergmann", werkstatt: "Autowerkstatt Nord", werkstatt_telefon: "0531 2345670",
    werkstatt_adresse: "Broitzemer Straße 12, 38118 Braunschweig", leistung: "Ölwechsel inkl. Filter",
    wochentag: "Donnerstag", datum: "29.10.2026", uhrzeit: "08:00", alter_termin: "Mittwoch, 28.10.2026, 14:00",
    fahrzeug: "VW Golf", kennzeichen: "BS-TB 412", storno_stunden: "24", termin_link: "https://werkplan.vercel.app/t/…",
    bewertungs_link: "https://werkplan.vercel.app/r/…", buchungs_link: "https://werkplan.vercel.app/r/…",
    hu_monat: "Dezember 2026", letzte_inspektion: "14.10.2025",
  },
  en: {
    kunde: "James Miller", werkstatt: "Autowerkstatt Nord", werkstatt_telefon: "0531 2345670",
    werkstatt_adresse: "Broitzemer Straße 12, 38118 Braunschweig", leistung: "Oil change incl. filter",
    wochentag: "Thursday", datum: "29/10/2026", uhrzeit: "08:00", alter_termin: "Wednesday, 28/10/2026, 14:00",
    fahrzeug: "Ford Focus", kennzeichen: "BS-JM 88", storno_stunden: "24", termin_link: "https://werkplan.vercel.app/t/…",
    bewertungs_link: "https://werkplan.vercel.app/r/…", buchungs_link: "https://werkplan.vercel.app/r/…",
    hu_monat: "December 2026", letzte_inspektion: "14/10/2025",
  },
};

/** GSM-7 vs. Unicode segment estimate, like a phone would count. */
function smsSegments(text: string) {
  const unicode = /[^\n\r !-~£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà€]/.test(text);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

export function TemplateEditor({ overrides, campaignsEnabled }: { overrides: TemplateOverride[]; campaignsEnabled: boolean }) {
  const router = useRouter();
  const keys = TEMPLATE_KEYS.filter((k) => (campaignsEnabled || !k.startsWith("campaign_")) && !INTERNAL_TEMPLATE_KEYS.includes(k));
  const [key, setKey] = useState<TemplateKey>(keys[0]);
  const [language, setLanguage] = useState<TemplateLanguage>("de");
  const [channel, setChannel] = useState<TemplateChannel>("email");
  const override = overrides.find((o) => o.key === key && o.language === language && o.channel === channel);
  const base = override ?? DEFAULT_TEMPLATES[key][language][channel];

  // Re-key the inputs when the selection changes so they show the stored text.
  const selection = `${key}:${language}:${channel}:${override?.updatedAt ?? "default"}`;
  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="Vorlagen">
        <label className="mb-1 block text-xs text-muted-foreground lg:hidden" htmlFor="tpl-select">Vorlage</label>
        <select
          id="tpl-select"
          value={key}
          onChange={(e) => setKey(e.target.value as TemplateKey)}
          className="h-9 w-full rounded-md border bg-background px-2 text-sm lg:hidden"
        >
          {keys.map((k) => <option key={k} value={k}>{TEMPLATE_LABELS[k]}</option>)}
        </select>
        <ul className="hidden space-y-0.5 lg:block">
          {keys.map((k) => {
            const changed = overrides.some((o) => o.key === k);
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => setKey(k)}
                  aria-current={k === key ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm",
                    k === key ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  {TEMPLATE_LABELS[k]}
                  {changed && <span className="size-1.5 rounded-full bg-primary" aria-label="angepasst" />}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Sprache"
            value={language}
            onChange={(v) => setLanguage(v as TemplateLanguage)}
            options={[{ value: "de", label: "Deutsch" }, { value: "en", label: "English" }]}
          />
          <Segmented
            label="Kanal"
            value={channel}
            onChange={(v) => setChannel(v as TemplateChannel)}
            options={[{ value: "email", label: "E-Mail" }, { value: "sms", label: "SMS / WhatsApp" }]}
          />
          {override ? <Badge>Angepasst</Badge> : <Badge variant="secondary">Standardtext</Badge>}
        </div>

        <Form
          key={selection}
          templateKey={key}
          language={language}
          channel={channel}
          initialSubject={base.subject}
          initialBody={base.body}
          isOverride={!!override}
          onSaved={() => router.refresh()}
        />

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Languages className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Kunden mit anderer Sprache (z. B. Türkisch, Russisch, Arabisch) erhalten den deutschen Text automatisch
          übersetzt – nur der Vorlagentext wird übersetzt, Kundendaten werden erst danach eingesetzt.
        </p>
      </div>
    </div>
  );
}

function Segmented({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[];
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded px-3 py-1 text-sm",
            o.value === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Form({ templateKey, language, channel, initialSubject, initialBody, isOverride, onSaved }: {
  templateKey: TemplateKey;
  language: TemplateLanguage;
  channel: TemplateChannel;
  initialSubject: string | null;
  initialBody: string;
  isOverride: boolean;
  onSaved: () => void;
}) {
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [body, setBody] = useState(initialBody);
  const [pending, start] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const unknown = useMemo(() => invalidPlaceholders(templateKey, `${subject} ${body}`), [templateKey, subject, body]);
  const preview = renderTemplate(body, SAMPLE[language]);
  const previewSubject = channel === "email" ? renderTemplate(subject, SAMPLE[language]) : null;
  const dirty = subject !== (initialSubject ?? "") || body !== initialBody;

  function insert(name: string) {
    const el = bodyRef.current;
    const token = `{{${name}}}`;
    if (!el) return setBody((b) => b + token);
    const { selectionStart: s, selectionEnd: e } = el;
    const next = body.slice(0, s) + token + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-3">
        {channel === "email" && (
          <div className="space-y-1.5">
            <Label htmlFor="tpl-subject">Betreff</Label>
            <Input id="tpl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="tpl-body">Text</Label>
          <Textarea
            id="tpl-body"
            ref={bodyRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={channel === "email" ? 16 : 5}
            className="font-mono text-[13px]"
          />
          {channel === "sms" && (
            <p className="text-xs text-muted-foreground">
              Beispiel: {preview.length} Zeichen · {smsSegments(preview)} SMS
            </p>
          )}
        </div>
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">Platzhalter einfügen</p>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_PLACEHOLDERS[templateKey].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => insert(p)}
                title={PLACEHOLDERS[p]}
                className="rounded border bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted"
              >
                {`{{${p}}}`}
              </button>
            ))}
          </div>
        </div>
        {unknown.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Nicht verfügbar in dieser Vorlage: {unknown.map((u) => `{{${u}}}`).join(", ")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={pending || !dirty || unknown.length > 0}
            onClick={() =>
              start(async () => {
                const r = await saveTemplateAction({ key: templateKey, channel, language, subject: channel === "email" ? subject : null, body });
                if (r.ok) {
                  toast.success("Vorlage gespeichert.");
                  onSaved();
                } else toast.error(r.message);
              })
            }
          >
            Speichern
          </Button>
          {isOverride && (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await resetTemplateAction(templateKey, channel, language);
                  if (r.ok) {
                    toast.success("Standardtext wiederhergestellt.");
                    onSaved();
                  } else toast.error(r.message);
                })
              }
            >
              Auf Standard zurücksetzen
            </Button>
          )}
        </div>
      </div>

      <section aria-label="Vorschau" className="rounded-lg border bg-muted/20 p-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Vorschau mit Beispieldaten</p>
        {previewSubject && <p className="mb-2 font-medium">{previewSubject}</p>}
        <p className="whitespace-pre-line break-words text-sm">{preview}</p>
      </section>
    </div>
  );
}
