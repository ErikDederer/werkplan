import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stripe-Signature: t=<ts>,v1=<hmac> over "<ts>.<raw body>" with
 * STRIPE_WEBHOOK_SECRET; rejects events older than 5 minutes.
 */
export function verifyStripeSignature(rawBody: string, header: string | null, now = Date.now()): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const ts = Number(parts.t);
  if (!ts || Math.abs(now / 1000 - ts) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const signatures = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return signatures.some((sig) => sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected)));
}
