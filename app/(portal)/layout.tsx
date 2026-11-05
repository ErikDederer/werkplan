import type { ReactNode } from "react";
import Link from "next/link";
import { Wrench } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { Footer } from "@/components/layout/footer";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";

// Staff-only, per request.
export const dynamic = "force-dynamic";

/**
 * Pages every plan can open – including "Nur Website", which has no
 * WerkPlan dashboard: the calendar connector is how those workshops get
 * their bookings.
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  await requireStaff();
  const [workshop, features] = await Promise.all([getCurrentWorkshop(), getCurrentFeatures()]);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Wrench className="size-4" aria-hidden />
            </span>
            <span className="font-heading text-sm font-semibold">{workshop.name}</span>
          </span>
          {features.has("werkplan_dashboard") && (
            <Link href="/kalender" className="text-sm text-muted-foreground hover:text-foreground">Zurück zu WerkPlan</Link>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <Footer />
    </div>
  );
}
