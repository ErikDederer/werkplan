import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { SERVICES } from "@/lib/domain/services";
import { SLOTS } from "@/lib/domain/slots";
import { addDaysISO, parseDateISO, todayISO } from "@/lib/domain/calendar";
import { HSN_TSN_ENTRIES } from "@/lib/domain/vehicle-lookup";

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

const MECHANICS = [
  {
    name: "Markus Fischer",
    initials: "MF",
    colorHex: "#2563eb",
    skills: ["Motor", "Elektrik"],
    dailyCapacityHours: 8,
  },
  {
    name: "Sabine Krüger",
    initials: "SK",
    colorHex: "#16a34a",
    skills: ["Reifen", "Bremsen"],
    dailyCapacityHours: 8,
  },
  {
    name: "Jonas Wittmann",
    initials: "JW",
    colorHex: "#c026d3",
    skills: ["Elektrik", "Klimaservice"],
    dailyCapacityHours: 8,
  },
  {
    name: "Deniz Aydın",
    initials: "DA",
    colorHex: "#ea580c",
    skills: ["Motor", "Reifen", "HU/AU"],
    dailyCapacityHours: 6,
  },
] as const;

const CUSTOMERS = [
  "Thomas Bergmann",
  "Petra Schmidt",
  "Michael Wagner",
  "Anna Hoffmann",
  "Stefan Klein",
  "Julia Neumann",
  "Markus Becker",
  "Sandra Vogel",
  "Frank Lehmann",
  "Nicole Brandt",
  "Dirk Schuster",
  "Katrin Weiß",
  "Oliver Pape",
  "Melanie Krause",
  "Andreas Sommer",
  "Birgit Hartmann",
  "Kai Zimmermann",
  "Claudia Berger",
  "Jürgen Albrecht",
  "Ines Kaiser",
];

const VEHICLES: { make: string; model: string }[] = [
  { make: "VW", model: "Golf" },
  { make: "VW", model: "Passat" },
  { make: "BMW", model: "3er" },
  { make: "Mercedes-Benz", model: "C-Klasse" },
  { make: "Audi", model: "A4" },
  { make: "Opel", model: "Astra" },
  { make: "Škoda", model: "Octavia" },
  { make: "Ford", model: "Focus" },
  { make: "Renault", model: "Clio" },
  { make: "Seat", model: "Leon" },
];

const PART_CATALOG = [
  "Ölfilter",
  "Bremsbeläge vorne",
  "Bremsscheiben",
  "Zündkerzen",
  "Luftfilter",
  "Innenraumfilter",
  "Keilrippenriemen",
  "Stoßdämpfer",
  "Reifen 205/55 R16",
  "Kühlmittel",
  "Klimaanlagen-Kompressor",
];

function randomPlate(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const l1 = letters[randomInt(0, 25)];
  const l2 = letters[randomInt(0, 25)];
  const num = randomInt(10, 999);
  return `BS-${l1}${l2} ${num}`;
}

function randomStatusFor(
  dateISO: string,
  todayDateISO: string
): (typeof schema.jobStatusEnum.enumValues)[number] {
  if (dateISO < todayDateISO) {
    return pick(["fertig", "abgeholt", "abgeholt"] as const);
  }
  if (dateISO === todayDateISO) {
    return pick([
      "angenommen",
      "in_arbeit",
      "in_arbeit",
      "wartet_auf_teile",
      "fertig",
    ] as const);
  }
  return pick(["angenommen", "angenommen", "wartet_auf_teile"] as const);
}

/**
 * Wipes and re-seeds all demo tables. Job/booking dates are generated
 * relative to "now" so the demo calendar always looks alive after a
 * reset, never stale. Shared by the CLI seed script and the
 * /api/demo/reset route so both stay in sync by construction.
 */
