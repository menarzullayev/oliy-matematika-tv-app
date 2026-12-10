/**
 * Access routes accept access tokens only. A refresh token (typ "refresh", 30 days) is signed with the same secret,
 * so before this check it worked as a Bearer token on a user route, on a file and on the socket, also after rotation
 * and for a blocked user. A normal access token keeps working everywhere; refresh itself still works.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startApi, login, prerequisitesMissing, sleep, apiDir } from "./_harness.mjs";

// Resolved the way the webapp resolves it (as the live test does).
const clientRequire = createRequire(join(apiDir, "..", "webapp", "package.json"));

function connectSocket(io, BASE, token) {
  const origin = BASE.replace(/\/api\/v1$/, "");
  const s = io(origin, { auth: { token }, transports: ["websocket"], reconnection: false });
  const events = [];
  s.onAny((name, payload) => events.push({ name, payload }));
  // "connect" is a reserved event: onAny does not see it
  s.on("connect", () => events.push({ name: "connect", payload: null }));
  return { s, events };
}
async function waitForEvent(events, names, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const e = events.find((x) => names.includes(x.name));
    if (e) return e;
    await sleep(25);
  }
  return null;
}

test("access routes accept access tokens only: refresh tokens are refused on user routes, files and the socket", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const { io } = clientRequire("socket.io-client");
  const api = await startApi({ portBase: 9995, tag: "access-only" });
  const { BASE, prisma } = api;
  try {
    const person = { id: 999495001, first_name: "Tok", language_code: "uz" };
    const { access, refresh, H } = await login(BASE, person);
    const get = async (path, token) =>
      (await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } })).status;

    // the access token works on the user route and on the file route (the file is missing: 404, not 401)
    assert.equal(await get("/user/profile", access), 200);
    assert.notEqual(await get("/files/00000000-0000-0000-0000-000000000000/download", access), 401);
    assert.equal(H.Authorization, `Bearer ${access}`);

    // the refresh token is refused on the user route and on the file route
    assert.equal(
      await get("/user/profile", refresh),
      401,
      "refresh token as Bearer on a user route",
    );
    assert.equal(
      await get("/files/00000000-0000-0000-0000-000000000000/download", refresh),
      401,
      "refresh token as Bearer on a file",
    );

    // the socket: the refresh token is refused in the handshake, the access token connects
    const bad = connectSocket(io, BASE, refresh);
    const refused = await waitForEvent(bad.events, ["auth_error"]);
    assert.ok(refused, "a refresh token in the handshake gets auth_error");
    bad.s.close();
    const good = connectSocket(io, BASE, access);
    const connected = await waitForEvent(good.events, ["connect"]);
    assert.ok(connected, "an access token connects");
    assert.ok(!good.events.some((e) => e.name === "auth_error"));
    good.s.close();

    // refresh itself still works, and rotates: the old refresh token is then refused as Bearer too
    const rotated = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: refresh }),
    });
    assert.equal(rotated.status, 201);
    assert.equal(
      await get("/user/profile", refresh),
      401,
      "the used refresh token as Bearer after rotation",
    );

    // a blocked user: the refresh token is refused as Bearer, the access token is still what it was (pinned)
    const row = await prisma.user.findUniqueOrThrow({ where: { telegramId: String(person.id) } });
    await prisma.user.update({ where: { id: row.id }, data: { isBlocked: true } });
    const newRefresh = (await rotated.json()).data.refreshToken;
    assert.equal(
      await get("/user/profile", newRefresh),
      401,
      "a blocked user's refresh token as Bearer",
    );
    await prisma.user.update({ where: { id: row.id }, data: { isBlocked: false } });
    await sleep(10);
  } finally {
    await api.stop();
  }
});
