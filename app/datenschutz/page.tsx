import type { Metadata } from "next";
import { LegalPageShell } from "@/components/layout/legal-page-shell";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: "Datenschutzerklärung",
  description: `Informationen zum Datenschutz und zur Verarbeitung von Daten bei ${siteConfig.business.name}.`,
};

export default function DatenschutzPage() {
  const { legal } = siteConfig;
  const { name, legalName, email } = siteConfig.business;

  return (
    <LegalPageShell>
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-24">
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          Datenschutzerklärung
        </h1>

        <div className="mt-10 space-y-10 text-sm leading-relaxed text-foreground">
          <section>
            <h2 className="text-base font-semibold">1. Verantwortlicher</h2>
            <p className="mt-2">
              Verantwortlich für die Datenverarbeitung im Sinne der
              Datenschutz-Grundverordnung (DSGVO) ist:
            </p>
            <p className="mt-2">
              {legalName || name}
              <br />
              {legal.street}
              <br />
              {legal.zipCity}
              <br />
              E-Mail: <a href={`mailto:${email}`}>{email}</a>
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">
              2. Öffentliche Demo — bitte keine echten Daten eingeben
            </h2>
            <p className="mt-2">
              WerkPlan ist eine öffentlich zugängliche Produkt-Demo ohne
              Login. Alle Kunden-, Fahrzeug- und Auftragsdaten, die Sie in
              der Anwendung sehen oder selbst anlegen, sind frei erfundene
              Demo-Daten. Sie werden in einer gemeinsam genutzten Datenbank
              gespeichert, die jede Besucherin und jeder Besucher der Demo
              einsehen und verändern kann, und täglich automatisch
              zurückgesetzt. Bitte geben Sie hier keine echten
              personenbezogenen Daten ein.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">
              3. Technische Zugriffsdaten
            </h2>
            <p className="mt-2">
              Beim Aufruf dieser Anwendung erhebt unser Hosting-Anbieter
              automatisch technische Zugriffsdaten (Server-Log-Files),
              darunter IP-Adresse, Datum und Uhrzeit der Anfrage,
              Browsertyp und -version sowie das verwendete Betriebssystem.
              Diese Daten sind technisch notwendig, um die Anwendung
              auszuliefern und die Betriebssicherheit zu gewährleisten
              (Art. 6 Abs. 1 lit. f DSGVO).
            </p>
            <p className="mt-2">
              Diese Anwendung verwendet keine Analyse- oder
              Marketing-Cookies und keine Tracking-Dienste Dritter. Da es
              keine Anmeldung gibt, werden auch keine Session-Cookies
              gesetzt — ein Cookie-Banner ist daher nicht erforderlich.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">
              4. Live-Verbindung (Supabase Realtime)
            </h2>
            <p className="mt-2">
              Die Ansicht &bdquo;Neue Anfragen&ldquo; hält über eine
              WebSocket-Verbindung zu unserem Datenbank-Anbieter Supabase
              (Supabase Inc.) eine Live-Verbindung offen, damit neue
              Online-Anfragen ohne Neuladen der Seite angezeigt werden. Über
              diese Verbindung werden ausschließlich die Demo-Auftragsdaten
              aus Abschnitt 2 übertragen, keine weiteren personenbezogenen
              Daten der Besucherin oder des Besuchers.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">5. Ihre Rechte</h2>
            <p className="mt-2">Sie haben jederzeit das Recht auf:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Auskunft über Ihre bei uns gespeicherten Daten (Art. 15 DSGVO)</li>
              <li>Berichtigung unrichtiger Daten (Art. 16 DSGVO)</li>
              <li>Löschung Ihrer Daten (Art. 17 DSGVO)</li>
              <li>Einschränkung der Verarbeitung (Art. 18 DSGVO)</li>
              <li>Datenübertragbarkeit (Art. 20 DSGVO)</li>
              <li>Widerspruch gegen die Verarbeitung (Art. 21 DSGVO)</li>
            </ul>
            <p className="mt-2">
              Zudem haben Sie das Recht, sich bei einer
              Datenschutz-Aufsichtsbehörde über die Verarbeitung Ihrer
              personenbezogenen Daten durch uns zu beschweren.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">6. SSL-/TLS-Verschlüsselung</h2>
            <p className="mt-2">
              Diese Anwendung nutzt aus Sicherheitsgründen eine SSL-/TLS-
              Verschlüsselung zur Übertragung aller Inhalte. Eine
              verschlüsselte Verbindung erkennen Sie am Präfix{" "}
              <code>https://</code> in der Adresszeile Ihres Browsers.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold">
              7. Aktualität und Änderung dieser Datenschutzerklärung
            </h2>
            <p className="mt-2">
              Diese Datenschutzerklärung ist aktuell gültig. Durch die
              Weiterentwicklung der Anwendung oder aufgrund geänderter
              gesetzlicher Vorgaben kann es notwendig werden, sie zu ändern.
            </p>
          </section>

          <p className="text-xs text-muted-foreground">
            Hinweis: Dies ist ein Konzeptprojekt. Die mit [ ] gekennzeichneten
            Angaben sind Platzhalter und werden vor einem echten Launch durch
            reale Daten ersetzt.
          </p>
        </div>
      </div>
    </LegalPageShell>
  );
}
