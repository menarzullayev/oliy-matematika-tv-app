/**
 * Auth characterization (Y1-2, before the move): Telegram initData (forged, stale, missing hash, replay),
 * refresh rotation and revocation, expired refresh, token type, blocked user, stale role in a token,
 * login throttle. Expected values are what the current code does; the move must keep them.
 * Each test starts its own server, so the login throttle (10 per minute per route) is counted per test.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createHmac } from "node:crypto";
import { startApi, jget, prerequisitesMissing, BOT_TOKEN } from "./_harness.mjs";

/** Signs an initData string the way Telegram does; `authDate` and `omitHash` make it stale or unsigned. */
function signInitData(user, { authDate = Math.floor(Date.now() / 1000), omitHash = false } = {}) {
  const params = new URLSearchParams({ auth_date: String(authDate), user: JSON.stringify(user) });
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  params.set("hash", createHmac("sha256", secret).update(dataCheckString).digest("hex"));
  if (omitHash) params.delete("hash");
  return params.toString();
}

const post = (BASE, path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(jget);
const get = (BASE, path, token) =>
  fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } }).then(jget);
const data = (r) => r.body.data ?? r.body;
const message = (r) => r.body.message ?? data(r).message;

test("Auth: initData (forged, stale, unsigned, replay), refresh rotation and expiry", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9860, tag: "auth-initdata" });
  const { BASE, prisma } = api;
  try {
    const U = { id: 999002001, first_name: "A", language_code: "uz" };

    // 1) valid initData -> tokens and user
    const ok = await post(BASE, "/auth/login", { initData: signInitData(U) });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.deepEqual(Object.keys(data(ok)).sort(), ["accessToken", "refreshToken", "user"]);
    const access1 = data(ok).accessToken;
    const refresh1 = data(ok).refreshToken;

    // 2) forged signature, stale auth_date, missing hash
    const forged = signInitData(U).replace(/hash=[0-9a-f]+/, `hash=${"0".repeat(64)}`);
    const r1 = await post(BASE, "/auth/login", { initData: forged });
    assert.equal(r1.status, 401);
    assert.equal(message(r1), "initData: imzo noto'g'ri");
    const r2 = await post(BASE, "/auth/login", {
      initData: signInitData(U, { authDate: Math.floor(Date.now() / 1000) - 2 * 86400 }),
    });
    assert.equal(r2.status, 401);
    assert.equal(message(r2), "initData: eskirgan");
    const r3 = await post(BASE, "/auth/login", { initData: signInitData(U, { omitHash: true }) });
    assert.equal(r3.status, 401);
    assert.equal(message(r3), "initData: hash yo'q");

    // 3) replay: the same valid initData is accepted again within 24 h (characterized; reported as a finding)
    const replayed = signInitData(U);
    assert.equal((await post(BASE, "/auth/login", { initData: replayed })).status, 201);
    assert.equal((await post(BASE, "/auth/login", { initData: replayed })).status, 201);

    // 4) refresh rotation: a new token is issued and the old one is revoked
    const rot = await post(BASE, "/auth/refresh", { refreshToken: refresh1 });
    assert.equal(rot.status, 201, JSON.stringify(rot.body));
    const refresh2 = data(rot).refreshToken;
    assert.notEqual(refresh2, refresh1);
    const reuse = await post(BASE, "/auth/refresh", { refreshToken: refresh1 });
    assert.equal(reuse.status, 401);
    assert.equal(message(reuse), "refresh: rad etildi (revoked)");
    assert.equal((await post(BASE, "/auth/refresh", { refreshToken: refresh2 })).status, 201);

    // 5) an access token is not a refresh token
    const wrongType = await post(BASE, "/auth/refresh", { refreshToken: access1 });
    assert.equal(wrongType.status, 401);
    assert.equal(message(wrongType), "refresh: tur noto'g'ri");

    // 6) an expired refresh row is refused
    const E = { id: 999002002, first_name: "E", language_code: "uz" };
    const eLogin = await post(BASE, "/auth/login", { initData: signInitData(E) });
    assert.equal(eLogin.status, 201);
    const eUser = await prisma.user.findFirst({ where: { telegramId: "999002002" } });
    await prisma.refreshToken.updateMany({
      where: { userId: eUser.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await post(BASE, "/auth/refresh", { refreshToken: data(eLogin).refreshToken });
    assert.equal(expired.status, 401);
    assert.equal(message(expired), "refresh: rad etildi (expired)");
  } finally {
    await api.stop();
  }
});

test("Auth: blocked user is refused at login and refresh; a token keeps its role until it expires", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9861, tag: "auth-role" });
  const { BASE, prisma } = api;
  try {
    // blocked user
    const B = { id: 999002003, first_name: "B", language_code: "uz" };
    const bLogin = await post(BASE, "/auth/login", { initData: signInitData(B) });
    assert.equal(bLogin.status, 201);
    await prisma.user.updateMany({ where: { telegramId: "999002003" }, data: { isBlocked: true } });
    const bAgain = await post(BASE, "/auth/login", { initData: signInitData(B) });
    assert.equal(bAgain.status, 401);
    assert.equal(message(bAgain), "Hisob bloklangan");
    const bRefresh = await post(BASE, "/auth/refresh", { refreshToken: data(bLogin).refreshToken });
    assert.equal(bRefresh.status, 401);
    assert.equal(message(bRefresh), "Hisob bloklangan");

    // stale role: the token keeps the role it was issued with until it expires
    const AD = { id: 999002004, first_name: "Adm", language_code: "uz" };
    await post(BASE, "/auth/login", { initData: signInitData(AD) });
    await prisma.user.updateMany({ where: { telegramId: "999002004" }, data: { role: "admin" } });
    const adminLogin = await post(BASE, "/auth/login", { initData: signInitData(AD) });
    const adminToken = data(adminLogin).accessToken;
    assert.equal((await get(BASE, "/admin/payment-requests", adminToken)).status, 200);
    await prisma.user.updateMany({ where: { telegramId: "999002004" }, data: { role: "user" } });
    assert.equal(
      (await get(BASE, "/admin/payment-requests", adminToken)).status,
      200,
      "the old token lost its role before it expired",
    );
    const demoted = await post(BASE, "/auth/login", { initData: signInitData(AD) });
    assert.equal(
      (await get(BASE, "/admin/payment-requests", data(demoted).accessToken)).status,
      403,
      "a fresh token kept the admin role",
    );
  } finally {
    await api.stop();
  }
});

test("Auth: login throttle answers 429 on the 11th attempt in a minute", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9862, tag: "auth-throttle" });
  try {
    const bad = { initData: "hash=00" };
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await post(api.BASE, "/auth/login", bad)).status);
    assert.deepEqual(codes.slice(0, 10), Array(10).fill(401));
    assert.equal(codes[10], 429, `11th attempt: ${codes[10]}`);
  } finally {
    await api.stop();
  }
});
