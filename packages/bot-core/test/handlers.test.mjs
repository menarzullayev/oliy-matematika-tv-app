/** bot-core: handler'lar Telegram'siz — grammy transformer chiquvchi chaqiruvlarni ushlaydi (DEF-030). */
import { test } from "node:test";
import assert from "node:assert";
import { Bot } from "grammy";
import {
  buildStartReply,
  isRefPayload,
  registerHandlers,
  parseAdminIds,
  START_TARGETS,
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

function make(adminIds = ["7"]) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: { message_id: 1, date: 1, chat: { id: 5, type: "private" } } };
  });
  registerHandlers(bot, { webAppUrl: WEB, adminIds: new Set(adminIds) });
  return { bot, calls };
}
const upd = (extra, from = 5) => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 1,
    chat: { id: from, type: "private" },
    from: { id: from, is_bot: false, first_name: "u" },
    ...extra,
  },
});
const cmd = (text) => upd({ text, entities: [{ type: "bot_command", offset: 0, length: 6 }] });
const kbUrl = (c) => c.payload.reply_markup.inline_keyboard[0][0].web_app.url;

test("buildStartReply: oddiy / ref / target / noma'lum payload", () => {
  assert.equal(buildStartReply("", WEB).url, WEB);
  assert.equal(buildStartReply("ref_abc123", WEB).url, `${WEB}?ref=ref_abc123`);
  assert.equal(buildStartReply("tests", WEB).url, `${WEB}?p=tests`);
  assert.equal(buildStartReply("tests", WEB).label, START_TARGETS.tests);
  assert.equal(
    buildStartReply("hack", WEB).url,
    WEB,
    "noma'lum target ro'yxatdan tashqari — oddiy start",
  );
  assert.equal(buildStartReply("constructor", WEB).url, WEB, "prototip kalitlari target emas");
});

test("isRefPayload: faqat xavfsiz belgilar va uzunlik", () => {
  assert.ok(isRefPayload("ref_abc-123_X"));
  for (const bad of [
    "ref_",
    "ref",
    "ref_a b",
    "ref_<script>",
    "ref_" + "a".repeat(60),
    "REF_abc",
    "xref_abc",
    "ref_a/b",
    "ref_a?x=1",
  ])
    assert.equal(isRefPayload(bad), false, bad);
  // yaroqsiz ref payload — ref parametri URL'ga TUSHMAYDI
  assert.equal(buildStartReply("ref_a?x=1&evil=1", WEB).url, WEB);
});

test("WEBHOOK/POLLING YAGONA: /start ref_<id> -> tugma URL'da ?ref= (DEF-030 regressiyasi)", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(cmd("/start ref_u42"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "sendMessage");
  assert.equal(kbUrl(calls[0]), `${WEB}?ref=ref_u42`);
  assert.ok(String(calls[0].payload.text).includes("taklif qildi"));
});

test("/start va /start tests ishlaydi", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(cmd("/start"));
  await bot.handleUpdate(cmd("/start live"));
  assert.equal(kbUrl(calls[0]), WEB);
  assert.equal(kbUrl(calls[1]), `${WEB}?p=live`);
  assert.ok(String(calls[0].payload.text).includes("Oliy Matematika TV"));
});

test("admin media: admin file_id oladi, oddiy foydalanuvchi JIM (sizib chiqmaydi)", async () => {
  const photo = {
    photo: [
      { file_id: "SMALL", file_unique_id: "a", width: 10, height: 10 },
      { file_id: "BIG_FILE_ID", file_unique_id: "b", width: 100, height: 100 },
    ],
  };
  const a = make(["7"]);
  await a.bot.handleUpdate(upd(photo, 7));
  assert.equal(a.calls.length, 1);
  assert.ok(
    String(a.calls[0].payload.text).includes("BIG_FILE_ID") &&
      !String(a.calls[0].payload.text).includes("SMALL"),
  );
  const u = make(["7"]);
  await u.bot.handleUpdate(upd(photo, 5));
  assert.equal(u.calls.length, 0, "oddiy foydalanuvchiga file_id berildi");
  const noAdmins = make([]);
  await noAdmins.bot.handleUpdate(upd(photo, 7));
  assert.equal(noAdmins.calls.length, 0, "adminIds bo'sh bo'lsa HAMMA rad etiladi");
});

