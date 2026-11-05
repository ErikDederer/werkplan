import "server-only";
import { ZodError } from "zod";
import { errorResponse, ApiError } from "@/lib/public-api/auth";
import { StorageUnavailableError } from "@/lib/storage/media";
import { withCors } from "./auth";

/** Shared error mapping for /api/mobile/v1 routes (JSON + CORS). */
export async function mobileRoute(fn: () => Promise<Response>): Promise<Response> {
  try {
    return withCors(await fn());
  } catch (err) {
    if (err instanceof ZodError) {
      return withCors(errorResponse(new ApiError(400, "invalid_body", "Bitte Eingaben prüfen.", {
        fields: err.issues.map((i) => i.path.join(".")),
      })));
    }
    if (err instanceof StorageUnavailableError) {
      return withCors(errorResponse(new ApiError(503, "storage_unavailable", err.message)));
    }
    return withCors(errorResponse(err));
  }
}

export const noStore = { "Cache-Control": "no-store" };
