"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Bot, Phone, PhoneOff, Send, User, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Line = { role: "caller" | "agent" | "system"; text: string; voice?: string };
type Reply = { say: string; language: string; action: "listen" | "hangup" | "transfer"; transferTo?: string; callRowId: string | null; voice: { voice: string; locale: string } };

const EXAMPLES = [
  "Hallo, meine Bremsen quietschen. Haben Sie morgen Vormittag Zeit?",
  "Merhaba, randevumu değiştirmek istiyorum. Plakam BS-TB 412.",
  "Здравствуйте, сколько стоит замена масла?",
  "Silav, ez dixwazim randevûyekê bigirim.",
  "Ich möchte bitte mit einem Mitarbeiter sprechen.",
];

/**
 * Text simulator for the phone agent: posts to the mock voice provider,
 * which runs exactly the same call flow as the Twilio webhook (greeting,
 * tools, language fallback, transfer, summary). Speech is typed instead
 * of spoken; the panel shows which voice would read each answer.
 */
export function CallSimulator({ defaultFrom }: { defaultFrom: string }) {
  const [from, setFrom] = useState(defaultFrom);
  const [callId, setCallId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [callRowId, setCallRowId] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  async function post(payload: Record<string, unknown>): Promise<Reply | null> {
    setBusy(true);
    try {
      const res = await fetch("/api/phone/v1/mock/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as Reply;
    } catch {
      setLines((l) => [...l, { role: "system", text: "Fehler bei der Verbindung zum Assistenten." }]);
      return null;
    } finally {
      setBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    }
  }

  function handle(reply: Reply | null) {
    if (!reply) return;
    if (reply.callRowId) setCallRowId(reply.callRowId);
    const next: Line[] = [];
    if (reply.say) next.push({ role: "agent", text: reply.say, voice: `${reply.voice.voice} (${reply.voice.locale})` });
    if (reply.action === "transfer") next.push({ role: "system", text: `Weiterleitung an ${reply.transferTo} – Anruf beendet.` });
    if (reply.action === "hangup") next.push({ role: "system", text: "Der Assistent hat aufgelegt." });
    if (reply.action !== "listen") setEnded(true);
    setLines((l) => [...l, ...next]);
  }

  async function start() {
    const id = crypto.randomUUID();
    setCallId(id);
    setEnded(false);
    setCallRowId(null);
    setLines([{ role: "system", text: `Eingehender Anruf von ${from || "unterdrückter Nummer"}…` }]);
    handle(await post({ type: "start", callId: id, from: from || null }));
  }

  async function say(value: string) {
    if (!callId || ended || busy) return;
    setLines((l) => [...l, { role: "caller", text: value || "(Stille)" }]);
    setText("");
    handle(await post({ type: "speech", callId, text: value || null }));
  }

  async function hangup() {
    if (!callId) return;
    setLines((l) => [...l, { role: "system", text: "Anrufer hat aufgelegt." }]);
    setEnded(true);
    await post({ type: "hangup", callId });
  }

  const active = callId && !ended;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <section aria-label="Gespräch" className="flex min-h-[28rem] flex-col rounded-lg border">
        <ol className="flex-1 space-y-2 overflow-y-auto p-4" aria-live="polite">
          {lines.length === 0 && (
            <li className="text-sm text-muted-foreground">
              Starten Sie einen Anruf. Der Simulator nutzt denselben Ablauf wie ein echter Anruf über Twilio – nur mit Text
              statt Sprache. Buchungen landen wirklich im Kalender, SMS im Postausgang (simuliert).
            </li>
          )}
          {lines.map((l, i) =>
            l.role === "system" ? (
              <li key={i} className="text-center text-xs text-muted-foreground">{l.text}</li>
            ) : (
              <li key={i} className={cn("flex gap-2", l.role === "caller" && "flex-row-reverse")}>
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden>
                  {l.role === "caller" ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
                </span>
                <div className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", l.role === "caller" ? "bg-primary text-primary-foreground" : "bg-muted")}>
                  <span className="sr-only">{l.role === "caller" ? "Anrufer: " : "Assistent: "}</span>
                  <span dir="auto">{l.text}</span>
                  {l.voice && (
                    <span className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Volume2 className="size-3" aria-hidden /> {l.voice}
                    </span>
                  )}
                </div>
              </li>
            )
          )}
          {busy && <li className="text-xs text-muted-foreground">Assistent antwortet…</li>}
          <div ref={endRef} />
        </ol>
        <form
          className="flex gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            say(text.trim());
          }}
        >
          <Label htmlFor="sim-text" className="sr-only">Was der Anrufer sagt</Label>
          <Input id="sim-text" dir="auto" value={text} onChange={(e) => setText(e.target.value)} disabled={!active || busy} placeholder={active ? "Was der Anrufer sagt…" : "Erst Anruf starten"} />
          <Button type="submit" size="icon" disabled={!active || busy} aria-label="Sagen">
            <Send className="size-4" aria-hidden />
          </Button>
        </form>
      </section>

      <aside className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="sim-from">Anrufernummer</Label>
          <Input id="sim-from" value={from} onChange={(e) => setFrom(e.target.value)} disabled={!!active} />
          <p className="text-xs text-muted-foreground">Eine Nummer aus dem Kundenstamm erlaubt das Verschieben bestehender Termine.</p>
        </div>
        {active ? (
          <Button variant="destructive" className="w-full gap-2" onClick={hangup} disabled={busy}>
            <PhoneOff className="size-4" aria-hidden /> Auflegen
          </Button>
        ) : (
          <Button className="w-full gap-2" onClick={start} disabled={busy}>
            <Phone className="size-4" aria-hidden /> Anruf starten
          </Button>
        )}
        <div className="space-y-1">
          <p className="text-sm font-medium">Beispielsätze</p>
          {EXAMPLES.map((e) => (
            <button key={e} type="button" disabled={!active || busy} onClick={() => say(e)} className="block w-full rounded-md border px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50" dir="auto">
              {e}
            </button>
          ))}
          <button type="button" disabled={!active || busy} onClick={() => say("")} className="block w-full rounded-md border px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50">
            (Stille – nichts sagen)
          </button>
        </div>
        {ended && callRowId && (
          <Link href={`/telefon/${callRowId}`} className="block text-sm text-primary underline-offset-4 hover:underline">
            Zusammenfassung und Transkript ansehen
          </Link>
        )}
      </aside>
    </div>
  );
}
