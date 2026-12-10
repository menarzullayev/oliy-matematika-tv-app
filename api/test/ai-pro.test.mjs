/**
 * [workstream P] Pro plan (Telegram Stars): payload signing, pre_checkout, successful_payment (idempotent), subscription
 * updates, refunds, plan-aware enqueue, queue priority. Real SQLite copy + FAKE Telegram: NO real money, no network.
 */
import { test, beforeAll, afterAll, beforeEach } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import {
  AiProService,
  computeExpiry,
  makePayload,
  maskCharge,
  parsePayload,
  proPlanOf,
  validateStarsPayment,
  PRO_PRICE_STARS,
  PRO_PERIOD_SECONDS,
} from "../dist/ai/ai-pro.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const SECRET = "test-signing-secret-not-a-real-key";
const DAY = 86_400_000;
let dir, prisma, queue, svc, pro, calls, alerts, tgReply;
let u1, u2;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aipro-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  svc = new AiSolveService(prisma, queue);
  const mk = (tg) => prisma.user.create({ data: { telegramId: tg, fullName: "T " + tg } });
  u1 = await mk("930001");
  u2 = await mk("930002");
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  if (skip) return;
  await prisma.aiPayment.deleteMany({});
  await prisma.aiSubscription.deleteMany({});
  await prisma.aiJob.deleteMany({});
  await prisma.user.updateMany({
    where: { id: { in: [u1.id, u2.id] } },
    data: { isBlocked: false },
  });
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, monthlyBudgetUsd: 1000 } });
  calls = [];
  alerts = [];
  tgReply = (method) =>
    method === "createInvoiceLink"
      ? { ok: true, result: "https://t.me/$fakeInvoiceLink" }
      : { ok: true, result: true };
  pro = new AiProService(prisma, {
    tg: async (method, body) => {
      calls.push({ method, body });
      return tgReply(method, body);
    },
    alert: async (t) => void alerts.push(t),
    secret: () => SECRET,
  });
  queue.bonus = { available: async () => 0, consume: async () => false };
});

const NOW = () => new Date();
const expSec = (now, days = 30) => Math.floor((now.getTime() + days * DAY) / 1000);
const pay = (u, now, over = {}) => ({
  from: { id: Number(u.telegramId), first_name: "Ali" },
  chatId: Number(u.telegramId),
  currency: "XTR",
  totalAmount: PRO_PRICE_STARS,
  invoicePayload: makePayload(u.id, SECRET),
  chargeId: "charge_" + Math.random().toString(36).slice(2, 12),
  subscriptionExpirationDate: expSec(now),
  isRecurring: true,
  isFirstRecurring: true,
  ...over,
});
const pre = (u, over = {}) => ({
  from: { id: Number(u.telegramId) },
  currency: "XTR",
  totalAmount: PRO_PRICE_STARS,
  invoicePayload: makePayload(u.id, SECRET),
  ...over,
});
const counts = async () => ({
  pay: await prisma.aiPayment.count(),
  sub: await prisma.aiSubscription.count(),
});
const grantDirect = (u, over = {}) =>
  prisma.aiSubscription.create({
    data: {
      userId: u.id,
      status: "active",
      startsAt: new Date(),
      expiresAt: new Date(Date.now() + 20 * DAY),
      chargeId: "direct_" + Math.random().toString(36).slice(2),
      invoicePayload: makePayload(u.id, SECRET),
      isRecurring: true,
      starsAmount: 400,
      ...over,
    },
  });

// ───────────── pure helpers ─────────────

test("payload: imzo, foydalanuvchi, uzunlik; buzilgan/begona/bo'sh sir rad", () => {
  const uid = "11111111-2222-3333-4444-555555555555";
  const p = makePayload(uid, SECRET);
  assert.ok(Buffer.byteLength(p) <= 128, "Telegram limiti 128 bayt");
  assert.deepEqual({ ...parsePayload(p, SECRET), nonce: "x" }, { userId: uid, nonce: "x" });
  assert.equal(parsePayload(p, "other-secret"), null, "boshqa kalit");
  assert.equal(
    parsePayload(p.replace(uid, "99999999-2222-3333-4444-555555555555"), SECRET),
    null,
    "userId almashtirilgan",
  );
  assert.equal(
    parsePayload(p.slice(0, -1) + (p.endsWith("0") ? "1" : "0"), SECRET),
    null,
    "imzo buzilgan",
  );
  for (const bad of [
    "",
    "pro1",
    "pro1.a.b.c",
    "x".repeat(200),
    42,
    null,
    undefined,
    `evil.${uid}.0123456789abcdef.0123456789abcdef`,
  ])
    assert.equal(parsePayload(bad, SECRET), null, String(bad));
  assert.equal(parsePayload(p, ""), null, "kalit yo'q => fail-closed");
  assert.throws(() => makePayload(uid, ""), /pro_secret_missing/);
  assert.notEqual(makePayload(uid, SECRET), makePayload(uid, SECRET), "har safar yangi nonce");
});

