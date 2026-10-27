/**
 * SQLSTATE 23P01: an insert/update hit jobs_no_mechanic_overlap or
 * jobs_no_bay_overlap — the mechanic or bay is already busy in that time
 * range. Drizzle wraps driver errors, so the code may sit on `cause`.
 */
export function isOverlapError(err: unknown): boolean {
  return pgCode(err) === "23P01";
}

/**
 * Two concurrent inserts whose time ranges overlap can each wait for the
 * other inside the exclusion-constraint check; Postgres then aborts one
 * with 40P01. For the loser that means the same thing as 23P01: someone
 * else holds that resource now.
 */
export function isBookingConflict(err: unknown): boolean {
  const code = pgCode(err);
  return code === "23P01" || code === "40P01";
}

/** SQLSTATE 42501, raised by the guard trigger when a mechanic tries to move a job. */
export function isForbiddenError(err: unknown): boolean {
  return pgCode(err) === "42501";
}

function pgCode(err: unknown): string | undefined {
  let current: unknown = err;
  for (let depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export const OVERLAP_MESSAGE =
  "Mechaniker oder Arbeitsplatz ist in diesem Zeitraum bereits belegt.";
