"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";

export function ForgotPasswordForm({ url, publishableKey }: { url: string; publishableKey: string }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setPending(true);
    setMessage("");
    try {
      const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: "https://werkplan.vercel.app/reset-password" });
      setMessage(error ? "Der Link konnte momentan nicht angefordert werden. Bitte warten Sie einige Minuten und versuchen Sie es erneut." : "Falls ein Konto mit dieser E-Mail existiert, erhalten Sie einen Link zur Passwortänderung. Bitte prüfen Sie auch Ihren Spam-Ordner.");
    } catch { setMessage("Verbindung fehlgeschlagen. Bitte versuchen Sie es erneut."); }
    finally { setPending(false); }
  }
  return <form onSubmit={submit} className="mt-8 space-y-5">
    <label className="block text-sm">E-Mail<input name="email" type="email" autoComplete="username" required maxLength={254} className="mt-2 w-full rounded-md border bg-background px-3 py-2" /></label>
    {message && <p role="status" className="text-sm">{message}</p>}
    <button disabled={pending} className="w-full rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50">{pending ? "Wird angefordert …" : "Link anfordern"}</button>
  </form>;
}
