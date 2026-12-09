/**
 * [workstream F] Referral + bonus attempts (decision 6).
 *
 * Flow: `/start ref_<referrerUserId>` -> bindReferral() (once per referee) -> the referee's FIRST completed solve ->
 * maybeGrantReferralOnFirstSolve() gives BOTH sides +2 bonus attempts (one-time per pair), valid 30 days. The referrer earns at
 * most +20 per Tashkent month (the referee still gets his +2). Abuse guards: self-referral, repeat bind, same telegram id only
 * once (unique), per-referrer daily bind cap 30, a referee who already has a completed solve cannot be bound.
 *
 * ──────────── CALL CONTRACT for the quota / Pro agent (ai-quota.ts + AiQueueService.enqueue are theirs) ────────────
 *   bonusAvailable(prisma, userId, now): Promise<number>
 *       Unexpired remaining bonus attempts. Read-only; use it for the "N ta qoldi" text.
 *   consumeBonus(tx, userId, now): Promise<string | null>
 *       Takes ONE bonus attempt (earliest-expiring row first, compare-and-set per row). Returns the bonus row id, or null when none.
 *       CALL IT INSIDE the enqueue transaction, ONLY for intent "solve" (kind image_solve) and ONLY when decideQuota() denied with
 *       reason "daily_limit" (never for "budget"/"disabled"). If it returns an id, create the job anyway (free=false) and store the
 *       id in the job meta as `bonusId`; the daily-count query already includes that job, so the next solve of the day consumes
 *       the next bonus attempt. Unlimited/admin users must not consume.
 *   refundBonus(tx, bonusId): Promise<boolean>
 *       Give the attempt back when a job that consumed it FAILS (call from AiQueueService.fail() with meta.bonusId; the daily slot
 *       comes back by itself because failed jobs are not counted).
 *   maybeGrantReferralOnFirstSolve(prisma, jobId): called by AiSolveService after queue.complete() (already wired, [workstream F2]).
 */
import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";
import { tashkentDayStart, tashkentMonthStart } from "./ai-quota";

type Db = Prisma.TransactionClient;

export const REFERRAL_BONUS = 2;
export const REFERRER_MONTHLY_CAP = 20;
export const BONUS_TTL_DAYS = 30;
export const REFERRER_DAILY_BIND_CAP = 30;
export const SRC_REFERRER = "referral_referrer";
export const SRC_REFEREE = "referral_referee";

/** `ref_<userId>` start payload -> userId (strict: letters/digits/-/_ , 1..59). null when it is not a referral payload. */
export function parseRefPayload(payload: string): string | null {
  const m = String(payload ?? "")
    .trim()
    .match(/^ref_([A-Za-z0-9_-]{1,59})$/);
  return m ? m[1] : null;
}

// ───────────── bonus attempts (pure data functions) ─────────────

export async function bonusAvailable(
  prisma: Db,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const a = await prisma.aiBonusAttempt.aggregate({
    _sum: { remaining: true },
    where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now } },
  });
  return a._sum.remaining ?? 0;
}

export async function consumeBonus(
  tx: Db,
  userId: string,
  now: Date = new Date(),
): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const row = await tx.aiBonusAttempt.findFirst({
      where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now } },
      orderBy: { expiresAt: "asc" },
      select: { id: true },
    });
    if (!row) return null;
    const r = await tx.aiBonusAttempt.updateMany({
      where: { id: row.id, remaining: { gt: 0 } },
      data: { remaining: { decrement: 1 } },
    });
    if (r.count === 1) return row.id;
  }
  return null;
}

export async function refundBonus(tx: Db, bonusId: string): Promise<boolean> {
  const row = await tx.aiBonusAttempt.findUnique({
    where: { id: bonusId },
    select: { amount: true, remaining: true },
  });
  if (!row || row.remaining >= row.amount) return false;
  const r = await tx.aiBonusAttempt.updateMany({
    where: { id: bonusId, remaining: row.remaining },
    data: { remaining: { increment: 1 } },
  });
  return r.count === 1;
}

// ───────────── bind ─────────────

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

