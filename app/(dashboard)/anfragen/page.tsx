import type { Metadata } from "next";
import { InboxView } from "@/components/anfragen/inbox-view";
import {
  hasSlotConflict,
  listPendingBookingRequests,
} from "@/lib/repositories/booking-requests";

export const metadata: Metadata = {
  title: "Neue Anfragen",
  description: "Eingehende Online-Terminanfragen annehmen oder ablehnen.",
};

export default async function AnfragenPage() {
  const requests = await listPendingBookingRequests();
  const withConflicts = await Promise.all(
    requests.map(async (r) => ({
      ...r,
      hasConflict: await hasSlotConflict(r.requestedDate, r.requestedSlot),
    }))
  );

  return <InboxView requests={withConflicts} />;
}
