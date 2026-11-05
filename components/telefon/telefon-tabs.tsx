"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/telefon", label: "Anrufe" },
  { href: "/telefon/simulator", label: "Anruf simulieren" },
  { href: "/telefon/einstellungen", label: "Einstellungen" },
];

export function TelefonTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Bereiche" className="-mb-px flex gap-1 overflow-x-auto border-b">
      {TABS.map((tab) => {
        const active = tab.href === "/telefon" ? pathname === tab.href || /^\/telefon\/[0-9a-f-]{36}$/.test(pathname) : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
