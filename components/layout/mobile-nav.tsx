"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calendar, ClipboardList, Gauge, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { useInboxCount } from "@/lib/inbox-context";

const NAV_ITEMS = [
  { href: "/kalender", label: "Kalender", icon: Calendar },
  { href: "/auslastung", label: "Auslastung", icon: Gauge },
  { href: "/auftraege", label: "Aufträge", icon: ClipboardList },
  { href: "/anfragen", label: "Anfragen", icon: Inbox },
] as const;

export function MobileNav() {
  const pathname = usePathname();
  const pendingCount = useInboxCount();

  return (
    <nav
      aria-label="Hauptnavigation"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {NAV_ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium",
              active ? "text-primary" : "text-muted-foreground"
            )}
          >
            <Icon className="size-5" />
            {item.label}
            {item.href === "/anfragen" && pendingCount > 0 && (
              <span className="absolute right-[calc(50%-18px)] top-1.5 flex size-4 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-accent-foreground">
                {pendingCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
