import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCalendar, foldLine, icsEscape } from "@/lib/connectors/ics";

const event = {
  uid: "job-1@werkplan",
  start: new Date("2026-11-10T07:00:00Z"),
  end: new Date("2026-11-10T08:00:00Z"),
  summary: "Inspektion – BS-AB 123",
  description: "Kunde: Müller, Tel. +49 151 1\nNotiz: Ersatzwagen; bitte anrufen",
  location: "Broitzemer Straße 200, 38102 Braunschweig",
  cancelled: false,
  sequence: 3,
  updatedAt: new Date("2026-11-05T12:00:00Z"),
};

test("calendar has CRLF lines, UTC times, escaped text", () => {
  const ics = buildCalendar({ name: "Werkstatt", events: [event] });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.includes("DTSTART:20261110T070000Z\r\n"));
  assert.ok(ics.includes("UID:job-1@werkplan"));
  assert.ok(ics.includes("STATUS:CONFIRMED"));
  assert.ok(ics.includes("Notiz: Ersatzwagen\; bitte anrufen") || ics.replace(/\r\n /g, "").includes("Notiz: Ersatzwagen\; bitte anrufen"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});

test("cancelled events and CANCEL method", () => {
  const ics = buildCalendar({ name: "W", method: "CANCEL", events: [{ ...event, cancelled: true }] });
  assert.ok(ics.includes("METHOD:CANCEL"));
  assert.ok(ics.includes("STATUS:CANCELLED"));
});

test("escaping and folding (75 octets, multi-byte safe)", () => {
  assert.equal(icsEscape("a,b;c\\d\ne"), "a\\,b\;c\\\\d\\ne");
  const long = "DESCRIPTION:" + "Ü".repeat(60);
  const folded = foldLine(long);
  for (const part of folded.split("\r\n")) assert.ok(Buffer.byteLength(part, "utf8") <= 75);
  assert.equal(folded.replace(/\r\n /g, ""), long);
});