test("parseAdminIds", () => {
  assert.deepEqual([...parseAdminIds(" 1, 2 ,,3")], ["1", "2", "3"]);
  assert.deepEqual([...parseAdminIds(undefined)], []);
});

test("onStart: /start foydalanuvchi va payload bilan chaqiriladi; hook xatosi javobni TO'SMAYDI", async () => {
  const seen = [];
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_p, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: { message_id: 1, date: 1, chat: { id: 5, type: "private" } } };
  });
  registerHandlers(bot, {
    webAppUrl: WEB,
    adminIds: new Set(),
    onStart: async (from, p) => {
      seen.push([from.id, from.first_name, p]);
      throw new Error("db down");
    },
  });
  await bot.handleUpdate(cmd("/start ref_u9"));
  assert.deepEqual(seen, [[5, "u", "ref_u9"]]);
  assert.equal(calls.length, 1, "hook yiqilsa ham /start javobi ketadi");
});

test("my_chat_member: private'da kicked/member -> onBotBlocked; guruh va boshqa status e'tiborsiz", async () => {
  const seen = [];
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  bot.api.config.use(async () => ({ ok: true, result: true }));
  registerHandlers(bot, {
    webAppUrl: WEB,
    adminIds: new Set(),
    onBotBlocked: async (id, b) => {
      seen.push([id, b]);
    },
  });
  const mcm = (chatType, status, id = 5) => ({
    update_id: 2,
    my_chat_member: {
      chat: { id, type: chatType },
      from: { id, is_bot: false, first_name: "u" },
      date: 1,
      old_chat_member: { status: "member", user: { id: 1, is_bot: true, first_name: "t" } },
      new_chat_member: { status, user: { id: 1, is_bot: true, first_name: "t" } },
    },
  });
  await bot.handleUpdate(mcm("private", "kicked"));
  await bot.handleUpdate(mcm("private", "member"));
  await bot.handleUpdate(mcm("group", "kicked"));
  await bot.handleUpdate(mcm("private", "left"));
  assert.deepEqual(seen, [
    [5, true],
    [5, false],
  ]);
});

const kbRows = (c) =>
  c.payload.reply_markup.inline_keyboard.map((r) => r.map((b) => b.web_app.url));

test("/start: foyda matni + asosiy tugma + 4 ta MAVJUD bo'lim tugmasi (2 qatorda)", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(cmd("/start"));
  const rows = kbRows(calls[0]);
  assert.deepEqual(rows, [
    [WEB],
    [`${WEB}?p=tests`, `${WEB}?p=live`],
    [`${WEB}?p=review`, `${WEB}?p=psycho`],
  ]);
  const t = String(calls[0].payload.text);
  assert.ok(
    t.startsWith("Salom, <b>u</b>!") && t.includes("Milliy sertifikat") && t.includes("yechim"),
  );
  assert.ok(!/DTM/.test(t), "mavjud bo'lmagan DTM bo'limi va'da qilinmasin");
  assert.ok(!t.includes("Assalomu alaykum"), "ism bilan salom ikki marta chiqmasin");
  assert.ok(buildStartReply("", WEB).text.startsWith("Assalomu alaykum!"), "ismsiz — oddiy salom");
});

test("/start ref: HAR tugmada ref saqlanadi (qaysi tugma bosilsa ham taklif yo'qolmasin)", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(cmd("/start ref_u42"));
  for (const url of kbRows(calls[0]).flat()) assert.ok(url.includes("ref=ref_u42"), url);
  assert.ok(
    kbRows(calls[0])
      .flat()
      .some((u) => u.includes("p=tests") && u.includes("ref=ref_u42")),
  );
});

test("/start target: bitta tugma (bo'lim tugmalari qo'shilmaydi)", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(cmd("/start live"));
  assert.deepEqual(kbRows(calls[0]), [[`${WEB}?p=live`]]);
});

test("ism HTML-escape qilinadi (inyeksiya yo'q) va 64 belgigacha kesiladi", () => {
  const r = buildStartReply("", WEB, '<b onclick="x">&Ali');
  assert.ok(r.text.includes('&lt;b onclick="x"&gt;&amp;Ali'), r.text);
  assert.ok(!r.text.includes("<b onclick"));
  assert.ok(
    buildStartReply("", WEB, "x".repeat(500)).text.includes("x".repeat(64)) &&
      !buildStartReply("", WEB, "x".repeat(500)).text.includes("x".repeat(65)),
  );
  assert.ok(
    !buildStartReply("", WEB, "  ").text.startsWith("Salom,"),
    "bo'sh ism — salom qatori yo'q",
  );
});

