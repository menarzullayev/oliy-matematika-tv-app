import { tashkentDayStart, tashkentMonthStart } from "../domain/quota";

/** Persistence of the bonus attempts (the referral rewards). Prisma adapter: infrastructure/bonus-store.ts. */
export interface BonusStore {
  /** Sum of attempts left across the user's live bonus rows. */
  remainingOf(userId: string, now: Date): Promise<number>;
  /** The live row with attempts left that expires first, or null. */
  firstLive(userId: string, now: Date): Promise<string | null>;
  /** Takes one attempt from the row when it still has one; returns how many rows changed. */
  takeOne(bonusId: string): Promise<number>;
  /** The amount and attempts left of one bonus row, or null. */
  rowOf(bonusId: string): Promise<{ amount: number; remaining: number } | null>;
  /** Gives one attempt back when the row still has the `expectedRemaining` count; returns how many rows changed. */
  giveBack(bonusId: string, expectedRemaining: number): Promise<number>;
}

export async function bonusAvailableWith(
  store: BonusStore,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  return store.remainingOf(userId, now);
}

/** Takes one attempt; the row id it came from, or null. Retries a few times when a concurrent request takes the same row. */
export async function consumeBonusWith(
  store: BonusStore,
  userId: string,
  now: Date = new Date(),
): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const id = await store.firstLive(userId, now);
    if (!id) return null;
    if ((await store.takeOne(id)) === 1) return id;
  }
  return null;
}

export async function refundBonusWith(store: BonusStore, bonusId: string): Promise<boolean> {
  const row = await store.rowOf(bonusId);
  if (!row || row.remaining >= row.amount) return false;
  return (await store.giveBack(bonusId, row.remaining)) === 1;
}

export const REFERRAL_BONUS = 2;
export const REFERRER_MONTHLY_CAP = 20;
export const BONUS_TTL_DAYS = 30;
export const REFERRER_DAILY_BIND_CAP = 30;
export const SRC_REFERRER = "referral_referrer";
export const SRC_REFEREE = "referral_referee";

/** `ref_<userId>` start payload -> userId (strict: letters/digits/-/_ , 1..59). null when it is not a referral payload. */

export function parseRefPayload(payload: string): string | null {
  const m = /^ref_([A-Za-z0-9_-]{1,59})$/.exec(String(payload ?? "").trim());
  return m ? m[1] : null;
}

export type BindResult =
  | { ok: true; referralId: string }
  | {
      ok: false;
      reason:
        | "invalid"
        | "no_referee"
        | "no_referrer"
        | "self"
        | "already_bound"
        | "already_active"
        | "daily_cap";
    };

export type GrantResult =
  | { granted: false; reason: "no_job" | "not_solved" | "no_referral" | "already_granted" }
  | {
      granted: true;
      referrerTelegramId: string;
      refereeTelegramId: string;
      referrerAmount: number;
      refereeAmount: number;
      capped: boolean;
    };

/**
 * Called after a solve job completed. If its user is a bound, not yet rewarded referee, both sides get +2 bonus attempts
 * (referrer limited by the monthly cap). The compare-and-set on granted_at makes it one-time per pair even when two jobs finish together.
 */

/** Persistence of the referral rules: users, referrals, jobs and bonus rows. Prisma adapter: infrastructure/referral-store.ts. */
export interface ReferralStore {
  transaction<T>(fn: (tx: ReferralStore) => Promise<T>): Promise<T>;
  userByTelegram(telegramId: string): Promise<{ id: string } | null>;
  userById(id: string): Promise<{ id: string; telegramId: string; isBlocked: boolean } | null>;
  telegramOf(userId: string): Promise<string | null>;
  /** A referral that already binds this referee (by user id or telegram id). */
  boundReferral(refereeId: string, telegramId: string): Promise<{ id: string } | null>;
  /** Finished image solves of the user. */
  solvedCount(userId: string): Promise<number>;
  /** Binds made by the referrer since `since`. */
  dailyBindCount(referrerId: string, since: Date): Promise<number>;
  createReferral(
    referrerId: string,
    refereeId: string,
    telegramId: string,
    boundAt: Date,
  ): Promise<{ id: string }>;
  jobOf(jobId: string): Promise<{ userId: string; kind: string; status: string } | null>;
  referralOfReferee(
    refereeId: string,
  ): Promise<{ id: string; referrerId: string; refereeId: string; grantedAt: Date | null } | null>;
  /** Sets grantedAt where it is still null; returns how many rows changed. */
  claimGrant(referralId: string, now: Date): Promise<number>;
  /** Referrer bonus amount granted since `since`. */
  earnedSince(referrerId: string, since: Date): Promise<number>;
  createBonus(data: {
    userId: string;
    source: string;
    referralId: string;
    amount: number;
    remaining: number;
    expiresAt: Date;
    createdAt: Date;
  }): Promise<void>;
}

