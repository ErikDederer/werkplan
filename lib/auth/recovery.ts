/** Only recovery links may initialize the password-reset screen. */
export function readRecoveryTokens(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (params.has("error") || params.get("type") !== "recovery" || !access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}
