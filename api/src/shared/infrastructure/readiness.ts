const DB_TIMEOUT_MS = 2_000;

/** Narrow view of the Prisma client: only the raw ping is used. */
export interface ReadinessDb {
  $queryRaw: (q: TemplateStringsArray) => Promise<unknown>;
}

/**
 * Single source of "ready" for /ready and the Healthchecks ping: the process has finished listening (`started`)
 * and the database answers `SELECT 1` within 2 s.
 */
export async function isApiReady(db: ReadinessDb, started: () => boolean): Promise<boolean> {
  if (!started()) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("db timeout")), DB_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
