/**
 * "Batafsil" button (pure helpers, no I/O). The button sits under every short solution and expands it into the
 * thorough version. It uses NO daily solve quota (it never creates an ai_jobs row); its cost is added to the
 * original job (`cost_usd` + `meta.bfCost`) so the monthly budget sees it.
 *
 * State lives in the original job's meta (flat keys, so it can be filtered with a plain `contains`):
 *   bfState "running" | "done" | "failed", bfAt (ms), bfTries, bfCost, bfPath, solution, statement
 */
export const BF_PREFIX = "bf:";
export const BF_TTL_MS = 24 * 3_600_000; // older buttons are stale (the stored solution is not kept forever)
export const BF_RUNNING_STALE_MS = 12 * 60_000; // longer than the 10-minute pipeline cap: a dead run may be retried
export const BF_MAX_TRIES_PER_JOB = 2;
export const BF_DAILY_PER_USER = 10;
export const BF_MAX_CONCURRENT = 2;
export const BF_MAX_SOLUTION_CHARS = 8000;
export const BF_MAX_STATEMENT_CHARS = 2000;

export const BF_TEXT = {
  button: "📚 Batafsil",
  askLine: "📚 Batafsil variant kerakmi?",
  started: "⏳ Batafsil yechim tayyorlanmoqda (1–2 daqiqa)…",
  running: "Batafsil yechim tayyorlanmoqda, biroz kuting…",
  done: "Batafsil yechim allaqachon yuborilgan.",
  stale: "Bu tugma eskirgan. Masalani qayta yuboring.",
  missing: "Bu yechim uchun batafsil variant mavjud emas.",
  gone: "Bu tugma sizga tegishli emas yoki eskirgan.",
  tries: "Bu yechim uchun batafsil variant chiqmadi. Masalani qayta yuboring.",
  daily: "Bugungi batafsil limiti tugadi. Ertaga urinib ko'ring.",
  userBusy: "Avval oldingi batafsil yechim tugasin.",
  busy: "Hozir band, birozdan keyin qayta bosing.",
  disabled: "Xizmat vaqtincha to'xtatilgan. Keyinroq urinib ko'ring.",
  failed: "Kechirasiz, batafsil variant bu safar chiqmadi. Tugmani qayta bosib ko'ring.",
  failedFinal: "Kechirasiz, batafsil variant chiqmadi. Masalani qayta yuborishingiz mumkin.",
};

export const bfKeyboard = (jobId: string) => ({
  inline_keyboard: [[{ text: BF_TEXT.button, callback_data: `${BF_PREFIX}${jobId}` }]],
});

/** callback_data -> original job id (strict uuid) or null. */
export function parseBfData(data: string): string | null {
  const m = String(data).match(/^bf:([0-9a-f-]{36})$/);
  return m ? m[1] : null;
}

export interface BfMeta {
  bfState?: "running" | "done" | "failed";
  bfAt?: number;
  bfTries?: number;
  solution?: string;
  statement?: string;
  [k: string]: unknown;
}

export interface BfDecisionInput {
  status: string;
  createdAt: number;
  meta: BfMeta;
  now: number;
  userDayCount: number; // this user's expansions finished in the last 24 h
  userRunning: number; // this user's other (non-stale) running expansions
  globalRunning: number;
}

export type BfDecision = { act: "start" } | { act: "deny"; toast: string };

/** Pure decision order: eligibility -> stale -> idempotency -> per-job tries -> per-user limits -> global load. */
export function decideBatafsil(i: BfDecisionInput): BfDecision {
  const deny = (toast: string): BfDecision => ({ act: "deny", toast });
  if (i.status !== "done" || !i.meta.solution || !i.meta.statement) return deny(BF_TEXT.missing);
  if (i.now - i.createdAt > BF_TTL_MS) return deny(BF_TEXT.stale);
  if (i.meta.bfState === "done") return deny(BF_TEXT.done);
  if (i.meta.bfState === "running" && i.now - Number(i.meta.bfAt ?? 0) < BF_RUNNING_STALE_MS)
    return deny(BF_TEXT.running);
  if (Number(i.meta.bfTries ?? 0) >= BF_MAX_TRIES_PER_JOB) return deny(BF_TEXT.tries);
  if (i.userDayCount >= BF_DAILY_PER_USER) return deny(BF_TEXT.daily);
  if (i.userRunning >= 1) return deny(BF_TEXT.userBusy);
  if (i.globalRunning >= BF_MAX_CONCURRENT) return deny(BF_TEXT.busy);
  return { act: "start" };
}

export interface ExpandResult {
  status: "ok" | "error";
  message?: string;
  cost_usd?: number;
  path?: string;
  attempts?: number;
  error?: string;
  provider?: string;
}
