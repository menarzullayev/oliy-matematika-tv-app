/** Exam reports E2E — REQ-005: odam moderatsiyasi, RBAC, ommaviy ko'rinishda shaxs yo'q, takedown. */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

test("ExamReports: submit -> pending ko'rinmaydi -> approve -> ommaviy -> takedown", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9700, tag: "examrep" });
  const { BASE, prisma } = api;
  try {
    const AID = 999000700;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const admin = send(
      BASE,
      (await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" })).H,
    );
    const userL = await login(BASE, { id: 999000701, first_name: "Talaba", language_code: "uz" });
    const U = send(BASE, userL.H);
    const U2 = send(
      BASE,
      (await login(BASE, { id: 999000702, first_name: "Boshqa", language_code: "uz" })).H,
    );

    assert.equal((await fetch(`${BASE}/exam-reports/approved`)).status, 401);

    const body = { examName: "Milliy sertifikat", text: "Tenglamani yeching: x^2 - 5x + 6 = 0" };
    // mass-assignment: status/userId yuborib bo'lmaydi
    assert.equal(
      (await U("POST", "/exam-reports", { ...body, status: "approved" })).status,
      400,
      "status o'rnatildi",
    );
    assert.equal((await U("POST", "/exam-reports", { ...body, userId: "x" })).status, 400);
    assert.equal((await U("POST", "/exam-reports", { examName: "M", text: "q" })).status, 400);

    const ok = await U("POST", "/exam-reports", body);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const id = (ok.body.data ?? ok.body).id;
    assert.equal((ok.body.data ?? ok.body).status, "pending");
    assert.equal(
      (await U("POST", "/exam-reports", { ...body, text: "TENGLAMANI yeching x^2-5x+6=0" })).status,
      409,
      "takror o'tdi",
    );

    // pending ommaviy ro'yxatda YO'Q
    assert.ok(
      !JSON.stringify((await U2("GET", "/exam-reports/approved")).body).includes("x^2"),
      "pending ommaviy chiqdi",
    );

    // RBAC
    assert.equal((await U("GET", "/admin/exam-reports")).status, 403);
    assert.equal(
      (await U("PATCH", `/admin/exam-reports/${id}`, { status: "approved" })).status,
      403,
      "oddiy user o'zi tasdiqladi",
    );

    // admin: noto'g'ri o'tish / ortiqcha maydon rad
    assert.equal(
      (await admin("PATCH", `/admin/exam-reports/${id}`, { status: "taken_down" })).status,
      400,
    );
    assert.equal(
      (
        await admin("PATCH", `/admin/exam-reports/${id}`, {
          status: "approved",
          text: "o'zgartirildi",
        })
      ).status,
      400,
      "matn o'zgartirildi",
    );
    assert.equal(
      (await admin("PATCH", `/admin/exam-reports/${id}`, { status: "approved", note: "ok" }))
        .status,
      200,
    );

    // endi ommaviy; shaxs/ichki maydonlar yo'q
    const pub = JSON.stringify((await U2("GET", "/exam-reports/approved")).body);
    assert.ok(pub.includes("x^2"));
    for (const leak of ["userId", "Talaba", "reviewedBy", "reviewNote", "dedupeKey", '"status":']) {
      assert.ok(!pub.includes(leak), `ommaviy javobda sizib chiqdi: ${leak}`);
    }
    const row = await prisma.examReport.findUnique({ where: { id } });
    assert.ok(row.reviewedBy, "ko'rib chiquvchi audit saqlanmadi");

    // takedown -> ommaviydan yo'qoladi; qayta tasdiqlab bo'lmaydi
    assert.equal(
      (await admin("PATCH", `/admin/exam-reports/${id}`, { status: "taken_down" })).status,
      200,
    );
    assert.ok(
      !JSON.stringify((await U2("GET", "/exam-reports/approved")).body).includes("x^2"),
      "takedown ishlamadi",
    );
    assert.equal(
      (await admin("PATCH", `/admin/exam-reports/${id}`, { status: "approved" })).status,
      400,
    );
    assert.equal(
      (await admin("PATCH", `/admin/exam-reports/yoq`, { status: "approved" })).status,
      404,
    );

    // kunlik limit (10)
    for (let i = 0; i < 12; i++) {
      await U("POST", "/exam-reports", {
        examName: "Milliy",
        text: `Boshqa savol raqami ${i} uchun yetarli matn`,
      });
    }
    assert.equal(
      await prisma.examReport.count({ where: { userId: row.userId } }),
      10,
      "kunlik limit oshdi",
    );
  } finally {
    await api.stop();
  }
});
