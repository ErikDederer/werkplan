"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  CalendarSync,
  BarChart3,
  ClipboardList,
  FileText,
  Gauge,
  Inbox,
  Megaphone,
  MessageSquareText,
  PhoneCall,
  ShieldCheck,
  Tags,
  Users,
  Warehouse,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useInboxCount } from "@/lib/inbox-context";

const NAV_GROUPS = [
  {
    label: "Tagesgeschäft",
    items: [
      { href: "/kalender", label: "Kalender", icon: Calendar },
      { href: "/auslastung", label: "Auslastung", icon: Gauge },
      { href: "/auftraege", label: "Aufträge", icon: ClipboardList },
      { href: "/anfragen", label: "Anfragen", icon: Inbox },
      { href: "/kostenvoranschlaege", label: "Kostenvoranschläge", icon: FileText },
      { href: "/analytik", label: "Analyse", icon: BarChart3 },
    ],
  },
  {
    label: "Kommunikation",
    items: [
      { href: "/nachrichten", label: "Nachrichten", icon: MessageSquareText },
      { href: "/kampagnen", label: "Kampagnen", icon: Megaphone },
      { href: "/telefon", label: "Telefonassistent", icon: PhoneCall },
    ],
  },
  {
    label: "Stammdaten",
    items: [
      { href: "/kunden", label: "Kunden", icon: Users },
      { href: "/leistungen", label: "Leistungen", icon: Tags },
      { href: "/ressourcen", label: "Ressourcen", icon: Warehouse },
      { href: "/einstellungen", label: "Storno & Anzahlung", icon: ShieldCheck },
      { href: "/anbindung", label: "Kalender-Anbindung", icon: CalendarSync },
    ],
  },
] as const;

export function SidebarNav({ workshopName }: { workshopName: string }) {
  const pathname = usePathname();
  const pendingCount = useInboxCount();

  return (
    <nav
      aria-label="Hauptnavigation"
      className="flex h-full w-64 shrink-0 flex-col border-r bg-sidebar"
    >
      <div className="flex items-center gap-2 border-b px-5 py-5">
        <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Wrench className="size-4" />
        </span>
        <div>
          <p className="font-heading text-sm font-semibold leading-tight text-sidebar-foreground">
            {workshopName}
          </p>
          <p className="text-xs leading-tight text-muted-foreground">
            Werkstattverwaltung
          </p>
        </div>
      </div>

      <div className="flex-1 space-y-5 px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {group.label}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const active = pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="size-4" />
                        {item.label}
                      </span>
                      {item.href === "/anfragen" && pendingCount > 0 && (
                        <span className="flex size-5 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-foreground">
                          {pendingCount}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
