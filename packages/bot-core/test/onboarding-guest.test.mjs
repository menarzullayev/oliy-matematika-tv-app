/** [workstream F] bot-core: onboarding ("Namuna masala"), guest_message, /start g_<job> deep link. No Telegram. */
import { test } from "node:test";
import assert from "node:assert";
import { Bot } from "grammy";
import {
  registerHandlers,
  extractGuestRequest,
  OB_SAMPLE_DATA,
  GUEST_PAYLOAD,
} from "../dist/index.js";

const WEB = "https://math.example.uz/";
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
const JOB = "0b9a7c1e-1234-4abc-8def-0123456789ab";

function make(cfg = {}, failMethods = []) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_p, method, payload) => {
    calls.push({ method, payload });
    if (failMethods.includes(method)) throw new Error("boom " + method);
    return { ok: true, result: { message_id: 1, date: 1, chat: { id: 5, type: "private" } } };
  });
  registerHandlers(bot, { webAppUrl: WEB, adminIds: new Set(), ...cfg });
  return { bot, calls };
}
const user = (id = 5, extra = {}) => ({ id, is_bot: false, first_name: "u", ...extra });
const msg = (extra, from = 5) => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 1,
    chat: { id: from, type: "private" },
    from: user(from),
    ...extra,
  },
});
const cmd = (text) => msg({ text, entities: [{ type: "bot_command", offset: 0, length: 6 }] });
const cb = (data, from = 5, isBot = false) => ({
  update_id: 3,
  callback_query: {
    id: "c1",
    chat_instance: "x",
    from: user(from, { is_bot: isBot }),
    data,
    message: { message_id: 9, date: 1, chat: { id: from, type: "private" } },
  },
});
const guest = (extra = {}) => ({
  update_id: 4,
  guest_message: {
    message_id: 1,
    date: 1,
    chat: { id: -100, type: "supergroup" },
    from: user(5),
    guest_query_id: "Q1",
    text: "@tbot x^2=4 ni yech",
    ...extra,
  },
});

const ONB = {
  start: async () => ({ greeting: "GREET", sampleLabel: "SAMPLE-BTN" }),
  sample: async () => ({ markdown: "**Shart.** $x=1$", follow: "FOLLOW" }),
};

// ───────── extractGuestRequest (pure) ─────────
test("extractGuestRequest: @bot mention olib tashlanadi, matn qoladi", () => {
  const g = extractGuestRequest(guest().guest_message, "tbot");
  assert.equal(g.text, "x^2=4 ni yech");
  assert.equal(g.queryId, "Q1");
  assert.equal(g.caller.id, 5);
  assert.equal(g.chatId, -100);
  assert.equal(g.hasPhoto, false);
});

test("extractGuestRequest: boshqa username (@tbot2) mention emas; katta-kichik harf farqsiz", () => {
  assert.equal(
    extractGuestRequest(guest({ text: "@tbot2 x+1=3" }).guest_message, "tbot").text,
    "@tbot2 x+1=3",
  );
  assert.equal(
    extractGuestRequest(guest({ text: "@TBot x+1=3" }).guest_message, "tbot").text,
    "x+1=3",
  );
  assert.equal(
    extractGuestRequest(guest({ text: "x+1=3 @tbot" }).guest_message, "tbot").text,
    "x+1=3",
  );
});

test("extractGuestRequest: faqat ko'rsatma (raqamsiz) bo'lsa — javob berilgan xabar matni masala", () => {
  const g = extractGuestRequest(
    guest({
      text: "@tbot yech",
      reply_to_message: {
        message_id: 2,
        date: 1,
        chat: { id: -100, type: "supergroup" },
        text: "2x+3=11 ni yeching",
      },
    }).guest_message,
    "tbot",
  );
  assert.equal(g.text, "2x+3=11 ni yeching");
  // summon text already has a digit: it wins over the replied-to message
  const g2 = extractGuestRequest(
    guest({
      text: "@tbot 5+5",
      reply_to_message: {
        message_id: 2,
        date: 1,
        chat: { id: -100, type: "supergroup" },
        text: "boshqa",
      },
    }).guest_message,
    "tbot",
  );
  assert.equal(g2.text, "5+5");
});

test("extractGuestRequest: rasm belgisi; matn yo'q => bo'sh; 4000 belgiga kesiladi", () => {
  const p = extractGuestRequest(
    guest({
      text: undefined,
      reply_to_message: {
        message_id: 2,
        date: 1,
        chat: { id: -100, type: "supergroup" },
        photo: [{ file_id: "a", file_unique_id: "b", width: 1, height: 1 }],
      },
    }).guest_message,
    "tbot",
  );
  assert.equal(p.hasPhoto, true);
  assert.equal(p.text, "");
  assert.equal(
    extractGuestRequest(guest({ text: "1".repeat(9000) }).guest_message, "tbot").text.length,
    4000,
  );
});

