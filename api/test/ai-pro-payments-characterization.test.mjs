/**
 * Characterization of Telegram Stars payments for the Pro plan, before any change to ai-pro.
 * Records what each payment leaves in the database (amount, currency, status, expiry), which Telegram messages go out,
 * and what a replay of the same charge does. Real database (copy of the seed), Telegram and the admin alert are recording fakes.
 * Anything that looks wrong here is recorded as it is; it goes to the owner, not into the code.
 */
import { test, beforeAll, afterAll, beforeEach } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiProService, makePayload, PRO_PRICE_STARS } from "../dist/ai/ai-pro.js";
import { SEED_DB, prerequisitesMissing } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const SECRET = randomBytes(16).toString("hex"); // a signing key built at run time
const DAY = 86_400_000;
let dir, prisma, pro, sent, alerts;
let user;

beforeAll(async () => {
  prerequisitesMissing();
  dir = mkdtempSync(join(tmpdir(), "aipro-char-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  user = await prisma.user.create({ data: { telegramId: "940001", fullName: "Pro " + "940001" } });
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await prisma.aiPayment.deleteMany({});
  await prisma.aiSubscription.deleteMany({});
  await prisma.user.update({ where: { id: user.id }, data: { isBlocked: false } });
  sent = [];
  alerts = [];
  pro = new AiProService(prisma, {
    tg: async (method, body) => {
      sent.push({ method, text: body?.text ?? null });
      return method === "createInvoiceLink"
        ? { ok: true, result: "https://t.me/$inv" }
        : { ok: true, result: true };
    },
    alert: async (t) => void alerts.push(t),
    secret: () => SECRET,
  });
});

const now = () => new Date();
const pay = (over = {}) => ({
  from: { id: 940001, first_name: "Ali" },
  chatId: 940001,
  currency: "XTR",
  totalAmount: PRO_PRICE_STARS,
  invoicePayload: makePayload(user.id, SECRET),
  chargeId: "charge_" + randomBytes(6).toString("hex"),
  subscriptionExpirationDate: Math.floor((Date.now() + 30 * DAY) / 1000),
  isRecurring: true,
  isFirstRecurring: true,
  ...over,
});
const pre = (over = {}) => ({
  from: { id: 940001 },
  currency: "XTR",
  totalAmount: PRO_PRICE_STARS,
  invoicePayload: makePayload(user.id, SECRET),
  ...over,
});

test("pre_checkout: the right currency, amount and own payload are ok; the others are refused", async () => {
  assert.deepEqual(await pro.preCheckout(pre(), now()), { ok: true });
  for (const over of [
    { currency: "USD" },
    { totalAmount: PRO_PRICE_STARS - 1 },
    { totalAmount: PRO_PRICE_STARS + 1 },
  ]) {
    const r = await pro.preCheckout(pre(over), now());
    assert.equal(r.ok, false, JSON.stringify(over));
  }
  const foreign = await pro.preCheckout(
    pre({ invoicePayload: makePayload("someone-else", SECRET) }),
    now(),
  );
  assert.equal(foreign.ok, false, "a payload signed for another user is refused");
  // a live subscription refuses a second checkout
  await prisma.aiSubscription.create({
    data: {
      userId: user.id,
      plan: "pro",
      status: "active",
      startsAt: now(),
      expiresAt: new Date(Date.now() + 10 * DAY),
      chargeId: "manual:" + randomBytes(6).toString("hex"),
      invoicePayload: "manual-" + randomBytes(6).toString("hex"),
    },
  });
  const active = await pro.preCheckout(pre(), now());
  assert.equal(active.ok, false, "a live subscription refuses checkout");
});

test("successful payment: a paid row with the amount and currency, a subscription, one thanks message; a replay changes nothing", async () => {
  const p = pay();
  const first = await pro.handleSuccessfulPayment(p, now());
  assert.ok(["granted", "renewed"].includes(first.kind), `kind ${first.kind}`);

  const rows = await prisma.aiPayment.findMany({ where: { chargeId: p.chargeId } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "paid");
  assert.equal(rows[0].starsAmount, PRO_PRICE_STARS);
  assert.equal(rows[0].currency, "XTR");
  assert.equal(rows[0].isRecurring, true);
  const subs = await prisma.aiSubscription.findMany({ where: { userId: user.id } });
  assert.equal(subs.length, 1);
  assert.equal(subs[0].status, "active");
  const expiryBefore = subs[0].expiresAt.getTime();
  assert.ok(expiryBefore > Date.now() + 20 * DAY, "the subscription runs about 30 days");
  const thanks = sent.filter((m) => m.method === "sendMessage").length;
  assert.equal(thanks, 1, "one message to the user");

  // replay of the same charge: nothing new is written, the expiry does not move, no second message
  const replay = await pro.handleSuccessfulPayment(p, now());
  assert.equal(replay.kind, "replay");
  assert.equal(await prisma.aiPayment.count({ where: { chargeId: p.chargeId } }), 1);
  assert.equal(await prisma.aiSubscription.count({ where: { userId: user.id } }), 1);
  const subAfter = await prisma.aiSubscription.findFirst({ where: { userId: user.id } });
  assert.equal(subAfter.expiresAt.getTime(), expiryBefore, "a replay does not move the expiry");
  assert.equal(
    sent.filter((m) => m.method === "sendMessage").length,
    thanks,
    "a replay sends no message",
  );
});

test("successful payment with the wrong amount: a rejected row, no subscription, an admin alert, no access", async () => {
  const p = pay({ totalAmount: PRO_PRICE_STARS - 1 });
  const out = await pro.handleSuccessfulPayment(p, now());
  assert.equal(out.kind, "rejected");
  assert.equal(out.reason, "amount");
  const row = await prisma.aiPayment.findUnique({ where: { chargeId: p.chargeId } });
  assert.equal(row.status, "rejected");
  assert.equal(row.starsAmount, PRO_PRICE_STARS - 1, "the amount that arrived is recorded");
  assert.equal(
    await prisma.aiSubscription.count({ where: { userId: user.id } }),
    0,
    "no subscription",
  );
  assert.equal(alerts.length, 1, "one admin alert");
  assert.ok(!alerts[0].includes(p.chargeId), "the admin alert does not carry the full charge id");
});

test("a recurring charge with the same invoice payload: renewed, the expiry moves on, still one subscription", async () => {
  const first = pay();
  await pro.handleSuccessfulPayment(first, now());
  const before = await prisma.aiSubscription.findFirst({ where: { userId: user.id } });
  // Telegram's recurring charges carry the invoice payload of the subscription
  const renewal = pay({
    invoicePayload: first.invoicePayload,
    isFirstRecurring: false,
    subscriptionExpirationDate: Math.floor((Date.now() + 60 * DAY) / 1000),
  });
  const out = await pro.handleSuccessfulPayment(renewal, now());
  assert.equal(out.kind, "renewed");
  assert.equal(await prisma.aiSubscription.count({ where: { userId: user.id } }), 1);
  const after = await prisma.aiSubscription.findFirst({ where: { userId: user.id } });
  assert.ok(
    after.expiresAt.getTime() > before.expiresAt.getTime(),
    "the renewal moves the expiry on",
  );
  assert.equal(
    await prisma.aiPayment.count({ where: { userId: user.id, status: "paid" } }),
    2,
    "both charges are recorded",
  );
});

test("a second purchase with a new invoice payload while a subscription runs: recorded as granted (observed, to the owner)", async () => {
  await pro.handleSuccessfulPayment(pay(), now());
  const second = await pro.handleSuccessfulPayment(pay(), now());
  assert.equal(
    second.kind,
    "granted",
    "observed: successful_payment does not look for a live subscription",
  );
  assert.equal(await prisma.aiSubscription.count({ where: { userId: user.id } }), 2);
});
