import Link from "next/link";
import { Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Frame for pages customers open from a message link (no login, no dashboard). */
export function CustomerShell({
  workshopName,
  lang,
  children,
}: {
  workshopName: string | null;
  lang: "de" | "en";
  children: React.ReactNode;
}) {
  return (
    <div lang={lang} className="flex min-h-screen flex-col bg-secondary/30">
      <header className="border-b bg-background px-4 py-4">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Wrench className="size-3.5" aria-hidden />
          </span>
          <span className="font-heading text-sm font-semibold">{workshopName ?? "WerkPlan"}</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:py-12">{children}</main>
      <footer className="border-t bg-background px-4 py-4 text-xs">
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3">
          <nav aria-label={lang === "de" ? "Rechtliches" : "Legal"} className="flex gap-4">
            <Link href="/impressum" className="text-muted-foreground hover:text-foreground">Impressum</Link>
            <Link href="/datenschutz" className="text-muted-foreground hover:text-foreground">Datenschutz</Link>
          </nav>
          <Badge variant="secondary">Konzeptprojekt</Badge>
        </div>
      </footer>
    </div>
  );
}
