import { getDb } from "@/lib/db/client";
import { unsubscribe } from "@/lib/notifications/unsubscribe";

/**
 * RFC 8058 one-click unsubscribe: mail clients POST here from the
 * List-Unsubscribe header. Humans use the page at /u/[token], which asks
 * for a click first so link scanners can't unsubscribe anyone.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ok = await unsubscribe(getDb(), token);
  return new Response(null, { status: ok ? 204 : 404 });
}
