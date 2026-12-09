import { Injectable, Logger } from "@nestjs/common";
import type { TestsNotifier } from "../application/tests.repository";

/** Telegram Bot API calls of the tests feature: the psycho invitation and the prepared share message. */
@Injectable()
export class TelegramTestsNotifier implements TestsNotifier {
  private readonly logger = new Logger(TelegramTestsNotifier.name);

  async sendPsychoPrompt(input: {
    chatId: string;
    text: string;
    buttonText: string;
    url: string;
  }): Promise<void> {
    const token = process.env.BOT_TOKEN;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: input.chatId,
        text: input.text,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: input.buttonText, web_app: { url: input.url } }]],
        },
      }),
    });
  }

  async savePreparedResult(input: { userId: number; resultId: string; text: string }) {
    const token = process.env.BOT_TOKEN;
    const resp = await fetch(`https://api.telegram.org/bot${token}/savePreparedInlineMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        user_id: input.userId,
        result: {
          type: "article",
          id: input.resultId,
          title: "Oliy Matematika TV natijasi",
          input_message_content: { message_text: input.text, parse_mode: "HTML" },
        },
        allow_user_chats: true,
        allow_group_chats: true,
        allow_channel_chats: true,
      }),
    });
    const json = (await resp.json()) as {
      ok: boolean;
      result?: { id: string };
      description?: string;
    };
    if (!json.ok && json.description)
      this.logger.debug(`savePreparedInlineMessage: ${json.description}`);
    return { ok: !!json.ok && !!json.result, id: json.result?.id };
  }
}
