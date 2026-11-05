import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { authenticateMember, preflight } from "@/lib/mobile-api/auth";
import { mobileRoute } from "@/lib/mobile-api/handler";
import { deleteFinding } from "@/lib/inspection/service";

export const OPTIONS = preflight;

/** Delete an own finding that hasn't been sent to the customer yet. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "digital_inspection");
    await deleteFinding(getDb(), actor, z.uuid().parse((await params).id));
    return new Response(null, { status: 204 });
  });
}
