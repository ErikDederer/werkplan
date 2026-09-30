"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { readRecoveryTokens } from "@/lib/auth/recovery";

const invalidLink = "Dieser Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen Link an.";

export function ResetPasswordForm({ url, publishableKey }: { url: string; publishableKey: string }) {
  const [client] = useState(() => createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
  const initialization = useRef<Promise<boolean> | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "invalid" | "done">("loading");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Keep tokens only in memory. Reuse initialization across Strict Mode effects.
    if (!initialization.current) {
      const tokens = readRecoveryTokens(window.location.hash);
      window.history.replaceState(null, "", window.location.pathname);
      initialization.current = tokens
        ? client.auth.setSession(tokens).then(({ data, error }) => !error && !!data.session && !data.user?.is_anonymous).catch(() => false)
        : Promise.resolve(false);
    }
    let active = true;
    void initialization.current.then((valid) => { if (active) setStatus(valid ? "ready" : "invalid"); });
    return () => { active = false; };
  }, [client]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status !== "ready" || pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    if (password !== values.get("confirmPassword")) { setError("Die Passwörter stimmen nicht überein."); return; }
    if (password.length < 12 || password.length > 1024) { setError("Bitte verwenden Sie mindestens 12 Zeichen."); return; }
    setPending(true);
    setError("");
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        setError(error.code === "same_password" ? "Bitte wählen Sie ein anderes Passwort." : "Das Passwort konnte nicht gespeichert werden. Prüfen Sie die Passwortanforderungen oder fordern Sie einen neuen Link an.");
        return;
      }
      form.reset();
      setStatus("done");
      // Revoke the temporary recovery session; normal staff login remains required.
      await client.auth.signOut({ scope: "local" });
    } catch {
      setError("Verbindung fehlgeschlagen. Bitte versuchen Sie es erneut.");
    } finally { setPending(false); }
  }

  if (status === "loading") return <p className="mt-6" role="status">Link wird geprüft …</p>;
  if (status === "invalid") return <div className="mt-6 space-y-4"><p role="alert">{invalidLink}</p><Link className="underline" href="/forgot-password">Neuen Link anfordern</Link></div>;
  if (status === "done") return <div className="mt-6 space-y-4"><p role="status">Ihr Passwort wurde gespeichert. Melden Sie sich jetzt mit dem neuen Passwort an.</p><Link className="underline" href="/login">Zur Anmeldung</Link></div>;
  return <form onSubmit={submit} className="mt-8 space-y-5">
    <p className="text-sm text-muted-foreground">Wählen Sie ein neues Passwort mit mindestens 12 Zeichen.</p>
    <label className="block text-sm">Neues Passwort<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} className="mt-2 w-full rounded-md border bg-background px-3 py-2" /></label>
    <label className="block text-sm">Passwort bestätigen<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} className="mt-2 w-full rounded-md border bg-background px-3 py-2" /></label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <button disabled={pending} className="w-full rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50">{pending ? "Speichern …" : "Passwort speichern"}</button>
  </form>;
}
