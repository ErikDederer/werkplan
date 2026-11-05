import type Anthropic from "@anthropic-ai/sdk";
import { aiConfig } from "./config";
import type { ChatModel } from "./model";
import { TOOL_DEFINITIONS } from "./tool-definitions";
import type { ToolExecutor, TurnUi } from "./tools";

export type StoredMessage = {
  role: "user" | "assistant";
  content: Anthropic.Beta.BetaContentBlockParam[];
  /** What the customer typed or saw; null for tool round-trips. */
  displayText: string | null;
};

export type TurnResult = {
  reply: string;
  ui: TurnUi;
  /** Append-only additions to the stored history, in order. */
  newMessages: StoredMessage[];
  language?: string;
  status?: "booked" | "handoff";
  model: string;
};

const REFUSAL_REPLY =
  "Dabei kann ich leider nicht helfen. Für Fragen zu Ihrem Fahrzeug und Terminen bin ich gern da – oder rufen Sie uns direkt an.";
const TOO_LONG_REPLY =
  "Entschuldigung, das hat gerade nicht geklappt. Bitte versuchen Sie es noch einmal oder rufen Sie uns an.";

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

/**
 * One customer message → one assistant reply, with as many tool round-trips
 * as needed (bounded). History is append-only: assistant content (thinking,
 * fallback and tool_use blocks included) is stored exactly as returned so
 * the next turn replays it unchanged.
 */
export async function runTurn(input: {
  model: ChatModel;
  executor: ToolExecutor;
  system: string;
  history: StoredMessage[];
  userText: string;
  /** Defaults to the chat tools; the phone agent passes its own superset. */
  tools?: Anthropic.Beta.BetaTool[];
}): Promise<TurnResult> {
  const { model, executor, system } = input;
  const userMessage: StoredMessage = {
    role: "user",
    content: [{ type: "text", text: input.userText }],
    displayText: input.userText,
  };
  const newMessages: StoredMessage[] = [userMessage];
  const messages = (): Anthropic.Beta.BetaMessageParam[] =>
    [...input.history, ...newMessages].map((m) => ({ role: m.role, content: m.content }));

  const ui: TurnUi = {};
  let language: string | undefined;
  let status: TurnResult["status"];
  let usedModel = model.name;

  for (let iteration = 0; iteration < aiConfig.maxToolIterations; iteration++) {
    const response = await model.respond({ system, tools: input.tools ?? TOOL_DEFINITIONS, messages: messages() });
    usedModel = response.model;

    if (response.stopReason === "refusal") {
      // Nothing usable to store; the customer gets a neutral answer and the
      // conversation can continue with their next message.
      return { reply: REFUSAL_REPLY, ui, newMessages, language, status, model: usedModel };
    }

    const text = textOf(response.content);
    const toolUses = response.content.filter(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use"
    );
    const done = response.stopReason !== "tool_use" || toolUses.length === 0;

    // A tool_use cut off by max_tokens has no result to pair with; storing it
    // would make every later request invalid.
    const stored = done ? response.content.filter((b) => b.type !== "tool_use") : response.content;
    newMessages.push({
      role: "assistant",
      content: (stored.length
        ? stored
        : [{ type: "text", text: TOO_LONG_REPLY }]) as Anthropic.Beta.BetaContentBlockParam[],
      displayText: done && text ? text : null,
    });

    if (done) {
      return { reply: text || TOO_LONG_REPLY, ui, newMessages, language, status, model: usedModel };
    }

    // Sequential on purpose: create_booking and handoff have side effects.
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of toolUses) {
      const outcome = await executor.execute(call.name, call.input);
      if (outcome.ui) Object.assign(ui, outcome.ui);
      if (outcome.language) language = outcome.language;
      if (outcome.status) status = outcome.status;
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content: JSON.stringify(outcome.result),
        ...(outcome.isError ? { is_error: true } : {}),
      });
    }
    newMessages.push({ role: "user", content: results, displayText: null });
  }

  return { reply: TOO_LONG_REPLY, ui, newMessages, language, status, model: usedModel };
}