export async function bindReferral(
  prisma: PrismaService,
  refereeTelegramId: string | number,
  referrerUserId: string,
  now: Date = new Date(),
): Promise<BindResult> {
  const referrerId = parseRefPayload(`ref_${referrerUserId}`);
  if (!referrerId) return { ok: false, reason: "invalid" };
  const tg = String(refereeTelegramId);
  const referee = await prisma.user.findUnique({ where: { telegramId: tg }, select: { id: true } });
  if (!referee) return { ok: false, reason: "no_referee" };
  if (referee.id === referrerId) return { ok: false, reason: "self" };
  const referrer = await prisma.user.findUnique({
    where: { id: referrerId },
    select: { id: true, telegramId: true, isBlocked: true },
  });
  if (!referrer || referrer.isBlocked) return { ok: false, reason: "no_referrer" };
  if (referrer.telegramId === tg) return { ok: false, reason: "self" };
  const bound = await prisma.aiReferral.findFirst({
    where: { OR: [{ refereeId: referee.id }, { refereeTelegramId: tg }] },
    select: { id: true },
  });
  if (bound) return { ok: false, reason: "already_bound" };
  const solved = await prisma.aiJob.count({
    where: { userId: referee.id, kind: "image_solve", status: "done" },
  });
  if (solved > 0) return { ok: false, reason: "already_active" };
  const today = await prisma.aiReferral.count({
    where: { referrerId, boundAt: { gte: tashkentDayStart(now) } },
  });
  if (today >= REFERRER_DAILY_BIND_CAP) return { ok: false, reason: "daily_cap" };
  try {
    const row = await prisma.aiReferral.create({
      data: { referrerId, refereeId: referee.id, refereeTelegramId: tg, boundAt: now },
    });
    return { ok: true, referralId: row.id };
  } catch {
    return { ok: false, reason: "already_bound" }; // unique violation: a concurrent bind won
  }
}

// ───────────── grant ─────────────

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
export async function maybeGrantReferralOnFirstSolve(
  prisma: PrismaService,
  jobId: string,
  now: Date = new Date(),
): Promise<GrantResult> {
  const job = await prisma.aiJob.findUnique({
    where: { id: jobId },
    select: { userId: true, kind: true, status: true },
  });
  if (!job) return { granted: false, reason: "no_job" };
  if (job.kind !== "image_solve" || job.status !== "done")
    return { granted: false, reason: "not_solved" };
  const out = await prisma.$transaction(async (tx) => {
    const ref = await tx.aiReferral.findUnique({ where: { refereeId: job.userId } });
    if (!ref) return { granted: false as const, reason: "no_referral" as const };
    if (ref.grantedAt) return { granted: false as const, reason: "already_granted" as const };
    const cas = await tx.aiReferral.updateMany({
      where: { id: ref.id, grantedAt: null },
      data: { grantedAt: now },
    });
    if (cas.count !== 1) return { granted: false as const, reason: "already_granted" as const };
    const earned =
      (
        await tx.aiBonusAttempt.aggregate({
          _sum: { amount: true },
          where: {
            userId: ref.referrerId,
            source: SRC_REFERRER,
            createdAt: { gte: tashkentMonthStart(now) },
          },
        })
      )._sum.amount ?? 0;
    const referrerAmount = Math.max(0, Math.min(REFERRAL_BONUS, REFERRER_MONTHLY_CAP - earned));
    const expiresAt = new Date(now.getTime() + BONUS_TTL_DAYS * 86_400_000);
    await tx.aiBonusAttempt.create({
      data: {
        userId: ref.refereeId,
        source: SRC_REFEREE,
        referralId: ref.id,
        amount: REFERRAL_BONUS,
        remaining: REFERRAL_BONUS,
        expiresAt,
        createdAt: now,
      },
    });
    if (referrerAmount > 0)
      await tx.aiBonusAttempt.create({
        data: {
          userId: ref.referrerId,
          source: SRC_REFERRER,
          referralId: ref.id,
          amount: referrerAmount,
          remaining: referrerAmount,
          expiresAt,
          createdAt: now,
        },
      });
    const [a, b] = await Promise.all([
      tx.user.findUnique({ where: { id: ref.referrerId }, select: { telegramId: true } }),
      tx.user.findUnique({ where: { id: ref.refereeId }, select: { telegramId: true } }),
    ]);
    return {
      granted: true as const,
      referrerTelegramId: a?.telegramId ?? "",
      refereeTelegramId: b?.telegramId ?? "",
      referrerAmount,
      refereeAmount: REFERRAL_BONUS,
      capped: referrerAmount < REFERRAL_BONUS,
    };
  });
  return out;
}

export const REFERRAL_TEXT = {
  refereeGranted: (n: number) =>
    `🎁 Do'stingiz taklifi uchun sizga +${n} ta bonus urinish berildi (30 kun amal qiladi).`,
  referrerGranted: (n: number) =>
    `🎁 Taklif qilgan do'stingiz birinchi masalasini yechtirdi: sizga +${n} ta bonus urinish berildi (30 kun amal qiladi).`,
  referrerCapped:
    "Siz bu oy uchun bonus chegarasiga yetgansiz, shu sababli bu safar bonus berilmadi.",
};
