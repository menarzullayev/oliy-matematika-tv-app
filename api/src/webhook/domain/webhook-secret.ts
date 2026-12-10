import { createHash, timingSafeEqual } from "crypto";

/** Telegram sends the `setWebhook` secret_token in this header. */
export const SECRET_TOKEN_HEADER = "x-telegram-bot-api-secret-token";
/** Telegram allows 1-256 chars of [A-Za-z0-9_-]; we demand >= 24 for entropy. */
export const SECRET_TOKEN_MIN_LENGTH = 24;
export const SECRET_TOKEN_MAX_LENGTH = 256;

/** True when `v` is a string usable as a secret_token (length 24..256, [A-Za-z0-9_-]). */
export function isValidSecretToken(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length >= SECRET_TOKEN_MIN_LENGTH &&
    v.length <= SECRET_TOKEN_MAX_LENGTH &&
    /^[A-Za-z0-9_-]+$/.test(v)
  );
}

/**
 * Constant-time, length-safe string comparison: both sides are hashed to 32 bytes
 * first, so timingSafeEqual never sees different lengths and length is not leaked.
 * Non-strings never match.
 */
export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

export type SecretTokenVerdict = "ok" | "mismatch" | "not_configured";

export interface SecretTokenGateOptions {
  /** Read lazily on every call so tests/ops can change it. Default: process.env. */
  env?: Record<string, string | undefined>;
  /** Called at most ONCE per gate when production has no usable secret token configured. */
  onMisconfigured?: () => void;
}

/**
 * Verifies the `X-Telegram-Bot-Api-Secret-Token` header against
 * TELEGRAM_WEBHOOK_SECRET_TOKEN.
 *  - production + env missing/invalid => fail closed ("mismatch" for every request, logged once);
 *  - non-production + env missing     => "not_configured" (header check skipped, dev/test convenience);
 *  - env present                      => strict constant-time comparison; header must be a string.
 */
export function createSecretTokenGate(opts: SecretTokenGateOptions = {}) {
  let warned = false;
  return {
    check(header: unknown): SecretTokenVerdict {
      const env = opts.env ?? process.env;
      const expected = env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
      if (!isValidSecretToken(expected)) {
        if (env.NODE_ENV === "production") {
          if (!warned) {
            warned = true;
            opts.onMisconfigured?.();
          }
          return "mismatch";
        }
        return "not_configured";
      }
      return safeEqual(header, expected) ? "ok" : "mismatch";
    },
  };
}
