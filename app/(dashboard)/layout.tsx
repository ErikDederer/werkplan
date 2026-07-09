import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { InboxProvider } from "@/lib/inbox-context";
import { countPendingBookingRequests } from "@/lib/repositories/booking-requests";

// Live, frequently-mutated demo data with no auth/caching story — every
// dashboard route renders per-request rather than being statically optimized.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const pendingCount = await countPendingBookingRequests();

  return (
    <InboxProvider initialPendingCount={pendingCount}>
      <AppShell>{children}</AppShell>
    </InboxProvider>
  );
}
