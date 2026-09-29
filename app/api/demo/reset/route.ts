import { NextResponse } from "next/server";
// Shared booking records must never be deleted by a demo reset or cron request.
function disabled() {
  return NextResponse.json({ error: "Demo-Reset ist deaktiviert." }, { status: 410 });
}
export const GET = disabled;
export const POST = disabled;
