import { createHash, randomBytes } from "node:crypto";

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** "wp_live_" + 32 random bytes, base64url. Shown once; only the hash is stored. */
export function generateApiKey(): string {
  return `wp_live_${randomBytes(32).toString("base64url")}`;
}
