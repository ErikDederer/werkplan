import type { ChatModel, ModelRequest, ModelResponse } from "./model";

/**
 * Stand-in when no Anthropic credentials are configured (local dev, CI,
 * preview deployments). It never pretends to understand the customer: it
 * says plainly that the assistant is offline and points to the booking form
 * and phone, so the widget and the whole pipeline still run end to end.
 */
export class OfflineModel implements ChatModel {
  readonly name = "offline";

  async respond(_request: ModelRequest): Promise<ModelResponse> {
    return {
      content: [
        {
          type: "text",
          text:
            "Der digitale Assistent ist gerade nicht mit dem Sprachmodell verbunden (Offline-Modus). " +
            "Termine können Sie direkt über das Buchungsformular auf dieser Seite vereinbaren – " +
            "oder rufen Sie uns an, wir helfen gern weiter.",
          citations: null,
        },
      ],
      stopReason: "end_turn",
      model: this.name,
    };
  }
}
