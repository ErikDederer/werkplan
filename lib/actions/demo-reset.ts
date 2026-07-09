"use server";

import { headers } from "next/headers";

export type DemoResetState = { ok: boolean; message: string };

/**
 * Calls POST /api/demo/reset (same-origin, same secret the endpoint's
 * external callers use) rather than re-implementing the reset inline,
 * so the footer button and curl/cron trigger the exact same code path.
 */
export async function resetDemoAction(): Promise<DemoResetState> {
  const secret = process.env.DEMO_RESET_SECRET;
  if (!secret) {
    return {
      ok: false,
      message: "DEMO_RESET_SECRET ist serverseitig nicht gesetzt.",
    };
  }

  const headerList = await headers();
  const host = headerList.get("host");
  const protocol = host?.startsWith("localhost") ? "http" : "https";

  try {
    const res = await fetch(`${protocol}://${host}/api/demo/reset`, {
      method: "POST",
      headers: { "x-demo-reset-secret": secret },
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, message: "Demo-Reset ist fehlgeschlagen." };
    }
    return { ok: true, message: "Demo wurde zurückgesetzt." };
  } catch (err) {
    console.error("[demo-reset-action]", err);
    return { ok: false, message: "Demo-Reset ist fehlgeschlagen." };
  }
}
