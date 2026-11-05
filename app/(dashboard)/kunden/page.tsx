import type { Metadata } from "next";
import { CustomersView } from "@/components/kunden/customers-view";
import { listCustomers } from "@/lib/repositories/customers";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";
import { utcToZoned } from "@/lib/scheduling/time";

export const metadata: Metadata = {
  title: "Kunden & Fahrzeuge",
  description: "Kundenstamm mit Fahrzeugen, HU-Terminen, Sprache und Einwilligungen.",
};

export default async function KundenPage() {
  const [customers, workshop, features] = await Promise.all([listCustomers(), getCurrentWorkshop(), getCurrentFeatures()]);
  const today = utcToZoned(new Date(), workshop.timezone).date;
  return <CustomersView customers={customers} today={today} scanEnabled={features.has("document_scan")} />;
}