export async function bindReferralWith(
  store: ReferralStore,
  refereeTelegramId: string | number,
  referrerUserId: string,
  now: Date = new Date(),
): Promise<BindResult> {
  const referrerId = parseRefPayload(`ref_${referrerUserId}`);
  if (!referrerId) return { ok: false, reason: "invalid" };
  const tg = String(refereeTelegramId);
  const referee = await store.userByTelegram(tg);
  if (!referee) return { ok: false, reason: "no_referee" };
  if (referee.id === referrerId) return { ok: false, reason: "self" };
  const referrer = await store.userById(referrerId);
  if (!referrer || referrer.isBlocked) return { ok: false, reason: "no_referrer" };
  if (referrer.telegramId === tg) return { ok: false, reason: "self" };
  if (await store.boundReferral(referee.id, tg)) return { ok: false, reason: "already_bound" };
  if ((await store.solvedCount(referee.id)) > 0) return { ok: false, reason: "already_active" };
  const today = await store.dailyBindCount(referrerId, tashkentDayStart(now));
  if (today >= REFERRER_DAILY_BIND_CAP) return { ok: false, reason: "daily_cap" };
  try {
    const row = await store.createReferral(referrerId, referee.id, tg, now);
    return { ok: true, referralId: row.id };
  } catch {
    return { ok: false, reason: "already_bound" }; // unique violation: a concurrent bind won
  }
}

export async function maybeGrantReferralWith(
  store: ReferralStore,
  jobId: string,
  now: Date = new Date(),
): Promise<GrantResult> {
  const job = await store.jobOf(jobId);
  if (!job) return { granted: false, reason: "no_job" };
  if (job.kind !== "image_solve" || job.status !== "done")
    return { granted: false, reason: "not_solved" };
  return store.transaction(async (tx) => {
    const ref = await tx.referralOfReferee(job.userId);
    if (!ref) return { granted: false as const, reason: "no_referral" as const };
    if (ref.grantedAt) return { granted: false as const, reason: "already_granted" as const };
    if ((await tx.claimGrant(ref.id, now)) !== 1)
      return { granted: false as const, reason: "already_granted" as const };
    const earned = await tx.earnedSince(ref.referrerId, tashkentMonthStart(now));
    const referrerAmount = Math.max(0, Math.min(REFERRAL_BONUS, REFERRER_MONTHLY_CAP - earned));
    const expiresAt = new Date(now.getTime() + BONUS_TTL_DAYS * 86_400_000);
    await tx.createBonus({
      userId: ref.refereeId,
      source: SRC_REFEREE,
      referralId: ref.id,
      amount: REFERRAL_BONUS,
      remaining: REFERRAL_BONUS,
      expiresAt,
      createdAt: now,
    });
    if (referrerAmount > 0)
      await tx.createBonus({
        userId: ref.referrerId,
        source: SRC_REFERRER,
        referralId: ref.id,
        amount: referrerAmount,
        remaining: referrerAmount,
        expiresAt,
        createdAt: now,
      });
    const [a, b] = await Promise.all([tx.telegramOf(ref.referrerId), tx.telegramOf(ref.refereeId)]);
    return {
      granted: true as const,
      referrerTelegramId: a ?? "",
      refereeTelegramId: b ?? "",
      referrerAmount,
      refereeAmount: REFERRAL_BONUS,
      capped: referrerAmount < REFERRAL_BONUS,
    };
  });
}
