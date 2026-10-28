import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { rescheduleOptions } from "@/lib/notifications/appointment";
import { CUSTOMER_COPY } from "@/lib/notifications/customer-copy";
import { intlLocale } from "@/lib/notifications/render";
import { moveAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Termin verschieben",
  description: "Neuen Werkstatttermin wählen.",
};

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
};

export default async function ReschedulePage({ params, searchParams }: Props) {
  const { token } = await params;
  const { error } = await searchParams;
  const options = await rescheduleOptions(getDb(), token);
  if (!options) redirect(`/t/${token}?error=not_changeable`);

  const { view, slots } = options;
  const t = CUSTOMER_COPY[view.language];
  const dayLabel = new Intl.DateTimeFormat(intlLocale(view.language), {
    weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC",
  });
  const byDay = new Map<string, typeof slots>();
  for (const s of slots) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);

  return (
    <CustomerShell workshopName={view.workshop.name} lang={view.language}>
      <Link href={`/t/${token}`} className="text-sm text-muted-foreground hover:text-foreground">← {t.back}</Link>
      <h1 className="mt-3 font-heading text-2xl font-semibold">{t.chooseNew}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t.chooseNewText} {view.services.join(", ")}.</p>

      {error === "slot_taken" && (
        <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {t.errSlotTaken}
        </p>
      )}

      {slots.length === 0 ? (
        <p className="mt-6 text-sm">
          {t.noSlots}{" "}
          {view.workshop.phone && (
            <a className="font-medium underline" href={`tel:${view.workshop.phone.replace(/\s/g, "")}`}>{view.workshop.phone}</a>
          )}
        </p>
      ) : (
        <div className="mt-6 space-y-6">
          {[...byDay.entries()].slice(0, 8).map(([date, daySlots]) => (
            <section key={date} aria-labelledby={`d-${date}`}>
              <h2 id={`d-${date}`} className="text-sm font-semibold">{dayLabel.format(new Date(`${date}T12:00:00Z`))}</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {daySlots.map((s) => (
                  <form key={s.startsAt} action={moveAction.bind(null, token, s.startsAt)}>
                    <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" }) + " min-w-16 tabular-nums"}>
                      {s.time}
                    </button>
                  </form>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </CustomerShell>
  );
}
