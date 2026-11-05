import type { Metadata } from "next";
import { CheckCircle2, CircleAlert, Info, Phone, TriangleAlert, XCircle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { loadApprovalView, type ApprovalItem } from "@/lib/inspection/approval";
import { intlLocale } from "@/lib/notifications/render";
import { cn } from "@/lib/utils";
import { decideAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Zusatzarbeiten freigeben",
  description: "Befunde aus der Fahrzeugannahme ansehen und freigeben oder ablehnen.",
};

const COPY = {
  de: {
    title: "Befunde an Ihrem Fahrzeug",
    intro: (w: string) => `Bei der Durchsicht hat ${w} folgende Punkte gefunden. Bitte entscheiden Sie pro Position – wir arbeiten nur an dem, was Sie freigeben.`,
    invalidTitle: "Link ungültig oder abgelaufen",
    invalidText: "Bitte rufen Sie uns an, wir helfen gern weiter.",
    urgency: { red: "Dringend", yellow: "Bald erforderlich", green: "In Ordnung – nur zur Info" },
    price: "Preis",
    priceNote: "inkl. MwSt., genaue Kosten je nach Teileaufwand",
    approve: "Freigeben",
    decline: "Ablehnen",
    approved: "Von Ihnen freigegeben",
    declined: "Von Ihnen abgelehnt",
    okApproved: "Danke! Die Arbeit ist freigegeben und wird erledigt.",
    okDeclined: "Verstanden – diese Arbeit führen wir nicht durch.",
    errDecided: "Zu dieser Position liegt bereits eine Entscheidung vor.",
    questions: "Fragen? Rufen Sie uns an:",
    photo: (n: number) => `Foto ${n}`,
    none: "Aktuell liegen keine Positionen zur Freigabe vor.",
  },
  en: {
    title: "Findings on your vehicle",
    intro: (w: string) => `During the inspection ${w} found the following. Please decide on each item – we only carry out the work you approve.`,
    invalidTitle: "Link invalid or expired",
    invalidText: "Please give us a call, we are happy to help.",
    urgency: { red: "Urgent", yellow: "Needed soon", green: "OK – for your information" },
    price: "Price",
    priceNote: "incl. VAT, exact cost depends on parts",
    approve: "Approve",
    decline: "Decline",
    approved: "Approved by you",
    declined: "Declined by you",
    okApproved: "Thank you! The work is approved and will be carried out.",
    okDeclined: "Understood – we will not carry out this work.",
    errDecided: "This item has already been decided.",
    questions: "Questions? Call us:",
    photo: (n: number) => `Photo ${n}`,
    none: "There are currently no items awaiting your decision.",
  },
};

const URGENCY_STYLE: Record<ApprovalItem["urgency"], { box: string; icon: typeof CircleAlert }> = {
  red: { box: "border-red-700/40 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100", icon: TriangleAlert },
  yellow: { box: "border-amber-600/40 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100", icon: CircleAlert },
  green: { box: "border-emerald-700/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100", icon: Info },
};

function price(item: ApprovalItem, locale: string): string | null {
  if (item.priceMinCents === null) return null;
  const f = (c: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(c / 100);
  if (item.priceMaxCents === null || item.priceMaxCents === item.priceMinCents) return f(item.priceMinCents);
  return `${f(item.priceMinCents)} – ${f(item.priceMaxCents)}`;
}

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
};

export default async function ApprovalPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { ok, error } = await searchParams;
  const view = await loadApprovalView(getDb(), token);

  if (!view) {
    return (
      <CustomerShell workshopName={null} lang="de">
        <h1 className="font-heading text-2xl font-semibold">{COPY.de.invalidTitle}</h1>
        <p className="mt-3 text-muted-foreground">{COPY.de.invalidText}</p>
        <p className="mt-2 text-sm text-muted-foreground" lang="en">{COPY.en.invalidTitle}. {COPY.en.invalidText}</p>
      </CustomerShell>
    );
  }

  const t = COPY[view.uiLanguage];
  const locale = intlLocale(view.textLanguage);
  const notice = ok === "approved" ? t.okApproved : ok === "declined" ? t.okDeclined : null;
  const problem = error === "already_decided" ? t.errDecided : error ? t.invalidText : null;

  return (
    <CustomerShell workshopName={view.workshop.name} lang={view.uiLanguage}>
      <h1 className="font-heading text-2xl font-semibold">{t.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {view.vehicle} · <span className="font-mono">{view.licensePlate}</span>
      </p>
      <p className="mt-4 text-muted-foreground">{t.intro(view.workshop.name)}</p>

      {notice && (
        <p role="status" className="mt-6 flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      {view.items.length === 0 && <p className="mt-8 text-muted-foreground">{t.none}</p>}

      <ol className="mt-8 space-y-6">
        {view.items.map((item) => {
          const style = URGENCY_STYLE[item.urgency];
          const Icon = style.icon;
          const amount = price(item, locale);
          const decided = item.status === "approved" || item.status === "declined";
          return (
            <li key={item.id} id={item.id} className="scroll-mt-6 overflow-hidden rounded-xl border bg-background">
              <div className={cn("flex items-center gap-2 border-b px-4 py-2 text-sm font-medium", style.box)}>
                <Icon className="size-4" aria-hidden />
                {t.urgency[item.urgency]}
              </div>
              {item.photos.length > 0 && (
                <div className="flex snap-x gap-2 overflow-x-auto p-3">
                  {item.photos.map((src, i) => (
                    // Signed, short-lived URLs (or demo placeholders): next/image can't optimize them.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={src}
                      src={src}
                      alt={t.photo(i + 1)}
                      loading="lazy"
                      className="h-48 w-auto max-w-[85%] shrink-0 snap-start rounded-lg border object-cover"
                    />
                  ))}
                </div>
              )}
              <div className="space-y-4 px-4 pb-4 pt-2">
                <p dir="auto" lang={view.textLanguage} className="leading-relaxed">{item.text}</p>
                {amount && item.urgency !== "green" && (
                  <p className="text-sm">
                    <span className="text-muted-foreground">{t.price}: </span>
                    <span className="font-semibold">{amount}</span>
                    <span className="block text-xs text-muted-foreground">{t.priceNote}</span>
                  </p>
                )}
                {item.urgency !== "green" && (decided ? (
                  <p className={cn("flex items-center gap-2 text-sm font-medium", item.status === "approved" ? "text-emerald-800 dark:text-emerald-300" : "text-muted-foreground")}>
                    {item.status === "approved" ? <CheckCircle2 className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
                    {item.status === "approved" ? t.approved : t.declined}
                    {item.decidedAt && (
                      <span className="font-normal text-muted-foreground">
                        · {new Intl.DateTimeFormat(locale, { timeZone: view.workshop.timezone, dateStyle: "short", timeStyle: "short" }).format(item.decidedAt)}
                      </span>
                    )}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <form action={decideAction.bind(null, token, item.id, "approved")}>
                      <Button type="submit" className="w-full">{t.approve}</Button>
                    </form>
                    <form action={decideAction.bind(null, token, item.id, "declined")}>
                      <Button type="submit" variant="outline" className="w-full">{t.decline}</Button>
                    </form>
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      {view.workshop.phone && (
        <div className="mt-10 rounded-lg border bg-background p-4 text-sm">
          <p className="text-muted-foreground">{t.questions}</p>
          <a href={`tel:${view.workshop.phone}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2 gap-2")}>
            <Phone className="size-4" aria-hidden />
            {view.workshop.phone}
          </a>
        </div>
      )}
    </CustomerShell>
  );
}