test("validateStarsPayment: valyuta, summa, payload, boshqa foydalanuvchi — har biri rad", () => {
  const uid = "11111111-2222-3333-4444-555555555555";
  const ok = { currency: "XTR", totalAmount: 400, invoicePayload: makePayload(uid, SECRET) };
  assert.deepEqual(validateStarsPayment(ok, uid, SECRET), { ok: true });
  assert.deepEqual(validateStarsPayment({ ...ok, currency: "USD" }, uid, SECRET), {
    ok: false,
    reason: "currency",
  });
  assert.deepEqual(validateStarsPayment({ ...ok, currency: "xtr" }, uid, SECRET), {
    ok: false,
    reason: "currency",
  });
  for (const amt of [1, 399, 401, 0, -400, "400", 400.5, NaN, undefined])
    assert.deepEqual(
      validateStarsPayment({ ...ok, totalAmount: amt }, uid, SECRET),
      { ok: false, reason: "amount" },
      String(amt),
    );
  assert.deepEqual(validateStarsPayment({ ...ok, invoicePayload: "hack" }, uid, SECRET), {
    ok: false,
    reason: "payload",
  });
  assert.deepEqual(validateStarsPayment(ok, "99999999-2222-3333-4444-555555555555", SECRET), {
    ok: false,
    reason: "user",
  });
});

test("computeExpiry: yaroqli sana qabul; o'tgan/uzoq/axlat => now+30 kun (trusted=false)", () => {
  const now = new Date("2026-11-15T10:00:00Z");
  const good = Math.floor((now.getTime() + 30 * DAY) / 1000);
  assert.deepEqual(computeExpiry(good, now), { expiresAt: good * 1000, trusted: true });
  for (const bad of [
    undefined,
    null,
    "x",
    NaN,
    Math.floor(now.getTime() / 1000) - 5,
    good + 400 * 86400,
  ]) {
    const r = computeExpiry(bad, now);
    assert.equal(r.trusted, false);
    assert.equal(r.expiresAt, now.getTime() + PRO_PERIOD_SECONDS * 1000);
  }
});

test("maskCharge: to'liq id hech qachon chiqmaydi", () => {
  assert.equal(maskCharge("abcdefghijklmnop"), "abc…nop");
  assert.equal(maskCharge("short"), "***");
  assert.equal(maskCharge(undefined), "***");
});

// ───────────── /pro, pro:open ─────────────

test(
  "/pro: invoys havolasi aniq parametrlar bilan (XTR, bo'sh provider_token, bitta narx, 2592000)",
  { skip },
  async () => {
    await pro.openPro({ id: 930001, first_name: "Ali" }, 930001);
    const inv = calls.find((c) => c.method === "createInvoiceLink").body;
    assert.equal(inv.currency, "XTR");
    assert.equal(inv.provider_token, "");
    assert.equal(inv.subscription_period, 2592000);
    assert.deepEqual(inv.prices, [{ label: "Pro (30 kun)", amount: 400 }]);
    assert.ok(
      Buffer.byteLength(inv.payload) <= 128 &&
        inv.title.length <= 32 &&
        inv.description.length <= 255,
    );
    assert.equal(
      parsePayload(inv.payload, SECRET).userId,
      u1.id,
      "payload shu foydalanuvchiga bog'langan",
    );
    const msg = calls.find((c) => c.method === "sendMessage").body;
    assert.match(msg.text, /400 Stars/);
    assert.equal(msg.reply_markup.inline_keyboard[0][0].url, "https://t.me/$fakeInvoiceLink");
  },
);

test(
  "/pro: Pro allaqachon faol bo'lsa invoys YARATILMAYDI, holat ko'rsatiladi",
  { skip },
  async () => {
    await grantDirect(u1);
    await pro.openPro({ id: 930001, first_name: "Ali" }, 930001);
    assert.equal(
      calls.some((c) => c.method === "createInvoiceLink"),
      false,
    );
    assert.match(calls.find((c) => c.method === "sendMessage").body.text, /Pro faol/);
  },
);

