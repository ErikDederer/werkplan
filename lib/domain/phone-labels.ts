import type { CallOutcome } from "@/lib/db/schema";

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  booked: "Termin gebucht",
  rescheduled: "Termin verschoben",
  message: "Rückruf erbeten",
  transferred: "Weitergeleitet",
  info: "Auskunft",
  chat_link: "Chat-Link per SMS",
  abandoned: "Aufgelegt",
};

export const CALL_OUTCOME_TONE: Record<CallOutcome, "good" | "warning" | "neutral" | "critical"> = {
  booked: "good",
  rescheduled: "good",
  message: "warning",
  transferred: "neutral",
  info: "neutral",
  chat_link: "neutral",
  abandoned: "critical",
};
