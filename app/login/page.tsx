import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaff } from "@/lib/auth/session";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage() {
  if (await getStaff()) redirect("/kalender");
  return <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
    <h1 className="font-heading text-3xl">WerkPlan · Anmeldung</h1>
    <p className="mt-3 text-sm text-muted-foreground">Zugang für freigeschaltete Mitarbeiter. Nach Ablauf Ihrer Sitzung melden Sie sich bitte erneut an.</p>
    <LoginForm />
    <Link className="mt-6 text-sm underline" href="/forgot-password">Passwort vergessen?</Link>
  </main>;
}
