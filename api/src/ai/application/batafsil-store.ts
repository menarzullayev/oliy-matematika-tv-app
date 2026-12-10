/** One of the user's jobs as the Batafsil button reads it. */
export interface BatafsilJob {
  id: string;
  status: string;
  meta: string | null;
  createdAt: Date;
}

/** Persistence of the Batafsil ("expand") button. Prisma adapter: infrastructure/batafsil-store.ts. */
export interface BatafsilStore {
  userIdOf(telegramId: string): Promise<string | null>;
  /** One of the user's jobs, or null. */
  ownedJob(jobId: string, userId: string): Promise<BatafsilJob | null>;
  /** The user's jobs whose Batafsil run is in progress (meta carries the running state). */
  runningBfOf(userId: string): Promise<{ id: string; meta: string | null }[]>;
  /** How many of the user's Batafsil runs finished since `since`. */
  doneBfSince(userId: string, since: Date): Promise<number>;
  /** Atomic claim: moves a done job to running only while its meta is still `expectedMeta`; returns rows changed. */
  claimBf(
    jobId: string,
    userId: string,
    expectedMeta: string | null,
    nextMeta: string,
  ): Promise<number>;
  /** The current meta of a job, or null. */
  bfMeta(jobId: string): Promise<string | null>;
  /** Adds the run's cost to the job and stores its meta. */
  recordBfCost(jobId: string, cost: number, meta: string): Promise<void>;
}
