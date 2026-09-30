import { requireStaff } from "@/lib/auth/session";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { InboxProvider } from "@/lib/inbox-context";
import { countPendingBookingRequests } from "@/lib/repositories/booking-requests";

// Staff-only data: render per request and authorize again at the data layer.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireStaff();
  const pendingCount = await countPendingBookingRequests();

  return (
    <InboxProvider initialPendingCount={pendingCount}>
      <AppShell>{children}</AppShell>
    </InboxProvider>
  );
}
