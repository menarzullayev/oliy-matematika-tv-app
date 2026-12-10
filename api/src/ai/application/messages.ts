import { BF_TEXT } from "../domain/batafsil";

/** Reply target of a solution message (kept even on the fallback copies). */
export function replyParams(replyTo?: number): Record<string, unknown> {
  return replyTo
    ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }
    : {};
}

/** Draft (streaming progress) body; `withStop` adds the Bot API 10.3 can_stop flag. */
export function draftBody(
  chatId: number,
  draftId: number,
  text: string,
  withStop: boolean,
): Record<string, unknown> {
  return withStop
    ? { chat_id: chatId, draft_id: draftId, text, can_stop: true }
    : { chat_id: chatId, draft_id: draftId, text };
}

/** Rich (Markdown + formula) message body; the keyboard is added only when given. */
export function richBody(
  chatId: number,
  markdown: string,
  reply: Record<string, unknown>,
  markup?: { inline_keyboard: unknown[] },
): Record<string, unknown> {
  return {
    chat_id: chatId,
    rich_message: { markdown },
    ...reply,
    ...(markup ? { reply_markup: markup } : {}),
  };
}

/** Short follow-up that carries the keyboard when the rich message refused it. */
export function keyboardFollowUp(
  chatId: number,
  markup: { inline_keyboard: unknown[] },
): Record<string, unknown> {
  return { chat_id: chatId, text: BF_TEXT.askLine, reply_markup: markup };
}

/** Plain HTML copy used when the rich message is refused (text is already escaped by the caller). */
export function htmlFallbackBody(
  chatId: number,
  escapedText: string,
  reply: Record<string, unknown>,
  markup?: { inline_keyboard: unknown[] },
): Record<string, unknown> {
  return {
    chat_id: chatId,
    text: escapedText,
    parse_mode: "HTML",
    ...reply,
    ...(markup ? { reply_markup: markup } : {}),
  };
}

/** Plain HTML text message (text is already escaped by the caller). */
export function textBody(
  chatId: number,
  escapedText: string,
  reply: Record<string, unknown>,
): Record<string, unknown> {
  return { chat_id: chatId, text: escapedText, parse_mode: "HTML", ...reply };
}
