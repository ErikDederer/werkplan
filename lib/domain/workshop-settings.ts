import { z } from "zod";

/**
 * Shape of workshops.settings (jsonb). Parsed leniently: unknown keys are
 * dropped and a broken value falls back to defaults instead of breaking
 * the public site or the assistant.
 */
export const workshopSettingsSchema = z.object({
  googleReviewUrl: z.url().optional(),
  cancellationPolicy: z
    .object({
      freeCancellationHours: z.number().int().min(0).max(168),
      textDe: z.string(),
      textEn: z.string(),
    })
    .optional(),
  faq: z
    .array(
      z.object({
        topic: z.string(),
        questionDe: z.string(),
        answerDe: z.string(),
        questionEn: z.string(),
        answerEn: z.string(),
      })
    )
    .default([]),
});

export type WorkshopSettings = z.infer<typeof workshopSettingsSchema>;

export function parseWorkshopSettings(raw: unknown): WorkshopSettings {
  const parsed = workshopSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { faq: [] };
}

/** Customer languages the platform communicates in (see docs/languages.md). */
export const SUPPORTED_LANGUAGES = [
  "de", "en", "tr", "ru", "uk", "pl", "ar", "ro", "it", "el",
  "hr", "sr", "bs", "bg", "sq", "fa", "ku", "vi", "es", "fr",
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
