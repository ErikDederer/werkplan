import "server-only";

/**
 * Deposits behind a payment adapter (same pattern as the message channels,
 * decision 21). Stripe Checkout via its REST API (no SDK) when the
 * workshop is 'live' and STRIPE_SECRET_KEY is set; otherwise a mock
 * checkout page in WerkPlan that marks the deposit as paid. Demo workshops
 * are always 'mock'.
 */

export type CheckoutInput = {
  amountCents: number;
  description: string;
  customerEmail?: string | null;
  successUrl: string;
  cancelUrl: string;
  /** Stored on the payment so the webhook can find the deposit. */
  depositId: string;
};

export interface PaymentProvider {
  readonly name: "stripe" | "mock";
  createCheckout(input: CheckoutInput): Promise<{ url: string; sessionId: string }>;
  refund(paymentRef: string, amountCents: number, idempotencyKey: string): Promise<void>;
}

export class PaymentError extends Error {}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

async function stripe(path: string, params: Record<string, string>, idempotencyKey: string) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new PaymentError(`Stripe ${res.status}: ${body?.error?.message ?? "unbekannter Fehler"}`);
  return body;
}

export class StripeProvider implements PaymentProvider {
  readonly name = "stripe" as const;

  async createCheckout(input: CheckoutInput) {
    const params: Record<string, string> = {
      mode: "payment",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][unit_amount]": String(input.amountCents),
      "line_items[0][price_data][product_data][name]": input.description,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      locale: "de",
      "metadata[deposit_id]": input.depositId,
      "payment_intent_data[metadata][deposit_id]": input.depositId,
    };
    if (input.customerEmail) params.customer_email = input.customerEmail;
    const session = await stripe("/checkout/sessions", params, `checkout-${input.depositId}-${Date.now() >> 16}`);
    return { url: session.url as string, sessionId: session.id as string };
  }

  async refund(paymentRef: string, amountCents: number, idempotencyKey: string) {
    await stripe("/refunds", { payment_intent: paymentRef, amount: String(amountCents) }, idempotencyKey);
  }
}

export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock" as const;
  constructor(private mockCheckoutUrl: string) {}
  async createCheckout(input: CheckoutInput) {
    return { url: this.mockCheckoutUrl, sessionId: `mock_${input.depositId}` };
  }
  async refund() {
    // Nothing to do – the demo never charged anyone.
  }
}

export function getPaymentProvider(mode: "mock" | "live", mockCheckoutUrl: string): PaymentProvider {
  return mode === "live" && isStripeConfigured() ? new StripeProvider() : new MockPaymentProvider(mockCheckoutUrl);
}

export { verifyStripeSignature } from "./signature";
