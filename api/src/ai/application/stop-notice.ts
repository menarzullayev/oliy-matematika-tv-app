/** Telegram bodies of the stop button: the pressed message loses its keyboard, the chat gets a notice. */
export function clearKeyboard(chatId: number, messageId: number): Record<string, unknown> {
  return { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } };
}

export function stopNotice(
  chatId: number,
  text: string,
  threadId?: number,
): Record<string, unknown> {
  return { chat_id: chatId, text, ...(threadId ? { message_thread_id: threadId } : {}) };
}
