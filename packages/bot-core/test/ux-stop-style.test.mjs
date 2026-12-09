/** [workstream U] bot-core: stopped_message_generation, keyboard replies, colored-button retry, style helpers. No Telegram. */
import { test } from "node:test";
import assert from "node:assert";
import { Bot } from "grammy";
import { registerHandlers, stripButtonStyle, markupHasStyle } from "../dist/index.js";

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

function make(cfg, rejectStyled = false) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_p, method, payload) => {
    calls.push({ method, payload });
    if (rejectStyled && method === "sendMessage" && markupHasStyle(payload.reply_markup))
      throw new Error("Bad Request: BUTTON_STYLE_INVALID");
    return { ok: true, result: { message_id: 42, date: 1, chat: { id: 5, type: "private" } } };
  });
  registerHandlers(bot, { webAppUrl: "https://x.uz/", adminIds: new Set(), ...cfg });
  return { bot, calls };
}
const textUpd = (t) => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 1,
    chat: { id: 5, type: "private" },
    from: { id: 5, is_bot: false, first_name: "u" },
    text: t,
  },
});
const stopUpd = (s) => ({ update_id: 2, stopped_message_generation: s });
const KB = {
  inline_keyboard: [[{ text: "⛔ To'xtatish", callback_data: "stop:x", style: "danger" }]],
};

test("stopped_message_generation -> onStop {chatId, draftId, threadId}", async () => {
  const seen = [];
  const { bot } = make({ onStop: async (r) => void seen.push(r) });
  await bot.handleUpdate(stopUpd({ chat: { id: 5, type: "private" }, draft_id: 77 }));
  await bot.handleUpdate(
    stopUpd({ chat: { id: 5, type: "private" }, draft_id: 78, message_thread_id: 12 }),
  );
  assert.deepEqual(seen, [
    { chatId: 5, draftId: 77, threadId: undefined },
    { chatId: 5, draftId: 78, threadId: 12 },
  ]);
});

test("stopped_message_generation: malformed / no handler / handler throws -> ignored, never reaches message handlers", async () => {
  const seen = [];
  const solved = [];
  const { bot } = make({
    onStop: async (r) => {
      seen.push(r);
      throw new Error("x");
    },
    onSolve: async (r) => void solved.push(r),
  });
  await bot.handleUpdate(stopUpd({ chat: { id: "5" }, draft_id: 1 })); // chat id not a number
  await bot.handleUpdate(stopUpd({ chat: { id: 5 }, draft_id: "1" })); // draft id not a number
  await bot.handleUpdate(stopUpd({ chat: { id: 5 }, draft_id: 3 })); // handler throws: swallowed
  assert.equal(seen.length, 1);
  assert.equal(solved.length, 0);
  const noHandler = make({});
  await assert.doesNotReject(noHandler.bot.handleUpdate(stopUpd({ chat: { id: 5 }, draft_id: 3 })));
});

test("onSolve may return {text, keyboard, onSent}: reply carries the keyboard; onSent gets the message id", async () => {
  const sent = [];
  const { bot, calls } = make({
    onSolve: async () => ({ text: "⏳ qabul", keyboard: KB, onSent: (id) => sent.push(id) }),
  });
  await bot.handleUpdate(textUpd("x^2=4 ni yeching"));
  assert.equal(calls[0].payload.text, "⏳ qabul");
  assert.deepEqual(calls[0].payload.reply_markup, KB);
  assert.equal(calls[0].payload.reply_parameters.message_id, 1);
  assert.deepEqual(sent, [42]);
});

test("colored buttons rejected by Telegram -> retried ONCE without style/emoji (same text)", async () => {
  const { bot, calls } = make(
    {
      onSolve: async () => ({
        text: "T",
        keyboard: {
          inline_keyboard: [
            [
              {
                text: "A",
                callback_data: "a",
                style: "success",
                icon_custom_emoji_id: "5368324170671202286",
              },
            ],
          ],
        },
      }),
    },
    true,
  );
  await bot.handleUpdate(textUpd("x^2=4 ni yeching"));
  const sends = calls.filter((c) => c.method === "sendMessage");
  assert.equal(sends.length, 2);
  assert.equal(markupHasStyle(sends[1].payload.reply_markup), false);
  assert.equal(sends[1].payload.text, "T");
  assert.equal(sends[1].payload.reply_markup.inline_keyboard[0][0].callback_data, "a");
});

test("plain string reply and empty reply still work; empty text sends nothing", async () => {
  const a = make({ onSolve: async () => "salom" });
  await a.bot.handleUpdate(textUpd("x^2=4 ni yeching"));
  assert.equal(a.calls[0].payload.text, "salom");
  assert.equal("reply_markup" in a.calls[0].payload, false);
  const b = make({ onSolve: async () => ({ text: "", keyboard: KB }) });
  await b.bot.handleUpdate(textUpd("x^2=4 ni yeching"));
  assert.equal(b.calls.length, 0);
  const c = make({ onSolve: async () => "" });
  await c.bot.handleUpdate(textUpd("x^2=4 ni yeching"));
  assert.equal(c.calls.length, 0);
});

test("stripButtonStyle / markupHasStyle: pure, non-mutating, tolerate junk", () => {
  const s = stripButtonStyle({
    inline_keyboard: [
      [
        { text: "A", callback_data: "a", style: "danger", icon_custom_emoji_id: "1" },
        { text: "B", url: "https://x" },
      ],
    ],
  });
  assert.deepEqual(s.inline_keyboard, [
    [
      { text: "A", callback_data: "a" },
      { text: "B", url: "https://x" },
    ],
  ]);
  assert.equal(markupHasStyle(KB), true);
  assert.equal(KB.inline_keyboard[0][0].style, "danger");
  assert.equal(markupHasStyle(null), false);
  assert.equal(markupHasStyle({ inline_keyboard: "nope" }), false);
  assert.deepEqual(stripButtonStyle({ foo: 1 }), { foo: 1 });
});
