# Sprachen

Kunden können mit dem Assistenten in jeder der unten genannten Sprachen
schreiben (später auch sprechen). Intern bleibt alles Deutsch.

## Grundregeln

| Was | Sprache |
| --- | --- |
| Antworten des Assistenten | Sprache der letzten Kundennachricht; Wechsel jederzeit, sofort |
| Auftragsnotiz (`notes_de`), Gesprächszusammenfassung (`summary_de`), Übergabegrund (`reason_de`) | immer Deutsch |
| Original-Transkript | Sprache des Kunden, unverändert gespeichert (`ai_messages.display_text`) |
| `customers.preferred_language` / `ai_conversations.language` | ISO-639-1-Code, vom Modell bei Buchung/Übergabe gemeldet, vorher per Heuristik geschätzt |
| Folgekommunikation (Bestätigung, Erinnerung, Freigabelinks) | `preferred_language` des Kunden (Phase 3) |
| Widget-Oberfläche | Deutsch, Englisch wenn der Browser nicht Deutsch ist |

## Chat (Phase 2)

Text läuft über Claude (`ANTHROPIC_MODEL`, Standard `claude-sonnet-5-5`), das
alle Sprachen der Pflichtliste im Text beherrscht. Die Spracherkennung im
Server (`lib/ai/language.ts`) ist nur ein Hinweis für Schreibrichtung und
Vorbelegung; maßgeblich ist die vom Modell gemeldete Sprache.

| Sprache | Code | Schreibrichtung im Widget | Heuristik erkennt | Getestet |
| --- | --- | --- | --- | --- |
| Deutsch | de | LTR | ja | Unit + Eval |
| Englisch | en | LTR | ja | Unit + Eval (Sprachwechsel) |
| Türkisch | tr | LTR | ja | Unit + Eval + Integrationstest |
| Russisch | ru | LTR | ja | Unit + Eval |
| Ukrainisch | uk | LTR | ja | Unit + Eval |
| Polnisch | pl | LTR | ja | Unit + Eval |
| Arabisch | ar | **RTL** | ja | Unit + Eval |
| Persisch (Farsi) | fa | **RTL** | ja | Unit |
| Rumänisch | ro | LTR | ja (Wortliste) | – |
| Italienisch | it | LTR | ja (Wortliste) | – |
| Griechisch | el | LTR | ja (Schrift) | – |
| Kroatisch / Serbisch / Bosnisch | hr / sr / bs | LTR | hr (Latein), sr (Kyrillisch) | – |
| Bulgarisch | bg | LTR | eingeschränkt | – |
| Albanisch | sq | LTR | ja (Wortliste) | – |
| Kurdisch (Kurmandschi) | ku | LTR (Lateinschrift) | nein → Modell meldet | – |
| Vietnamesisch | vi | LTR | ja (Diakritika) | – |
| Spanisch | es | LTR | ja (Wortliste) | – |
| Französisch | fr | LTR | ja (Wortliste) | – |

RTL: Jede Sprechblase hat `dir="auto"` (Arabisch/Persisch werden pro Nachricht
korrekt gesetzt), der Verlauf übernimmt die Gesprächsrichtung aus der
API-Antwort (`dir`). Dasselbe gilt für die Transkriptansicht in WerkPlan.

Prüfen:

- `npm test` — Spracherkennung für de, tr, ru, uk, pl, ar, fa, en; Ablauf
  mit Skript-Modell.
- `npm run test:int` — türkisches Gespräch bucht Ende-zu-Ende; Sprache landet
  bei Kunde und Gespräch.
- `npm run eval:chat` (braucht `ANTHROPIC_API_KEY`) — echte Modellantworten
  für de, tr, ru, uk, pl, ar, Sprachwechsel de→en, Sicherheitsfall; prüft
  Antwortsprache, benutzte Werkzeuge und dass genannte Preise aus dem Katalog
  stammen.

## Kundennachrichten (Phase 3)

- Sprache = `customers.preferred_language` (gesetzt von Online-Buchung und
  KI-Chat).
- `de`/`en`: Vorlage der Werkstatt bzw. eingebauter Text.
- Alle anderen Sprachen der Liste: der deutsche Vorlagentext wird von Claude
  übersetzt (nur Vorlage mit `{{platzhaltern}}`, keine Kundendaten), pro
  Werkstatt gecacht. Leistungsnamen und Abmeldehinweise ebenso.
- Datum/Uhrzeit/Wochentag/Monat über `Intl` in der Kundensprache (Serbisch in
  lateinischer Schrift; Kurmanji fällt mangels Locale-Daten auf Englisch
  zurück, der Text selbst ist übersetzt).
- Rückfall auf Englisch, wenn die Funktion `ai_translation` fehlt, kein
  Modellzugang besteht oder eine Übersetzung Platzhalter verliert.
- Kundenseiten (Termin verwalten, Abmelden) gibt es auf Deutsch und Englisch
  (Vorgabe: Kunden-UI DE/EN); Kunden mit anderer Sprache sehen Englisch.
- WhatsApp: die freigegebene Meta-Vorlage muss je Sprache existieren
  (`language.code` = Kundensprache).

## Befunde und Freigaben (Phase 4)

- Kundentext je Befund: Claude schreibt ihn direkt in `customers.preferred_language`
  (alle Sprachen der Liste) plus deutsche Kontrollfassung für den Meister.
- Die Nachricht mit dem Freigabelink nutzt die DE/EN-Vorlage bzw. die
  KI-Übersetzung der Vorlage (wie Phase 3).
