"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createAuthClient, loadMembership, SESSION_COOKIE } from "@/lib/auth/session";
import { canUseDashboard } from "@/lib/auth/policy";

export async function signIn(_state: { error: string }, formData: FormData) {
  const email = formData.get("email");
  const password = formData.get("password");
  const failure = { error: "Anmeldung nicht möglich. Bitte prüfen Sie Ihre Zugangsdaten und Ihre Freigabe." };
  if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 1024 || !password) return failure;
  try {
    const { data, error } = await createAuthClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data.session || !canUseDashboard(data.user, await loadMembership(data.user.id))) return failure;
    const remaining = Math.min(3600, (data.session.expires_at ?? 0) - Math.floor(Date.now() / 1000));
    if (remaining <= 0) return failure;
    (await cookies()).set(SESSION_COOKIE, data.session.access_token, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: remaining,
    });
  } catch {
    return failure;
  }
  redirect("/kalender");
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
