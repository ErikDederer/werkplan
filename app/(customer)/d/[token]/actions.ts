"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { confirmMockPayment, startCheckout } from "@/lib/deposits/service";

export async function payAction(token: string) {
  let url: string | null = null;
  try {
    url = await startCheckout(getDb(), token);
  } catch (err) {
    console.error("[deposit] checkout failed", err);
    redirect(`/d/${token}?error=checkout`);
  }
  redirect(url ?? `/d/${token}?error=invalid`);
}

export async function mockPayAction(token: string) {
  const ok = await confirmMockPayment(getDb(), token);
  redirect(`/d/${token}?${ok ? "ok=paid" : "error=invalid"}`);
}
