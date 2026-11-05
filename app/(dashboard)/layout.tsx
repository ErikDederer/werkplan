import { requireStaff } from "@/lib/auth/session";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { InboxProvider } from "@/lib/inbox-context";
import { countPendingBookingRequests } from "@/lib/repositories/booking-requests";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";
import { countOpenHandoffs } from "@/lib/repositories/conversations";

// Staff-only data: render per request and authorize again at the data layer.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireStaff();
  const features = await getCurrentFeatures();
  if (!features.has("werkplan_dashboard")) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6">
        <h1 className="font-heading text-2xl">WerkPlan ist in Ihrem Tarif nicht enthalten</h1>
        <p className="text-sm text-muted-foreground">
          Ihre Werkstatt nutzt den Tarif „Nur Website“: Online-Buchungen werden
          direkt an Ihr bestehendes Werkstattsystem übertragen. Für Kalender,
          Aufträge und Auslastung wechseln Sie bitte in einen WerkPlan-Tarif.
        </p>
        <a href="/anbindung" className="font-medium text-primary underline-offset-4 hover:underline">
          Zur Kalender-Anbindung (iCal-Abo, E-Mail-Export, Übertragungsprotokoll)
        </a>
      </main>
    );
  }
  const [requestCount, handoffCount, workshop] = await Promise.all([
    countPendingBookingRequests(),
    countOpenHandoffs(),
    getCurrentWorkshop(),
  ]);
  const pendingCount = requestCount + handoffCount;

  return (
    <InboxProvider initialPendingCount={pendingCount}>
      <AppShell workshopName={workshop.name}>{children}</AppShell>
    </InboxProvider>
  );
}
