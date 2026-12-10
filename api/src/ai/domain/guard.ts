/**
 * Abuse guard (decision 13/13): <= 6 messages/minute per user, 1 active job at a time, image <= 10 MB.
 * On excess the caller replies with a short "wait" message; a repeated warning pauses the user for
 * 10 minutes. A blocked message never reaches the model. Pure in-memory state (resets on restart);
 * the daily quota in ai-quota.ts is separate and untouched.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface GuardOptions {
  perMinute: number;
  windowMs: number;
  maxImageBytes: number;
  pauseMs: number;
  strikesToPause: number;
  strikeTtlMs: number;
  /** Minimum gap between two notices to the same user (prevents reply floods). */
  quietMs: number;
}

export const DEFAULT_GUARD: GuardOptions = {
  perMinute: 6,
  windowMs: 60_000,
  maxImageBytes: MAX_IMAGE_BYTES,
  pauseMs: 10 * 60_000,
  strikesToPause: 2,
  strikeTtlMs: 10 * 60_000,
  quietMs: 5_000,
};

export type GuardReason = "rate" | "busy" | "too_big" | "paused";
export type GuardVerdict =
  { allow: true } | { allow: false; reason: GuardReason; notify: boolean; retryAfterSec: number };

export interface GuardInput {
  now: number;
  /** queued|running jobs of this user (from the DB). */
  activeJobs: number;
  /** Declared size of the attached image, if any. Unknown/invalid values are not blocked here. */
  imageBytes?: number;
}

interface UserState {
  stamps: number[]; // accepted messages inside the window
  strikes: number;
  lastStrikeAt: number;
  pausedUntil: number;
  lastNoticeAt: number;
}

function assertPositiveInt(name: string, v: number): void {
  if (!Number.isFinite(v) || !Number.isInteger(v) || v <= 0)
    throw new RangeError(`guard option ${name} must be a positive integer, got ${v}`);
}

export function validateGuardOptions(o: GuardOptions): GuardOptions {
  for (const k of Object.keys(DEFAULT_GUARD) as (keyof GuardOptions)[]) assertPositiveInt(k, o[k]);
  return o;
}

/** Read overrides from env (invalid values are ignored and the default is kept). */
export function guardOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): GuardOptions {
  const pick = (key: string, def: number) => {
    const n = Number(env[key]);
    return Number.isInteger(n) && n > 0 ? n : def;
  };
  return {
    ...DEFAULT_GUARD,
    perMinute: pick("AI_RATE_PER_MIN", DEFAULT_GUARD.perMinute),
    pauseMs: pick("AI_PAUSE_MIN", DEFAULT_GUARD.pauseMs / 60_000) * 60_000,
    maxImageBytes: pick("AI_MAX_IMAGE_MB", DEFAULT_GUARD.maxImageBytes / 1024 / 1024) * 1024 * 1024,
  };
}

export class AiGuard {
  readonly opts: GuardOptions;
  private readonly users = new Map<string, UserState>();
  private lastPrune = 0;

  constructor(opts: Partial<GuardOptions> = {}) {
    this.opts = validateGuardOptions({ ...DEFAULT_GUARD, ...opts });
  }

  get size(): number {
    return this.users.size;
  }

  reset(): void {
    this.users.clear();
  }

  check(userId: string, input: GuardInput): GuardVerdict {
    const { now } = input;
    this.prune(now);
    const s = this.state(userId);
    if (now < s.pausedUntil)
      return {
        allow: false,
        reason: "paused",
        notify: false,
        retryAfterSec: Math.ceil((s.pausedUntil - now) / 1000),
      };

    s.stamps = s.stamps.filter((t) => now - t < this.opts.windowMs);
    const quiet = now - s.lastNoticeAt < this.opts.quietMs;

    if (s.stamps.length >= this.opts.perMinute) {
      const retryAfterSec = Math.max(1, Math.ceil((s.stamps[0] + this.opts.windowMs - now) / 1000));
      if (quiet) return { allow: false, reason: "rate", notify: false, retryAfterSec };
      if (now - s.lastStrikeAt > this.opts.strikeTtlMs) s.strikes = 0;
      s.strikes += 1;
      s.lastStrikeAt = now;
      s.lastNoticeAt = now;
      if (s.strikes >= this.opts.strikesToPause) {
        s.pausedUntil = now + this.opts.pauseMs;
        s.strikes = 0;
        return {
          allow: false,
          reason: "paused",
          notify: true,
          retryAfterSec: Math.ceil(this.opts.pauseMs / 1000),
        };
      }
      return { allow: false, reason: "rate", notify: true, retryAfterSec };
    }

    if (
      typeof input.imageBytes === "number" &&
      Number.isFinite(input.imageBytes) &&
      input.imageBytes > this.opts.maxImageBytes
    ) {
      s.lastNoticeAt = quiet ? s.lastNoticeAt : now;
      return { allow: false, reason: "too_big", notify: !quiet, retryAfterSec: 0 };
    }

    if (Math.max(0, input.activeJobs) >= 1) {
      s.lastNoticeAt = quiet ? s.lastNoticeAt : now;
      return { allow: false, reason: "busy", notify: !quiet, retryAfterSec: 0 };
    }

    s.stamps.push(now);
    return { allow: true };
  }

  private state(userId: string): UserState {
    let s = this.users.get(userId);
    if (!s) {
      s = { stamps: [], strikes: 0, lastStrikeAt: 0, pausedUntil: 0, lastNoticeAt: 0 };
      this.users.set(userId, s);
    }
    return s;
  }

  /** Drop idle users so the map cannot grow without bound. */
  private prune(now: number): void {
    if (now - this.lastPrune < 60_000) return;
    this.lastPrune = now;
    const idle = Math.max(this.opts.pauseMs, this.opts.strikeTtlMs, this.opts.windowMs) + 60_000;
    for (const [id, s] of this.users) {
      const last = Math.max(
        s.stamps[s.stamps.length - 1] ?? 0,
        s.lastStrikeAt,
        s.pausedUntil,
        s.lastNoticeAt,
      );
      if (now - last > idle) this.users.delete(id);
    }
  }
}
