import "server-only";
import { after } from "next/server";
import { getDb } from "@/lib/db/client";
import { dispatchDueNotifications } from "./dispatch";

/**
 * Sends what an action just enqueued once the response is out, so the
 * customer gets their confirmation within seconds. pg_cron picks up
 * anything this misses within a minute.
 */
export function dispatchSoon(workshopId: string) {
  after(async () => {
    try {
      await dispatchDueNotifications(getDb(), { workshopId, budgetMs: 15_000 });
    } catch (err) {
      console.error("[notifications] immediate dispatch failed", err);
    }
  });
}
