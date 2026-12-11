import * as Sentry from "@sentry/node";

// Sentry (0008.11e, 0008.22): on only when SENTRY_DSN is set (from the sops-encrypted env). No PII, no message
// text, no bodies, no cookies, no local variables. The default integrations are off: only the five listed below
// run, so console, HTTP and local-variable capture are gone. Uncaught exceptions and unhandled rejections are
// still captured, with the process behaviour unchanged (their integrations keep the default options).
// In @sentry/node 11 `sendDefaultPii` is gone and `inboundFiltersIntegration` is `eventFiltersIntegration`.
const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-telegram-bot-api-secret-token",
]);
const SECRET_PATTERNS: RegExp[] = [
  /\d{6,}:[A-Za-z0-9_-]{30,}/g, // Telegram bot token
  /\b(initData|auth_date|hash|query_id)=[^&\s"']+/g, // Mini App initData fields
  /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, // JWT
];

export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((t, re) => t.replace(re, "[redacted]"), text);
}

/**
 * Every event passes here (beforeSend). Private values are removed, not redacted: the event message, the
 * text of every exception (linked causes included; a Prisma error prints its arguments) and the local data of
 * the frames. Types and frames (function, file, line) stay, so an issue names the place.
 */
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  delete event.user;
  delete event.extra;
  delete event.breadcrumbs;
  delete event.message;
  delete event.server_name; // the machine's host name
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    for (const key of Object.keys(event.request.headers ?? {})) {
      if (SENSITIVE_HEADERS.has(key.toLowerCase())) delete event.request.headers?.[key];
    }
    if (event.request.url) event.request.url = redact(event.request.url);
    if (typeof event.request.query_string === "string") {
      event.request.query_string = redact(event.request.query_string);
    }
  }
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

/** Reports one server error. A no-op when Sentry did not start (no client). */
export function captureError(exception: unknown): void {
  Sentry.captureException(exception);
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
      Sentry.linkedErrorsIntegration(),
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
