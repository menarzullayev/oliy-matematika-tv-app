/**
 * Mini App storage layer: Telegram CloudStorage (device-independent) with a
 * localStorage fallback, plus the versioned key/value schemas built on top.
 *
 * Rules (docs/qa/AI_DECISIONS_2026-11-14.md, decision 8; Bot API CloudStorage docs):
 *  - key: 1..128 chars, only A-Z a-z 0-9 _ -
 *  - value: 0..4096 chars (UTF-16 length of the JS string)
 *  - at most 1024 keys per user+bot
 *  - callbacks are node-style `(error, result)`; some clients may never call back
 *  - NO personal data is stored here. Only UI state (cursor, flags, preferences).
 *  - The server stays the source of truth for answers/scores/deadlines. Everything
 *    restored from this layer is advisory UI state and is validated before use.
 *
 * This file is deliberately dependency-free at runtime (type-only imports) so the
 * node test runner can load it directly (see webapp/test/storage.test.ts).
 */
import type { TgCloudStorage } from "./telegram";

export const SCHEMA_VERSION = 1;
/** Every key is prefixed with the schema version, so a v2 can coexist with v1. */
export const KEY_PREFIX = `mp${SCHEMA_VERSION}_`;
export const ATTEMPT_KEY_PREFIX = `${KEY_PREFIX}att_`;
export const PREFS_KEY = `${KEY_PREFIX}prefs`;

export const MAX_KEY_LEN = 128;
export const MAX_VALUE_LEN = 4096;
export const MAX_KEYS = 1024;
/** CloudStorage may never call back on broken clients — never hang the UI on it. */
export const CLOUD_TIMEOUT_MS = 4000;
/** Saved attempt UI state older than this is ignored (server deadline is far shorter). */
export const ATTEMPT_TTL_MS = 3 * 24 * 60 * 60 * 1000;

const KEY_RE = /^[A-Za-z0-9_-]+$/;

export function isValidKey(key: unknown): key is string {
  return (
    typeof key === "string" && key.length >= 1 && key.length <= MAX_KEY_LEN && KEY_RE.test(key)
  );
}

export function isValidValue(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_VALUE_LEN;
}

/** `mp1_att_<attemptId>`; null when the id would produce an invalid Telegram key. */
export function attemptKey(attemptId: string): string | null {
  const k = `${ATTEMPT_KEY_PREFIX}${attemptId}`;
  return isValidKey(k) ? k : null;
}

// ───────────────────────── backends ─────────────────────────

/** Subset of the Web Storage API we rely on (also easy to fake in tests). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export interface KvBackend {
  readonly kind: "cloud" | "local";
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<boolean>;
  remove(key: string): Promise<boolean>;
  keys(): Promise<string[] | null>;
}

/** Wraps one node-style callback API call into a promise that always settles. */
function callCloud<T>(
  timeoutMs: number,
  fallback: T,
  invoke: (done: (err: unknown, result?: unknown) => void) => void,
  pick: (result: unknown) => T,
): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (v: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(fallback), timeoutMs);
    try {
      invoke((err, result) => {
        if (err) finish(fallback);
        else {
          try {
            finish(pick(result));
          } catch {
            finish(fallback);
          }
        }
      });
    } catch {
      // WebAppCloudStorageParamInvalid / WebAppMethodUnsupported are thrown synchronously
      finish(fallback);
    }
  });
}

export function cloudBackend(cs: TgCloudStorage, timeoutMs: number = CLOUD_TIMEOUT_MS): KvBackend {
  return {
    kind: "cloud",
    get: (key) =>
      isValidKey(key)
        ? callCloud<string | null>(
            timeoutMs,
            null,
            (done) => cs.getItem(key, done),
            // CloudStorage returns "" for a missing key
            (r) => (typeof r === "string" && r !== "" ? r : null),
          )
        : Promise.resolve(null),
    set: (key, value) =>
      isValidKey(key) && isValidValue(value)
        ? callCloud<boolean>(
            timeoutMs,
            false,
            (done) => cs.setItem(key, value, done),
            (r) => r === true,
          )
        : Promise.resolve(false),
    remove: (key) =>
      isValidKey(key)
        ? callCloud<boolean>(
            timeoutMs,
            false,
            (done) => cs.removeItem(key, done),
            (r) => r === true,
          )
        : Promise.resolve(false),
    keys: () =>
      callCloud<string[] | null>(
        timeoutMs,
        null,
        (done) => cs.getKeys(done),
        (r) => (Array.isArray(r) ? r.filter((k): k is string => typeof k === "string") : null),
      ),
  };
}

