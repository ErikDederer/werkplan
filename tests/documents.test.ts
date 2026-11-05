import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRegistration } from "@/lib/documents/registration";
import { estimateTotals } from "@/lib/estimates/totals";
import { winAnsiSafe } from "@/lib/estimates/text";

test("registration fields are normalized and invalid values dropped", () => {
  const r = cleanRegistration({
    license_plate: "bs-kn  2024", vin: "WVW ZZZ AUZKW123456", hsn: "06 03", tsn: "bjmx12",
    make: "Volkswagen", model: "Golf", first_registration: "2019-03-14", next_hu: "14.03.2027",
  });
  assert.equal(r.licensePlate, "BS-KN 2024");
  assert.equal(r.vin, "WVWZZZAUZKW123456");
  assert.equal(r.hsn, "0603");
  assert.equal(r.tsn, "BJM");
  assert.equal(r.firstRegistration, "2019-03-14");
  assert.equal(r.nextHuDate, null, "non-ISO date is rejected");
  assert.equal(cleanRegistration({ vin: "WVWZZZAUZKW12345O" }).vin, null, "O is not allowed in a VIN");
  assert.equal(cleanRegistration({ hsn: "123" }).hsn, null);
});

test("estimate totals derive net and VAT from gross catalog prices", () => {
  const t = estimateTotals(
    [
      { kind: "service", description: "Klimaservice", quantity: 1, unitPriceCents: 11900, durationMinutes: 60 },
      { kind: "part", description: "Öl", quantity: 2, unitPriceCents: 1000 },
    ],
    19
  );
  assert.equal(t.grossCents, 13900);
  assert.equal(t.netCents, 11681);
  assert.equal(t.vatCents, 2219);
  assert.equal(t.durationMinutes, 60);
});

test("PDF text keeps German characters and transliterates the rest", () => {
  assert.equal(winAnsiSafe("Größe – 12 € „ok“"), "Größe – 12 € „ok“");
  assert.equal(winAnsiSafe("Mehmet Yılmaz"), "Mehmet Yilmaz");
  assert.equal(winAnsiSafe("Ольга"), "?????");
});
