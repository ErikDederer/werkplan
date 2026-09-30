import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { signOut } from "@/lib/actions/auth";
import { siteConfig } from "@/lib/site-config";

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t bg-secondary/40">
      <div className="mx-auto flex max-w-6xl flex-col-reverse items-center gap-4 px-4 py-4 text-xs sm:flex-row sm:justify-between sm:px-6">
        <p className="text-muted-foreground">
          © {year} {siteConfig.business.name}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-4">
          <nav aria-label="Rechtliches" className="flex gap-4">
            <Link
              href="/impressum"
              className="text-muted-foreground hover:text-foreground"
            >
              Impressum
            </Link>
            <Link
              href="/datenschutz"
              className="text-muted-foreground hover:text-foreground"
            >
              Datenschutz
            </Link>
          </nav>
          <Badge variant="secondary" className="whitespace-nowrap">
            Konzeptprojekt
          </Badge>
          <form action={signOut}><button className="hover:underline">Abmelden</button></form>
        </div>
      </div>
    </footer>
  );
}
