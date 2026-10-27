/**
 * Runtime configuration of the AI assistant. Secrets stay server-side:
 * ANTHROPIC_API_KEY is read only by the SDK on the server and never sent to
 * any client.
 */
export const aiConfig = {
  /** Overridable per deployment; the product default is Sonnet 5.5. */
  model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  /** Chat with a handful of tool calls: medium keeps tool use reliable at chat latency. */
  effort: (process.env.AI_EFFORT || "medium") as "low" | "medium" | "high",
  /** Short chat replies; the cap bounds cost per turn. */
  maxTokens: 4096,
  /** Model ↔ tool round-trips within one customer message. */
  maxToolIterations: 6,
  /** Customer messages per conversation before we ask them to call. */
  maxUserMessages: 30,
  maxMessageChars: 1000,
  /** Messages per workshop per day across all conversations (cost guard). */
  dailyMessageLimit: Number(process.env.AI_DAILY_MESSAGE_LIMIT || 1500),
};

/** False → the deterministic offline model answers (local dev, CI, demos without a key). */
export function hasModelCredentials(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}
