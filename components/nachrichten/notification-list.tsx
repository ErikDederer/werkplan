import { Mail, MessageCircle, MessageSquare, MousePointerClick } from "lucide-react";
import { StatusBadge } from "@/components/status/status-badge";
import { languageLabel } from "@/components/ai/transcript";
import type { StatusTone } from "@/lib/domain/status-styles";
import {
  CHANNEL_LABELS,
  EVENT_LABELS,
  SKIP_REASON_LABELS,
  STATUS_LABELS,
  type Channel,
  type NotificationStatus,
  type SkipReason,
} from "@/lib/notifications/events";
import type { NotificationListItem } from "@/lib/repositories/notifications";
import { RetryButton } from "./retry-button";

const TONES: Record<NotificationStatus, StatusTone> = {
  queued: "warning",
  sending: "warning",
  sent: "good",
  failed: "critical",
  skipped: "neutral",
  cancelled: "neutral",
};

const CHANNEL_ICONS: Record<Channel, typeof Mail> = { email: Mail, sms: MessageSquare, whatsapp: MessageCircle };

export function formatWhen(iso: string, timezone: string) {
  return new Date(iso).toLocaleString("de-DE", {
    timeZone: timezone, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

/** One message; details (text, reason) expand without client JS. */
export function NotificationRow({ n, timezone, showCustomer = true }: { n: NotificationListItem; timezone: string; showCustomer?: boolean }) {
  const Icon = n.channel ? CHANNEL_ICONS[n.channel] : null;
  const when = formatWhen(n.sentAt ?? n.scheduledFor, timezone);
  const reason = n.skipReason ? (SKIP_REASON_LABELS[n.skipReason as SkipReason] ?? n.skipReason) : null;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 p-3 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <span className="w-28 shrink-0 text-xs tabular-nums text-muted-foreground">{when}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{EVENT_LABELS[n.event]}</span>
            {showCustomer && (
              <span className="block truncate text-xs text-muted-foreground">
                {n.customerName ?? "—"}
                {n.licensePlate ? ` · ${n.licensePlate}` : ""}
              </span>
            )}
          </span>
          <span className="flex items-center gap-2">
            {n.clickedAt && (
              <MousePointerClick className="size-4 text-emerald-600" aria-label="Link geklickt" />
            )}
            {Icon && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Icon className="size-3.5" aria-hidden />
                {CHANNEL_LABELS[n.channel!]}
              </span>
            )}
            <StatusBadge tone={TONES[n.status]} label={STATUS_LABELS[n.status]} />
          </span>
        </summary>
        <div className="space-y-2 border-t bg-muted/20 px-3 py-3 text-sm">
          <dl className="grid gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
            {n.recipient && <div>An: <span className="text-foreground">{n.recipient}</span></div>}
            {n.language && <div>Sprache: <span className="text-foreground">{languageLabel(n.language)}</span></div>}
            {n.provider && <div>Versand: <span className="text-foreground">{n.provider === "mock" ? "Simuliert (Demo)" : n.provider}</span></div>}
            {n.status === "queued" && <div>Geplant: <span className="text-foreground">{formatWhen(n.scheduledFor, timezone)}</span></div>}
            {n.clickedAt && <div>Geklickt: <span className="text-foreground">{formatWhen(n.clickedAt, timezone)}</span></div>}
            {reason && <div className="sm:col-span-2">Grund: <span className="text-foreground">{reason}</span></div>}
            {n.lastError && <div className="sm:col-span-2 text-destructive">Fehler: {n.lastError}</div>}
          </dl>
          {n.subject && <p className="font-medium">{n.subject}</p>}
          {n.body ? (
            <p className="whitespace-pre-line break-words text-sm">{n.body}</p>
          ) : (
            n.status === "queued" && (
              <p className="text-xs text-muted-foreground">Der Text wird beim Versand in der Sprache des Kunden erstellt.</p>
            )
          )}
          {(n.status === "failed" || n.status === "skipped") && <RetryButton id={n.id} />}
        </div>
      </details>
    </li>
  );
}
