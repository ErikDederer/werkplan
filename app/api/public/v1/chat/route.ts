import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { getCustomerTranscript, handleChatMessage } from "@/lib/ai/chat-service";
import { aiConfig } from "@/lib/ai/config";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import {
  ApiError,
  authenticateSite,
  clientIp,
  enforceRateLimit,
  errorResponse,
} from "@/lib/public-api/auth";

// One turn can involve several model and tool round-trips.
export const maxDuration = 60;

const messageSchema = z.object({
  message: z.string().max(aiConfig.maxMessageChars * 2),
  conversationId: z.uuid().nullable().optional(),
  token: z.string().min(20).max(200).nullable().optional(),
  privacyAccepted: z.boolean().optional(),
});

/** One customer message to the AI booking assistant. */
export async function POST(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "ai_chat");
    const body = await request.json().catch(() => null);
    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, "invalid_body", "Ungültige Anfrage.");

    const reply = await handleChatMessage({
      db: getDb(),
      workshop,
      ip: clientIp(request),
      ...parsed.data,
    });
    if (reply.status === "booked") dispatchSoon(workshop.id);
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Restores the visible transcript (widget reload). The token travels in a header so it never lands in URL logs. */
export async function GET(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "ai_chat");
    await enforceRateLimit(`chat-read:${workshop.id}:${clientIp(request)}`, 60, 600);
    const params = new URL(request.url).searchParams;
    const query = z
      .object({ conversationId: z.uuid(), token: z.string().min(20).max(200) })
      .safeParse({ conversationId: params.get("conversationId"), token: request.headers.get("x-chat-token") });
    if (!query.success) throw new ApiError(400, "invalid_query", "Ungültige Anfrage.");

    const transcript = await getCustomerTranscript({ db: getDb(), workshop, ...query.data });
    return Response.json(transcript, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