test(
  "/pro: invoys xato bo'lsa — halol xabar, havola yo'q; imzo kaliti yo'q bo'lsa ham xavfsiz",
  { skip },
  async () => {
    tgReply = () => ({ ok: false, description: "Bad Request" });
    await pro.openPro({ id: 930001, first_name: "Ali" }, 930001);
    assert.match(calls.at(-1).body.text, /yaratib bo'lmadi/);
    calls.length = 0;
    const noKey = new AiProService(prisma, {
      tg: async (m, b) => (
        calls.push({ method: m, body: b }),
        { ok: true, result: "https://t.me/$x" }
      ),
      alert: async () => {},
      secret: () => "",
    });
    await noKey.openPro({ id: 930001, first_name: "Ali" }, 930001);
    assert.equal(
      calls.some((c) => c.method === "createInvoiceLink"),
      false,
      "kalitsiz invoys yaratilmaydi",
    );
  },
);

test(
  "pro:open callback (AiSolveService.handleCallback orqali) /pro bilan bir xil; noma'lum pro: tugma rad",
  { skip },
  async () => {
    svc._pro = pro;
    const r = await svc.handleCallback({
      from: { id: 930001, first_name: "Ali" },
      data: "pro:open",
      chatId: 930001,
    });
    assert.deepEqual(r, {});
    assert.ok(calls.some((c) => c.method === "createInvoiceLink"));
    const bad = await svc.handleCallback({
      from: { id: 930001 },
      data: "pro:evil",
      chatId: 930001,
    });
    assert.equal(bad.toast, "Noma'lum tugma");
  },
);

// ───────────── pre_checkout ─────────────

test("pre_checkout: to'g'ri to'lov ok", { skip }, async () => {
  assert.deepEqual(await pro.preCheckout(pre(u1)), { ok: true });
});

test(
  "pre_checkout NEGATIV: summa/valyuta/payload/begona foydalanuvchi/noma'lum/bloklangan — hammasi ok:false + matn",
  { skip },
  async () => {
    const cases = [
      pre(u1, { totalAmount: 1 }),
      pre(u1, { totalAmount: 800 }),
      pre(u1, { currency: "USD" }),
      pre(u1, { invoicePayload: "tampered" }),
      pre(u1, { invoicePayload: makePayload(u1.id, "wrong-secret") }),
      pre(u1, { invoicePayload: makePayload(u2.id, SECRET) }), // user mismatch: u2's payload paid by u1
      { ...pre(u1), from: { id: 999999999 } }, // unknown telegram user
    ];
    for (const c of cases) {
      const r = await pro.preCheckout(c);
      assert.equal(r.ok, false, JSON.stringify(c));
      assert.ok(r.error && r.error.length > 5 && r.error.length <= 200);
    }
    await prisma.user.update({ where: { id: u1.id }, data: { isBlocked: true } });
    assert.equal((await pro.preCheckout(pre(u1))).ok, false, "bloklangan foydalanuvchi");
  },
);

test(
  "pre_checkout: faol Pro bor => ikkinchi obuna rad (qo'sh to'lov); bekor qilingan/muddati o'tgan => ruxsat",
  { skip },
  async () => {
    const s = await grantDirect(u1);
    assert.deepEqual(await pro.preCheckout(pre(u1)), {
      ok: false,
      error: "Pro allaqachon faol. Qayta to'lash shart emas.",
    });
    await prisma.aiSubscription.update({ where: { id: s.id }, data: { status: "cancelled" } });
    assert.equal((await pro.preCheckout(pre(u1))).ok, true, "bekor qilingan: qayta olish mumkin");
    await prisma.aiSubscription.update({
      where: { id: s.id },
      data: { status: "active", expiresAt: new Date(Date.now() - DAY) },
    });
    assert.equal((await pro.preCheckout(pre(u1))).ok, true, "muddati o'tgan");
  },
);

test("pre_checkout HECH QACHON throw qilmaydi: DB xatosida ham ok:false", { skip }, async () => {
  const broken = new AiProService(
    {
      user: {
        findUnique: async () => {
          throw new Error("db down");
        },
      },
    },
    { tg: async () => ({ ok: true }), alert: async () => {}, secret: () => SECRET },
  );
  const r = await broken.preCheckout(pre(u1));
  assert.equal(r.ok, false);
});

// ───────────── successful_payment ─────────────

test(
  "successful_payment: Pro beriladi, muddat subscription_expiration_date'dan, rahmat xabari + admin ogohlantirish (charge niqoblangan)",
  { skip },
  async () => {
    const now = NOW();
    const p = pay(u1, now);
    const r = await pro.handleSuccessfulPayment(p, now);
    assert.equal(r.kind, "granted");
    const sub = await prisma.aiSubscription.findFirst({ where: { userId: u1.id } });
    assert.equal(sub.status, "active");
    assert.equal(sub.expiresAt.getTime(), p.subscriptionExpirationDate * 1000);
    assert.equal(sub.chargeId, p.chargeId);
    assert.equal(sub.starsAmount, 400);
    assert.equal(sub.isRecurring, true);
    const row = await prisma.aiPayment.findUnique({ where: { chargeId: p.chargeId } });
    assert.equal(row.status, "paid");
    assert.equal(row.subscriptionId, sub.id);
    assert.equal(await proPlanOf(prisma, u1.id, now), "pro");
    assert.match(calls.find((c) => c.method === "sendMessage").body.text, /Pro faollashtirildi/);
    assert.equal(alerts.length, 1);
    assert.ok(!alerts[0].includes(p.chargeId), "admin xabarida to'liq charge id yo'q");
    assert.ok(alerts[0].includes(maskCharge(p.chargeId)));
  },
);

test(
  "successful_payment TAKROR (replay) — hech narsa o'zgarmaydi: bitta to'lov, bitta obuna, qayta xabar yo'q",
  { skip },
  async () => {
    const now = NOW();
    const p = pay(u1, now);
    await pro.handleSuccessfulPayment(p, now);
    const before = {
      c: await counts(),
      msgs: calls.length,
      al: alerts.length,
      sub: await prisma.aiSubscription.findFirst({ where: { userId: u1.id } }),
    };
    for (let i = 0; i < 3; i++)
      assert.deepEqual(await pro.handleSuccessfulPayment(p, now), { kind: "replay" });
    assert.deepEqual(await counts(), before.c);
    assert.equal(calls.length, before.msgs, "qayta rahmat xabari yo'q");
    assert.equal(alerts.length, before.al);
    const after = await prisma.aiSubscription.findFirst({ where: { userId: u1.id } });
    assert.equal(after.expiresAt.getTime(), before.sub.expiresAt.getTime(), "muddat uzaymaydi");
  },
);

test("parallel bir xil successful_payment: bitta yozuv (unique charge_id)", { skip }, async () => {
  const now = NOW();
  const p = pay(u1, now);
  const rs = await Promise.all(
    Array.from({ length: 5 }, () => pro.handleSuccessfulPayment(p, now)),
  );
  assert.equal(rs.filter((r) => r.kind === "granted").length, 1);
  assert.deepEqual(await counts(), { pay: 1, sub: 1 });
});

test(
  "recurring yangilanish: shu payload + yangi charge => muddat uzayadi, yangi obuna yaratilmaydi",
  { skip },
  async () => {
    const now = NOW();
    const first = pay(u1, now);
    await pro.handleSuccessfulPayment(first, now);
    const later = new Date(now.getTime() + 30 * DAY);
    const renew = {
      ...first,
      chargeId: "renew_" + Math.random().toString(36).slice(2, 12),
      isFirstRecurring: false,
      subscriptionExpirationDate: expSec(later),
    };
    const r = await pro.handleSuccessfulPayment(renew, later);
    assert.equal(r.kind, "renewed");
    assert.deepEqual(await counts(), { pay: 2, sub: 1 });
    const sub = await prisma.aiSubscription.findFirst({ where: { userId: u1.id } });
    assert.equal(sub.expiresAt.getTime(), renew.subscriptionExpirationDate * 1000);
    assert.equal(
      sub.chargeId,
      first.chargeId,
      "birinchi charge saqlanadi (editUserStarSubscription uchun)",
    );
    assert.equal(sub.lastChargeId, renew.chargeId);
    assert.equal(alerts.length, 1, "yangilanishda admin ogohlantirilmaydi");
    // eski (kechikib kelgan) yangilanish muddatni QISQARTIRMAYDI
    const old = {
      ...first,
      chargeId: "late_" + Math.random().toString(36).slice(2, 12),
      subscriptionExpirationDate: expSec(later, 1),
    };
    await pro.handleSuccessfulPayment(old, later);
    assert.equal(
      (await prisma.aiSubscription.findFirst({ where: { userId: u1.id } })).expiresAt.getTime(),
      renew.subscriptionExpirationDate * 1000,
    );
  },
);

test(
  "successful_payment NEGATIV: noto'g'ri summa/valyuta/payload/begona user => Pro BERILMAYDI, to'lov 'rejected' yoziladi, admin ogohlantiriladi",
  { skip },
  async () => {
    const now = NOW();
    const bad = [
      pay(u1, now, { totalAmount: 1 }),
      pay(u1, now, { currency: "USD" }),
      pay(u1, now, { invoicePayload: "tampered" }),
      pay(u1, now, { invoicePayload: makePayload(u2.id, SECRET) }), // someone else's payload
    ];
    for (const p of bad) {
      const r = await pro.handleSuccessfulPayment(p, now);
      assert.equal(r.kind, "rejected", JSON.stringify(p));
      assert.equal(
        (await prisma.aiPayment.findUnique({ where: { chargeId: p.chargeId } })).status,
        "rejected",
      );
    }
    assert.equal(await prisma.aiSubscription.count(), 0, "obuna yaratilmadi");
    assert.equal(await proPlanOf(prisma, u1.id, now), "free");
    assert.equal(alerts.length, bad.length);
    assert.ok(alerts.every((a) => /BERILMADI/.test(a)));
    // rad etilgan to'lovning takrori ham no-op
    assert.deepEqual(await pro.handleSuccessfulPayment(bad[0], now), { kind: "replay" });
    assert.equal(await prisma.aiPayment.count(), bad.length);
  },
);

test(
  "successful_payment: charge id yo'q => rad (yozuvsiz), admin ogohlantiriladi",
  { skip },
  async () => {
    const r = await pro.handleSuccessfulPayment(pay(u1, NOW(), { chargeId: "" }), NOW());
    assert.deepEqual(r, { kind: "rejected", reason: "no_charge" });
    assert.equal(alerts.length, 1);
    assert.deepEqual(await counts(), { pay: 0, sub: 0 });
  },
);

test(
  "successful_payment: o'tgan/axlat subscription_expiration_date => 30 kunga cheklanadi (cheksiz Pro bo'lmaydi)",
  { skip },
  async () => {
    const now = NOW();
    const r = await pro.handleSuccessfulPayment(
      pay(u1, now, { subscriptionExpirationDate: 1 }),
      now,
    );
    assert.equal(r.kind, "granted");
    assert.equal(r.expiresAt.getTime(), now.getTime() + 30 * DAY);
  },
);

test("muddati o'tgan obuna Pro emas; expireDue holatni 'expired' qiladi", { skip }, async () => {
  const s = await grantDirect(u1, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await proPlanOf(prisma, u1.id, NOW()), "free");
  assert.equal(await pro.expireDue(NOW(), true), 1);
  assert.equal((await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status, "expired");
  assert.equal(await pro.expireDue(NOW()), 0, "throttle: tez-tez emas");
});

// ───────────── Update.subscription ─────────────

test(
  "BotSubscriptionUpdated: canceled -> cancelled (muddatgacha Pro); active -> qayta yoqildi; failed -> cancelled",
  { skip },
  async () => {
    const s = await grantDirect(u1);
    const upd = (state, from = u1, payload = s.invoicePayload) => ({
      from: { id: Number(from.telegramId) },
      invoicePayload: payload,
      state,
    });
    assert.deepEqual(await pro.handleSubscriptionUpdate(upd("canceled")), { applied: true });
    assert.equal(
      (await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status,
      "cancelled",
    );
    assert.equal(
      await proPlanOf(prisma, u1.id, NOW()),
      "pro",
      "bekor qilingan, lekin muddat tugamagan: Pro davom etadi",
    );
    assert.equal((await pro.handleSubscriptionUpdate(upd("active"))).applied, true);
    assert.equal(
      (await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status,
      "active",
    );
    assert.equal((await pro.handleSubscriptionUpdate(upd("failed"))).applied, true);
    assert.equal(
      (await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status,
      "cancelled",
    );
  },
);

test(
  "BotSubscriptionUpdated NEGATIV: begona payload/noma'lum holat/noma'lum user/muddati o'tgan 'active' — e'tiborsiz yoki expired",
  { skip },
  async () => {
    const s = await grantDirect(u1);
    assert.equal(
      (
        await pro.handleSubscriptionUpdate({
          from: { id: 930002 },
          invoicePayload: s.invoicePayload,
          state: "canceled",
        })
      ).applied,
      false,
      "boshqa user boshqa obunani bekor qila olmaydi",
    );
    assert.equal(
      (
        await pro.handleSubscriptionUpdate({
          from: { id: 930001 },
          invoicePayload: "nope",
          state: "canceled",
        })
      ).applied,
      false,
    );
    assert.equal(
      (
        await pro.handleSubscriptionUpdate({
          from: { id: 930001 },
          invoicePayload: s.invoicePayload,
          state: "weird",
        })
      ).applied,
      false,
    );
    assert.equal(
      (
        await pro.handleSubscriptionUpdate({
          from: { id: 1 },
          invoicePayload: s.invoicePayload,
          state: "canceled",
        })
      ).applied,
      false,
    );
    assert.equal(
      (await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status,
      "active",
    );
    await prisma.aiSubscription.update({
      where: { id: s.id },
      data: { status: "cancelled", expiresAt: new Date(Date.now() - DAY) },
    });
    await pro.handleSubscriptionUpdate({
      from: { id: 930001 },
      invoicePayload: s.invoicePayload,
      state: "active",
    });
    assert.equal(
      (await prisma.aiSubscription.findUnique({ where: { id: s.id } })).status,
      "expired",
      "muddati o'tgan obuna qayta yoqilmaydi",
    );
  },
);

// ───────────── refunds ─────────────

test(
  "refunded_payment: Pro darhol o'chadi, to'lov 'refunded'; takrori no-op",
  { skip },
  async () => {
    const now = NOW();
    const p = pay(u1, now);
    await pro.handleSuccessfulPayment(p, now);
    calls.length = 0;
    assert.deepEqual(
      await pro.handleRefunded({ from: p.from, chatId: p.chatId, chargeId: p.chargeId }, now),
      { revoked: true },
    );
    assert.equal(await proPlanOf(prisma, u1.id, new Date(now.getTime() + 1000)), "free");
    assert.equal(
      (await prisma.aiSubscription.findFirst({ where: { userId: u1.id } })).status,
      "refunded",
    );
    assert.equal(
      (await prisma.aiPayment.findUnique({ where: { chargeId: p.chargeId } })).status,
      "refunded",
    );
    assert.deepEqual(await pro.handleRefunded({ chargeId: p.chargeId, chatId: p.chatId }, now), {
      revoked: false,
    });
    assert.equal(calls.length, 1, "foydalanuvchiga bir marta xabar");
    assert.deepEqual(await pro.handleRefunded({ chargeId: "unknown_charge_id_1" }, now), {
      revoked: false,
    });
  },
);

test("admin refund: --confirm bo'lmasa Telegram'ga HECH NARSA yuborilmaydi", { skip }, async () => {
  const now = NOW();
  const p = pay(u1, now);
  await pro.handleSuccessfulPayment(p, now);
  calls.length = 0;
  assert.deepEqual(await pro.adminRefund(p.chargeId, {}), { ok: false, error: "confirm_required" });
  assert.deepEqual(await pro.adminRefund(p.chargeId, { confirm: false }), {
    ok: false,
    error: "confirm_required",
  });
  assert.deepEqual(
    await pro.adminRefund(p.chargeId, { confirm: "yes" }),
    { ok: false, error: "confirm_required" },
    "faqat qat'iy true",
  );
  assert.equal(calls.length, 0);
  assert.equal(await proPlanOf(prisma, u1.id, now), "pro");
});

test(
  "admin refund: tasdiq bilan refundStarPayment (user_id + charge) chaqiriladi, Pro o'chadi, takroriy refund rad",
  { skip },
  async () => {
    const now = NOW();
    const p = pay(u1, now);
    await pro.handleSuccessfulPayment(p, now);
    calls.length = 0;
    assert.deepEqual(await pro.adminRefund(p.chargeId, { confirm: true }, now), { ok: true });
    const refund = calls.find((c) => c.method === "refundStarPayment");
    assert.deepEqual(refund.body, { user_id: 930001, telegram_payment_charge_id: p.chargeId });
    const edit = calls.find((c) => c.method === "editUserStarSubscription");
    assert.deepEqual(
      edit.body,
      { user_id: 930001, telegram_payment_charge_id: p.chargeId, is_canceled: true },
      "kelgusi yangilanishlar to'xtatiladi",
    );
    assert.equal(await proPlanOf(prisma, u1.id, new Date(now.getTime() + 1000)), "free");
    assert.deepEqual(await pro.adminRefund(p.chargeId, { confirm: true }, now), {
      ok: false,
      error: "payment_refunded",
    });
    assert.deepEqual(await pro.adminRefund("no_such_charge_x", { confirm: true }), {
      ok: false,
      error: "payment_not_found",
    });
  },
);

test("admin refund: Telegram rad etsa hech narsa o'zgarmaydi", { skip }, async () => {
  const now = NOW();
  const p = pay(u1, now);
  await pro.handleSuccessfulPayment(p, now);
  tgReply = () => ({ ok: false, description: "CHARGE_ALREADY_REFUNDED" });
  assert.deepEqual(await pro.adminRefund(p.chargeId, { confirm: true }, now), {
    ok: false,
    error: "telegram_refused",
  });
  assert.equal(await proPlanOf(prisma, u1.id, now), "pro");
  assert.equal(
    (await prisma.aiPayment.findUnique({ where: { chargeId: p.chargeId } })).status,
    "paid",
  );
});

// ───────────── quota integration (enqueue) ─────────────

test("enqueue: Pro kuniga 10 ta yechim, 11-chisi rad (plan:'pro'); free 3", { skip }, async () => {
  await grantDirect(u1);
  for (let i = 0; i < 10; i++)
    assert.equal((await queue.enqueue(u1.id, "image_solve")).ok, true, "Pro #" + (i + 1));
  assert.deepEqual(await queue.enqueue(u1.id, "image_solve"), {
    ok: false,
    reason: "daily_limit",
    plan: "pro",
  });
  for (let i = 0; i < 3; i++) assert.equal((await queue.enqueue(u2.id, "image_solve")).ok, true);
  assert.deepEqual(
    await queue.enqueue(u2.id, "image_solve"),
    { ok: false, reason: "daily_limit" },
    "free: shakl o'zgarmagan",
  );
  assert.equal((await queue.usage(u1.id)).dailyFreeLimit, 10);
  assert.equal((await queue.usage(u2.id)).dailyFreeLimit, 3);
});

test("enqueue: Pro explain 15 / create 2", { skip }, async () => {
  await grantDirect(u1);
  for (let i = 0; i < 15; i++) assert.equal((await queue.enqueue(u1.id, "explain")).ok, true);
  assert.equal((await queue.enqueue(u1.id, "explain")).ok, false);
  assert.equal((await queue.enqueue(u1.id, "create")).ok, true);
  assert.equal((await queue.enqueue(u1.id, "create")).ok, true);
  assert.equal((await queue.enqueue(u1.id, "create")).ok, false);
});

test(
  "enqueue: haftalik 50 tepa (dushanba-yakshanba, Toshkent); yangi hafta boshlanganda tiklanadi",
  { skip },
  async () => {
    await grantDirect(u1, { expiresAt: new Date("2030-01-01T00:00:00Z") });
    const sun = new Date("2026-11-15T12:00:00Z"); // yakshanba (Toshkent 17:00)
    // 50 solves earlier THIS week (Mon-Sat), 8 per day, none today
    const days = [
      "2026-11-09",
      "2026-11-10",
      "2026-11-11",
      "2026-11-12",
      "2026-11-13",
      "2026-11-14",
    ];
    for (let i = 0; i < 50; i++)
      await prisma.aiJob.create({
        data: {
          userId: u1.id,
          kind: "image_solve",
          status: "done",
          createdAt: new Date(`${days[i % 6]}T08:00:00Z`),
        },
      });
    assert.deepEqual(await queue.enqueue(u1.id, "image_solve", undefined, sun), {
      ok: false,
      reason: "weekly_limit",
      plan: "pro",
    });
    assert.equal(
      (await queue.enqueue(u1.id, "explain", undefined, sun)).ok,
      true,
      "tushuntirishga haftalik tepa yo'q",
    );
    // 19:00 UTC = dushanba 00:00 Toshkent => yangi hafta
    const mon = new Date("2026-11-15T19:00:00Z");
    assert.equal((await queue.enqueue(u1.id, "image_solve", undefined, mon)).ok, true);
    // o'tgan haftadagi ishlar sanalmaydi
    await prisma.aiJob.deleteMany({});
    for (let i = 0; i < 60; i++)
      await prisma.aiJob.create({
        data: {
          userId: u1.id,
          kind: "image_solve",
          status: "done",
          createdAt: new Date("2026-11-07T08:00:00Z"),
        },
      });
    assert.equal((await queue.enqueue(u1.id, "image_solve", undefined, sun)).ok, true);
  },
);

test(
  "enqueue: haftalik tepa xato bilan tugagan ishlarni sanamaydi (urinish qaytadi)",
  { skip },
  async () => {
    await grantDirect(u1, { expiresAt: new Date("2030-01-01T00:00:00Z") });
    const sun = new Date("2026-11-15T12:00:00Z");
    for (let i = 0; i < 50; i++)
      await prisma.aiJob.create({
        data: {
          userId: u1.id,
          kind: "image_solve",
          status: i === 0 ? "failed" : "done",
          createdAt: new Date("2026-11-10T08:00:00Z"),
        },
      });
    assert.equal(
      (await queue.enqueue(u1.id, "image_solve", undefined, sun)).ok,
      true,
      "49 hisoblanadi + 1 ta failed",
    );
  },
);

test("enqueue: muddati o'tgan Pro => free limitlar (3)", { skip }, async () => {
  await grantDirect(u1, { expiresAt: new Date(Date.now() - 1000) });
  for (let i = 0; i < 3; i++) assert.equal((await queue.enqueue(u1.id, "image_solve")).ok, true);
  assert.equal((await queue.enqueue(u1.id, "image_solve")).ok, false);
});

test("enqueue: admin cheksiz (Pro bo'lsa ham haftalik tepa tegmaydi)", { skip }, async () => {
  await grantDirect(u1);
  for (let i = 0; i < 60; i++)
    await prisma.aiJob.create({ data: { userId: u1.id, kind: "image_solve", status: "done" } });
  assert.equal(
    (await queue.enqueue(u1.id, "image_solve", undefined, new Date(), { unlimited: true })).ok,
    true,
  );
});

test(
  "navbat ustuvorligi: Pro ish yangiroq bo'lsa ham birinchi; teng bo'lsa eng eskisi (claim)",
  { skip },
  async () => {
    await grantDirect(u2);
    const t = Date.now();
    const free1 = await queue.enqueue(u1.id, "image_solve", { kind: "text" }, new Date(t - 5000));
    const free2 = await queue.enqueue(u1.id, "image_solve", { kind: "text" }, new Date(t - 4000));
    const pro1 = await queue.enqueue(u2.id, "image_solve", { kind: "text" }, new Date(t - 1000));
    assert.equal((await prisma.aiJob.findUnique({ where: { id: pro1.jobId } })).priority, 1);
    assert.equal((await prisma.aiJob.findUnique({ where: { id: free1.jobId } })).priority, 0);
    assert.equal((await svc.claim()).id, pro1.jobId);
    assert.equal((await svc.claim()).id, free1.jobId);
    assert.equal((await svc.claim()).id, free2.jobId);
    assert.equal(await svc.claim(), null);
  },
);

// ───────────── bonus attempts (BonusProvider seam) ─────────────

test(
  "bonus: faqat free va kunlik limit TUGAGACH sarflanadi; ish meta.bonus bilan; null default bilan ham ishlaydi",
  { skip },
  async () => {
    let avail = 2;
    const used = [];
    queue.bonus = {
      available: async () => avail,
      consume: async (_tx, uid) => (avail > 0 ? (avail--, used.push(uid), true) : false),
    };
    for (let i = 0; i < 3; i++) assert.equal((await queue.enqueue(u1.id, "image_solve")).ok, true);
    assert.equal(used.length, 0, "kunlik limit qolganda bonus tegilmaydi");
    const b1 = await queue.enqueue(u1.id, "image_solve");
    assert.equal(b1.ok, true);
    assert.equal(b1.bonus, true);
    assert.equal(b1.remainingFree, 0);
    assert.equal(
      JSON.parse((await prisma.aiJob.findUnique({ where: { id: b1.jobId } })).meta).bonus,
      true,
    );
    assert.equal((await queue.enqueue(u1.id, "image_solve")).ok, true);
    assert.deepEqual(
      await queue.enqueue(u1.id, "image_solve"),
      { ok: false, reason: "daily_limit" },
      "bonus tugadi",
    );
    assert.equal(used.length, 2);
  },
);

test(
  "bonus: consume false qaytarsa ish YARATILMAYDI (poyga himoyasi); Pro'da bonus ishlatilmaydi",
  { skip },
  async () => {
    let consumed = 0;
    queue.bonus = { available: async () => 5, consume: async () => (consumed++, false) };
    for (let i = 0; i < 3; i++) await queue.enqueue(u1.id, "image_solve");
    assert.deepEqual(await queue.enqueue(u1.id, "image_solve"), {
      ok: false,
      reason: "daily_limit",
    });
    assert.equal(await prisma.aiJob.count({ where: { userId: u1.id } }), 3);
    consumed = 0;
    queue.bonus = { available: async () => 5, consume: async () => (consumed++, true) };
    await grantDirect(u2);
    for (let i = 0; i < 10; i++) await queue.enqueue(u2.id, "image_solve");
    assert.equal((await queue.enqueue(u2.id, "image_solve")).ok, false);
    assert.equal(consumed, 0, "Pro foydalanuvchida bonus sarflanmaydi");
  },
);

test(
  "bonus: provayder tashlasa enqueue butunlay yiqiladi (jim ruxsat emas)",
  { skip },
  async () => {
    queue.bonus = {
      available: async () => {
        throw new Error("referral db down");
      },
      consume: async () => true,
    };
    for (let i = 0; i < 3; i++) await queue.enqueue(u1.id, "image_solve");
    await assert.rejects(() => queue.enqueue(u1.id, "image_solve"), /referral db down/);
    assert.equal(await prisma.aiJob.count({ where: { userId: u1.id } }), 3);
  },
);

// ───────────── handleRequest: plan-aware reply ─────────────

test("handleRequest: Pro haftalik tepada aniq xabar", { skip }, async () => {
  await grantDirect(u1, { expiresAt: new Date("2030-01-01T00:00:00Z") });
  for (let i = 0; i < 50; i++)
    await prisma.aiJob.create({
      data: {
        userId: u1.id,
        kind: "image_solve",
        status: "done",
        createdAt: new Date(Date.now() - 60_000),
      },
    });
  // jobs created "now - 1 min" fall in the current Tashkent week unless it just rolled over: re-anchor to the current week start + 1 min
  const { tashkentWeekStart } = await import("../dist/ai/domain/quota.js");
  const ws = tashkentWeekStart(new Date()).getTime();
  await prisma.aiJob.updateMany({
    where: { userId: u1.id },
    data: { createdAt: new Date(ws + 60_000) },
  });
  svc.guard.reset();
  svc.sendRich = async () => {};
  svc.sendText = async () => {};
  const out = await svc.handleRequest({
    from: { id: 930001, first_name: "Ali" },
    chatId: 930001,
    messageId: 7,
    kind: "text",
    caption: "x^2=4 ni yeching",
  });
  assert.match(out, /Pro haftalik limiti tugadi/);
});
