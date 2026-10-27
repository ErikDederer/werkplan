import "server-only";
import { requireStaff } from "@/lib/auth/session";
import { getDb } from "./client";

/**
 * Every repository query crosses this boundary, including direct Server
 * Actions. The Drizzle connection bypasses RLS, so tenant isolation is
 * enforced here: callers must filter every query by the returned
 * workshopId.
 */
export async function getStaffScope() {
  const staff = await requireStaff();
  return { db: getDb(), workshopId: staff.workshopId, staff };
}
