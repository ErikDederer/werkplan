import "server-only";
import { requireStaff } from "@/lib/auth/session";
import { getDb } from "./client";

// Every repository query crosses this boundary, including direct Server Actions.
export async function getStaffDb() {
  await requireStaff();
  return getDb();
}
