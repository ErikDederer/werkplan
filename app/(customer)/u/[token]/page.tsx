import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomerShell } from "@/components/customer/customer-shell";
import { getDb } from "@/lib/db/client";
import { CUSTOMER_COPY } from "@/lib/notifications/customer-copy";
import { loadUnsubscribe, unsubscribe } from "@/lib/notifications/unsubscribe";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Benachrichtigungen abbestellen",
  description: "Nachrichten der Werkstatt mit einem Klick abbestellen.",
};

async function unsubscribeAction(token: string) {
  "use server";
  await unsubscribe(getDb(), token);
  redirect(`/u/${token}`);
}

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await loadUnsubscribe(getDb(), token);

  if (!view) {
    const t = CUSTOMER_COPY.de;
    return (
      <CustomerShell workshopName={null} lang="de">
        <h1 className="font-heading text-2xl font-semibold">{t.invalidTitle}</h1>
        <p className="mt-3 text-muted-foreground">{t.invalidText}</p>
      </CustomerShell>
    );
  }

  const t = CUSTOMER_COPY[view.language];
  const channel = t.channels[view.channel];
  return (
    <CustomerShell workshopName={view.workshopName} lang={view.language}>
      <h1 className="font-heading text-2xl font-semibold">{t.unsubTitle}</h1>
      {view.alreadyUnsubscribed ? (
        <p role="status" className="mt-6 flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t.unsubDone(channel)}
        </p>
      ) : (
        <>
          <p className="mt-4">{t.unsubQuestion(view.workshopName, channel)}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t.unsubNote}</p>
          <form action={unsubscribeAction.bind(null, token)} className="mt-6">
            <Button type="submit" size="lg">{t.unsubButton}</Button>
          </form>
        </>
      )}
    </CustomerShell>
  );
}
