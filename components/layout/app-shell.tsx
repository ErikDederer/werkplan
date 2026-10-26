import type { ReactNode } from "react";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Topbar } from "@/components/layout/topbar";
import { Footer } from "@/components/layout/footer";

export function AppShell({
  children,
  workshopName,
}: {
  children: ReactNode;
  workshopName: string;
}) {
  return (
    <div className="flex flex-1">
      <div className="sticky top-0 hidden h-screen lg:block">
        <SidebarNav workshopName={workshopName} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 pb-16 lg:pb-0">{children}</main>
        <Footer />
      </div>
      <MobileNav />
    </div>
  );
}
