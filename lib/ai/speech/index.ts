import "server-only";
import { detectLanguage } from "@/lib/ai/language";

/**
 * Speech-to-text behind an adapter (decision 27). The real implementation
 * speaks the OpenAI-compatible /audio/transcriptions API, which OpenAI,
 * Azure OpenAI and self-hosted Whisper servers (e.g. in an EU data centre)
 * all offer. Without STT_API_KEY the mock answers with a clearly marked
 * demo transcript, so the whole flow runs without keys; the UI labels it
 * "simuliert".
 */

export type Transcription = {
  text: string;
  /** ISO-639-1 if the provider reports it, otherwise a heuristic guess. */
  language: string | null;
  simulated: boolean;
  provider: string;
};

export type AudioInput = { bytes: Uint8Array; type: string; filename: string; languageHint?: string | null };

export interface SpeechToText {
  readonly provider: string;
  transcribe(audio: AudioInput): Promise<Transcription>;
}

export class OpenAiCompatibleTranscriber implements SpeechToText {
  readonly provider = "openai-compatible";
  private base = (process.env.STT_API_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  private model = process.env.STT_MODEL || "whisper-1";

  static isConfigured() {
    return Boolean(process.env.STT_API_KEY);
  }

  async transcribe(audio: AudioInput): Promise<Transcription> {
    const form = new FormData();
    form.append("file", new Blob([audio.bytes as BlobPart], { type: audio.type }), audio.filename);
    form.append("model", this.model);
    const verbose = this.model.startsWith("whisper");
    form.append("response_format", verbose ? "verbose_json" : "json");
    if (audio.languageHint) form.append("language", audio.languageHint);
    const res = await fetch(`${this.base}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.STT_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`STT ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { text?: string; language?: string };
    const text = (data.text ?? "").trim();
    return {
      text,
      language: whisperLanguage(data.language) ?? detectLanguage(text),
      simulated: false,
      provider: this.provider,
    };
  }
}

/** Whisper reports names ("german"); map the common ones to ISO codes. */
function whisperLanguage(name?: string): string | null {
  if (!name) return null;
  if (/^[a-z]{2}$/.test(name)) return name;
  const map: Record<string, string> = {
    german: "de", english: "en", turkish: "tr", russian: "ru", ukrainian: "uk", polish: "pl",
    arabic: "ar", romanian: "ro", italian: "it", greek: "el", croatian: "hr", serbian: "sr",
    bosnian: "bs", bulgarian: "bg", albanian: "sq", persian: "fa", vietnamese: "vi", spanish: "es", french: "fr",
  };
  return map[name.toLowerCase()] ?? null;
}

const DEMO_TRANSCRIPT =
  "Bremsbeläge vorne sind fast runter, ungefähr zwei Millimeter. Scheiben gehen noch. Sollte heute gemacht werden.";

export class MockTranscriber implements SpeechToText {
  readonly provider = "mock";
  async transcribe(): Promise<Transcription> {
    return { text: DEMO_TRANSCRIPT, language: "de", simulated: true, provider: this.provider };
  }
}

export function createTranscriber(): SpeechToText {
  return OpenAiCompatibleTranscriber.isConfigured() ? new OpenAiCompatibleTranscriber() : new MockTranscriber();
}
