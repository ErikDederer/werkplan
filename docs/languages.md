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

## Telefon (Phase 6) — noch offen

Die Anbieterauswahl für Spracherkennung (STT) und Sprachausgabe (TTS) erfolgt
in Phase 6. Die Matrix wird dann mit **geprüften** Angaben der Anbieter
gefüllt; ungeprüfte Annahmen stehen hier bewusst nicht.

| Sprache | STT-Anbieter | TTS-Anbieter | Qualität ausreichend? | Fallback |
| --- | --- | --- | --- | --- |
| alle Pflichtsprachen | wird in Phase 6 geprüft | wird in Phase 6 geprüft | – | siehe unten |

Fallback-Regel (fest): Ist die Stimme in einer Sprache nicht gut genug
(Kandidat: Kurmandschi), bietet der Agent höflich Deutsch oder Englisch an
**oder** nimmt das Anliegen auf und schickt per SMS einen Link zum Chat in der
Sprache des Kunden.
