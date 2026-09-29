import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { verifyStaffToken } from "./policy";

export const SESSION_COOKIE = "werkplan-access-token";

export function createAuthClient() {
  const url = process.env.SUPABASE_AUTH_URL;
  const key = process.env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Staff authentication is not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function getStaff() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifyStaffToken(token, process.env.WERKPLAN_STAFF_USER_IDS, async (jwt) => {
    const { data, error } = await createAuthClient().auth.getUser(jwt);
    return error ? null : data.user;
  });
}

export async function requireStaff() {
  const staff = await getStaff();
  if (!staff) redirect("/login");
  return staff;
}
