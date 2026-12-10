/**
 * Characterization of the webhook bot wiring, before the ports move: which ai call each Telegram update reaches.
 * The Telegram Bot API is a stub (global fetch), the ai feature and the capture service are recording fakes.
 * Tokens are built at run time; nothing is sent to Telegram.
 */
import { test } from "vitest";
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);

const TOKEN = `${randomBytes(4).toString("hex")}:${randomBytes(16).toString("hex")}`;

/**
 * A Telegram Bot API stub. grammY calls node-fetch directly, so the stub replaces node-fetch in the CommonJS cache
 * before grammY loads: getMe answers the bot, every other method answers ok and is recorded.
 */
function stubTelegram() {
  const calls = [];
  const stubFetch = async (url, init) => {
    const m = String(url).match(/\/bot[^/]+\/([A-Za-z]+)/);
    const method = m ? m[1] : String(url);
    calls.push({ method, body: init?.body ? String(init.body).slice(0, 200) : null });
    const result =
      method === "getMe" ? { id: 42, is_bot: true, first_name: "Bot", username: "testbot" } : true;
    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const grammyDir = dirname(require.resolve("grammy"));
  const nodeFetchPath = require.resolve("node-fetch", { paths: [grammyDir] });
  require.cache[nodeFetchPath] = {
    id: nodeFetchPath,
    filename: nodeFetchPath,
    loaded: true,
    exports: { __esModule: true, default: stubFetch },
  };
  return { calls, restore: () => undefined };
}

const from = (id) => ({ id, is_bot: false, first_name: "U", language_code: "uz" });
const privateChat = (id) => ({ id, type: "private", first_name: "U" });

test("webhook bot wiring: each update kind reaches the same ai call", async () => {
  const savedEnv = { ...process.env };
  process.env.BOT_MODE = "webhook";
  process.env.BOT_TOKEN = TOKEN;
  process.env.ROOT_TELEGRAM_IDS = "";
  const tg = stubTelegram();
  const { BotService } = require("../dist/webhook/presentation/bot.service.js");
  const seen = [];
  const rec =
    (name, ret) =>
    (...args) => {
      seen.push({
        name,
        args: args.map((a) => (a && typeof a === "object" ? Object.keys(a).sort() : a)),
      });
      return ret;
    };
  // The port the bot wiring is given (application/webhook-ai.port.ts): the same recording fakes, under the port's names.
  const { makeTelegramCall } = require("../dist/webhook/infrastructure/telegram-call.js");
  const ai = {
    setGuestHook: rec("setGuestHook"),
    createGuest: () => ({
      notifyDone: () => false,
      handle: async () => undefined,
      openResult: async () => false,
    }),
    onboarding: () => null,
    bindReferral: async (telegramId, refId) => (rec("bindReferral")(telegramId, refId), undefined),
    parseRefPayload: (p) => (p.startsWith("ref_") ? p.slice(4) : null),
    telegramCall: makeTelegramCall((url, init) => fetch(url, init())),
    handleRequest: async (req, out) => (rec("handleRequest")(req, out), "ok"),
    handleStopUpdate: async (r) => rec("handleStopUpdate")(r),
    handleCallback: async (cb) => (rec("handleCallback")(cb), undefined),
    handleReaction: async (r) => rec("handleReaction")(r),
    openPro: async (f, chatId) => rec("openPro")(f, chatId),
    preCheckout: async (q) => (rec("preCheckout")(q), { ok: true }),
    handleSuccessfulPayment: async (p) => rec("handleSuccessfulPayment")(p),
    handleRefunded: async (r) => rec("handleRefunded")(r),
    handleSubscriptionUpdate: async (u) => rec("handleSubscriptionUpdate")(u),
  };
  const capture = {
    recordStart: async (f, param) => rec("recordStart")(f, param),
    setBlocked: async () => undefined,
  };
  // prisma and queue: the bot wiring builds the guest and onboarding handlers from them; not called by these updates
  try {
    const svc = new BotService(capture, ai);
    await svc.onModuleInit();
    assert.equal(svc.isWebhookMode(), true);

    const chat = privateChat(100);
    await svc.handleUpdate({
      update_id: 1,
      message: {
        message_id: 1,
        date: 1,
        chat,
        from: from(100),
        text: "/start ref_77",
        entities: [{ type: "bot_command", offset: 0, length: 6 }],
      },
    });
    await svc.handleUpdate({
      update_id: 2,
      message: { message_id: 2, date: 1, chat, from: from(100), text: "x^2 = 4" },
    });
    await svc.handleUpdate({
      update_id: 3,
      callback_query: {
        id: "cb1",
        from: from(100),
        chat_instance: "ci",
        data: "lang:uz",
        message: { message_id: 9, date: 1, chat, text: "t" },
      },
    });
    await svc.handleUpdate({
      update_id: 4,
      pre_checkout_query: {
        id: "pc1",
        from: from(100),
        currency: "XTR",
        total_amount: 10,
        invoice_payload: "p",
      },
    });
    await svc.handleUpdate({
      update_id: 5,
      message: {
        message_id: 5,
        date: 1,
        chat,
        from: from(100),
        successful_payment: {
          currency: "XTR",
          total_amount: 10,
          invoice_payload: "p",
          telegram_payment_charge_id: "c1",
          provider_payment_charge_id: "p1",
        },
      },
    });
    await svc.handleUpdate({
      update_id: 6,
      message_reaction: {
        chat,
        user: from(100),
        date: 1,
        old_reaction: [],
        new_reaction: [{ type: "emoji", emoji: "👍" }],
        message_id: 3,
      },
    });

    const names = seen.map((s) => s.name);
    // The referral start reaches the capture service with the start parameter.
    const start = seen.find((s) => s.name === "recordStart");
    assert.ok(start, "the /start update reaches recordStart");
    assert.equal(start.args[1], "ref_77");
    // A text update reaches the solve handler.
    assert.ok(names.includes("handleRequest"), "a text update reaches handleRequest");
    // The callback reaches the callback handler.
    assert.ok(names.includes("handleCallback"), "a callback update reaches handleCallback");
    // The pre-checkout reaches the pro handler and is answered in Telegram.
    assert.ok(names.includes("preCheckout"), "pre_checkout_query reaches pro.preCheckout");
    assert.ok(
      tg.calls.some((c) => c.method === "answerPreCheckoutQuery"),
      "pre_checkout is answered",
    );
    // The successful payment reaches the pro handler once.
    assert.equal(names.filter((n) => n === "handleSuccessfulPayment").length, 1);
    // A reaction reaches the reaction handler.
    assert.ok(names.includes("handleReaction"), "a reaction update reaches handleReaction");
  } finally {
    tg.restore();
    process.env = savedEnv;
  }
});
