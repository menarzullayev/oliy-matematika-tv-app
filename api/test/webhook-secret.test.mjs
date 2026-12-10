import { test } from "vitest";
import assert from "node:assert";
import { createHmac } from "node:crypto";
import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  createSecretTokenGate,
  isValidSecretToken,
  safeEqual,
} from "../dist/webhook/domain/webhook-secret.js";
import { WebhookController } from "../dist/webhook/presentation/webhook.controller.js";
import { AuthService } from "../dist/auth/application/auth.service.js";
import { hashMatches } from "../dist/auth/domain/initdata.js";
import { helpText, pickHelpLang, registerHelp } from "../dist/webhook/domain/help-text.js";

const TOK = "Tg_secret-token_" + "a".repeat(20);
const PATH = "p".repeat(32);

function controller(env) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  const handled = [];
  const bot = { isWebhookMode: () => true, handleUpdate: async (u) => handled.push(u) };
  const c = new WebhookController(bot);
  const restore = () => {
    for (const k of Object.keys(env)) {
      if (k in saved) process.env[k] = saved[k];
      else delete process.env[k];
    }
  };
  return { c, handled, restore };
}
const call = async (c, path, header) => {
  try {
    return await c.receive(path, { update_id: 1 }, header);
  } catch (e) {
    return e;
  }
};

test("safeEqual: teng / farqli / uzunlik farqi / string bo'lmagan", () => {
  assert.equal(safeEqual(TOK, TOK), true);
  assert.equal(safeEqual(TOK, TOK + "x"), false);
  assert.equal(safeEqual(TOK, TOK.slice(0, -1)), false);
  assert.equal(safeEqual(TOK, undefined), false);
  assert.equal(safeEqual([TOK], TOK), false);
  assert.equal(safeEqual(123, 123), false);
});

test("isValidSecretToken: format va uzunlik", () => {
  assert.equal(isValidSecretToken(TOK), true);
  for (const bad of [
    "short",
    "a".repeat(23),
    "a".repeat(257),
    "bad token " + "x".repeat(20),
    "x".repeat(30) + "/",
    undefined,
    5,
  ]) {
    assert.equal(isValidSecretToken(bad), false);
  }
});

test("gate: noto'g'ri/yo'q/qisqa/string emas/massiv header -> mismatch", () => {
  const g = createSecretTokenGate({ env: { TELEGRAM_WEBHOOK_SECRET_TOKEN: TOK } });
  assert.equal(g.check(TOK), "ok");
  for (const h of [
    "wrong",
    undefined,
    "",
    TOK.slice(0, 5),
    42,
    null,
    [TOK],
    [TOK, TOK],
    { a: 1 },
    TOK + " ",
  ]) {
    assert.equal(g.check(h), "mismatch", String(h));
  }
});

test("gate: production'da env yo'q/yaroqsiz -> fail closed, bir marta log; dev'da o'tkazib yuboriladi", () => {
  let logs = 0;
  const prod = createSecretTokenGate({
    env: { NODE_ENV: "production" },
    onMisconfigured: () => logs++,
  });
  assert.equal(prod.check(TOK), "mismatch");
  assert.equal(prod.check(undefined), "mismatch");
  assert.equal(logs, 1);
  const prodShort = createSecretTokenGate({
    env: { NODE_ENV: "production", TELEGRAM_WEBHOOK_SECRET_TOKEN: "short" },
  });
  assert.equal(prodShort.check("short"), "mismatch");
  assert.equal(createSecretTokenGate({ env: {} }).check(undefined), "not_configured");
});

test("controller: yo'l ham, header ham to'g'ri -> 200; handleUpdate chaqiriladi", async () => {
  const { c, handled, restore } = controller({
    WEBHOOK_SECRET: PATH,
    TELEGRAM_WEBHOOK_SECRET_TOKEN: TOK,
  });
  try {
    assert.deepEqual(await call(c, PATH, TOK), { ok: true });
    assert.equal(handled.length, 1);
  } finally {
    restore();
  }
});

test("controller: yo'l to'g'ri, header noto'g'ri/yo'q/massiv/qisqa -> 401, update qayta ishlanmaydi", async () => {
  const { c, handled, restore } = controller({
    WEBHOOK_SECRET: PATH,
    TELEGRAM_WEBHOOK_SECRET_TOKEN: TOK,
  });
  try {
    for (const h of ["wrong", undefined, "x", [TOK], TOK + "z"]) {
      const e = await call(c, PATH, h);
      assert.ok(e instanceof UnauthorizedException, String(h));
      assert.equal(e.getStatus(), 401);
    }
    assert.equal(handled.length, 0);
  } finally {
    restore();
  }
});