export function localBackend(ls: StorageLike): KvBackend {
  return {
    kind: "local",
    get: async (key) => {
      try {
        const v = ls.getItem(key);
        return v === null || v === "" ? null : v;
      } catch {
        return null;
      }
    },
    set: async (key, value) => {
      if (!isValidKey(key) || !isValidValue(value)) return false;
      try {
        ls.setItem(key, value);
        return true;
      } catch {
        return false; // quota / private mode
      }
    },
    remove: async (key) => {
      try {
        ls.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
    keys: async () => {
      try {
        const out: string[] = [];
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i);
          if (k) out.push(k);
        }
        return out;
      } catch {
        return null;
      }
    },
  };
}

// ───────────────────────── facade ─────────────────────────

export interface Kv {
  /** true when Telegram CloudStorage is usable right now (version >= 6.9). */
  cloudAvailable(): boolean;
  /** Raw values from both stores (null = absent / unreadable). */
  getBoth(key: string): Promise<{ cloud: string | null; local: string | null }>;
  /** Write-through: local always, cloud when available. true if at least one store accepted. */
  set(key: string, value: string): Promise<boolean>;
  remove(key: string): Promise<boolean>;
  /** Union of keys of both stores. */
  keys(): Promise<string[]>;
}

export interface KvOptions {
  /** Late-bound so the Telegram object can appear after module load. */
  getCloud: () => TgCloudStorage | undefined;
  getLocal: () => StorageLike | undefined;
  timeoutMs?: number;
}

export function createKv(opts: KvOptions): Kv {
  const cloud = (): KvBackend | null => {
    try {
      const cs = opts.getCloud();
      return cs ? cloudBackend(cs, opts.timeoutMs ?? CLOUD_TIMEOUT_MS) : null;
    } catch {
      return null;
    }
  };
  const local = (): KvBackend | null => {
    try {
      const ls = opts.getLocal();
      return ls ? localBackend(ls) : null;
    } catch {
      return null; // accessing window.localStorage itself can throw
    }
  };
  return {
    cloudAvailable: () => cloud() !== null,
    async getBoth(key) {
      const [c, l] = await Promise.all([cloud()?.get(key) ?? null, local()?.get(key) ?? null]);
      return { cloud: c, local: l };
    },
    async set(key, value) {
      if (!isValidKey(key) || !isValidValue(value)) return false;
      const [c, l] = await Promise.all([
        cloud()?.set(key, value) ?? false,
        local()?.set(key, value) ?? false,
      ]);
      return c || l;
    },
    async remove(key) {
      const [c, l] = await Promise.all([
        cloud()?.remove(key) ?? false,
        local()?.remove(key) ?? false,
      ]);
      return c || l;
    },
    async keys() {
      const [c, l] = await Promise.all([cloud()?.keys() ?? null, local()?.keys() ?? null]);
      return [...new Set([...(c ?? []), ...(l ?? [])])];
    },
  };
}

// ───────────────────────── attempt state ─────────────────────────

/**
 * In-progress test attempt UI state. Contains NO answers and NO correctness:
 * answers come from the server (`attempt.answers`); score is computed server-side.
 */
export interface AttemptState {
  v: number;
  /** attempt id this state belongs to (server UUID, not personal data) */
  aid: string;
  /** current question index */
  i: number;
  /** flagged question indexes (sorted, unique) */
  fl: number[];
  /** unsent selected-answer draft: question index + option id */
  dr?: { q: number; o: string };
  /** advisory: seconds remaining when saved. The server deadline always wins. */
  rem?: number;
  /** saved at (epoch ms) — newest copy wins between devices/stores */
  t: number;
}

export interface AttemptCtx {
  attemptId: string;
  /** number of questions (bounds for indexes) */
  total: number;
  now: number;
}

const OPTION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Serialises to <= MAX_VALUE_LEN chars, degrading gracefully (drop draft, then trim flags). */
export function encodeAttemptState(state: AttemptState): string {
  const base: AttemptState = {
    v: SCHEMA_VERSION,
    aid: state.aid,
    i: state.i,
    fl: [...new Set(state.fl)].sort((a, b) => a - b),
    t: state.t,
  };
  if (state.dr) base.dr = state.dr;
  if (typeof state.rem === "number") base.rem = Math.max(0, Math.floor(state.rem));
  let s = JSON.stringify(base);
  if (s.length <= MAX_VALUE_LEN) return s;
  delete base.dr;
  s = JSON.stringify(base);
  while (s.length > MAX_VALUE_LEN && base.fl.length > 0) {
    base.fl = base.fl.slice(0, Math.floor(base.fl.length * 0.8));
    s = JSON.stringify(base);
  }
  return s;
}

function isIndex(n: unknown, total: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < total;
}

