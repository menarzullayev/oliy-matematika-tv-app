/**
 * Characterization of auth and the guards, written before the auth layer move. Each assertion is the current behaviour.
 * Two behaviours are known and recorded as they are (the owner decides later): a token keeps the role it was issued
 * with until it ends, and the same initData is accepted again within 24 hours.
 * Tokens, signatures and the wrong secret are built at run time. The login route allows 10 calls a minute, so the main
 * scenario uses 10 logins at most; the bad-body checks run on their own server.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { startApi, craftInitData, prerequisitesMissing, sleep, BOT_TOKEN } from "./_harness.mjs";

// The e2e server is started with this JWT secret (see _harness.mjs); tokens with it are built here on purpose.
const SERVER_JWT_SECRET = "e2e-jwt-secret";
const b64url = (buf) => Buffer.from(buf).toString("base64url");

/** A JWT signed with HS256 over the given payload. */
function signJwt(payload, secret) {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

/** initData with a chosen auth_date, signed with the bot token (as Telegram signs it). */
function initDataAt(user, authDate, extra = {}) {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify(user));
  p.set("auth_date", String(authDate));
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const dcs = [...p.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  p.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  return p.toString();
}

const now = () => Math.floor(Date.now() / 1000);

async function post(BASE, path, body, H = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...H },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, data: json?.data ?? null, message: json?.message ?? null };
}
async function get(BASE, path, H = {}) {
  const res = await fetch(`${BASE}${path}`, { headers: H });
  return { status: res.status };
}