test("controller: yo'l noto'g'ri -> 404 (header to'g'ri bo'lsa ham)", async () => {
  const { c, handled, restore } = controller({
    WEBHOOK_SECRET: PATH,
    TELEGRAM_WEBHOOK_SECRET_TOKEN: TOK,
  });
  try {
    assert.ok((await call(c, "q".repeat(32), TOK)) instanceof NotFoundException);
    assert.equal(handled.length, 0);
  } finally {
    restore();
  }
});

test("controller: production'da TELEGRAM_WEBHOOK_SECRET_TOKEN yo'q -> hammasi 401 (fail closed)", async () => {
  const saved = process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
  delete process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
  const { c, handled, restore } = controller({ WEBHOOK_SECRET: PATH, NODE_ENV: "production" });
  try {
    assert.ok((await call(c, PATH, TOK)) instanceof UnauthorizedException);
    assert.ok((await call(c, PATH, undefined)) instanceof UnauthorizedException);
    assert.equal(handled.length, 0);
  } finally {
    restore();
    if (saved !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN = saved;
  }
});

test("initData: hashMatches — to'g'ri / buzilgan / noto'g'ri uzunlik / hex emas", () => {
  const good = createHmac("sha256", "k").update("d").digest("hex");
  assert.equal(hashMatches(good, good), true);
  assert.equal(hashMatches(good, good.toUpperCase()), true);
  const tampered = (good[0] === "a" ? "b" : "a") + good.slice(1);
  assert.equal(hashMatches(good, tampered), false);
  assert.equal(hashMatches(good, good.slice(0, -2)), false);
  assert.equal(hashMatches(good, good + "00"), false);
  assert.equal(hashMatches(good, "z".repeat(64)), false);
  assert.equal(hashMatches(good, ""), false);
  assert.equal(hashMatches(good, good.slice(0, 63) + "g"), false);
});

function signed(token, mutate, authAgeSec = 0) {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify({ id: 7, first_name: "T" }));
  p.set("auth_date", String(Math.floor(Date.now() / 1000) - authAgeSec));
  const dcs = [...p.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  p.set("hash", mutate ? mutate(hash) : hash);
  return p.toString();
}

test("AuthService.verifyInitData: to'g'ri o'tadi; buzilgan/qisqa/hex emas/eskirgan rad etiladi", () => {
  const BT = "1234567890:AAH" + "b".repeat(32);
  const saved = process.env.BOT_TOKEN;
  process.env.BOT_TOKEN = BT;
  try {
    const svc = new AuthService({}, {});
    const v = (s) => svc.verifyInitData(s);
    assert.equal(v(signed(BT)).user.id, 7);
    const muts = [
      (h) => (h[0] === "0" ? "1" : "0") + h.slice(1),
      (h) => h.slice(0, 10),
      (h) => h + "ab",
      () => "zz".repeat(32),
    ];
    for (const m of muts) assert.throws(() => v(signed(BT, m)), UnauthorizedException);
    assert.throws(() => v(signed("other-token-0000000000000000000")), UnauthorizedException);
    assert.throws(() => v(signed(BT, null, 90000)), /eskirgan/);
  } finally {
    if (saved === undefined) delete process.env.BOT_TOKEN;
    else process.env.BOT_TOKEN = saved;
  }
});

test("help: til tanlash, matn, registerHelp", async () => {
  assert.equal(pickHelpLang("ru"), "ru");
  assert.equal(pickHelpLang("en-US"), "en");
  assert.equal(pickHelpLang("de"), "uz");
  assert.equal(pickHelpLang(undefined), "uz");
  assert.match(helpText("ru"), /Отправьте/);
  assert.match(helpText("en"), /Send a problem/);
  assert.match(helpText(), /yuboring/);
  for (const l of ["uz", "ru", "en"])
    for (const c of ["/start", "/solve", "/til", "/help"]) assert.ok(helpText(l).includes(c));
  let name, handler;
  registerHelp({
    command: (n, h) => {
      name = n;
      handler = h;
    },
  });
  assert.equal(name, "help");
  const sent = [];
  await handler({ from: { language_code: "ru" }, reply: (t) => sent.push(t) });
  assert.equal(sent[0], helpText("ru"));
  await handler({ reply: (t) => sent.push(t) });
  assert.equal(sent[1], helpText("uz"));
});
