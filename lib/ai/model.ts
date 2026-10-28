import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { aiConfig, hasModelCredentials } from "./config";
import { OfflineModel } from "./offline-model";

export type ModelRequest = {
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Anthropic.Beta.BetaMessageParam[];
};

export type ModelResponse = {
  content: Anthropic.Beta.BetaContentBlock[];
  stopReason: Anthropic.Beta.BetaMessage["stop_reason"];
  model: string;
  usage?: { input: number; output: number; cacheRead: number };
};

/**
 * The provider seam. Production uses the Claude API; tests and key-less
 * environments use deterministic stand-ins. An EU-hosted deployment
 * (Amazon Bedrock eu-central-1 / Vertex europe-west) would be another
 * implementation of this interface — see docs/decisions.md.
 */
export interface ChatModel {
  readonly name: string;
  respond(request: ModelRequest): Promise<ModelResponse>;
}

export class AnthropicChatModel implements ChatModel {
  readonly name = aiConfig.model;
  private client = new Anthropic({ maxRetries: 2, timeout: 60_000 });

  async respond({ system, tools, messages }: ModelRequest): Promise<ModelResponse> {
    const response = await this.client.beta.messages.create({
      model: aiConfig.model,
      max_tokens: aiConfig.maxTokens,
      // Tools + system prompt are stable within a conversation; caching the
      // last block reuses the whole prefix on every following turn.
      cache_control: { type: "ephemeral" },
      system,
      tools,
      messages,
      output_config: { effort: aiConfig.effort },
      // If a safety classifier declines, Anthropic re-runs the request on its
      // recommended fallback model instead of returning a refusal.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    return {
      content: response.content,
      stopReason: response.stop_reason,
      model: response.model,
      usage: {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens,
        cacheRead: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
}

export function createChatModel(): ChatModel {
  return hasModelCredentials() ? new AnthropicChatModel() : new OfflineModel();
}
