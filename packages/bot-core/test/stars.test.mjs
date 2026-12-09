/** [workstream P] bot-core Stars handlers: /pro, pre_checkout_query (always answered), successful_payment, refunded_payment, subscription. Fake API only. */
import { test, mock } from "node:test";
import assert from "node:assert";
import { Bot } from "grammy";
import { registerHandlers, extractPreCheckout, PRECHECKOUT_DEADLINE_MS } from "../dist/index.js";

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
const U = { id: 5, is_bot: false, first_name: "u" };

function make(extra = {}) {
  const bot = new Bot("123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN", { botInfo: INFO });
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: true };
  });
  registerHandlers(bot, { webAppUrl: "https://math.example.uz/", adminIds: new Set(), ...extra });
  return { bot, calls };
}
const preUpd = (over = {}) => ({
  update_id: 1,
  pre_checkout_query: {
    id: "pq1",
    from: U,
    currency: "XTR",
    total_amount: 400,
    invoice_payload: "pl",
    ...over,
  },
});
const msgUpd = (extra, type = "private") => ({
  update_id: 2,
  message: { message_id: 1, date: 1, chat: { id: 5, type }, from: U, ...extra },
});
const answers = (calls) =>
  calls.filter((c) => c.method === "answerPreCheckoutQuery").map((c) => c.payload);

test("pre_checkout: hook ok => answerPreCheckoutQuery ok:true; hook'ga to'g'ri maydonlar beriladi", async () => {
  let seen;
  const { bot, calls } = make({ onPreCheckout: async (q) => ((seen = q), { ok: true }) });
  await bot.handleUpdate(preUpd());
  assert.deepEqual(answers(calls), [{ pre_checkout_query_id: "pq1", ok: true }]);
  assert.deepEqual(
    { ...seen, from: seen.from.id },
    { id: "pq1", from: 5, currency: "XTR", totalAmount: 400, invoicePayload: "pl" },
  );
});

test("pre_checkout: hook rad => ok:false + error_message", async () => {
  const { bot, calls } = make({
    onPreCheckout: async () => ({ ok: false, error: "Noto'g'ri summa" }),
  });
  await bot.handleUpdate(preUpd());
  assert.deepEqual(answers(calls), [
    { pre_checkout_query_id: "pq1", ok: false, error_message: "Noto'g'ri summa" },
  ]);
});

test("pre_checkout: hook tashlasa ham JAVOB BERILADI (ok:false), xato tashqariga chiqmaydi", async () => {
  const { bot, calls } = make({
    onPreCheckout: async () => {
      throw new Error("boom");
    },
  });
  await bot.handleUpdate(preUpd());
  const a = answers(calls);
  assert.equal(a.length, 1);
  assert.equal(a[0].ok, false);
  assert.ok(a[0].error_message);
});

test("pre_checkout: hook yo'q bo'lsa — rad (hech kim e'tiborsiz qoldirmaydi)", async () => {
  const { bot, calls } = make();
  await bot.handleUpdate(preUpd());
  assert.equal(answers(calls)[0].ok, false);
});

test("pre_checkout: hook osilib qolsa 8 soniyada ok:false (Telegram 10 s chegarasidan oldin)", async () => {
  assert.ok(PRECHECKOUT_DEADLINE_MS < 10_000);
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { bot, calls } = make({ onPreCheckout: () => new Promise(() => {}) });
    const p = bot.handleUpdate(preUpd());
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(PRECHECKOUT_DEADLINE_MS);
    await p;
    assert.equal(answers(calls)[0].ok, false);
  } finally {
    mock.timers.reset();
  }
});

test("extractPreCheckout: yaroqsiz/bot yuborgan so'rov rad", () => {
  assert.equal(extractPreCheckout(null), null);
  assert.equal(extractPreCheckout({ id: 1, from: U }), null);
  assert.equal(extractPreCheckout({ id: "a", from: { id: 1, is_bot: true } }), null);
  assert.equal(
    extractPreCheckout({
      id: "a",
      from: U,
      currency: "XTR",
      total_amount: 400,
      invoice_payload: "p",
    }).totalAmount,
    400,
  );
});

test("successful_payment: barcha maydonlar onPayment'ga (subscription_expiration_date, is_recurring, charge id)", async () => {
  let got;
  const { bot } = make({ onPayment: async (p) => void (got = p) });
  await bot.handleUpdate(
    msgUpd({
      successful_payment: {
        currency: "XTR",
        total_amount: 400,
        invoice_payload: "pl",
        telegram_payment_charge_id: "CHG123456789",
        subscription_expiration_date: 1790000000,
        is_recurring: true,
        is_first_recurring: true,
      },
    }),
  );
  assert.deepEqual(
    { ...got, from: got.from.id },
    {
      from: 5,
      chatId: 5,
      currency: "XTR",
      totalAmount: 400,
      invoicePayload: "pl",
      chargeId: "CHG123456789",
      subscriptionExpirationDate: 1790000000,
      isRecurring: true,
      isFirstRecurring: true,
    },
  );
});

test("successful_payment: kerakli maydon yo'q => xavfsiz defaultlar; hook tashlasa ham handler yiqilmaydi; matnli masala sifatida ishlanmaydi", async () => {
  let got;
  let solved = 0;
  const { bot } = make({
    onPayment: async (p) => {
      got = p;
      throw new Error("x");
    },
    onSolve: async () => void solved++,
  });
  await bot.handleUpdate(
    msgUpd({
      successful_payment: {
        currency: "XTR",
        total_amount: 400,
        invoice_payload: "pl",
        telegram_payment_charge_id: "C",
      },
    }),
  );
  assert.equal(got.isRecurring, false);
  assert.equal(got.subscriptionExpirationDate, undefined);
  assert.equal(solved, 0);
});

test("refunded_payment va Update.subscription yo'naltiriladi", async () => {
  let refund, sub;
  const { bot } = make({
    onRefund: async (r) => void (refund = r),
    onSubscription: async (s) => void (sub = s),
  });
  await bot.handleUpdate(
    msgUpd({
      refunded_payment: {
        currency: "XTR",
        total_amount: 400,
        invoice_payload: "pl",
        telegram_payment_charge_id: "CHGR",
      },
    }),
  );
  assert.equal(refund.chargeId, "CHGR");
  assert.equal(refund.totalAmount, 400);
  await bot.handleUpdate({
    update_id: 3,
    subscription: { user: U, invoice_payload: "pl", state: "canceled" },
  });
  assert.deepEqual(
    { ...sub, from: sub.from.id },
    { from: 5, invoicePayload: "pl", state: "canceled" },
  );
  // bot'ning o'zi/bot foydalanuvchi — e'tiborsiz
  sub = undefined;
  await bot.handleUpdate({
    update_id: 4,
    subscription: {
      user: { id: 9, is_bot: true, first_name: "b" },
      invoice_payload: "pl",
      state: "canceled",
    },
  });
  assert.equal(sub, undefined);
});

test("/pro: faqat shaxsiy chatda onPro; guruhda e'tiborsiz; hook xatosi yiqitmaydi", async () => {
  const seen = [];
  const { bot } = make({
    onPro: async (r) => {
      seen.push(r);
      throw new Error("x");
    },
  });
  const cmd = (type) =>
    msgUpd({ text: "/pro", entities: [{ type: "bot_command", offset: 0, length: 4 }] }, type);
  await bot.handleUpdate(cmd("private"));
  await bot.handleUpdate(cmd("supergroup"));
  assert.equal(seen.length, 1);
  assert.deepEqual({ ...seen[0], from: seen[0].from.id }, { from: 5, chatId: 5 });
});
