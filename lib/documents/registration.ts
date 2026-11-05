import type { RegistrationFields } from "@/lib/db/schema";

const PLATE = /^[A-ZÄÖÜ]{1,3}[- ][A-Z]{1,2} ?\d{1,4}[EH]?$/;
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
const isoDate = (v: string | null | undefined) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) ? v : null;

/** Pure: normalizes and validates model output (unit-tested). */
export function cleanRegistration(raw: Record<string, unknown>): RegistrationFields {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim() : null);
  const plate = s("license_plate")?.toUpperCase().replace(/\s+/g, " ") ?? null;
  const vin = s("vin")?.toUpperCase().replace(/[\s-]/g, "") ?? null;
  const hsn = s("hsn")?.replace(/\s/g, "") ?? null;
  const tsn = s("tsn")?.toUpperCase().replace(/\s/g, "").slice(0, 3) ?? null;
  return {
    licensePlate: plate && PLATE.test(plate) ? plate : null,
    vin: vin && VIN.test(vin) ? vin : null,
    hsn: hsn && /^\d{4}$/.test(hsn) ? hsn : null,
    tsn: tsn && /^[A-Z0-9]{3}$/.test(tsn) ? tsn : null,
    make: s("make")?.slice(0, 60) || null,
    model: s("model")?.slice(0, 60) || null,
    firstRegistration: isoDate(s("first_registration")),
    nextHuDate: isoDate(s("next_hu")),
  };
}

