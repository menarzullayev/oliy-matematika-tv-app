// bot.catch logging (line 13): update id, user id, chat id and the update kind. Never the message text, never
// the error message (it can carry a token or a URL): only the error name.
export interface BotErrorLike {
  error: unknown;
  ctx: {
    update: { update_id?: number };
    from?: { id?: number };
    chat?: { id?: number };
  };
}

/** The update kind is its one field besides update_id (message, callback_query, ...). */
export function updateKind(update: object): string {
  return Object.keys(update).find((k) => k !== "update_id") ?? "unknown";
}

export interface HandlerErrorIds {
  update_id?: number;
  user_id?: number;
  chat_id?: number;
  kind: string;
}

/** Logs one line with the ids, then hands the error and the same ids to `report` (Sentry, in the bot). */
export function logBotError(
  err: BotErrorLike,
  report: (error: unknown, ids: HandlerErrorIds) => void = () => undefined,
): void {
  const e = err.error;
  const ids: HandlerErrorIds = {
    update_id: err.ctx.update.update_id,
    user_id: err.ctx.from?.id,
    chat_id: err.ctx.chat?.id,
    kind: updateKind(err.ctx.update),
  };
  console.error("[oliy-bot] handler_error", {
    ...ids,
    err: e instanceof Error ? e.name : "unknown",
  });
  report(e, ids);
}
