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
import {
  bindReferralWith,
  bonusAvailableWith,
  consumeBonusWith,
  maybeGrantReferralWith,
  parseRefPayload,
  refundBonusWith,
  REFERRAL_BONUS,
  REFERRER_MONTHLY_CAP,
  BONUS_TTL_DAYS,
  REFERRER_DAILY_BIND_CAP,
  SRC_REFERRER,
  SRC_REFEREE,
  type BindResult,
  type GrantResult,
} from "./application/referral";
import { PrismaBonusStore } from "./infrastructure/bonus-store";
import { PrismaReferralStore } from "./infrastructure/referral-store";
export {
  REFERRAL_BONUS,
  REFERRER_MONTHLY_CAP,
  BONUS_TTL_DAYS,
  REFERRER_DAILY_BIND_CAP,
  SRC_REFERRER,
  SRC_REFEREE,
  parseRefPayload,
  type BindResult,
  type GrantResult,
};
import { tashkentDayStart, tashkentMonthStart } from "./domain/quota";

type Db = Prisma.TransactionClient;

// ───────────── bonus attempts (pure data functions) ─────────────

export async function bonusAvailable(
  prisma: Db,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  return bonusAvailableWith(new PrismaBonusStore(prisma), userId, now);
}

export async function consumeBonus(
  tx: Db,
  userId: string,
  now: Date = new Date(),
): Promise<string | null> {
  return consumeBonusWith(new PrismaBonusStore(tx), userId, now);
}

export async function refundBonus(tx: Db, bonusId: string): Promise<boolean> {
  return refundBonusWith(new PrismaBonusStore(tx), bonusId);
}

// ───────────── bind ─────────────

export async function bindReferral(
  prisma: PrismaService,
  refereeTelegramId: string | number,
  referrerUserId: string,
  now: Date = new Date(),
): Promise<BindResult> {
  return bindReferralWith(
    new PrismaReferralStore(prisma, prisma),
    refereeTelegramId,
    referrerUserId,
    now,
  );
}

// ───────────── grant ─────────────

export async function maybeGrantReferralOnFirstSolve(
  prisma: PrismaService,
  jobId: string,
  now: Date = new Date(),
): Promise<GrantResult> {
  return maybeGrantReferralWith(new PrismaReferralStore(prisma, prisma), jobId, now);
}

export const REFERRAL_TEXT = {
  refereeGranted: (n: number) =>
    `🎁 Do'stingiz taklifi uchun sizga +${n} ta bonus urinish berildi (30 kun amal qiladi).`,
  referrerGranted: (n: number) =>
    `🎁 Taklif qilgan do'stingiz birinchi masalasini yechtirdi: sizga +${n} ta bonus urinish berildi (30 kun amal qiladi).`,
  referrerCapped:
    "Siz bu oy uchun bonus chegarasiga yetgansiz, shu sababli bu safar bonus berilmadi.",
};