export async function seedDatabase(
  db: PostgresJsDatabase<typeof schema>
): Promise<{ jobs: number; parts: number; bookingRequests: number }> {
  await db.delete(schema.jobParts);
  await db.delete(schema.jobs);
  await db.delete(schema.mechanics);
  await db.delete(schema.bookingRequests);

  const insertedMechanics = await db
    .insert(schema.mechanics)
    .values(MECHANICS.map((m) => ({ ...m, skills: [...m.skills] })))
    .returning();

  const today = todayISO();

  const jobRows: (typeof schema.jobs.$inferInsert)[] = [];

  for (let offset = -7; offset <= 7; offset++) {
    const dateISO = addDaysISO(today, offset);
    const weekday = parseDateISO(dateISO).getDay();
    if (weekday === 0 || weekday === 6) continue; // Mon–Fri only

    const jobsToday = randomInt(2, 4);
    const usedSlots = new Set<string>();

    for (let i = 0; i < jobsToday; i++) {
      let slot = pick(SLOTS);
      let guard = 0;
      while (usedSlots.has(slot) && guard < 10) {
        slot = pick(SLOTS);
        guard++;
      }
      usedSlots.add(slot);

      const service = pick(SERVICES);
      // ~40% of jobs use a vehicle from the KBA-Nummer demo table, so the
      // HSN/TSN shown in the job drawer is realistic (make/model match).
      const kbaVehicle = Math.random() < 0.4 ? pick(HSN_TSN_ENTRIES) : null;
      const vehicle = kbaVehicle ?? pick(VEHICLES);
      const unassigned = Math.random() < 0.15;
      const mechanic = unassigned ? null : pick(insertedMechanics);

      jobRows.push({
        customerName: pick(CUSTOMERS),
        customerPhone: `01${randomInt(50, 79)} ${randomInt(1000000, 9999999)}`,
        vehicleMake: vehicle.make,
        vehicleModel: vehicle.model,
        vehicleHsn: kbaVehicle?.hsn ?? null,
        vehicleTsn: kbaVehicle?.tsn ?? null,
        mileageKm: Math.random() < 0.85 ? randomInt(8000, 210000) : null,
        licensePlate: randomPlate(),
        serviceType: service.id,
        serviceLabel: service.label,
        date: dateISO,
        slot,
        durationMinutes: service.durationMinutes,
        status: randomStatusFor(dateISO, today),
        mechanicId: mechanic?.id ?? null,
        notes:
          Math.random() < 0.25
            ? pick([
                "Kunde wünscht Rückruf vor Abholung.",
                "Fahrzeug wird per Ersatzwagen abgeholt.",
                "Vorschäden an der Stoßstange dokumentiert.",
                "Kundin bringt Winterreifen selbst mit.",
              ])
            : null,
      });
    }
  }

  const insertedJobs = await db
    .insert(schema.jobs)
    .values(jobRows)
    .returning();

  const partRows: (typeof schema.jobParts.$inferInsert)[] = [];
  for (const job of insertedJobs) {
    const partCount = Math.random() < 0.5 ? 0 : randomInt(1, 4);
    for (let i = 0; i < partCount; i++) {
      const status = pick(["benoetigt", "bestellt", "geliefert"] as const);
      partRows.push({
        jobId: job.id,
        name: pick(PART_CATALOG),
        status,
        etaDate:
          status !== "geliefert" ? addDaysISO(today, randomInt(1, 6)) : null,
      });
    }
  }
  if (partRows.length > 0) {
    await db.insert(schema.jobParts).values(partRows);
  }

  const requestSlots = ["09:00", "10:30", "14:00"];
  const bookingRows: (typeof schema.bookingRequests.$inferInsert)[] = [];
  for (let i = 0; i < 3; i++) {
    const service = pick(SERVICES);
    const vehicle = pick(VEHICLES);
    // Weekdays only — matches the booking site's getBookableDays(), which
    // never offers a Sat/Sun slot in the first place.
    let requestDate = addDaysISO(today, randomInt(1, 5));
    while ([0, 6].includes(parseDateISO(requestDate).getDay())) {
      requestDate = addDaysISO(requestDate, 1);
    }
    bookingRows.push({
      customerName: pick(CUSTOMERS),
      phone: `01${randomInt(50, 79)} ${randomInt(1000000, 9999999)}`,
      email: "kunde@example.com",
      vehicleMake: vehicle.make,
      vehicleModel: vehicle.model,
      licensePlate: randomPlate(),
      mileageKm: randomInt(15000, 180000),
      serviceType: service.id,
      requestedDate: requestDate,
      requestedSlot: requestSlots[i],
      durationMinutes: service.durationMinutes,
      note: Math.random() < 0.5 ? "Bitte um kurze Rückmeldung, danke!" : null,
      status: "neu",
      source: "website",
    });
  }
  await db.insert(schema.bookingRequests).values(bookingRows);

  return {
    jobs: insertedJobs.length,
    parts: partRows.length,
    bookingRequests: bookingRows.length,
  };
}
