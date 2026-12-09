/** [workstream F2] bot-core: message_reaction -> onReaction, keyboard-only callback edit, replyMarkup passthrough. No Telegram. */
import { test } from "node:test";
import assert from "node:assert";
import { Bot } from "grammy";
import { registerHandlers, extractReaction } from "../dist/index.js";

const INFO = {
  id: 1,
  is_bot: true,
  first_name: "t",
  username: "tbot",
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
};

function make(cfg) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(
    async (_p, method, payload) => (calls.push({ method, payload }), { ok: true, result: true }),
  );
  registerHandlers(bot, { webAppUrl: "https://x.uz/", adminIds: new Set(), ...cfg });
  return { bot, calls };
}
const reaction = (extra = {}) => ({
  update_id: 9,
  message_reaction: {
    chat: { id: 5, type: "private" },
    message_id: 77,
    user: { id: 5, is_bot: false, first_name: "u" },
    date: 1,
    old_reaction: [],
    new_reaction: [{ type: "emoji", emoji: "👍" }],
    ...extra,
  },
});

test("extractReaction: user, chat, message_id, eski/yangi reaksiyalar; anonim/bot/noto'g'ri -> null", () => {
  const r = extractReaction(reaction().message_reaction);
  assert.deepEqual(
    [r.from.id, r.chatId, r.messageId, r.oldReaction.length, r.newReaction[0].emoji],
    [5, 5, 77, 0, "👍"],
  );
  assert.equal(
    extractReaction({ ...reaction().message_reaction, user: undefined, actor_chat: { id: 1 } }),
    null,
    "anonim",
  );
  assert.equal(
    extractReaction({ ...reaction().message_reaction, user: { id: 5, is_bot: true } }),
    null,
    "bot",
  );
  assert.equal(extractReaction({ ...reaction().message_reaction, message_id: "7" }), null);
  assert.equal(extractReaction(null), null);
  assert.deepEqual(
    extractReaction({ ...reaction().message_reaction, new_reaction: "x", old_reaction: null })
      .newReaction,
    [],
  );
});

test("message_reaction update onReaction'ga yetadi; hook yo'q yoki xato bersa jim", async () => {
  const seen = [];
  const { bot } = make({ onReaction: async (r) => void seen.push(r) });
  await bot.handleUpdate(reaction());
  assert.equal(seen.length, 1);
  assert.equal(seen[0].messageId, 77);
  const { bot: b2 } = make({});
  await assert.doesNotReject(b2.handleUpdate(reaction()));
  const { bot: b3 } = make({
    onReaction: async () => {
      throw new Error("boom");
    },
  });
  await assert.doesNotReject(b3.handleUpdate(reaction()));
  const { bot: b4 } = make({ onReaction: async (r) => void seen.push(r) });
  await b4.handleUpdate(reaction({ user: undefined }));
  assert.equal(seen.length, 1, "anonim reaksiya hookga bormaydi");
});

const cb = (data, markup) => ({
  update_id: 3,
  callback_query: {
    id: "c1",
    chat_instance: "x",
    from: { id: 5, is_bot: false, first_name: "u" },
    data,
    message: {
      message_id: 9,
      date: 1,
      chat: { id: 5, type: "private" },
      ...(markup ? { reply_markup: markup } : {}),
    },
  },
});

test("callback: markup qaytsa faqat klaviatura tahrirlanadi (matn emas); replyMarkup hookka uzatiladi", async () => {
  const kb = { inline_keyboard: [[{ text: "a", callback_data: "x" }]] };
  let got;
  const { bot, calls } = make({
    onCallback: async (c) => (
      (got = c),
      { toast: "ok", markup: { inline_keyboard: [[{ text: "b", callback_data: "y" }]] } }
    ),
  });
  await bot.handleUpdate(cb("fb:1:u", kb));
  assert.deepEqual(got.replyMarkup, kb);
  assert.ok(calls.some((c) => c.method === "answerCallbackQuery" && c.payload.text === "ok"));
  const e = calls.find((c) => c.method === "editMessageReplyMarkup");
  assert.equal(e.payload.reply_markup.inline_keyboard[0][0].text, "b");
  assert.ok(!calls.some((c) => c.method === "editMessageText"));
});

test("callback: edit matni bo'lsa matn tahrirlanadi (avvalgi xatti-harakat o'zgarmagan); ikkalasi ham bo'lmasa tahrir yo'q", async () => {
  const { bot, calls } = make({ onCallback: async () => ({ toast: "t", edit: "yangi" }) });
  await bot.handleUpdate(cb("ai:x"));
  assert.ok(calls.some((c) => c.method === "editMessageText" && c.payload.text === "yangi"));
  assert.ok(!calls.some((c) => c.method === "editMessageReplyMarkup"));
  const { bot: b2, calls: c2 } = make({ onCallback: async () => ({ toast: "only" }) });
  await b2.handleUpdate(cb("ai:x"));
  assert.ok(!c2.some((c) => c.method.startsWith("edit")));
});
