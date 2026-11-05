import { eq } from "drizzle-orm";
import { z } from "zod";
import { getStaffScope } from "@/lib/db/staff-client";
import { workshops } from "@/lib/db/schema";
import { getEstimate } from "@/lib/estimates/service";
import { renderEstimatePdf } from "@/lib/estimates/pdf";

/** Staff only: PDF export of a Kostenvoranschlag. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!z.uuid().safeParse(id).success) return new Response("Nicht gefunden", { status: 404 });
  const { db, workshopId } = await getStaffScope();
  const estimate = await getEstimate(db, workshopId, id);
  if (!estimate) return new Response("Nicht gefunden", { status: 404 });
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, workshopId));
  const bytes = await renderEstimatePdf(estimate, workshop);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Kostenvoranschlag-${estimate.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
