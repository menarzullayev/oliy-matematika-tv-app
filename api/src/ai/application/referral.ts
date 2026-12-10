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
