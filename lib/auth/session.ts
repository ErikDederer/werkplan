import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { workshopMembers } from "@/lib/db/schema";
import { resolveStaff, type Membership } from "./policy";

export const SESSION_COOKIE = "werkplan-access-token";

export function createAuthClient() {
  const url = process.env.SUPABASE_AUTH_URL;
  const key = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Staff authentication is not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** First workshop the user belongs to (multi-workshop switching is not supported yet). */
export async function loadMembership(userId: string): Promise<Membership | null> {
  const [row] = await getDb()
    .select({ workshopId: workshopMembers.workshopId, role: workshopMembers.role, mechanicId: workshopMembers.mechanicId })
    .from(workshopMembers)
    .where(eq(workshopMembers.userId, userId))
    .orderBy(asc(workshopMembers.createdAt))
    .limit(1);
  return row ?? null;
}

// Memoized per request: layout, page and repositories share one Auth round-trip.
export const getStaff = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return resolveStaff(token, async (jwt) => {
    const { data, error } = await createAuthClient().auth.getUser(jwt);
    return error ? null : data.user;
  }, loadMembership);
});

export async function requireStaff() {
  const staff = await getStaff();
  if (!staff) redirect("/login");
  return staff;
}