// ───────── onSolve (masala qabul qilish) ─────────
function makeSolve(onSolve, adminIds = ["7"]) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_p, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: { message_id: 1, date: 1, chat: { id: 5, type: "private" } } };
  });
  registerHandlers(bot, { webAppUrl: WEB, adminIds: new Set(adminIds), onSolve });
  return { bot, calls };
}
const photo = (caption, from = 5) =>
  upd(
    {
      photo: [
        { file_id: "S", file_unique_id: "a", width: 1, height: 1 },
        { file_id: "BIG", file_unique_id: "b", width: 9, height: 9 },
      ],
      ...(caption ? { caption } : {}),
    },
    from,
  );
const text = (t, from = 5) => upd({ text: t }, from);

test("onSolve: oddiy foydalanuvchi rasmi (eng katta o'lcham) + izoh; javob matni reply sifatida", async () => {
  const seen = [];
  const { bot, calls } = makeSolve(async (r) => {
    seen.push(r);
    return "⏳ qabul";
  });
  await bot.handleUpdate(photo("batafsil izohla"));
  assert.equal(seen.length, 1);
  assert.deepEqual(
    [seen[0].kind, seen[0].fileId, seen[0].caption, seen[0].chatId, seen[0].messageId],
    ["photo", "BIG", "batafsil izohla", 5, 1],
  );
  assert.equal(calls[0].method, "sendMessage");
  assert.equal(calls[0].payload.text, "⏳ qabul");
  assert.equal(calls[0].payload.reply_parameters.message_id, 1);
});

test("onSolve: image/* hujjat ham rasm sifatida; boshqa hujjat e'tiborsiz", async () => {
  const seen = [];
  const { bot } = makeSolve(async (r) => {
    seen.push(r);
  });
  await bot.handleUpdate(
    upd({ document: { file_id: "DOCIMG", file_unique_id: "d", mime_type: "image/png" } }),
  );
  await bot.handleUpdate(
    upd({ document: { file_id: "PDF", file_unique_id: "e", mime_type: "application/pdf" } }),
  );
  assert.deepEqual(
    seen.map((s) => s.fileId),
    ["DOCIMG"],
  );
});

test("onSolve: matnli masala; /buyruq va juda qisqa matn e'tiborsiz", async () => {
  const seen = [];
  const { bot } = makeSolve(async (r) => {
    seen.push(r);
  });
  await bot.handleUpdate(text("x^2 - 5x + 6 = 0 ni yeching"));
  await bot.handleUpdate(cmd("/help"));
  await bot.handleUpdate(text("ok"));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].kind, "text");
  assert.equal(seen[0].fileId, undefined);
});

test("onSolve: admin rasmi file_id oladi; '/solve' izohi bilan yechishga ketadi", async () => {
  const seen = [];
  const { bot, calls } = makeSolve(async (r) => {
    seen.push(r);
    return "ok";
  });
  await bot.handleUpdate(photo("", 7));
  assert.equal(seen.length, 0);
  assert.ok(String(calls[0].payload.text).includes("BIG"), "admin file_id oldi");
  await bot.handleUpdate(photo("/solve integral hisoblang", 7));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].caption, "integral hisoblang", "/solve prefiksi olib tashlanadi");
});

test("onSolve: hook xato bersa foydalanuvchiga umumiy uzr (ichki xato sizmaydi)", async () => {
  const { bot, calls } = makeSolve(async () => {
    throw new Error("SECRET db password");
  });
  await bot.handleUpdate(text("masala: 2+2 nechta"));
  assert.match(calls[0].payload.text, /Kechirasiz/);
  assert.ok(!JSON.stringify(calls).includes("SECRET"));
});

test("onSolve berilmagan (polling bot/): matn/rasm jim, eski xatti-harakat saqlanadi", async () => {
  const { bot, calls } = make(["7"]);
  await bot.handleUpdate(text("salom dunyo"));
  await bot.handleUpdate(photo("", 5));
  assert.equal(calls.length, 0);
});