test("extractGuestRequest (NEGATIV): query id yo'q, bot chaqiruvchi, chaqiruvchi yo'q => null; guest_bot_caller_user ustun", () => {
  assert.equal(extractGuestRequest(guest({ guest_query_id: "" }).guest_message, "tbot"), null);
  assert.equal(extractGuestRequest(guest({ guest_query_id: 123 }).guest_message, "tbot"), null);
  assert.equal(
    extractGuestRequest(guest({ from: user(5, { is_bot: true }) }).guest_message, "tbot"),
    null,
  );
  assert.equal(extractGuestRequest(guest({ from: undefined }).guest_message, "tbot"), null);
  assert.equal(extractGuestRequest(null, "tbot"), null);
  assert.equal(
    extractGuestRequest(guest({ guest_bot_caller_user: user(77) }).guest_message, "tbot").caller.id,
    77,
  );
});

// ───────── guest_message update ─────────
test("guest_message: onGuest chaqiriladi, Telegram'ga bot-core o'zi HECH NARSA yubormaydi", async () => {
  const seen = [];
  const { bot, calls } = make({
    onGuest: async (g) => {
      seen.push(g);
    },
  });
  await bot.handleUpdate(guest());
  assert.equal(seen.length, 1);
  assert.equal(seen[0].text, "x^2=4 ni yech");
  assert.equal(calls.length, 0);
});

test("guest_message (NEGATIV): onGuest yo'q / yaroqsiz / hook yiqilsa — jim, boshqa handler'larga o'tmaydi", async () => {
  const solves = [];
  const a = make({
    onSolve: async (r) => {
      solves.push(r);
    },
  });
  await a.bot.handleUpdate(guest());
  assert.equal(solves.length, 0, "guest xabar oddiy masala sifatida yechilmasin");
  assert.equal(a.calls.length, 0);
  const seen = [];
  const b = make({
    onGuest: async (g) => {
      seen.push(g);
    },
  });
  await b.bot.handleUpdate(guest({ guest_query_id: undefined }));
  assert.equal(seen.length, 0);
  const c = make({
    onGuest: async () => {
      throw new Error("db down");
    },
  });
  await c.bot.handleUpdate(guest()); // must not throw
});

// ───────── onboarding: /start ─────────
test("/start + onboarding: salom qatori + OXIRGI qatorda 'Namuna masala'; bo'lim tugmalari o'zgarmaydi", async () => {
  const { bot, calls } = make({ onboarding: ONB });
  await bot.handleUpdate(cmd("/start"));
  assert.ok(String(calls[0].payload.text).includes("\n\nGREET"));
  const rows = calls[0].payload.reply_markup.inline_keyboard;
  assert.equal(rows.length, 4);
  assert.equal(rows[0][0].web_app.url, WEB);
  assert.deepEqual(rows[3], [{ text: "SAMPLE-BTN", callback_data: OB_SAMPLE_DATA }]);
  assert.equal(rows[1].length + rows[2].length, 4);
});

test("/start ref_ + onboarding: tugma ham bor, ref saqlanadi", async () => {
  const { bot, calls } = make({ onboarding: ONB });
  await bot.handleUpdate(cmd("/start ref_u42"));
  const rows = calls[0].payload.reply_markup.inline_keyboard;
  assert.equal(rows[rows.length - 1][0].callback_data, OB_SAMPLE_DATA);
  assert.ok(rows[0][0].web_app.url.includes("ref=ref_u42"));
});

test("/start NEGATIV: target deep-link'da onboarding yo'q; hook yiqilsa oddiy /start; hook yo'q = eski xulq", async () => {
  const t = make({ onboarding: ONB });
  await t.bot.handleUpdate(cmd("/start live"));
  assert.deepEqual(t.calls[0].payload.reply_markup.inline_keyboard.length, 1);
  assert.ok(!String(t.calls[0].payload.text).includes("GREET"));
  const f = make({
    onboarding: {
      start: async () => {
        throw new Error("x");
      },
      sample: ONB.sample,
    },
  });
  await f.bot.handleUpdate(cmd("/start"));
  assert.equal(f.calls[0].payload.reply_markup.inline_keyboard.length, 3);
  const n = make();
  await n.bot.handleUpdate(cmd("/start"));
  assert.equal(n.calls[0].payload.reply_markup.inline_keyboard.length, 3);
  const nul = make({ onboarding: { start: async () => null, sample: ONB.sample } });
  await nul.bot.handleUpdate(cmd("/start"));
  assert.equal(nul.calls[0].payload.reply_markup.inline_keyboard.length, 3);
});

