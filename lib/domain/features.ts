/**
 * Plans and feature flags. Every phase-gated capability is a feature;
 * a workshop's effective set is its plan's defaults plus explicit
 * per-workshop overrides from workshop_features (either direction).
 * UI hides what's off, and API routes / server actions reject it.
 */

export const FEATURES = [
  "werkplan_dashboard", // admin UI access (not part of the site-only plan)
  "online_booking",
  "smart_scheduling",
  "ai_chat",
  "notifications",
  "campaigns",
  "ai_translation", // customer messages in languages beyond DE/EN
  "digital_inspection",
  "ai_inspection_text",
  "document_scan",
  "ai_estimates",
  "ai_phone",
  "deposits",
  "analytics",
  "ai_digest",
  "calendar_connector",
] as const;

export type Feature = (typeof FEATURES)[number];

export type Plan = "site_only" | "basic" | "pro" | "ai";

const BASIC: Feature[] = [
  "werkplan_dashboard",
  "online_booking",
  "smart_scheduling",
  "notifications",
];

const PRO: Feature[] = [
  ...BASIC,
  "campaigns",
  "digital_inspection",
  "deposits",
  "analytics",
  "calendar_connector",
];

export const PLAN_FEATURES: Record<Plan, readonly Feature[]> = {
  // Website + AI assistant + notifications, bookings exported to the
  // workshop's existing DMS via a calendar connector.
  site_only: [
    "online_booking",
    "smart_scheduling",
    "ai_chat",
    "notifications",
    "ai_translation",
    "calendar_connector",
  ],
  basic: BASIC,
  pro: PRO,
  ai: [
    ...PRO,
    "ai_chat",
    "ai_translation",
    "ai_inspection_text",
    "document_scan",
    "ai_estimates",
    "ai_phone",
    "ai_digest",
  ],
};

export const PLAN_LABELS: Record<Plan, string> = {
  site_only: "Nur Website",
  basic: "Basic",
  pro: "Pro",
  ai: "AI",
};

export function isFeature(value: string): value is Feature {
  return (FEATURES as readonly string[]).includes(value);
}

export function resolveFeatures(
  plan: Plan,
  overrides: { feature: string; enabled: boolean }[]
): Set<Feature> {
  const result = new Set<Feature>(PLAN_FEATURES[plan]);
  for (const o of overrides) {
    if (!isFeature(o.feature)) continue;
    if (o.enabled) result.add(o.feature);
    else result.delete(o.feature);
  }
  return result;
}
