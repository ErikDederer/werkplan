import "server-only";
import { createAuthClient, loadMembership } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import type { workshops } from "@/lib/db/schema";
import type { Feature } from "@/lib/domain/features";
import { ApiError } from "@/lib/public-api/auth";
import { loadWorkshopWithFeatures } from "@/lib/workshops/features";

/**
 * Mobile API (decision 12): the app calls WerkPlan with its Supabase
 * access token (`Authorization: Bearer <jwt>`). The token is verified
 * with Supabase Auth, the membership decides the workshop and role –
 * exactly like the dashboard session, so the same isolation applies.
 */
export type MobileActor = {
  userId: string;
  workshopId: string;
  role: "owner" | "meister" | "mechanic";
  mechanicId: string | null;
  workshop: typeof workshops.$inferSelect;
  features: Set<Feature>;
};

export async function authenticateMember(request: Request, feature?: Feature): Promise<MobileActor> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096) throw new ApiError(401, "unauthorized", "Bitte erneut anmelden.");
  const { data, error } = await createAuthClient().auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) throw new ApiError(401, "unauthorized", "Bitte erneut anmelden.");
  const membership = await loadMembership(data.user.id);
  if (!membership) throw new ApiError(403, "forbidden", "Kein Zugang zu einer Werkstatt.");
  const loaded = await loadWorkshopWithFeatures(getDb(), membership.workshopId);
  if (!loaded) throw new ApiError(403, "forbidden", "Kein Zugang zu einer Werkstatt.");
  if (feature && !loaded.features.has(feature)) {
    throw new ApiError(403, "feature_disabled", "Diese Funktion ist im Tarif der Werkstatt nicht enthalten.");
  }
  return {
    userId: data.user.id,
    workshopId: membership.workshopId,
    role: membership.role,
    mechanicId: membership.mechanicId,
    ...loaded,
  };
}

export const isManager = (actor: { role: string }) => actor.role === "owner" || actor.role === "meister";

/** Expo web runs on another origin; native apps don't send Origin at all. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function preflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function withCors(response: Response): Response {
  for (const [k, v] of Object.entries(CORS_HEADERS)) response.headers.set(k, v);
  return response;
}
