// Healthchecks.io ping (0008.11b, 0008.11c). One key in HC_PING_KEY, URL https://hc-ping.com/<key>/<slug>?create=1.
// Sends nothing without a key. /start at startup; every 60 s a plain ping when ready, /fail when not.
// A ping never throws into the process: 5 s timeout, errors dropped (the URL holds the key, so it is never logged).

const PING_TIMEOUT_MS = 5_000;

export interface HeartbeatOptions {
  key: string | undefined;
  slug: string;
  /** Readiness, see operations.ts. */
  ready: () => boolean;
  intervalMs?: number;
  fetchFn?: (url: string, init: { signal: AbortSignal }) => Promise<unknown>;
}

/** Starts the heartbeat; returns a stop function (timer closed), or undefined when off. */
export function startHealthchecks(opts: HeartbeatOptions): (() => void) | undefined {
  if (!opts.key) return undefined;
  const base = `https://hc-ping.com/${opts.key}/${opts.slug}`;
  const fetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
  // A failed ping logs only the slug, the signal and the error type: the URL and the key never reach a log.
  const send = (signal: "start" | "ok" | "fail", path: string): Promise<unknown> =>
    fetchFn(`${base}${path}`, { signal: AbortSignal.timeout(PING_TIMEOUT_MS) }).catch(
      (e: unknown) => {
        console.warn("[oliy-bot] healthchecks_ping_failed", {
          slug: opts.slug,
          signal,
          err: e instanceof Error ? e.name : "unknown",
        });
      },
    );
  const tick = (): void => {
    const ok = opts.ready();
    void (ok ? send("ok", "?create=1") : send("fail", "/fail?create=1"));
  };
  void send("start", "/start?create=1");
  const timer = setInterval(tick, opts.intervalMs ?? 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
