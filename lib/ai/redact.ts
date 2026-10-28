/**
 * Data minimization for the AI audit log: the log records what the
 * assistant proposed and executed, not who the customer is. Names, phone
 * numbers, e-mail addresses and plates are masked; IDs, dates and service
 * choices stay readable for audits.
 */

const PII_KEYS = new Set([
  "name",
  "phone",
  "email",
  "license_plate",
  "licensePlate",
  "customer_name",
  "customer_phone",
  "customer_email",
]);

export function maskValue(value: string): string {
  if (value.length <= 2) return "**";
  return `${value[0]}${"*".repeat(Math.min(6, value.length - 2))}${value[value.length - 1]}`;
}

/** Masks PII by key, and phone numbers / e-mails inside any free-text value. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        PII_KEYS.has(k) && typeof v === "string" ? maskValue(v) : redact(v),
      ])
    );
  }
  if (typeof value === "string") {
    return value
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[E-Mail]")
      // Phone numbers start with +, 00 or 0 — this keeps ISO dates and times intact.
      .replace(/(?<![\w-])(?:\+|0)\d[\d\s/()-]{6,}\d/g, "[Telefon]");
  }
  return value;
}
