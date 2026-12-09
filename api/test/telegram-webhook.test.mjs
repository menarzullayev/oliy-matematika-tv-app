import { test } from "node:test";
import assert from "node:assert";
import { parseEnv, run, webhookUrl } from "../scripts/telegram-webhook.mjs";

const TOKEN = "1234567890:AAH" + "t".repeat(32);
const SECRET = "s".repeat(32);
const ST = "t0k-" + "x".repeat(28);
const ENV = {
  BOT_TOKEN: TOKEN,
  PUBLIC_URL: "https://math.example.uz/",
  WEBHOOK_SECRET: SECRET,
  TELEGRAM_WEBHOOK_SECRET_TOKEN: ST,
};

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { json: async () => handler(url, JSON.parse(init.body)) };
  };
  return { f, calls };
}

test("parseEnv: izoh, qo'shtirnoq, bo'sh qiymat", () => {
  const e = parseEnv('# izoh\nA=1\nB="x y"\nC=\n  D = z  \n#E=no');
  assert.deepEqual(e, { A: "1", B: "x y", C: "", D: "z" });
});

test("webhookUrl: PUBLIC_URL oxiridagi / olib tashlanadi, yo'l to'g'ri", () => {
  assert.equal(webhookUrl(ENV), `https://math.example.uz/api/v1/webhook/${SECRET}`);
});

test("set: to'g'ri URL bilan chaqiradi; natijada token/sir CHIQMAYDI", async () => {
  const { f, calls } = fakeFetch(() => ({ ok: true, result: true }));
  const r = await run("set", ENV, f);
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith("/setWebhook"));
  assert.equal(calls[0].body.url, `https://math.example.uz/api/v1/webhook/${SECRET}`);
  assert.equal(
    calls[0].body.drop_pending_updates,
    false,
    "kutilayotgan yangilanishlar yo'qotilmasin",
  );
  assert.deepEqual(calls[0].body.allowed_updates, [
    "message",
    "my_chat_member",
    "callback_query",
    "guest_message",
    "message_reaction",
    "pre_checkout_query",
    "stopped_message_generation",
    "subscription",
  ]);
  assert.equal(calls[0].body.secret_token, ST, "Telegram header uchun secret_token yuboriladi");
  assert.ok(!r.text.includes(TOKEN) && !r.text.includes(SECRET) && !r.text.includes(ST));
});

test("info: URL'dagi sir niqoblanadi; Telegram xato matnida token/sir bo'lsa ham chiqmaydi", async () => {
  const { f } = fakeFetch(() => ({
    ok: true,
    result: {
      url: `https://math.example.uz/api/v1/webhook/${SECRET}`,
      pending_update_count: 3,
      last_error_message: `bad ${SECRET} ${TOKEN}`,
    },
  }));
  const r = await run("info", ENV, f);
  assert.ok(r.ok && r.text.includes("pending=3"));
  assert.ok(!r.text.includes(SECRET) && !r.text.includes(TOKEN), r.text);
  assert.ok(r.text.includes("***"));
  const bad = await run(
    "info",
    ENV,
    fakeFetch(() => ({ ok: false, description: `Unauthorized ${TOKEN}` })).f,
  );
  assert.equal(bad.ok, false);
  assert.ok(!bad.text.includes(TOKEN));
});

test("set: xavfsiz bo'lmagan sozlamada Telegram'ga HECH NARSA yuborilmaydi", async () => {
  for (const env of [
    { ...ENV, PUBLIC_URL: "http://math.example.uz" },
    { ...ENV, WEBHOOK_SECRET: "short" },
    { ...ENV, WEBHOOK_SECRET: "bad/secret/with/slash/xxxxxxxxxx" },
    { ...ENV, BOT_TOKEN: undefined },
    { ...ENV, TELEGRAM_WEBHOOK_SECRET_TOKEN: undefined },
    { ...ENV, TELEGRAM_WEBHOOK_SECRET_TOKEN: "short" },
    { ...ENV, TELEGRAM_WEBHOOK_SECRET_TOKEN: "bad token with spaces xxxxxxxxxx" },
    { ...ENV, TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET },
  ]) {
    const { f, calls } = fakeFetch(() => ({ ok: true }));
    const r = await run("set", env, f);
    assert.equal(r.ok, false);
    assert.equal(calls.length, 0);
  }
});

test("delete va noma'lum buyruq", async () => {
  const { f, calls } = fakeFetch(() => ({ ok: true, result: true }));
  assert.equal((await run("delete", ENV, f)).ok, true);
  assert.ok(calls[0].url.endsWith("/deleteWebhook"));
  assert.equal((await run("zzz", ENV, f)).ok, false);
});
