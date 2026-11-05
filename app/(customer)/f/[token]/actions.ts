"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { decideFinding } from "@/lib/inspection/approval";

export async function decideAction(token: string, findingId: string, decision: "approved" | "declined") {
  if (decision !== "approved" && decision !== "declined") redirect(`/f/${token}?error=invalid`);
  const result = await decideFinding(getDb(), token, findingId, decision);
  redirect(`/f/${token}?${result.ok ? `ok=${decision}` : `error=${result.reason}`}#${findingId}`);
}
