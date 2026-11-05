import { getDb } from "@/lib/db/client";
import { ApiError, authenticateSite, clientIp, enforceRateLimit, errorResponse } from "@/lib/public-api/auth";
import { scanRegistration } from "@/lib/documents/scan";
import { StorageUnavailableError } from "@/lib/storage/media";

export const maxDuration = 60;

/**
 * Website booking: photo of the Fahrzeugschein (multipart field "file")
 * → extracted vehicle fields for the customer to check. The scan id goes
 * along with the booking; the image is deleted after the retention period.
 */
export async function POST(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "document_scan");
    await enforceRateLimit(`scan:${workshop.id}:${clientIp(request)}`, 8, 3600);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "missing_file", "Bitte ein Foto auswählen.");
    const result = await scanRegistration(getDb(), workshop.id, file, "website");
    return Response.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof StorageUnavailableError) return errorResponse(new ApiError(503, "storage_unavailable", "Upload ist gerade nicht möglich."));
    return errorResponse(err);
  }
}
