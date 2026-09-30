import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Passwort zurücksetzen", referrer: "no-referrer" as const };

export default function ResetPasswordPage() {
  const url = process.env.SUPABASE_AUTH_URL;
  const publishableKey = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  return <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
    <h1 className="font-heading text-3xl">Neues Passwort</h1>
    {url && publishableKey ? <ResetPasswordForm url={url} publishableKey={publishableKey} /> : <p role="alert">Die Passwortänderung ist momentan nicht verfügbar.</p>}
  </main>;
}
