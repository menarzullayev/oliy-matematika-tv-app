import { test } from "vitest";
import assert from "node:assert";
import { signPayload, makeToken, verifyToken } from "../dist/shared/domain/signing.js";

const SECRET = "test-secret-12345";
const ID = "file-abc-uuid";
const USER = "user-123";

// ─────────────── signPayload ───────────────
test("signPayload: deterministik (bir xil kirish → bir xil imzo)", () => {
  const a = signPayload(ID, USER, 1000, SECRET);
  const b = signPayload(ID, USER, 1000, SECRET);
  assert.equal(a, b);
  assert.ok(a.length > 0);
});

test("signPayload: id o'zgarsa imzo o'zgaradi", () => {
  assert.notEqual(
    signPayload(ID, USER, 1000, SECRET),
    signPayload("boshqa-id", USER, 1000, SECRET),
  );
});

test("signPayload: userId o'zgarsa imzo o'zgaradi", () => {
  assert.notEqual(
    signPayload(ID, USER, 1000, SECRET),
    signPayload(ID, "boshqa-user", 1000, SECRET),
  );
});

test("signPayload: expiry o'zgarsa imzo o'zgaradi", () => {
  assert.notEqual(signPayload(ID, USER, 1000, SECRET), signPayload(ID, USER, 2000, SECRET));
});

test("signPayload: secret o'zgarsa imzo o'zgaradi", () => {
  assert.notEqual(
    signPayload(ID, USER, 1000, SECRET),
    signPayload(ID, USER, 1000, "boshqa-secret"),
  );
});

// ─────────────── makeToken / verifyToken ───────────────
test("makeToken → verifyToken: haqiqiy token qabul qilinadi", () => {
  const now = 1_000_000_000_000; // ms
  const token = makeToken(ID, USER, SECRET, 300, now);
  assert.ok(verifyToken(ID, USER, token, SECRET, now));
});

test("verifyToken: BOSHQA foydalanuvchi tokeni RAD etiladi (URL uzatilsa ham)", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  assert.equal(verifyToken(ID, "begona-user", token, SECRET, now), false);
});

test("verifyToken: eskirgan token rad etiladi", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now); // expiry = now/1000 + 300
  const later = now + 301 * 1000; // 301 soniya keyin — muddat o'tgan
  assert.equal(verifyToken(ID, USER, token, SECRET, later), false);
});

test("verifyToken: muddat chegarasida (TTL ichida) qabul qilinadi", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  const later = now + 299 * 1000; // hali muddat o'tmagan
  assert.ok(verifyToken(ID, USER, token, SECRET, later));
});

test("verifyToken: boshqa fayl id bilan rad etiladi (imzo mos emas)", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  assert.equal(verifyToken("boshqa-file-id", USER, token, SECRET, now), false);
});

test("verifyToken: buzilgan secret bilan rad etiladi", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  assert.equal(verifyToken(ID, USER, token, "notogri-secret", now), false);
});

test("verifyToken: buzilgan imzo (tampered) rad etiladi", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  const [expiry] = token.split(".");
  const tampered = `${expiry}.AAAABBBBCCCCDDDD`;
  assert.equal(verifyToken(ID, USER, tampered, SECRET, now), false);
});

test("verifyToken: buzilgan expiry (imzo endi mos emas) rad etiladi", () => {
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  const sig = token.slice(token.indexOf(".") + 1);
  const forged = `${Math.floor(now / 1000) + 99999}.${sig}`;
  assert.equal(verifyToken(ID, USER, forged, SECRET, now), false);
});

test("verifyToken: format noto'g'ri (nuqta yo'q) yoki userId bo'sh → rad etiladi", () => {
  assert.equal(verifyToken(ID, USER, "notoken", SECRET, Date.now()), false);
  assert.equal(verifyToken(ID, USER, "", SECRET, Date.now()), false);
  assert.equal(verifyToken(ID, USER, ".sigonly", SECRET, Date.now()), false);
  const now = 1_000_000_000_000;
  const token = makeToken(ID, USER, SECRET, 300, now);
  assert.equal(verifyToken(ID, "", token, SECRET, now), false);
});