/** Strict validation: corrupt / foreign / future-version / stale data yields null. */
export function decodeAttemptState(raw: string | null, ctx: AttemptCtx): AttemptState | null {
  if (!raw || raw.length > MAX_VALUE_LEN) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  if (r.v !== SCHEMA_VERSION) return null;
  if (r.aid !== ctx.attemptId) return null;
  if (typeof r.t !== "number" || !Number.isFinite(r.t)) return null;
  if (r.t > ctx.now + 60_000) return null; // from the future — clock garbage
  if (ctx.now - r.t > ATTEMPT_TTL_MS) return null;
  if (!isIndex(r.i, ctx.total)) return null;
  const fl = Array.isArray(r.fl) ? r.fl.filter((n): n is number => isIndex(n, ctx.total)) : [];
  const out: AttemptState = {
    v: SCHEMA_VERSION,
    aid: ctx.attemptId,
    i: r.i,
    fl: [...new Set(fl)].sort((a, b) => a - b),
    t: r.t,
  };
  const dr = r.dr as { q?: unknown; o?: unknown } | undefined;
  if (dr && isIndex(dr.q, ctx.total) && typeof dr.o === "string" && OPTION_ID_RE.test(dr.o)) {
    out.dr = { q: dr.q, o: dr.o };
  }
  if (typeof r.rem === "number" && Number.isFinite(r.rem) && r.rem >= 0 && r.rem <= 7 * 24 * 3600) {
    out.rem = Math.floor(r.rem);
  }
  return out;
}

export async function saveAttemptState(kv: Kv, state: AttemptState): Promise<boolean> {
  const key = attemptKey(state.aid);
  if (!key) return false;
  return kv.set(key, encodeAttemptState(state));
}

/** Newest valid copy across CloudStorage and localStorage (null when none). */
export async function loadAttemptState(kv: Kv, ctx: AttemptCtx): Promise<AttemptState | null> {
  const key = attemptKey(ctx.attemptId);
  if (!key) return null;
  const { cloud, local } = await kv.getBoth(key);
  const a = decodeAttemptState(cloud, ctx);
  const b = decodeAttemptState(local, ctx);
  if (a && b) return a.t >= b.t ? a : b;
  return a ?? b;
}

export async function clearAttemptState(kv: Kv, attemptId: string): Promise<void> {
  const key = attemptKey(attemptId);
  if (key) await kv.remove(key);
}

/**
 * Remove saved states of OTHER attempts (abandoned ones). A user has a single active
 * attempt, so this keeps key count tiny (limit is 1024). Best-effort.
 */
export async function pruneStaleAttemptStates(kv: Kv, keepAttemptId: string): Promise<number> {
  const keep = attemptKey(keepAttemptId);
  let removed = 0;
  try {
    for (const k of await kv.keys()) {
      if (k.startsWith(ATTEMPT_KEY_PREFIX) && k !== keep && isValidKey(k)) {
        if (await kv.remove(k)) removed++;
      }
    }
  } catch {
    /* best-effort */
  }
  return removed;
}

// ───────────────────────── preferences ─────────────────────────

export interface Prefs {
  v: number;
  lang?: string;
  theme?: "light" | "dark";
  haptics?: boolean;
  t: number;
}

const LANG_RE = /^[a-z]{2,3}$/;

export function encodePrefs(p: Prefs): string {
  const out: Prefs = { v: SCHEMA_VERSION, t: p.t };
  if (p.lang !== undefined && LANG_RE.test(p.lang)) out.lang = p.lang;
  if (p.theme === "light" || p.theme === "dark") out.theme = p.theme;
  if (typeof p.haptics === "boolean") out.haptics = p.haptics;
  return JSON.stringify(out);
}

export function decodePrefs(raw: string | null): Prefs | null {
  if (!raw || raw.length > MAX_VALUE_LEN) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  if (r.v !== SCHEMA_VERSION) return null;
  if (typeof r.t !== "number" || !Number.isFinite(r.t)) return null;
  const out: Prefs = { v: SCHEMA_VERSION, t: r.t };
  if (typeof r.lang === "string" && LANG_RE.test(r.lang)) out.lang = r.lang;
  if (r.theme === "light" || r.theme === "dark") out.theme = r.theme;
  if (typeof r.haptics === "boolean") out.haptics = r.haptics;
  return out;
}

export async function loadPrefs(kv: Kv): Promise<Prefs | null> {
  const { cloud, local } = await kv.getBoth(PREFS_KEY);
  const a = decodePrefs(cloud);
  const b = decodePrefs(local);
  if (a && b) return a.t >= b.t ? a : b;
  return a ?? b;
}

/** Merge `patch` into the newest stored prefs and write through. */
export async function savePrefs(
  kv: Kv,
  patch: Partial<Pick<Prefs, "lang" | "theme" | "haptics">>,
  now: number = Date.now(),
): Promise<Prefs> {
  const cur = await loadPrefs(kv);
  const next: Prefs = {
    v: SCHEMA_VERSION,
    t: now,
    lang: cur?.lang,
    theme: cur?.theme,
    haptics: cur?.haptics,
  };
  if (patch.lang !== undefined) next.lang = patch.lang;
  if (patch.theme !== undefined) next.theme = patch.theme;
  if (patch.haptics !== undefined) next.haptics = patch.haptics;
  await kv.set(PREFS_KEY, encodePrefs(next));
  return next;
}