// ───────── onCallback ─────────
test("onCallback: tugma bosilganda hook chaqiriladi, toast va tahrir yuboriladi; hook xatosi umumiy toast", async () => {
  const mk = (onCallback) => {
    const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
    const calls = [];
    bot.api.config.use(async (_p, method, payload) => {
      calls.push({ method, payload });
      return { ok: true, result: true };
    });
    registerHandlers(bot, { webAppUrl: WEB, adminIds: new Set(), onCallback });
    return { bot, calls };
  };
  const cbq = (data) => ({
    update_id: 9,
    callback_query: {
      id: "cb1",
      from: { id: 5, is_bot: false, first_name: "u" },
      chat_instance: "x",
      data,
      message: { message_id: 77, date: 1, chat: { id: 5, type: "private" } },
    },
  });
  const seen = [];
  const a = mk(async (c) => {
    seen.push(c);
    return { toast: "Tanlandi", edit: "✅ ok" };
  });
  await a.bot.handleUpdate(cbq("ai:J1:2"));
  assert.deepEqual(
    [seen[0].data, seen[0].chatId, seen[0].messageId, seen[0].from.id],
    ["ai:J1:2", 5, 77, 5],
  );
  assert.deepEqual(
    a.calls.map((c) => c.method),
    ["answerCallbackQuery", "editMessageText"],
  );
  assert.equal(a.calls[0].payload.text, "Tanlandi");
  assert.equal(a.calls[1].payload.text, "✅ ok");
  const b = mk(async () => {
    throw new Error("SECRET");
  });
  await b.bot.handleUpdate(cbq("x"));
  assert.equal(b.calls[0].method, "answerCallbackQuery");
  assert.match(b.calls[0].payload.text, /Xatolik/);
  assert.ok(!JSON.stringify(b.calls).includes("SECRET"));
  const c = mk(undefined);
  await c.bot.handleUpdate(cbq("x"));
  assert.equal(c.calls.length, 0, "onCallback berilmagan — jim");
});

// ───────── /til va rasm hajmi (workstream A) ─────────
test("/til: 3 tilli tanlov tugmalari, callback_data 'lang:<kod>'; /til matn masala bo'lib ketmaydi", async () => {
  const seen = [];
  const { bot, calls } = makeSolve(async (r) => {
    seen.push(r);
  });
  await bot.handleUpdate(
    upd({ text: "/til", entities: [{ type: "bot_command", offset: 0, length: 4 }] }),
  );
  assert.equal(seen.length, 0);
  const rows = calls[0].payload.reply_markup.inline_keyboard;
  assert.deepEqual(
    rows.map((r) => r[0].callback_data),
    ["lang:uz_latn", "lang:uz_cyrl", "lang:ru"],
  );
});

test("lang: callback onCallback'ga o'tadi (til saqlash API tomonida)", async () => {
  const seen = [];
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  bot.api.config.use(async () => ({ ok: true, result: true }));
  registerHandlers(bot, {
    webAppUrl: WEB,
    adminIds: new Set(),
    onCallback: async (cb) => {
      seen.push(cb.data);
      return { toast: "ok" };
    },
  });
  await bot.handleUpdate({
    update_id: 3,
    callback_query: {
      id: "1",
      from: { id: 5, is_bot: false, first_name: "u" },
      chat_instance: "c",
      data: "lang:ru",
      message: { message_id: 9, date: 1, chat: { id: 5, type: "private" } },
    },
  });
  assert.deepEqual(seen, ["lang:ru"]);
});

test("onSolve: rasm hajmi (file_size) fileSize sifatida uzatiladi; yo'q bo'lsa undefined", async () => {
  const seen = [];
  const { bot } = makeSolve(async (r) => {
    seen.push(r.fileSize);
  });
  await bot.handleUpdate(
    upd({
      photo: [
        { file_id: "S", file_unique_id: "a", width: 1, height: 1, file_size: 10 },
        { file_id: "BIG", file_unique_id: "b", width: 9, height: 9, file_size: 12345 },
      ],
    }),
  );
  await bot.handleUpdate(photo(""));
  await bot.handleUpdate(
    upd({
      document: { file_id: "D", file_unique_id: "d", mime_type: "image/png", file_size: 777 },
    }),
  );
  assert.deepEqual(seen, [12345, undefined, 777]);
});
