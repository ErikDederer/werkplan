"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ClipboardCheck, ExternalLink, Mic, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge } from "@/components/status/status-badge";
import { languageLabel } from "@/components/ai/transcript";
import {
  getJobInspectionAction,
  regenerateFindingTextAction,
  sendApprovalAction,
  updateFindingAction,
  type JobInspection,
} from "@/lib/actions/inspection";
import type { FindingView } from "@/lib/inspection/service";
import { cn } from "@/lib/utils";

const URGENCY = {
  red: { label: "Dringend", dot: "bg-red-600" },
  yellow: { label: "Bald", dot: "bg-amber-500" },
  green: { label: "OK / Hinweis", dot: "bg-emerald-600" },
} as const;

const STATUS: Record<FindingView["status"], { label: string; tone: "good" | "warning" | "critical" | "neutral" }> = {
  draft: { label: "Zu prüfen", tone: "warning" },
  sent: { label: "Beim Kunden", tone: "neutral" },
  approved: { label: "Freigegeben", tone: "good" },
  declined: { label: "Abgelehnt", tone: "critical" },
  withdrawn: { label: "Nicht senden", tone: "neutral" },
};

const euro = (cents: number | null) => (cents === null ? "" : String(Math.round(cents / 100)));
const cents = (value: string) => (value.trim() === "" ? null : Math.round(Number(value.replace(",", ".")) * 100));
const time = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Job drawer: findings from the inspection (mobile app), review and approval link. */
export function JobFindings({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [data, setData] = useState<JobInspection | null>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const load = useCallback(() => {
    start(async () => {
      const r = await getJobInspectionAction(jobId);
      if (!r.ok) return void toast.error(r.message);
      setData(r.data);
      setSelected(new Set(r.data.findings.filter((f) => f.status === "draft").map((f) => f.id)));
    });
  }, [jobId]);

  useEffect(() => {
    load();
  }, [load]);

  // AI text and transcript arrive a few seconds after the mechanic saved.
  const processing = data?.findings.some((f) => f.aiStatus === "pending") || data?.voiceNotes.some((v) => v.status === "pending");
  useEffect(() => {
    if (!processing) return;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [processing, load]);

  if (!data?.enabled) return null;
  const { findings } = data;
  const drafts = findings.filter((f) => f.status === "draft");
  const openCount = drafts.length;

  function send() {
    start(async () => {
      const r = await sendApprovalAction(jobId, [...selected]);
      if (r.ok) {
        toast.success(`${r.data.sent} Position(en) an den Kunden geschickt.`);
        load();
        router.refresh();
      } else toast.error(r.message);
    });
  }

  return (
    <section className="rounded-lg border">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-sm font-medium"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="flex items-center gap-2">
          <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden />
          Befunde &amp; Freigaben
          {findings.length > 0 && <span className="text-muted-foreground">({findings.length})</span>}
          {openCount > 0 && <StatusBadge tone="warning" label={`${openCount} zu prüfen`} />}
        </span>
        <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} aria-hidden />
      </button>
      {open && (
        <div className="space-y-4 border-t px-3 py-3">
          {findings.length === 0 && data.voiceNotes.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Noch keine Befunde. Mechaniker erfassen sie in der App im Auftrag („Befund hinzufügen“).
            </p>
          )}
          <ol className="space-y-4">
            {findings.map((f) => (
              <FindingCard
                key={`${f.id}|${f.aiStatus}|${f.status}`}
                finding={f}
                data={data}
                checked={selected.has(f.id)}
                onCheck={(v) => {
                  const next = new Set(selected);
                  if (v) next.add(f.id);
                  else next.delete(f.id);
                  setSelected(next);
                }}
                onChanged={load}
              />
            ))}
          </ol>

          {drafts.length > 0 && (
            <Button className="w-full gap-2" disabled={pending || selected.size === 0} onClick={send}>
              <Send className="size-4" aria-hidden />
              Freigabe beim Kunden anfordern ({[...selected].filter((id) => drafts.some((d) => d.id === id)).length})
            </Button>
          )}
          {data.approvalUrl && (
            <a
              href={data.approvalUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              Kundenansicht öffnen (Vorschau)
            </a>
          )}

          {data.voiceNotes.length > 0 && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Mic className="size-4 text-muted-foreground" aria-hidden />
                Sprachnotizen
              </p>
              <ul className="space-y-2">
                {data.voiceNotes.map((v) => (
                  <li key={v.id} className="space-y-1 rounded-md bg-muted/40 p-2 text-sm">
                    <p className="text-xs text-muted-foreground">
                      {time(v.createdAt)}
                      {v.durationSeconds ? ` · ${v.durationSeconds} s` : ""}
                      {v.transcriptSimulated ? " · Transkription simuliert" : ""}
                    </p>
                    {v.status === "pending" && <p className="text-muted-foreground">Wird transkribiert…</p>}
                    {v.summaryDe && <p>{v.summaryDe}</p>}
                    {v.transcript && (
                      <details>
                        <summary className="cursor-pointer text-xs text-muted-foreground">Wortlaut</summary>
                        <p dir="auto" className="mt-1 text-xs">{v.transcript}</p>
                      </details>
                    )}
                    {v.audioUrl && <audio controls preload="none" src={v.audioUrl} className="h-8 w-full" />}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function FindingCard({
  finding: f,
  data,
  checked,
  onCheck,
  onChanged,
}: {
  finding: FindingView;
  data: JobInspection;
  checked: boolean;
  onCheck: (v: boolean) => void;
  onChanged: () => void;
}) {
  const editable = f.status === "draft" || f.status === "withdrawn";
  const [text, setText] = useState(f.customerText ?? "");
  const [textDe, setTextDe] = useState(f.customerTextDe ?? "");
  const [title, setTitle] = useState(f.titleDe ?? "");
  const [min, setMin] = useState(euro(f.priceMinCents));
  const [max, setMax] = useState(euro(f.priceMaxCents));
  const [pending, start] = useTransition();
  const dirty =
    text !== (f.customerText ?? "") || textDe !== (f.customerTextDe ?? "") || title !== (f.titleDe ?? "") ||
    min !== euro(f.priceMinCents) || max !== euro(f.priceMaxCents);

  function save(extra: Parameters<typeof updateFindingAction>[1] = {}) {
    start(async () => {
      const r = await updateFindingAction(f.id, {
        titleDe: title || null,
        customerText: text || null,
        customerTextDe: textDe || null,
        priceMinCents: cents(min),
        priceMaxCents: cents(max),
        ...extra,
      });
      if (r.ok) {
        toast.success("Gespeichert.");
        onChanged();
      } else toast.error(r.message);
    });
  }

  return (
    <li className="space-y-2 rounded-md border p-3">
      <div className="flex items-start gap-2">
        {f.status === "draft" && (
          <Checkbox
            checked={checked}
            onCheckedChange={(v) => onCheck(v === true)}
            aria-label="Beim Kunden anfragen"
            className="mt-0.5"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className={cn("size-2.5 rounded-full", URGENCY[f.urgency].dot)} aria-hidden />
            <span className="sr-only">Dringlichkeit:</span>
            {URGENCY[f.urgency].label}
            <StatusBadge tone={STATUS[f.status].tone} label={STATUS[f.status].label} />
          </p>
          <p className="text-xs text-muted-foreground">
            {time(f.createdAt)}
            {f.decidedAt ? ` · entschieden ${time(f.decidedAt)}` : f.sentAt ? ` · gesendet ${time(f.sentAt)}` : ""}
          </p>
        </div>
      </div>

      {f.photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {f.photos.map((p, i) =>
            p.url ? (
              <a key={p.path} href={p.url} target="_blank" rel="noreferrer" className="shrink-0">
                {/* Signed short-lived URL; not optimizable by next/image. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Befundfoto ${i + 1}`} className="h-20 w-28 rounded border object-cover" />
              </a>
            ) : null
          )}
        </div>
      )}

      {(f.note || f.transcript) && (
        <div className="rounded bg-muted/40 px-2 py-1.5 text-xs">
          <span className="font-medium">Mechaniker: </span>
          <span dir="auto">{[f.note, f.transcript].filter(Boolean).join(" · ")}</span>
          {f.transcriptSimulated && <span className="ml-1 text-muted-foreground">(Transkription simuliert)</span>}
          {f.voiceUrl && <audio controls preload="none" src={f.voiceUrl} className="mt-1 h-8 w-full" />}
        </div>
      )}

      {f.aiStatus === "pending" ? (
        <p className="text-sm text-muted-foreground">KI schreibt den Text für den Kunden…</p>
      ) : (
        <div className="space-y-2">
          <label className="block text-xs font-medium" htmlFor={`title-${f.id}`}>Kurzbezeichnung (intern)</label>
          <input
            id={`title-${f.id}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={!editable}
            className="h-8 w-full rounded-md border bg-background px-2 text-sm"
          />
          <label className="block text-xs font-medium" htmlFor={`text-${f.id}`}>
            Text für den Kunden ({languageLabel(f.customerLanguage)})
            {f.aiStatus === "offline" && <span className="font-normal text-muted-foreground"> – KI nicht verbunden, bitte selbst schreiben</span>}
          </label>
          <Textarea id={`text-${f.id}`} dir="auto" value={text} onChange={(e) => setText(e.target.value)} disabled={!editable} rows={3} />
          {f.customerLanguage !== "de" && (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">Deutsche Fassung zur Kontrolle</summary>
              <Textarea value={textDe} onChange={(e) => setTextDe(e.target.value)} disabled={!editable} rows={3} className="mt-1" />
            </details>
          )}
          <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2">
            <div>
              <label className="block text-xs font-medium" htmlFor={`svc-${f.id}`}>Leistung aus dem Katalog</label>
              <select
                id={`svc-${f.id}`}
                className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                value={f.serviceId ?? ""}
                disabled={!editable || pending}
                onChange={(e) => save({ serviceId: e.target.value || null, priceMinCents: undefined, priceMaxCents: undefined })}
              >
                <option value="">– keine (nur Hinweis) –</option>
                {data.catalog.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium" htmlFor={`min-${f.id}`}>ab €</label>
              <input id={`min-${f.id}`} inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} disabled={!editable} className="h-8 w-20 rounded-md border bg-background px-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium" htmlFor={`max-${f.id}`}>bis €</label>
              <input id={`max-${f.id}`} inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} disabled={!editable} className="h-8 w-20 rounded-md border bg-background px-2 text-sm" />
            </div>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!dirty || pending} onClick={() => save()}>Speichern</Button>
              {data.aiEnabled && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await regenerateFindingTextAction(f.id);
                      if (r.ok) onChanged();
                      else toast.error(r.message);
                    })
                  }
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  KI-Text neu
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => save({ withdrawn: f.status !== "withdrawn" })}>
                {f.status === "withdrawn" ? "Doch senden" : "Nicht senden"}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
