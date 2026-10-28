import type { Metadata } from "next";
import { TemplateEditor } from "@/components/nachrichten/template-editor";
import { listTemplateOverrides } from "@/lib/repositories/notifications";
import { getCurrentFeatures } from "@/lib/repositories/workshops";

export const metadata: Metadata = {
  title: "Nachrichtenvorlagen",
  description: "Texte der automatischen Kundennachrichten auf Deutsch und Englisch anpassen.",
};

export default async function VorlagenPage() {
  const [overrides, features] = await Promise.all([listTemplateOverrides(), getCurrentFeatures()]);
  return <TemplateEditor overrides={overrides} campaignsEnabled={features.has("campaigns")} />;
}
