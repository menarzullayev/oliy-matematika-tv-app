import { test } from "vitest";
import assert from "node:assert";
import { normalizeHandle, verifyHandle } from "../dist/brand/domain/brand.js";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

test("normalizeHandle: @, t.me, https, query -> kichik harfli username", () => {
  for (const s of [
    "@OliyMatematikaTV",
    "t.me/OliyMatematikaTV",
    "https://t.me/OliyMatematikaTV?start=x",
    "http://telegram.me/OliyMatematikaTV/12",
    " oliymatematikatv ",
  ]) {
    assert.equal(normalizeHandle(s), "oliymatematikatv", s);
  }
});

test("normalizeHandle: yaroqsiz kirishlar null (homoglif/uzunlik/belgilar)", () => {
  for (const s of [
    "",
    "abc",
    "1abcde",
    "a".repeat(33),
    "bad name",
    "ex@mple.com",
    "OliyMatеmatikaTV" /* kirill 'е' */,
    null,
    5,
    {},
    "https://evil.com/OliyMatematikaTV",
  ]) {
    assert.equal(normalizeHandle(s), null, String(s));
  }
});

const assets = [
  { handle: "oliymatematikatv", kind: "channel", title: "Oliy Matematika TV", active: true },
  { handle: "oldbot", kind: "bot", title: "Old", active: false },
];
test("verifyHandle: official / not_listed / invalid; nofaol resurs official emas", () => {
  assert.deepEqual(verifyHandle("@OliyMatematikaTV", assets), {
    status: "official",
    kind: "channel",
    title: "Oliy Matematika TV",
  });
  assert.equal(
    verifyHandle("@OliyMatematikaTV_", assets).status,
    "not_listed",
    "o'xshash (klon) handle",
  );
  assert.equal(verifyHandle("@oldbot", assets).status, "not_listed", "nofaol");
  assert.equal(verifyHandle("???", assets).status, "invalid");
});

const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);
const data = (r) => r.body.data ?? r.body;

test("Brand E2E: RBAC, whitelist, takror, verify, deaktivatsiya", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 10000, tag: "brand" });
  const { BASE, prisma } = api;
  try {
    const AID = 999001000;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const A = send(
      BASE,
      (await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" })).H,
    );
    const U = send(
      BASE,
      (await login(BASE, { id: 999001001, first_name: "U", language_code: "uz" })).H,
    );

    assert.equal((await fetch(`${BASE}/brand/official`)).status, 401);
    assert.equal(
      (
        await U("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@FakeOfficial",
          title: "Fake",
        })
      ).status,
      403,
      "user rasmiy ro'yxatga yozdi",
    );
    assert.equal((await U("GET", "/admin/brand/assets")).status, 403);

    assert.equal(
      (
        await A("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@OliyMatematikaTV",
          title: "Oliy Matematika TV",
          active: false,
        })
      ).status,
      400,
      "active maydoni create'da o'tdi",
    );
    assert.equal(
      (
        await A("POST", "/admin/brand/assets", {
          kind: "x",
          handle: "@OliyMatematikaTV",
          title: "T!",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await A("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "https://evil.com/x",
          title: "Tt",
        })
      ).status,
      400,
    );
    const ok = await A("POST", "/admin/brand/assets", {
      kind: "channel",
      handle: "t.me/OliyMatematikaTV",
      title: "Oliy Matematika TV",
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(
      (
        await A("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@oliymatematikatv",
          title: "Dup",
        })
      ).status,
      409,
    );

    const list = JSON.stringify((await U("GET", "/brand/official")).body);
    assert.ok(list.includes("oliymatematikatv"));
    assert.ok(!list.includes("createdAt") && !list.includes('"id"'), "ichki maydonlar sizdi");

    const q = (h) => U("GET", `/brand/verify?handle=${encodeURIComponent(h)}`);
    assert.equal(data(await q("@OliyMatematikaTV")).status, "official");
    assert.equal(data(await q("@OliyMatematikaTV_bot")).status, "not_listed");
    assert.equal(data(await q("!!")).status, "invalid");
    assert.equal(data(await U("GET", "/brand/verify")).status, "invalid");

    const id = data(ok).id;
    assert.equal(
      (await A("PATCH", `/admin/brand/assets/${id}`, { active: false, handle: "hack" })).status,
      400,
    );
    assert.equal((await A("PATCH", `/admin/brand/assets/${id}`, { active: "no" })).status, 400);
    assert.equal((await A("PATCH", `/admin/brand/assets/${id}`, { active: false })).status, 200);
    assert.equal(
      data(await q("@OliyMatematikaTV")).status,
      "not_listed",
      "nofaol resurs rasmiy qoldi",
    );
    assert.equal((await A("PATCH", `/admin/brand/assets/yoq`, { active: true })).status, 404);
  } finally {
    await api.stop();
  }
});
