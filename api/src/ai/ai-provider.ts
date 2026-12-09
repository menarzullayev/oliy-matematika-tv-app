/**
 * AI provider switch (pure helpers, no I/O): `subscription` (Claude subscription token, primary) or `api`
 * (ANTHROPIC_API_KEY). Credentials live only in the server-side env file; they are handed to the Python
 * pipeline process and nowhere else (never logged, never sent to a user, masked in captured errors).
 */
export const PROVIDERS = ["subscription", "api"] as const;
export type AiProvider = (typeof PROVIDERS)[number];

/** Credential variable each provider needs. */
export const PROVIDER_KEY: Record<AiProvider, string> = {
  subscription: "CLAUDE_CODE_OAUTH_TOKEN",
  api: "ANTHROPIC_API_KEY",
};
/** Every credential variable we know of: only the chosen provider's one may reach the pipeline. */
const CREDENTIAL_KEYS = new Set([
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
]);

export const FAIL_ALERT_THRESHOLD = 3;

export function isProvider(x: unknown): x is AiProvider {
  return typeof x === "string" && (PROVIDERS as readonly string[]).includes(x);
}

/** Unknown/legacy DB value -> the safe default (subscription). */
export function normalizeProvider(x: unknown): AiProvider {
  return isProvider(x) ? x : "subscription";
}

export type ProviderEnv = { ok: true; env: Record<string, string> } | { ok: false; error: string };

/**
 * Environment additions for the pipeline: the chosen provider's credential plus any non-credential entries
 * of the env file. The other provider's credential is dropped on purpose (the CLI prefers an API key when
 * both exist, which would silently bill the wrong account).
 */
export function buildProviderEnv(
  provider: AiProvider,
  secrets: Record<string, string>,
): ProviderEnv {
  const key = PROVIDER_KEY[provider];
  const value = secrets[key];
  if (!value) return { ok: false, error: `provider_key_missing:${provider}` };
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets)) if (!CREDENTIAL_KEYS.has(k)) env[k] = v;
  env[key] = value;
  env.AISOLVER_PROVIDER = provider;
  return { ok: true, env };
}

/** Replaces every secret value in a text with `***`. */
export function maskSecrets(text: string, secrets: Record<string, string>): string {
  return Object.values(secrets)
    .filter((v) => v.length > 8)
    .reduce((s, v) => s.split(v).join("***"), text);
}

/** Consecutive-failure counter per provider; `record` returns true exactly once per failure streak (at the threshold). */
export class ProviderHealth {
  private fails: Record<AiProvider, number> = { subscription: 0, api: 0 };
  constructor(private readonly threshold = FAIL_ALERT_THRESHOLD) {}

  record(provider: AiProvider, ok: boolean): boolean {
    if (ok) {
      this.fails[provider] = 0;
      return false;
    }
    this.fails[provider] += 1;
    return this.fails[provider] === this.threshold;
  }

  streak(provider: AiProvider): number {
    return this.fails[provider];
  }
}
