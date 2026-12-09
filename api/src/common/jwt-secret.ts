import { INSECURE_JWT_FALLBACK } from "./env-guard";

/**
 * The JWT signing secret: JWT_SECRET, else the dev fallback. env-guard refuses that fallback when
 * NODE_ENV=production, so every JWT module reads it from here (one source, the same constant).
 */
export function jwtSecret(env: Record<string, string | undefined> = process.env): string {
  return env.JWT_SECRET || INSECURE_JWT_FALLBACK;
}
