import { getDb } from "@/lib/db/client";
import { resolveClick } from "@/lib/notifications/unsubscribe";

/** Tracked link from a campaign or review request. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const target = await resolveClick(getDb(), token);
  if (!target) return new Response("Dieser Link ist ungültig oder abgelaufen.", { status: 404 });
  return Response.redirect(target, 302);
}
