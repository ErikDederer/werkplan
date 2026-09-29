"use client";
import { useActionState } from "react";
import { signIn } from "@/lib/actions/auth";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, { error: "" });
  return (
    <form action={action} className="mt-8 space-y-5">
      <label className="block text-sm">E-Mail
        <input name="email" type="email" autoComplete="username" required maxLength={254} className="mt-2 w-full rounded-md border bg-background px-3 py-2" />
      </label>
      <label className="block text-sm">Passwort
        <input name="password" type="password" autoComplete="current-password" required maxLength={1024} className="mt-2 w-full rounded-md border bg-background px-3 py-2" />
      </label>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50">{pending ? "Anmelden …" : "Anmelden"}</button>
    </form>
  );
}
