/**
 * Minimal structured (JSON) logger [ADR-0024].
 * Har satr bitta JSON obyekt — grep/qidiruvni osonlashtiradi. Og'ir kutubxona yo'q.
 */

type Level = "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

function emit(level: Level, msg: string, fields: LogFields = {}): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...fields,
  });

  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (msg: string, fields?: LogFields) => emit("info", msg, fields),
  warn: (msg: string, fields?: LogFields) => emit("warn", msg, fields),
  error: (msg: string, fields?: LogFields) => emit("error", msg, fields),
};