test("auth characterization: initData, refresh, blocked and role changes", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9980, tag: "auth-char" });
  const { BASE, prisma } = api;
  try {
    const user = (id, extra = {}) => ({ id, first_name: "Au", language_code: "uz", ...extra });
    const fresh = () => now();

    // ── login: initData ──
    // 1. valid (also gives the refresh token used below)
    const a = await post(BASE, "/auth/login", { initData: craftInitData(user(999480001)) });
    assert.equal(a.status, 201);
    assert.ok(a.data.accessToken && a.data.refreshToken);
    // 2. the same initData again: accepted (known behaviour, within 24 hours)
    const sameInit = craftInitData(user(999480001));
    assert.equal((await post(BASE, "/auth/login", { initData: sameInit })).status, 201);
    assert.equal((await post(BASE, "/auth/login", { initData: sameInit })).status, 201);
    // 3. expired: auth_date more than 24 hours old
    assert.equal(
      (await post(BASE, "/auth/login", { initData: initDataAt(user(999480002), fresh() - 86401) }))
        .status,
      401,
    );
    // 4. changed signature: the user name is altered after signing
    const signed = craftInitData(user(999480003));
    const tampered = signed.replace("Au", "Bu");
    assert.equal((await post(BASE, "/auth/login", { initData: tampered })).status, 401);
    // 5. signature missing
    const noHash = new URLSearchParams(signed);
    noHash.delete("hash");
    assert.equal((await post(BASE, "/auth/login", { initData: noHash.toString() })).status, 401);
    // 6. future auth_date: accepted (the check is only for old dates; known behaviour)
    assert.equal(
      (await post(BASE, "/auth/login", { initData: initDataAt(user(999480004), fresh() + 3600) }))
        .status,
      201,
    );

    // ── refresh ──
    // 7. valid: rotated, a new pair is issued
    const r1 = await post(BASE, "/auth/refresh", { refreshToken: a.data.refreshToken });
    assert.equal(r1.status, 201);
    assert.ok(r1.data.refreshToken && r1.data.refreshToken !== a.data.refreshToken);
    // 8. used: the old refresh token again is refused (reuse)
    assert.equal(
      (await post(BASE, "/auth/refresh", { refreshToken: a.data.refreshToken })).status,
      401,
    );
    // 9. foreign: signed with a secret the server does not have (built at run time)
    const foreign = signJwt(
      { sub: a.data.user.id, typ: "refresh", jti: "x", exp: fresh() + 600 },
      randomBytes(16).toString("hex"),
    );
    assert.equal((await post(BASE, "/auth/refresh", { refreshToken: foreign })).status, 401);
    // 10. expired refresh token, signed with the server secret
    const expiredRefresh = signJwt(
      { sub: a.data.user.id, typ: "refresh", jti: "x", exp: fresh() - 60 },
      SERVER_JWT_SECRET,
    );
    assert.equal((await post(BASE, "/auth/refresh", { refreshToken: expiredRefresh })).status, 401);
    // 11. an access token used as a refresh token: no typ refresh, refused
    assert.equal(
      (await post(BASE, "/auth/refresh", { refreshToken: a.data.accessToken })).status,
      401,
    );

    // ── blocked and role changes ──
    // 12. blocked user: refused at refresh, and at login
    const blockedUser = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999480001" } });
    await prisma.user.update({ where: { id: blockedUser.id }, data: { isBlocked: true } });
    const r2 = await post(BASE, "/auth/refresh", { refreshToken: r1.data.refreshToken });
    assert.equal(r2.status, 401);
    assert.equal(
      (await post(BASE, "/auth/login", { initData: craftInitData(user(999480001)) })).status,
      401,
    );
    // 13. a blocked user with an access token that is still valid: the profile route still answers (known behaviour)
    assert.equal(
      (await get(BASE, "/user/profile", { Authorization: `Bearer ${r1.data.accessToken}` })).status,
      200,
    );
    await prisma.user.update({ where: { id: blockedUser.id }, data: { isBlocked: false } });

    // 14. role changed while the token is valid: the old admin token keeps the role until it ends (known behaviour)
    await post(BASE, "/auth/login", { initData: craftInitData(user(999480005)) });
    await prisma.user.update({ where: { telegramId: "999480005" }, data: { role: "admin" } });
    const adminToken = (
      await post(BASE, "/auth/login", { initData: craftInitData(user(999480005)) })
    ).data;
    const adminAuth = { Authorization: `Bearer ${adminToken.accessToken}` };
    assert.equal((await get(BASE, "/admin/tests", adminAuth)).status, 200);
    await prisma.user.update({ where: { telegramId: "999480005" }, data: { role: "user" } });
    assert.equal(
      (await get(BASE, "/admin/tests", adminAuth)).status,
      200,
      "the token keeps the role it was issued with",
    );

    // ── guards ──
    const userAuth = { Authorization: `Bearer ${a.data.accessToken}` };
    // 15. no token, wrong scheme, wrong secret, expired access token
    assert.equal((await get(BASE, "/admin/tests")).status, 401);
    assert.equal(
      (await get(BASE, "/admin/tests", { Authorization: "Basic dXNlcjpwYXNz" })).status,
      401,
    );
    const wrongSecret = signJwt(
      { sub: a.data.user.id, role: "superadmin", exp: fresh() + 600 },
      randomBytes(16).toString("hex"),
    );
    assert.equal(
      (await get(BASE, "/admin/tests", { Authorization: `Bearer ${wrongSecret}` })).status,
      401,
    );
    const expiredAccess = signJwt(
      { sub: a.data.user.id, role: "admin", exp: fresh() - 60 },
      SERVER_JWT_SECRET,
    );
    assert.equal(
      (await get(BASE, "/admin/tests", { Authorization: `Bearer ${expiredAccess}` })).status,
      401,
    );
    // 16. each role against an admin route, and against a plain route
    assert.equal((await get(BASE, "/admin/tests", userAuth)).status, 403, "user on an admin route");
    assert.equal(
      (await get(BASE, "/user/profile", userAuth)).status,
      200,
      "user on a plain authenticated route",
    );
    const superToken = signJwt(
      { sub: a.data.user.id, role: "superadmin", exp: fresh() + 600 },
      SERVER_JWT_SECRET,
    );
    assert.equal(
      (await get(BASE, "/admin/tests", { Authorization: `Bearer ${superToken}` })).status,
      200,
      "superadmin on an admin route",
    );
    const adminRoleToken = signJwt(
      { sub: a.data.user.id, role: "admin", exp: fresh() + 600 },
      SERVER_JWT_SECRET,
    );
    assert.equal(
      (await get(BASE, "/admin/tests", { Authorization: `Bearer ${adminRoleToken}` })).status,
      200,
      "admin on an admin route",
    );

    await sleep(10);
  } finally {
    await api.stop();
  }
});

test("auth characterization: request bodies without the field answer 400 with the schema message", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9985, tag: "auth-body" });
  try {
    // Own server, so the login throttle starts fresh.
    // A body that does not fit its schema is a client error (400, "path: message"; no received value).
    const missingInit = await post(api.BASE, "/auth/login", {});
    assert.equal(missingInit.status, 400);
    assert.equal(
      missingInit.message,
      "initData: Invalid input: expected string, received undefined",
    );
    const missingRefresh = await post(api.BASE, "/auth/refresh", {});
    assert.equal(missingRefresh.status, 400);
    assert.equal(
      missingRefresh.message,
      "refreshToken: Invalid input: expected string, received undefined",
    );
    const notJson = await fetch(`${api.BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.ok(notJson.status >= 400, "a body that is not JSON is refused");
  } finally {
    await api.stop();
  }
});
