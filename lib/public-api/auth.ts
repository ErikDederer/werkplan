import "server-only";
import { timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { workshopFeatures, workshops } from "@/lib/db/schema";
import { resolveFeatures, type Feature } from "@/lib/domain/features";
import { hashApiKey } from "./keys";

export type SiteClient = {
  workshop: typeof workshops.$inferSelect;
  features: Set<Feature>;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown
  ) {
    super(message);
  }
}

/**
 * Resolves the calling workshop from `Authorization: Bearer <site key>`.
 * The key is the only credential: it identifies the tenant, so the public
 * site needs no database access or workshop id of its own.
 */
export async function authenticateSite(request: Request, feature: Feature): Promise<SiteClient> {
  const header = request.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!key.startsWith("wp_live_") || key.length > 200) {
    throw new ApiError(401, "unauthorized", "Ungültiger oder fehlender API-Schlüssel.");
  }
  const hash = hashApiKey(key);
  const db = getDb();
  const [workshop] = await db.select().from(workshops).where(eq(workshops.siteApiKeyHash, hash));
  // Constant-time compare as defense in depth (the lookup itself is by hash).
  if (
    !workshop?.siteApiKeyHash ||
    !timingSafeEqual(Buffer.from(workshop.siteApiKeyHash), Buffer.from(hash))
  ) {
    throw new ApiError(401, "unauthorized", "Ungültiger oder fehlender API-Schlüssel.");
  }

  const overrides = await db
    .select({ feature: workshopFeatures.feature, enabled: workshopFeatures.enabled })
    .from(workshopFeatures)
    .where(eq(workshopFeatures.workshopId, workshop.id));
  const features = resolveFeatures(workshop.plan, overrides);
  if (!features.has(feature)) {
    throw new ApiError(403, "feature_disabled", "Diese Funktion ist im Tarif der Werkstatt nicht enthalten.");
  }
  return { workshop, features };
}

/**
 * Fixed-window limit shared across serverless instances (Postgres).
 * `subject` is usually workshop + end-user IP, forwarded by the site.
 */
export async function enforceRateLimit(subject: string, limit: number, windowSeconds: number) {
  const rows = await getDb().execute<{ hits: number }>(
    sql`select private.rate_limit_hit(${subject}, ${windowSeconds}) as hits`
  );
  const hits = Number(rows[0]?.hits ?? 0);
  if (hits > limit) {
    throw new ApiError(429, "rate_limited", "Zu viele Anfragen. Bitte versuchen Sie es später erneut.");
  }
}

/** End-user IP as forwarded by the trusted site server (after key auth). */
export function clientIp(request: Request): string {
  return (
    request.headers.get("x-end-user-ip")?.split(",")[0].trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "unknown"
  ).slice(0, 64);
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return Response.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status }
    );
  }
  console.error("[public-api]", err);
  return Response.json(
    { error: { code: "internal", message: "Interner Fehler. Bitte später erneut versuchen." } },
    { status: 500 }
  );
}
