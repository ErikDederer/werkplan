import { test } from "node:test";
import assert from "node:assert/strict";
import { canSpeak, recognizerFor, voiceFor, VOICE_MATRIX } from "@/lib/phone/voices";
import { SUPPORTED_LANGUAGES } from "@/lib/domain/workshop-settings";

test("voice matrix covers every supported customer language", () => {
  for (const l of SUPPORTED_LANGUAGES) assert.ok(VOICE_MATRIX[l], `missing ${l}`);
});

test("languages without voice or recognizer fall back to German", () => {
  for (const l of ["ku", "bs", "uk", "hr", "sq", "fa"]) {
    assert.equal(canSpeak(l), false, l);
    assert.equal(voiceFor(l).locale, "de-DE");
    assert.equal(recognizerFor(l).locale, "de-DE");
  }
});

test("supported phone languages use their own voice and recognizer", () => {
  for (const l of ["de", "en", "tr", "ru", "pl", "ar"]) assert.equal(canSpeak(l), true, l);
  assert.equal(voiceFor("tr").locale, "tr-TR");
  assert.equal(recognizerFor("ar").locale, "ar-EG");
});
