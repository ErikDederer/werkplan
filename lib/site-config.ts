/**
 * Single source of truth for WerkPlan's identity: legal/footer data and
 * SEO defaults. WerkPlan is an admin dashboard, not a marketing site —
 * most content lives in the data layer (lib/repositories), not here.
 */

export type NavLink = {
  label: string;
  href: string;
};

export const siteConfig = {
  business: {
    name: "WerkPlan",
    tagline: "Werkstattverwaltung für Kfz-Meisterbetriebe",
    legalName: "WerkPlan Software GmbH",
    phone: "+49 30 1234567",
    phoneDisplay: "030 123 4567",
    email: "info@werkplan-demo.example",
    address: {
      street: "Musterstraße 12",
      zip: "10115",
      city: "Berlin",
    },
  },

  seo: {
    baseUrl: "https://werkplan-demo.example",
    defaultTitle: "WerkPlan – Werkstattverwaltung für Kfz-Betriebe",
    defaultDescription:
      "Kalender, Auslastung und Aufträge für Kfz-Werkstätten an einem Ort – inklusive Live-Anfragen von der öffentlichen Buchungsseite.",
    ogImage: "/og-image.jpg",
  },

  nav: [
    { label: "Kalender", href: "/kalender" },
    { label: "Auslastung", href: "/auslastung" },
    { label: "Aufträge", href: "/auftraege" },
    { label: "Anfragen", href: "/anfragen" },
  ] satisfies NavLink[],

  legal: {
    representative: "[Vorname Nachname]",
    street: "[Straße Nr.]",
    zipCity: "[PLZ Ort]",
    registerCourt: "[Registergericht]",
    registerNumber: "[Registernummer]",
    vatId: "[USt-IdNr.]",
    responsibleForContent: "[Vorname Nachname]",
  },
} as const;

export type SiteConfig = typeof siteConfig;
