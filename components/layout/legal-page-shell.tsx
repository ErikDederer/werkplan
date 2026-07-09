import Link from "next/link";
import { ArrowLeft, Wrench } from "lucide-react";
import { Footer } from "@/components/layout/footer";
import { siteConfig } from "@/lib/site-config";

export function LegalPageShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="border-b px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Wrench className="size-3.5" />
            </span>
            <span className="font-heading text-sm font-semibold">
              {siteConfig.business.name}
            </span>
          </span>
          <Link
            href="/kalender"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Zurück zur Übersicht
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <Footer />
    </>
  );
}