// ───────── onboarding: sample ─────────
test("ob:sample: rich namuna + 'Sinab ko'r' xabari; onSolve/model chaqirilmaydi", async () => {
  const solves = [];
  const { bot, calls } = make({
    onboarding: ONB,
    onSolve: async (r) => {
      solves.push(r);
    },
  });
  await bot.handleUpdate(cb(OB_SAMPLE_DATA));
  const methods = calls.map((c) => c.method);
  assert.deepEqual(methods, ["answerCallbackQuery", "sendRichMessage", "sendMessage"]);
  assert.equal(calls[1].payload.chat_id, 5);
  assert.equal(calls[1].payload.rich_message.markdown, "**Shart.** $x=1$");
  assert.equal(calls[2].payload.text, "FOLLOW");
  assert.equal(solves.length, 0);
});

test("ob:sample: rich rad etilsa oddiy matn zaxirasi (HTML-escape)", async () => {
  const { bot, calls } = make(
    {
      onboarding: {
        start: ONB.start,
        sample: async () => ({ markdown: "a<b & $x$", follow: "F" }),
      },
    },
    ["sendRichMessage"],
  );
  await bot.handleUpdate(cb(OB_SAMPLE_DATA));
  const sends = calls.filter((c) => c.method === "sendMessage");
  assert.equal(sends.length, 2);
  assert.equal(sends[0].payload.text, "a&lt;b &amp; $x$");
});

test("ob:sample NEGATIV: onboarding yo'q, sample null, bot bosdi => hech narsa yuborilmaydi", async () => {
  const a = make();
  await a.bot.handleUpdate(cb(OB_SAMPLE_DATA));
  assert.deepEqual(
    a.calls.map((c) => c.method),
    ["answerCallbackQuery"],
  );
  const b = make({ onboarding: { start: ONB.start, sample: async () => null } });
  await b.bot.handleUpdate(cb(OB_SAMPLE_DATA));
  assert.deepEqual(
    b.calls.map((c) => c.method),
    ["answerCallbackQuery"],
  );
  const c = make({ onboarding: ONB });
  await c.bot.handleUpdate(cb(OB_SAMPLE_DATA, 5, true));
  assert.ok(!c.calls.some((x) => x.method === "sendRichMessage"));
  const d = make({
    onboarding: {
      start: ONB.start,
      sample: async () => {
        throw new Error("x");
      },
    },
  });
  await d.bot.handleUpdate(cb(OB_SAMPLE_DATA));
  assert.ok(!d.calls.some((x) => x.method === "sendRichMessage"));
});

test("ob:sample umumiy callback handler'iga TUSHMAYDI (onCallback chaqirilmaydi)", async () => {
  const seen = [];
  const { bot } = make({
    onboarding: ONB,
    onCallback: async (c) => {
      seen.push(c.data);
    },
  });
  await bot.handleUpdate(cb(OB_SAMPLE_DATA));
  await bot.handleUpdate(cb("bf:" + JOB));
  assert.deepEqual(seen, ["bf:" + JOB]);
});

// ───────── /start g_<job> ─────────
test("GUEST_PAYLOAD: faqat g_<uuid>", () => {
  assert.ok(GUEST_PAYLOAD.test("g_" + JOB));
  for (const bad of [
    "g_",
    "g_x",
    "g_" + JOB + "x",
    "G_" + JOB,
    "ref_" + JOB,
    "g_" + JOB.toUpperCase(),
    "g_" + JOB.slice(1),
  ])
    assert.equal(GUEST_PAYLOAD.test(bad), false, bad);
  assert.ok(("g_" + JOB).length <= 64);
});

test("/start g_<job>: onGuestOpen true => salom xabari yo'q; false/xato => oddiy salom", async () => {
  const seen = [];
  const a = make({
    onGuestOpen: async (r) => {
      seen.push(r);
      return true;
    },
  });
  await a.bot.handleUpdate(cmd("/start g_" + JOB));
  assert.deepEqual(seen, [{ from: user(5), chatId: 5, jobId: JOB }]);
  assert.equal(a.calls.length, 0);
  const b = make({ onGuestOpen: async () => false });
  await b.bot.handleUpdate(cmd("/start g_" + JOB));
  assert.equal(b.calls.length, 1);
  const c = make({
    onGuestOpen: async () => {
      throw new Error("x");
    },
  });
  await c.bot.handleUpdate(cmd("/start g_" + JOB));
  assert.equal(c.calls.length, 1);
  const d = make({
    onGuestOpen: async () => {
      seen.push("BAD");
      return true;
    },
  });
  await d.bot.handleUpdate(cmd("/start g_notauuid"));
  assert.ok(!seen.includes("BAD"), "yaroqsiz payload hook'ga yetmaydi");
  assert.equal(d.calls.length, 1);
});
