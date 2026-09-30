import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Passwort vergessen" };

export default function ForgotPasswordPage() {
  const url = process.env.SUPABASE_AUTH_URL;
  const publishableKey = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  return <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
    <h1 className="font-heading text-3xl">Passwort vergessen?</h1>
    <p className="mt-3 text-sm text-muted-foreground">Fordern Sie einen Link an, um Ihr Passwort sicher zu ändern.</p>
    {url && publishableKey ? <ForgotPasswordForm url={url} publishableKey={publishableKey} /> : <p role="alert">Die Passwortänderung ist momentan nicht verfügbar.</p>}
    <Link className="mt-6 text-sm underline" href="/login">Zur Anmeldung</Link>
  </main>;
}
