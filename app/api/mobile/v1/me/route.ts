import { authenticateMember, preflight } from "@/lib/mobile-api/auth";
import { mobileRoute, noStore } from "@/lib/mobile-api/handler";

export const OPTIONS = preflight;

/** Role, workshop and enabled features, so the app shows only what the plan includes. */
export async function GET(request: Request) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request);
    return Response.json(
      {
        workshopId: actor.workshopId,
        role: actor.role,
        mechanicId: actor.mechanicId,
        features: [...actor.features],
      },
      { headers: noStore }
    );
  });
}
