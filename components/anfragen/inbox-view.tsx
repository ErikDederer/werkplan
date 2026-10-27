"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Inbox, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDayLabel, formatFullDayLabel } from "@/lib/domain/calendar";
import {
  acceptBookingRequestAction,
  declineBookingRequestAction,
} from "@/lib/actions/booking-requests";
import type { BookingRequest, SlotSuggestion } from "@/lib/repositories/types";

const SOURCE_LABELS: Record<string, string> = {
  website: "Website",
  phone: "Telefon",
  ai_chat: "AI-Chat",
};

export function InboxView({
  requests,
  serviceLabels,
}: {
  requests: (BookingRequest & {
    requestedFree: boolean;
    alternatives: SlotSuggestion[];
  })[];
  serviceLabels: Record<string, string>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleAccept(id: string, startsAt?: string) {
    startTransition(async () => {
      const result = await acceptBookingRequestAction(id, startsAt);
      if (result.ok) {
        toast.success(
          `Angenommen — ${result.data.slot} Uhr, Mechaniker und Arbeitsplatz automatisch eingeplant.`
        );
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  function handleDecline(id: string) {
    startTransition(async () => {
      const result = await declineBookingRequestAction(id);
      if (result.ok) {
        toast.success("Anfrage abgelehnt.");
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <div className="p-4 sm:p-6">
      

      {requests.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-16 text-center">
          <Inbox className="size-8 text-muted-foreground" />
          <p className="font-medium">Keine neuen Anfragen</p>
          <p className="text-sm text-muted-foreground">
            Telefonanfragen und Website-Anfragen (im Anfrage-Modus) erscheinen hier.
            Sofortbuchungen stehen direkt im Kalender.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {requests.map((r) => (
            <div key={r.id} className="rounded-lg border bg-card p-4">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{r.customerName}</p>
                  <p className="text-xs text-muted-foreground">{r.phone}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                    {serviceLabels[r.serviceType] ?? r.serviceType}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    via {SOURCE_LABELS[r.source] ?? r.source}
                    {r.preferredLanguage !== "de" &&
                      ` · Sprache: ${r.preferredLanguage.toUpperCase()}`}
                  </span>
                </div>
              </div>

              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Fahrzeug</dt>
                  <dd>
                    {r.vehicleMake} {r.vehicleModel}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Kennzeichen</dt>
                  <dd className="font-medium">{r.licensePlate}</dd>
                </div>
                {r.mileageKm !== null && (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Kilometerstand</dt>
                    <dd>{r.mileageKm.toLocaleString("de-DE")} km</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Wunschtermin</dt>
                  <dd>
                    {formatFullDayLabel(r.requestedDate)}, {r.requestedSlot}
                  </dd>
                </div>
              </dl>

              {r.note && (
                <p className="mt-2 rounded-md bg-muted/50 px-2 py-1.5 text-xs text-muted-foreground">
                  „{r.note}“
                </p>
              )}

              {!r.requestedFree && (
                <div className="mt-2 rounded-md border border-[#fab21966] bg-[#fab21914] px-2 py-1.5 text-xs">
                  <p className="flex items-center gap-1.5">
                    <TriangleAlert className="size-3.5 shrink-0 text-[#fab219]" />
                    Wunschtermin ist nicht mehr frei.
                  </p>
                  {r.alternatives.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.alternatives.map((alt) => (
                        <Button
                          key={alt.startsAt}
                          size="xs"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleAccept(r.id, alt.startsAt)}
                        >
                          {formatDayLabel(alt.date)}, {alt.time}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3 flex gap-2">
                <Button
                  size="sm"
                  className="flex-1 gap-1.5"
                  disabled={isPending || !r.requestedFree}
                  onClick={() => handleAccept(r.id)}
                >
                  <Check className="size-3.5" />
                  Annehmen
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1 gap-1.5"
                  disabled={isPending}
                  onClick={() => handleDecline(r.id)}
                >
                  <X className="size-3.5" />
                  Ablehnen
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
