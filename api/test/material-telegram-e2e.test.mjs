/**
 * [gibrid] Material Telegram + kanal-gating E2E (real HTTP + DB). Invariantlar:
 *
 *   R1 — Admin Telegram file_id ro'yxatga oladi → deliverVia="telegram", gate="channel",
 *        storageKey bo'sh, telegramFileId saqlanadi.
 *   G1 — GATE: gate="channel" fayl NON-premium (kanal sozlanmagan → a'zo emas) userga
 *        YOPIQ (getTopic hasAccess=false; deliver → 403). PREMIUM userga OCHIQ (hasAccess=true).
 *        Ya'ni "kanal a'zosi YOKI premium".
 *
 * MUTATSIYA-TASDIQ: materials.service loadFileForUser'dagi gate tekshiruvini olib tashlansa
 * (har doim allow), G1 ning non-premium 403 qismi yiqiladi.
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const POST = (BASE, H) => (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);
const GET = (BASE, H) => (path) => fetch(`${BASE}${path}`, { headers: H }).then(jget);

test("material telegram: admin register + kanal-YOKI-premium gate", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9600, tag: "mattg" });
  const { BASE, prisma } = api;

  try {
    // Admin: login → prisma'da role=admin → qayta login (yangi token role=admin)
    await login(BASE, { id: 999000811, first_name: "MatAdmin", language_code: "uz" });
    await prisma.user.update({ where: { telegramId: "999000811" }, data: { role: "admin" } });
    const admin = await login(BASE, { id: 999000811, first_name: "MatAdmin", language_code: "uz" });
    const aget = GET(BASE, admin.H);
    const apost = POST(BASE, admin.H);

    // Bepul modul + topic (regular user ko'rishi uchun) — seed'dagi birinchi topic'ni "free" qilamiz
    const topic = await prisma.materialTopic.findFirst({
      where: { isDeleted: false },
      orderBy: { createdAt: "asc" },
    });
    assert.ok(topic, "material topic bor (seed)");
    await prisma.materialModule.update({
      where: { id: topic.moduleId },
      data: { tier: "free", isPremium: false, isDemo: false, isActive: true },
    });
    await prisma.materialTopic.update({ where: { id: topic.id }, data: { isActive: true } });

    // ─── R1: Admin Telegram video ro'yxatga oladi ───
    const reg = await apost(`/admin/materials/${topic.id}/register-telegram`, {
      type: "video",
      fileId: "BAACAgIAAxkBTEST_FAKE_FILE_ID_12345",
      gate: "channel",
      translations: [{ lang: "uz", name: "Test video darslik" }],
    });
    assert.equal(reg.status, 201, `register: ${JSON.stringify(reg.body)}`);
    const fileId = reg.body.data.id;
    assert.equal(reg.body.data.deliverVia, "telegram", "R1: deliverVia=telegram");
    assert.equal(reg.body.data.gate, "channel", "R1: gate=channel");

    const row = await prisma.materialFile.findUnique({ where: { id: fileId } });
    assert.equal(row.telegramFileId, "BAACAgIAAxkBTEST_FAKE_FILE_ID_12345", "R1: file_id saqlandi");
    assert.equal(row.storageKey, "", "R1: storageKey bo'sh (o'z serverimizda emas)");

    // Admin getTopic — fayl ko'rinadi, telegram, admin uchun ochiq
    const aTopic = await aget(`/material-topics/${topic.id}?lang=uz`);
    const aFile = aTopic.body.data.files.find((f) => f.id === fileId);
    assert.ok(aFile, "fayl topic'da");
    assert.equal(aFile.deliverVia, "telegram", "deliverVia klientga chiqadi");
    assert.equal(aFile.available, true, "telegram file_id → available");
    assert.equal(aFile.hasAccess, true, "admin uchun ochiq");

    // ─── G1: NON-premium regular user → YOPIQ ───
    const user = await login(BASE, { id: 999000812, first_name: "MatUser", language_code: "uz" });
    const uget = GET(BASE, user.H);
    const upost = POST(BASE, user.H);

    const uTopic = await uget(`/material-topics/${topic.id}?lang=uz`);
    assert.equal(uTopic.status, 200, "free topic non-premium'ga ko'rinadi");
    const uFile = uTopic.body.data.files.find((f) => f.id === fileId);
    assert.ok(uFile, "fayl ro'yxatda (metadata)");
    assert.equal(
      uFile.hasAccess,
      false,
      "G1: channel-gated fayl non-premium'ga YOPIQ (kanal sozlanmagan)",
    );

    const denied = await upost(`/files/${fileId}/deliver`);
    assert.equal(denied.status, 403, `G1: deliver non-premium → 403 (oldi: ${denied.status})`);

    // ─── G1: PREMIUM user → OCHIQ ───
    await prisma.user.update({ where: { telegramId: "999000812" }, data: { isPremium: true } });
    const uTopic2 = await uget(`/material-topics/${topic.id}?lang=uz`);
    const uFile2 = uTopic2.body.data.files.find((f) => f.id === fileId);
    assert.equal(
      uFile2.hasAccess,
      true,
      "G1: premium user channel-gated faylni ko'radi (premium YOKI kanal)",
    );
  } finally {
    await api.stop();
  }
});
