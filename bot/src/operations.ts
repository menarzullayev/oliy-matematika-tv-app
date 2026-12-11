// Operations wiring for the bot process (0008.11c, 0008.22), in one place: the Telegram getMe probe, the ops
// server (BOT_OPS_PORT) and the Healthchecks ping (BOT_HC_PING_KEY). Ready = Telegram answered getMe within 5 min.
// A busy ops port is logged and the bot goes on.
import { startHealthchecks } from "./healthchecks";
import { startOpsServer } from "./ops-server";

const FRESH_MS = 5 * 60_000;
let lastTelegramOk = 0;

export const markTelegramOk = (now: number = Date.now()): void => {
  lastTelegramOk = now;
};
export const telegramFresh = (now: number = Date.now()): boolean =>
  lastTelegramOk > 0 && now - lastTelegramOk < FRESH_MS;

export interface OperationsDeps {
  env: Record<string, string | undefined>;
  /** One getMe through the bot's API; resolves when Telegram answered. */
  getMe: () => Promise<unknown>;
  fetchFn?: (url: string, init: { signal: AbortSignal }) => Promise<unknown>;
  intervalMs?: number;
}

export interface Operations {
  ready: () => boolean;
  stop: () => void;
}

export function startOperations({
  env,
  getMe,
  fetchFn,
  intervalMs = 60_000,
}: OperationsDeps): Operations {
  const stops: (() => void)[] = [];
  const ready = (): boolean => telegramFresh();

  // The first call at once, then every interval. Only the error name is logged: no token, no URL.
  const probe = (): void => {
    getMe().then(
      () => markTelegramOk(),
      (e: unknown) => {
        console.warn("[oliy-bot] telegram_getme_failed", {
          err: e instanceof Error ? e.name : "unknown",
        });
      },
    );
  };
  probe();
  const timer = setInterval(probe, intervalMs);
  stops.push(() => clearInterval(timer));

  if (env.BOT_OPS_PORT) {
    startOpsServer({
      port: Number(env.BOT_OPS_PORT),
      version: env.APP_VERSION ?? "dev",
      ready,
    }).then(
      (server) => {
        console.log(`[oliy-bot] ops_started port=${env.BOT_OPS_PORT}`);
        stops.push(() => server.close());
      },
      (e: NodeJS.ErrnoException) => {
        // A busy port must not stop the bot.
        console.error("[oliy-bot] ops_port_unavailable", {
          port: Number(env.BOT_OPS_PORT),
          code: e.code ?? "unknown",
        });
      },
    );
  }

  const stopHc = startHealthchecks({ key: env.BOT_HC_PING_KEY, slug: "oliy-bot", ready, fetchFn });
  if (stopHc) stops.push(stopHc);

  return { ready, stop: () => stops.forEach((stop) => stop()) };
}
