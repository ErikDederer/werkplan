import type { Metadata } from "next";
import { InboxView } from "@/components/anfragen/inbox-view";
import { HandoffList } from "@/components/anfragen/handoff-list";
import { listOpenHandoffs } from "@/lib/repositories/conversations";
import { listPendingBookingRequests } from "@/lib/repositories/booking-requests";
import { getNextFreeSlots, isSlotFree } from "@/lib/repositories/scheduling";
import { getServiceLabels, listServices } from "@/lib/repositories/services";
import { getCurrentWorkshop } from "@/lib/repositories/workshops";
import { zonedToUtc } from "@/lib/scheduling/time";

export const metadata: Metadata = {
  title: "Neue Anfragen",
  description: "Eingehende Online-Terminanfragen annehmen oder ablehnen.",
};

export default async function AnfragenPage() {
  const [requests, labels, services, workshop, handoffs] = await Promise.all([
    listPendingBookingRequests(),
    getServiceLabels(),
    listServices({ includeInactive: true }),
    getCurrentWorkshop(),
    listOpenHandoffs(),
  ]);

  // Check each wish against the live schedule; offer alternatives if taken.
  const withAvailability = await Promise.all(
    requests.map(async (r) => {
      const serviceId =
        r.serviceId ?? services.find((s) => s.slug === r.serviceType)?.id;
      if (!serviceId) return { ...r, requestedFree: false, alternatives: [] };
      const startsAt = r.startsAt
        ? new Date(r.startsAt)
        : zonedToUtc(r.requestedDate, r.requestedSlot, workshop.timezone);
      const requestedFree = await isSlotFree([serviceId], startsAt);
      const alternatives = requestedFree
        ? []
        : await getNextFreeSlots([serviceId], r.requestedDate, 3);
      return { ...r, requestedFree, alternatives };
    })
  );

  return (
    <>
      <HandoffList handoffs={handoffs} />
      <InboxView requests={withAvailability} serviceLabels={labels} />
    </>
  );
}