- Freigabeseite `/f/[token]`: Oberfläche DE/EN, Befundtexte in Kundensprache
  mit `dir="auto"` (Arabisch/Persisch rechts-nach-links).
- Sprachnotizen der Mechaniker: Transkript in Originalsprache, Zusammenfassung
  immer Deutsch.

## Telefon (Phase 6)

Anbieter: **Twilio Programmable Voice** – Spracherkennung über `<Gather input="speech">`
(Google STT V2 über Twilio), Sprachausgabe über `<Say>` (Google-Stimmen über
Twilio). Beides läuft hinter dem Adapter `lib/phone` (Entscheidung 34); im
Simulator wird Text statt Audio übertragen, der Ablauf ist derselbe.

Geprüft am 05.11.2026 gegen die Twilio-Dokumentation
([Text-to-Speech-Stimmen](https://www.twilio.com/docs/voice/twiml/say/text-speech),
[`<Gather>`](https://www.twilio.com/docs/voice/twiml/gather)) und Googles
[Liste der STT-V2-Sprachen](https://docs.cloud.google.com/speech-to-text/v2/docs/speech-to-text-supported-languages).
Twilio unterstützt die Google-Modelle `chirp` und `chirp_2` nicht; maßgeblich
sind `googlev2_long/short/telephony/telephony_short` und `googlev2_chirp_3`.
„Teilweise geprüft“ heißt: aus dem zusammengefassten Teil der sehr langen
Google-Tabelle, nicht wörtlich gelesen.

| Sprache | STT (Twilio `<Gather>`) | TTS (Twilio `<Say>`) | Telefon? | Fallback |
| --- | --- | --- | --- | --- |
| Deutsch | de-DE, `googlev2_telephony` | `Google.de-DE-Chirp3-HD-Aoede` | ja | – |
| Englisch | en-GB, `googlev2_telephony` | `Google.en-GB-Chirp3-HD-Aoede` | ja | – |
| Türkisch | tr-TR, `googlev2_long` (teilw. geprüft) | `Google.tr-TR-Chirp3-HD-Aoede` (teilw. geprüft) | ja | – |
| Russisch | ru-RU, `googlev2_long` (teilw. geprüft) | `Google.ru-RU-Chirp3-HD-Aoede` (teilw. geprüft) | ja | – |
| Ukrainisch | uk-UA, `googlev2_long` (teilw. geprüft) | **keine Stimme** | nein | DE/EN anbieten oder SMS mit Chat-Link |
| Polnisch | pl-PL, `googlev2_long` | `Google.pl-PL-Chirp3-HD-Aoede` | ja | – |
| Arabisch | ar-EG u. a., `googlev2_long` | `Google.ar-XA-Chirp3-HD-Aoede` | ja | – |
| Rumänisch | ro-RO, `googlev2_long` (teilw. geprüft) | `Google.ro-RO-Wavenet-B` (teilw. geprüft) | ja | – |
| Italienisch | it-IT, `googlev2_telephony` | `Google.it-IT-Chirp3-HD-Aoede` | ja | – |
| Griechisch | el-GR, nur `googlev2_chirp_3` | `Google.el-GR-Wavenet-B` | ja (eingeschränkt) | – |
| Kroatisch | hr-HR, nur `googlev2_chirp_3` | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Serbisch | sr-RS, nur `googlev2_chirp_3` (teilw. geprüft) | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Bosnisch | **nicht verfügbar** | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Bulgarisch | bg-BG, `googlev2_long` | `Google.bg-BG-Standard-B` | ja (Standardstimme) | – |
| Albanisch | sq-AL, nur `googlev2_chirp_3` | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Persisch | fa-IR, nur `googlev2_chirp_3` (teilw. geprüft) | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Kurdisch (Kurmandschi) | **nicht verfügbar** (nur Sorani ckb, nicht über Twilio) | **keine Stimme** | nein | DE/EN oder Chat-Link |
| Vietnamesisch | vi-VN, `googlev2_long` (teilw. geprüft) | `Google.vi-VN-Chirp3-HD-Aoede` (teilw. geprüft) | ja | – |
| Spanisch | es-ES, `googlev2_long` | `Google.es-ES-Chirp3-HD-Aoede` | ja | – |
| Französisch | fr-FR, `googlev2_telephony` | `Google.fr-FR-Chirp3-HD-Aoede` | ja | – |

Umsetzung: `lib/phone/voices.ts` (gleiche Tabelle im Code). Eine Sprache gilt
als telefonfähig, wenn STT **und** TTS vorhanden sind. Für alle anderen gilt
die feste Fallback-Regel: Der Agent antwortet auf Deutsch, bietet Deutsch oder
Englisch an **oder** schickt per SMS (Outbox-Ereignis `phone_chat_link`) einen
Link zum Website-Chat (`/?chat=1&lang=<code>`), der Text ist in die Sprache des
Anrufers übersetzt.

Bekannte Grenzen:

- `<Gather>` braucht die Sprache vorab. Der erste Satz wird mit Deutsch
  erkannt; Google erkennt fremdsprachige Sätze dabei oft trotzdem brauchbar,
  danach stellt der Agent den Recognizer auf die Anrufersprache um. Für echte
  Spracherkennung ohne Vorgabe wäre Twilio ConversationRelay oder Deepgram
  `nova-3` mit `multi` der nächste Schritt (nicht umgesetzt).
- Die Stimme richtet sich nach der Sprache des gesprochenen Textes, der
  Recognizer nach der Sprache des Anrufers.
- Die Telefon-Matrix sollte vor dem Live-Gang mit Testanrufen pro Sprache
  bestätigt werden (Qualität, nicht nur Verfügbarkeit).
