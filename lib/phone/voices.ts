/**
 * Which languages the phone agent can speak and understand over Twilio
 * (TTS: <Say> voices, STT: <Gather> speech models). Verified against
 * Twilio's text-to-speech table, the <Gather> reference and Google STT V2's
 * language list (October 2026, see docs/languages.md). Languages without a
 * voice fall back by the fixed rule: offer German/English, or send an SMS
 * with a chat link in the caller's language.
 */

export type VoiceSupport = {
  /** Twilio <Say> voice and BCP-47 locale, or null if no voice exists. */
  tts: { voice: string; locale: string } | null;
  /** Twilio <Gather> speech model + locale, or null if not available. */
  stt: { model: string; locale: string } | null;
};

const G2 = "googlev2_telephony";
const CHIRP = "googlev2_chirp_3";

export const VOICE_MATRIX: Record<string, VoiceSupport> = {
  de: { tts: { voice: "Google.de-DE-Chirp3-HD-Aoede", locale: "de-DE" }, stt: { model: G2, locale: "de-DE" } },
  en: { tts: { voice: "Google.en-GB-Chirp3-HD-Aoede", locale: "en-GB" }, stt: { model: G2, locale: "en-GB" } },
  tr: { tts: { voice: "Google.tr-TR-Chirp3-HD-Aoede", locale: "tr-TR" }, stt: { model: "googlev2_long", locale: "tr-TR" } },
  ru: { tts: { voice: "Google.ru-RU-Chirp3-HD-Aoede", locale: "ru-RU" }, stt: { model: "googlev2_long", locale: "ru-RU" } },
  uk: { tts: null, stt: { model: "googlev2_long", locale: "uk-UA" } },
  pl: { tts: { voice: "Google.pl-PL-Chirp3-HD-Aoede", locale: "pl-PL" }, stt: { model: "googlev2_long", locale: "pl-PL" } },
  ar: { tts: { voice: "Google.ar-XA-Chirp3-HD-Aoede", locale: "ar-XA" }, stt: { model: "googlev2_long", locale: "ar-EG" } },
  ro: { tts: { voice: "Google.ro-RO-Wavenet-B", locale: "ro-RO" }, stt: { model: "googlev2_long", locale: "ro-RO" } },
  it: { tts: { voice: "Google.it-IT-Chirp3-HD-Aoede", locale: "it-IT" }, stt: { model: G2, locale: "it-IT" } },
  el: { tts: { voice: "Google.el-GR-Wavenet-B", locale: "el-GR" }, stt: { model: CHIRP, locale: "el-GR" } },
  hr: { tts: null, stt: { model: CHIRP, locale: "hr-HR" } },
  sr: { tts: null, stt: { model: CHIRP, locale: "sr-RS" } },
  bs: { tts: null, stt: null },
  bg: { tts: { voice: "Google.bg-BG-Standard-B", locale: "bg-BG" }, stt: { model: "googlev2_long", locale: "bg-BG" } },
  sq: { tts: null, stt: { model: CHIRP, locale: "sq-AL" } },
  fa: { tts: null, stt: { model: CHIRP, locale: "fa-IR" } },
  ku: { tts: null, stt: null },
  vi: { tts: { voice: "Google.vi-VN-Chirp3-HD-Aoede", locale: "vi-VN" }, stt: { model: "googlev2_long", locale: "vi-VN" } },
  es: { tts: { voice: "Google.es-ES-Chirp3-HD-Aoede", locale: "es-ES" }, stt: { model: "googlev2_long", locale: "es-ES" } },
  fr: { tts: { voice: "Google.fr-FR-Chirp3-HD-Aoede", locale: "fr-FR" }, stt: { model: G2, locale: "fr-FR" } },
};

/** A real phone conversation needs both directions. */
export function canSpeak(language: string | null | undefined): boolean {
  const v = language ? VOICE_MATRIX[language] : undefined;
  return !!v?.tts && !!v?.stt;
}

/** Voice for what we say; unsupported languages are spoken in German (the fallback offer itself). */
export function voiceFor(language: string | null | undefined): { voice: string; locale: string } {
  return (canSpeak(language) ? VOICE_MATRIX[language!].tts : null) ?? VOICE_MATRIX.de.tts!;
}

/** Recognizer for the caller's next answer. */
export function recognizerFor(language: string | null | undefined): { model: string; locale: string } {
  return (canSpeak(language) ? VOICE_MATRIX[language!].stt : null) ?? VOICE_MATRIX.de.stt!;
}
