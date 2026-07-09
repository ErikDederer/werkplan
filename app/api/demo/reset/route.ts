import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { seedDatabase } from "@/lib/db/seed-data";

/** Manual/external trigger, e.g. `curl -X POST -H "x-demo-reset-secret: ..."`. */
export async function POST(request: Request) {
  const secret = request.headers.get("x-demo-reset-secret");
  if (!secret || secret !== process.env.DEMO_RESET_SECRET) {
    return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });
  }
  return runReset();
}

/** Vercel Cron always sends GET with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!auth || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });
  }
  return runReset();
}

async function runReset() {
  try {
    const result = await seedDatabase(getDb());
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[demo-reset]", err);
    return NextResponse.json(
      { error: "Zurücksetzen fehlgeschlagen." },
      { status: 500 }
    );
  }
}
