import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { depositAmount } from "@/lib/deposits/amount";
import { verifyStripeSignature } from "@/lib/payments/signature";

test("deposit: service deposits add up, no-show history can raise it", () => {
  assert.equal(depositAmount({ serviceDeposits: [null, null], noShowCount: 0, noShowThreshold: 2, noShowDepositCents: 3000 }), null);
  assert.deepEqual(depositAmount({ serviceDeposits: [10000, null], noShowCount: 0, noShowThreshold: 2, noShowDepositCents: 3000 }), { amountCents: 10000, reason: "service" });
  assert.deepEqual(depositAmount({ serviceDeposits: [null], noShowCount: 2, noShowThreshold: 2, noShowDepositCents: 3000 }), { amountCents: 3000, reason: "no_show_history" });
  assert.deepEqual(depositAmount({ serviceDeposits: [5000], noShowCount: 3, noShowThreshold: 2, noShowDepositCents: 3000 }), { amountCents: 5000, reason: "service" });
  assert.equal(depositAmount({ serviceDeposits: [null], noShowCount: 1, noShowThreshold: 2, noShowDepositCents: 3000 }), null);
});

test("Stripe webhook signature: valid, tampered, stale", () => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  const body = '{"type":"checkout.session.completed"}';
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex");
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`), true);
  assert.equal(verifyStripeSignature(body + " ", `t=${t},v1=${sig}`), false);
  assert.equal(verifyStripeSignature(body, `t=${t - 1000},v1=${sig}`), false);
  assert.equal(verifyStripeSignature(body, null), false);
});
