import { getDb } from "@/lib/db/client";
import { handleStripeEvent } from "@/lib/deposits/service";
import { verifyStripeSignature } from "@/lib/payments";

/** Stripe webhook (checkout.session.completed). Signed with STRIPE_WEBHOOK_SECRET. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyStripeSignature(raw, request.headers.get("stripe-signature"))) {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }
  const event = JSON.parse(raw) as { type: string; data: { object: Record<string, unknown> } };
  await handleStripeEvent(getDb(), event);
  return Response.json({ received: true });
}
