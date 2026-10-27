import { Bot, User } from "lucide-react";
import { LANGUAGE_LABELS } from "@/lib/domain/labels";
import { cn } from "@/lib/utils";
import type { TranscriptEntry } from "@/lib/ai/chat-service";

/**
 * Original chat transcript in the customer's language. dir="auto" lets
 * each bubble render right-to-left when it contains Arabic or Persian.
 */
export function Transcript({ entries }: { entries: TranscriptEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">Kein Verlauf gespeichert.</p>;
  }
  return (
    <ol className="space-y-2">
      {entries.map((entry, i) => {
        const fromCustomer = entry.role === "user";
        return (
          <li key={i} className={cn("flex gap-2", fromCustomer && "flex-row-reverse")}>
            <span
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
              aria-hidden
            >
              {fromCustomer ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
            </span>
            <div
              dir="auto"
              className={cn(
                "max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm",
                fromCustomer ? "bg-primary text-primary-foreground" : "bg-muted"
              )}
            >
              <span className="sr-only">{fromCustomer ? "Kunde: " : "Assistent: "}</span>
              {entry.text}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function languageLabel(code: string | null): string {
  if (!code) return "unbekannt";
  return LANGUAGE_LABELS[code] ?? code.toUpperCase();
}
