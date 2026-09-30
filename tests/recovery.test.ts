import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecoveryTokens } from "../lib/auth/recovery";

test("only a complete recovery link initializes password change", () => {
  assert.deepEqual(readRecoveryTokens("#type=recovery&access_token=test-access&refresh_token=test-refresh"), { access_token: "test-access", refresh_token: "test-refresh" });
  for (const hash of ["", "#type=recovery", "#type=signup&access_token=a&refresh_token=r", "#type=recovery&access_token=a", "#type=recovery&access_token=a&refresh_token=r&error=access_denied"]) assert.equal(readRecoveryTokens(hash), null);
});
