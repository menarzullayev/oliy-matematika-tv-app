/** Library E2E — REQ-006: faqat tasdiqlangan ommaviy, qidiruv wildcard'siz, RBAC, takror/limit. */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);
const data = (r) => r.body.data ?? r.body;

test("Library: taklif -> moderatsiya -> qidiruv", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9800, tag: "library" });
  const { BASE, prisma } = api;
  try {
    const AID = 999000800;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const A = send(
      BASE,
      (await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" })).H,
    );
    const U = send(
      BASE,
      (await login(BASE, { id: 999000801, first_name: "U", language_code: "uz" })).H,
    );

    const p1 = {
      topic: "Algebra",
      statement: "x^2 - 5x + 6 = 0 tenglamani yeching",
      steps: ["D = 25 - 24 = 1", "x = (5 +- 1) / 2"],
      finalAnswer: "x=2, x=3",
    };
    const p2 = {
      topic: "Geometriya",
      statement: "100% aniq: uchburchak yuzini toping",
      steps: ["S = a*h/2", "qiymatlarni qo'ying"],
      finalAnswer: "12",
    };

    // validatsiya + mass-assignment
    assert.equal(
      (await U("POST", "/library/problems", { ...p1, status: "approved" })).status,
      400,
      "status o'rnatildi",
    );
    assert.equal(
      (await U("POST", "/library/problems", { ...p1, steps: ["faqat bitta"] })).status,
      400,
      "javob-only qabul qilindi",
    );
    assert.equal((await U("POST", "/library/problems", { ...p1, steps: "a" })).status, 400);

    const s1 = await U("POST", "/library/problems", p1);
    assert.equal(s1.status, 201, JSON.stringify(s1.body));
    const id1 = data(s1).id;
    assert.equal(data(s1).status, "pending");
    assert.equal(
      (await U("POST", "/library/problems", { ...p1, statement: "X^2-5X+6=0 TENGLAMANI YECHING" }))
        .status,
      409,
    );
    const id2 = data(await U("POST", "/library/problems", p2)).id;

    // pending ommaviy emas
    assert.equal(data(await U("GET", "/library/problems")).length, 0, "pending ommaviy chiqdi");

    // RBAC
    assert.equal((await U("GET", "/admin/library/problems")).status, 403);
    assert.equal(
      (await U("PATCH", `/admin/library/problems/${id1}`, { status: "approved" })).status,
      403,
      "user o'zi tasdiqladi",
    );
    assert.equal(
      (await A("PATCH", `/admin/library/problems/${id1}`, { status: "pending" })).status,
      400,
    );
    assert.equal(
      (
        await A("PATCH", `/admin/library/problems/${id1}`, {
          status: "approved",
          statement: "hack",
        })
      ).status,
      400,
    );
    assert.equal(
      (await A("PATCH", `/admin/library/problems/${id1}`, { status: "approved" })).status,
      200,
    );
    assert.equal(
      (await A("PATCH", `/admin/library/problems/${id1}`, { status: "rejected" })).status,
      400,
      "ko'rilgan qayta o'zgardi",
    );
    assert.equal(
      (await A("PATCH", `/admin/library/problems/${id2}`, { status: "approved" })).status,
      200,
    );
    assert.equal(
      (await A("PATCH", `/admin/library/problems/yoq`, { status: "approved" })).status,
      404,
    );

    // qidiruv
    const all = data(await U("GET", "/library/problems"));
    assert.equal(all.length, 2);
    assert.ok(Array.isArray(all[0].steps), "steps massiv emas");
    assert.ok(
      !JSON.stringify(all).includes("suggestedBy") && !JSON.stringify(all).includes("dedupeKey"),
      "ichki maydon sizdi",
    );
    assert.equal(data(await U("GET", "/library/problems?topic=Algebra")).length, 1);
    assert.equal(
      data(await U("GET", "/library/problems?q=" + encodeURIComponent("uchburchak"))).length,
      1,
    );
    // wildcard: '%' va '_' hamma narsani qaytarmasligi kerak; '100%' esa aynan p2 ni topadi
    assert.equal(
      data(await U("GET", "/library/problems?q=" + encodeURIComponent("%"))).length,
      1,
      "'%' wildcard bo'lib ishladi",
    );
    assert.equal(
      data(await U("GET", "/library/problems?q=" + encodeURIComponent("_"))).length,
      0,
      "'_' wildcard bo'lib ishladi",
    );
    assert.equal(
      data(await U("GET", "/library/problems?q=" + encodeURIComponent("100%"))).length,
      1,
    );
    assert.equal(data(await U("GET", "/library/problems?page=-5&q=" + "a".repeat(500))).length, 0);
    assert.equal((await U("GET", "/library/problems?page=abc")).status, 200);
  } finally {
    await api.stop();
  }
});
