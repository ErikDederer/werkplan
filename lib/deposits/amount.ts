/** Pure: which deposit applies (unit-tested). */
export function depositAmount(input: {
  serviceDeposits: (number | null)[];
  noShowCount: number;
  noShowThreshold: number;
  noShowDepositCents: number;
}): { amountCents: number; reason: "service" | "no_show_history" } | null {
  const service = input.serviceDeposits.reduce<number>((sum, d) => sum + (d ?? 0), 0);
  const history = input.noShowCount >= input.noShowThreshold ? input.noShowDepositCents : 0;
  if (service <= 0 && history <= 0) return null;
  return history > service ? { amountCents: history, reason: "no_show_history" } : { amountCents: service, reason: "service" };
}

