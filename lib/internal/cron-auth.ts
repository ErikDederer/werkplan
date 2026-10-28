import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Internal endpoints (pg_cron via pg_net, Vercel cron) authenticate with
 * `Authorization: Bearer $CRON_SECRET`. Without a configured secret they
 * are closed.
 */
export function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
