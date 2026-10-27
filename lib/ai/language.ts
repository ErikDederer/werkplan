import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/lib/domain/workshop-settings";

/** Written right-to-left in the chat widget. */
const RTL_LANGUAGES = new Set(["ar", "fa", "ku-arab"]);

export function isRtl(language: string | null | undefined): boolean {
  return !!language && RTL_LANGUAGES.has(language);
}

export function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** Whole-word matcher that works beyond ASCII (\b doesn't for Cyrillic, ä, ğ …). */
const words = (list: string) => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, "gu");

/**
 * Cheap best-effort guess of a message's language, used only for UI
 * direction and as a hint before the model reports the language it is
 * actually answering in (the model's `customer_language` wins). Script-based
 * languages are reliable; Latin-script ones rely on characteristic letters
 * and frequent words, so short messages may come back null.
 */
export function detectLanguage(text: string): SupportedLanguage | null {
  const t = text.toLowerCase();
  const letters = count(t, /\p{L}/gu);
  if (letters === 0) return null;

  // Persian-specific letters (پ چ ژ گ) and Farsi forms of ک/ی separate fa from ar.
  const arabicScript = count(t, /[؀-ۿ]/g);
  if (arabicScript / letters > 0.5) {
    return /[پچژگکی]/.test(t) ? "fa" : "ar";
  }

  const cyrillic = count(t, /[Ѐ-ӿ]/g);
  if (cyrillic / letters > 0.5) {
    if (/[ђћџљњ]/.test(t)) return "sr";
    const uk = count(t, /[іїєґ]/g) * 3 + count(t, words("чи|мене|добрий|дякую|будь|ласка|гальма|автівка|потрібно|хочу записатися")) * 2;
    const ru = count(t, /[ыэё]/g) * 3 + count(t, words("что|меня|можно|пожалуйста|здравствуйте|тормоза|машина|спасибо|нужно")) * 2;
    const bg = count(t, words("колата|благодаря|искам|моля|здравейте")) * 2;
    if (bg > uk && bg > ru) return "bg";
    return uk > ru ? "uk" : "ru";
  }

  if (count(t, /[Ͱ-Ͽ]/g) / letters > 0.5) return "el";
  if (/[À-ỹ]/.test(t) && /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/.test(t)) return "vi";

  const scores: Record<string, number> = {
    tr: count(t, /[ğşı]/g) * 3 + count(t, words("bir|ve|için|araba|arabamın|lütfen|merhaba|randevu|değil|var|istiyorum")) * 2,
    pl: count(t, /[ąęłńśźż]/g) * 3 + count(t, words("nie|jest|samochód|samochodzie|proszę|dzień|się|mam|czy|mogę")) * 2,
    ro: count(t, /[ăîșțş]/g) * 2 + count(t, words("și|nu|mașina|vă|rog|bună|programare")) * 2,
    hr: count(t, /[čćđž]/g) * 2 + count(t, words("je|nije|molim|dobar|imam|kočnice")),
    sq: count(t, /[ëç]/g) * 2 + count(t, words("është|dhe|makina|faleminderit|përshëndetje")) * 2,
    de: count(t, /[äöüß]/g) * 2 + count(t, words("ich|und|nicht|ist|mein|meine|bitte|termin|auto|habe|hätte|der|die|das|gern")) * 2,
    en: count(t, words("the|and|my|is|are|please|car|appointment|have|need|hello|hi|can|book")) * 2,
    it: count(t, words("il|che|non|la|per|macchina|buongiorno|grazie|vorrei")) * 2,
    es: count(t, /[ñ¿¡]/g) * 3 + count(t, words("el|que|coche|hola|gracias|cita|tengo|necesito")) * 2,
    fr: count(t, /[àâçèêëîïôûœ]/g) + count(t, words("le|je|est|voiture|bonjour|merci|rendez-vous|j'ai")) * 2,
  };
  const [best, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return score >= 2 ? (best as SupportedLanguage) : null;
}
