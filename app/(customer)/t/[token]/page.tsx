import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CheckCircle2, Phone } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { loadAppointment } from "@/lib/notifications/appointment";
import { CUSTOMER_COPY } from "@/lib/notifications/customer-copy";
import { intlLocale } from "@/lib/notifications/render";
import { cancelAction, confirmAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ihr Termin",
  description: "Werkstatttermin bestätigen, verschieben oder absagen.",
};

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ok?: string; error?: string; absagen?: string }>;
};

export default async function AppointmentPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { ok, error, absagen } = await searchParams;
  const view = await loadAppointment(getDb(), token);

  if (!view) {
    const t = CUSTOMER_COPY.de;
    return (
      <CustomerShell workshopName={null} lang="de">
        <h1 className="font-heading text-2xl font-semibold">{t.invalidTitle}</h1>
        <p className="mt-3 text-muted-foreground">{t.invalidText}</p>
        <p className="mt-2 text-sm text-muted-foreground" lang="en">{CUSTOMER_COPY.en.invalidTitle}. {CUSTOMER_COPY.en.invalidText}</p>
      </CustomerShell>
    );
  }

  const t = CUSTOMER_COPY[view.language];
  const locale = intlLocale(view.language);
  const when = new Intl.DateTimeFormat(locale, {
    timeZone: view.workshop.timezone, weekday: "long", day: "2-digit", month: "long", year: "numeric",
  }).format(view.startsAt);
  const okText = ok === "confirmed" ? t.okConfirmed : ok === "cancelled" ? t.okCancelled : ok === "moved" ? t.okMoved : null;
  const errorText = error === "not_changeable" ? t.errNotChangeable : error ? t.invalidText : null;
  const phone = view.workshop.phone;

  return (
    <CustomerShell workshopName={view.workshop.name} lang={view.language}>
      {okText && (
        <p role="status" className="mb-6 flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {okText}
        </p>
      )}
      {errorText && (
        <p role="alert" className="mb-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {errorText}
        </p>
      )}

      <p className="text-sm font-medium text-muted-foreground">{t.appointment}</p>
      <h1 className="mt-1 font-heading text-2xl font-semibold sm:text-3xl">
        {when}
        <br />
        {t.at} {view.time} {t.oclock}
      </h1>

      <dl className="mt-6 grid gap-4 rounded-xl border bg-card p-5 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{t.services}</dt>
          <dd className="mt-0.5 font-medium">{view.services.join(", ")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t.vehicle}</dt>
          <dd className="mt-0.5 font-medium">{view.vehicle} · {view.licensePlate}</dd>
        </div>
        {view.confirmedAt && view.state === "upcoming" && (
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 sm:col-span-2">
            <CalendarCheck className="size-4" aria-hidden />
            {t.confirmed}
          </div>
        )}
      </dl>

      {view.state === "cancelled" && <p className="mt-6 text-muted-foreground">{t.cancelledState}</p>}
      {view.state === "past" && <p className="mt-6 text-muted-foreground">{t.pastState}</p>}
      {view.state === "done" && <p className="mt-6 text-muted-foreground">{t.doneState}</p>}

      {view.state === "upcoming" && absagen !== "1" && (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {!view.confirmedAt && (
            <form action={confirmAction.bind(null, token)}>
              <Button type="submit" size="lg" className="w-full sm:w-auto">{t.confirm}</Button>
            </form>
          )}
          {view.changeable && (
            <>
              <Link href={`/t/${token}/verschieben`} className={buttonVariants({ variant: "outline", size: "lg" })}>
                {t.reschedule}
              </Link>
              <Link href={`/t/${token}?absagen=1`} className={buttonVariants({ variant: "ghost", size: "lg" })}>
                {t.cancel}
              </Link>
            </>
          )}
        </div>
      )}

      {view.state === "upcoming" && absagen === "1" && view.changeable && (
        <div className="mt-6 rounded-xl border border-destructive/30 bg-card p-5">
          <p className="font-medium">{t.cancelQuestion}</p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <form action={cancelAction.bind(null, token)}>
              <Button type="submit" variant="destructive" size="lg" className="w-full sm:w-auto">{t.cancelYes}</Button>
            </form>
            <Link href={`/t/${token}`} className={buttonVariants({ variant: "outline", size: "lg" })}>{t.back}</Link>
          </div>
        </div>
      )}

      {view.state === "upcoming" && !view.changeable && phone && (
        <p className="mt-6 text-sm text-muted-foreground">
          {t.tooLate(view.freeCancellationHours)}{" "}
          <a href={`tel:${phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-medium text-foreground underline">
            <Phone className="size-3.5" aria-hidden />
            {phone}
          </a>
        </p>
      )}
    </CustomerShell>
  );
}
