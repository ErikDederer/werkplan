/**
 * Normalization for matching returning customers and vehicles across
 * channels (website, AI chat, phone, staff entry).
 */

/** "0151 234 5678" / "+49 (151) 2345678" / "0049151…" → "+491512345678". */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = "+" + digits.slice(2);
  if (digits.startsWith("0")) digits = "+49" + digits.slice(1);
  if (!digits.startsWith("+")) digits = "+" + digits;
  return "+" + digits.slice(1).replace(/\+/g, "");
}

/** "bs-ab 123" → "BS-AB 123" (display form). */
export function formatLicensePlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, " ");
}

/** Comparison key: "BS-AB 123", "BS AB123", "bsab123" all → "BSAB123". */
export function plateKey(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, "");
}
