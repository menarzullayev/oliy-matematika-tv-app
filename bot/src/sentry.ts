import * as Sentry from "@sentry/node";

// Sentry for the bot process (0008.11e, 0008.22). On only when SENTRY_DSN is set. Data collection is off, and
// only the integrations listed below run (no console, HTTP or local-variable capture). Every event is scrubbed:
// no message text, no exception values, no frame locals, no update text, and the bot token is removed from URLs.
// Copied in shape from the malakapro bot (bot/src/infrastructure/sentry.ts); the names are this repository's.
const BOT_TOKEN = /\d{6,}:[A-Za-z0-9_-]{30,}/g;

export function redact(text: string): string {
  return text.replace(BOT_TOKEN, "[redacted]");
}

/** Drops message text, exception values, frame locals, user, extra, breadcrumbs and request data. */
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  delete event.message;
  delete event.user;
  delete event.extra;
  delete event.breadcrumbs;
  delete event.request;
  delete event.server_name;
  for (const ex of event.exception?.values ?? []) {
    delete ex.value;
    for (const frame of ex.stacktrace?.frames ?? []) {
      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
      delete frame.abs_path;
    }
  }
  return event;
}

/**
 * Starts Sentry when SENTRY_DSN is set. Returns whether it started; never throws on a missing DSN.
 * `transport` is for tests only (a fake transport keeps the envelope in memory).
 */
export function initSentry(
  env: NodeJS.ProcessEnv = process.env,
  transport?: NonNullable<Sentry.NodeOptions["transport"]>,
): boolean {
  const dsn = env.SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: env.NODE_ENV ?? "production",
    release: env.APP_VERSION,
    sampleRate: Number(env.SENTRY_SAMPLE_RATE ?? 1),
    tracesSampleRate: 0,
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
      Sentry.eventFiltersIntegration(),
      Sentry.dedupeIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
    },
    beforeSend: (event) => scrubEvent(event),
    ...(transport ? { transport } : {}),
  });
  return true;
}

/** The stack frames (`    at ` lines) with the token and URLs removed. The first lines hold the message: left out. */
export function frameLines(err: unknown): string {
  const stack = err instanceof Error && err.stack ? err.stack : "";
  return stack
    .split("\n")
    .filter((line) => line.startsWith("    at "))
    .map((line) => redact(line).replace(/https?:\/\/\S+/g, "[url]"))
    .join("\n");
}

/** Reports one handler failure: its error type and its frames. Message text is never sent. */
export function captureError(err: unknown): void {
  const type = err instanceof Error ? err.name : "NonError";
  const safe = new Error(type);
  safe.name = type;
  const frames = frameLines(err);
  safe.stack = frames ? `${type}\n${frames}` : type;
  Sentry.captureException(safe);
}

/** Ids of a failing update: as tags only. Never text. */
export interface HandlerIds {
  update_id?: number;
  user_id?: number;
  chat_id?: number;
  kind: string;
}

/** Reports one handler failure with its ids as tags (scoped to this event). */
export function reportHandlerError(err: unknown, ids: HandlerIds): void {
  Sentry.withScope((scope) => {
    scope.setTags({
      update_id: ids.update_id === undefined ? "none" : String(ids.update_id),
      user_id: ids.user_id === undefined ? "none" : String(ids.user_id),
      chat_id: ids.chat_id === undefined ? "none" : String(ids.chat_id),
      update_kind: ids.kind,
    });
    captureError(err);
  });
}
