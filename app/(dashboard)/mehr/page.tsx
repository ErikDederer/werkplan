import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, CalendarSync, ChevronRight, FileText, Megaphone, PhoneCall, ShieldCheck, MessageSquareText, Tags, Users, Warehouse } from "lucide-react";

export const metadata: Metadata = {
  title: "Mehr",
  description: "Kommunikation und Stammdaten: Nachrichten, Kampagnen, Kunden, Leistungen und Ressourcen.",
};

const COMMUNICATION = [
  { href: "/nachrichten", label: "Nachrichten", text: "Postausgang, Vorlagen, Einstellungen", icon: MessageSquareText },
  { href: "/kampagnen", label: "Kampagnen", text: "HU, Reifenwechsel, Inspektion", icon: Megaphone },
  { href: "/telefon", label: "Telefonassistent", text: "Anrufe, Simulator, Einstellungen", icon: PhoneCall },
];

const LINKS = [
  { href: "/analytik", label: "Analyse", text: "Auslastung, Umsatz, Nichterscheinen, KI-Wochenbericht", icon: BarChart3 },
  { href: "/kostenvoranschlaege", label: "Kostenvoranschläge", text: "KI-Entwurf aus dem Katalog, PDF-Export", icon: FileText },
  { href: "/kunden", label: "Kunden & Fahrzeuge", text: "Kontakte, Fahrzeuge, HU-Termine", icon: Users },
  { href: "/leistungen", label: "Leistungen", text: "Katalog mit Dauer und Preisen", icon: Tags },
  { href: "/ressourcen", label: "Ressourcen", text: "Mechaniker, Arbeitsplätze, Öffnungszeiten", icon: Warehouse },
  { href: "/anbindung", label: "Kalender-Anbindung", text: "iCal-Abo, E-Mail-Export, DMS", icon: CalendarSync },
  { href: "/einstellungen", label: "Storno & Anzahlung", text: "Stornobedingungen, Anzahlungen, Nichterscheinen", icon: ShieldCheck },
];

function LinkList({ links }: { links: typeof LINKS }) {
  return (
    <ul className="divide-y rounded-lg border">
      {links.map(({ href, label, text, icon: Icon }) => (
        <li key={href}>
          <Link href={href} className="flex items-center gap-3 p-4 hover:bg-muted/40 focus-visible:bg-muted/40">
            <Icon className="size-5 text-muted-foreground" aria-hidden />
            <span className="flex-1">
              <span className="block font-medium">{label}</span>
              <span className="block text-sm text-muted-foreground">{text}</span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function MehrPage() {
  return (
    <div className="space-y-8 p-4 sm:p-6">
      <section>
        <h1 className="mb-4 font-heading text-2xl font-semibold">Kommunikation</h1>
        <LinkList links={COMMUNICATION} />
      </section>
      <section>
        <h2 className="mb-4 font-heading text-2xl font-semibold">Stammdaten</h2>
        <LinkList links={LINKS} />
      </section>
    </div>
  );
}
