import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { communicationConsents, customers, jobs, vehicles } from "@/lib/db/schema";
import { formatLicensePlate } from "@/lib/domain/contact";

export type Vehicle = {
  id: string;
  customerId: string | null;
  licensePlate: string | null;
  vin: string | null;
  hsn: string | null;
  tsn: string | null;
  make: string;
  model: string;
  modelYear: number | null;
  firstRegistration: string | null;
  nextHuDate: string | null;
  mileageKm: number | null;
};

export type CustomerOverview = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  preferredLanguage: string;
  noShowCount: number;
  notes: string | null;
  vehicles: Vehicle[];
  activeConsents: { channel: string; purpose: string; grantedAt: string }[];
  lastVisit: string | null;
  jobCount: number;
};

function toVehicle(row: typeof vehicles.$inferSelect): Vehicle {
  return {
    id: row.id,
    customerId: row.customerId,
    licensePlate: row.licensePlate,
    vin: row.vin,
    hsn: row.hsn,
    tsn: row.tsn,
    make: row.make,
    model: row.model,
    modelYear: row.modelYear,
    firstRegistration: row.firstRegistration,
    nextHuDate: row.nextHuDate,
    mileageKm: row.mileageKm,
  };
}

/** All customers of the workshop with vehicles, consents and visit stats. */
export async function listCustomers(): Promise<CustomerOverview[]> {
  const { db, workshopId } = await getStaffScope();
  const customerRows = await db
    .select()
    .from(customers)
    .where(eq(customers.workshopId, workshopId))
    .orderBy(asc(customers.name));
  if (customerRows.length === 0) return [];
  const ids = customerRows.map((c) => c.id);

  const [vehicleRows, consentRows, jobRows] = await Promise.all([
    db.select().from(vehicles).where(and(eq(vehicles.workshopId, workshopId), inArray(vehicles.customerId, ids))),
    db
      .select()
      .from(communicationConsents)
      .where(and(inArray(communicationConsents.customerId, ids), isNull(communicationConsents.revokedAt))),
    db
      .select({ customerId: jobs.customerId, date: jobs.date, status: jobs.status })
      .from(jobs)
      .where(and(eq(jobs.workshopId, workshopId), inArray(jobs.customerId, ids)))
      .orderBy(desc(jobs.date)),
  ]);

  return customerRows.map((c) => {
    const own = jobRows.filter((j) => j.customerId === c.id && j.status !== "storniert");
    const done = own.find((j) => j.status === "abgeholt" || j.status === "fertig");
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      preferredLanguage: c.preferredLanguage,
      noShowCount: c.noShowCount,
      notes: c.notes,
      vehicles: vehicleRows.filter((v) => v.customerId === c.id).map(toVehicle),
      activeConsents: consentRows
        .filter((k) => k.customerId === c.id)
        .map((k) => ({ channel: k.channel, purpose: k.purpose, grantedAt: k.grantedAt.toISOString() })),
      lastVisit: done?.date ?? null,
      jobCount: own.length,
    };
  });
}

export async function updateVehicle(
  id: string,
  input: Omit<Vehicle, "id" | "customerId">
): Promise<void> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .update(vehicles)
    .set({
      ...input,
      licensePlate: input.licensePlate ? formatLicensePlate(input.licensePlate) : null,
    })
    .where(and(eq(vehicles.id, id), eq(vehicles.workshopId, workshopId)))
    .returning({ id: vehicles.id });
  if (!row) throw new Error("Fahrzeug nicht gefunden.");
}
