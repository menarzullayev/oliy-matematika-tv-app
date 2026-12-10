/**
 * The only writers of a user's paid access (`subscriptions` and `users.is_premium`) for approvals, referral rewards and
 * the expiry job. Both must run inside a transaction: they read the current state and write from it. The SQLite driver
 * runs transactions one at a time, so two of them cannot interleave.
 */
import type { Prisma } from "@prisma/client";

export interface PremiumGrant {
  /** Written on the subscription; when absent, an active subscription keeps its tier and a new one gets the default. */
  tier?: string;
  /** New end date from the current one (null: no active subscription). */
  expiry: (current: Date | null, now: Date) => Date;
}

/** Extends the active subscription or opens a new one, and sets the flag. */
export async function grantPremium(
  tx: Prisma.TransactionClient,
  userId: string,
  { tier, expiry }: PremiumGrant,
): Promise<{ id: string; expiresAt: Date }> {
  await tx.user.update({ where: { id: userId }, data: { isPremium: true } });
  const now = new Date();
  const active = await tx.subscription.findFirst({
    where: { userId, status: "active", expiresAt: { gt: now } },
    orderBy: { expiresAt: "desc" },
  });
  const expiresAt = expiry(active?.expiresAt ?? null, now);
  const { id } = active
    ? await tx.subscription.update({ where: { id: active.id }, data: { tier, expiresAt } })
    : await tx.subscription.create({
        data: { userId, tier, startedAt: now, expiresAt, status: "active" },
      });
  return { id, expiresAt };
}

/** Ends the user's subscriptions that are over at `now`; clears the flag when no live one is left. */
export async function expirePremium(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<{ expired: number; cleared: number }> {
  const { count: expired } = await tx.subscription.updateMany({
    where: { userId, status: "active", expiresAt: { not: null, lt: now } },
    data: { status: "expired" },
  });
  if (expired === 0) return { expired, cleared: 0 }; // extended since the job selected it
  // Muddatsiz (expiresAt=null) yoki hali amal qiladigan aktiv obuna qolganmi?
  const live = await tx.subscription.count({
    where: { userId, status: "active", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
  });
  if (live > 0) return { expired, cleared: 0 };
  const { count: cleared } = await tx.user.updateMany({
    where: { id: userId, isPremium: true },
    data: { isPremium: false },
  });
  return { expired, cleared };
}
