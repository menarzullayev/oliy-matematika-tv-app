/** Job-table reads and writes of the solve worker outside the request path (startup recovery, warm-up, router cost). Prisma adapter: infrastructure/solve-job-store.ts. */
export interface SolveJobStore {
  /** Closes the jobs left "running" by a previous process (the process died); returns how many. */
  recoverRunningAfterRestart(now: Date): Promise<number>;
  runningCount(): Promise<number>;
  /** The newest job's creation and finish times, or null when there is none. */
  lastJobActivity(): Promise<{ createdAt: Date; finishedAt: Date | null } | null>;
  /** The owner's user id of a job, or null. */
  ownerIdOf(jobId: string): Promise<string | null>;
  /** The meta JSON of a job, or null. */
  jobMetaOf(jobId: string): Promise<string | null>;
  /** Records the router cost of a task message as a failed router row (monthly budget only). */
  recordRouterCost(input: {
    userId: string;
    costUsd: number;
    finishedAt: Date;
    intent: string;
    source: string;
    lang: string;
  }): Promise<void>;
}
