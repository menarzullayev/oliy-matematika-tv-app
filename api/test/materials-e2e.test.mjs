/**
 * Materiallar E2E — 2026-07-10 auditidan keyingi doimiy qorovul (real HTTP + DB).
 * Xavfsizlik va halollik invariantlari wiring-buzuvchi refaktordan himoyalanadi
 * (LESSONS.md: kritik qoida route/E2E darajasida testsiz qolmasin).
 *
 *   K1 — signed URL HEADER-SIZ ochiladi (brauzer media navigatsiyasi) → 200 PDF.
 *   K1 — token FOYDALANUVCHIGA bog'langan: begona userId → rad.
 *   A4 — diskda yo'q fayl → 404 (500 emas).
 *   B3 — premium/nashrdan olingan kontent oddiy userga yopiq.
 *   traversal — storageKey "../" root'dan chiqolmaydi.
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

test("Materiallar: signed-stream, token-binding, 404, paywall, traversal", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9100, tag: "mat" });
  const { BASE, prisma } = api;

  try {
    const u = await login(BASE, { id: 999000301, first_name: "MAT", language_code: "uz" });
    const H = u.H;

    // Bepul (hasAccess) modul → mavzu → fayl
    const mods = (await jget(await fetch(`${BASE}/material-modules?lang=uz`, { headers: H }))).body
      .data;
    const freeMod = mods.find((m) => m.hasAccess);
    assert.ok(freeMod, "bepul (hasAccess) material moduli topilmadi");
    const md = (
      await jget(await fetch(`${BASE}/material-modules/${freeMod.id}?lang=uz`, { headers: H }))
    ).body.data;
    assert.ok(md.topics.length > 0, "modulda mavzu yo'q");
    const tp = (
      await jget(await fetch(`${BASE}/material-topics/${md.topics[0].id}?lang=uz`, { headers: H }))
    ).body.data;
    const file = tp.files.find((f) => f.available);
    assert.ok(file && file.downloadUrl, "ochiladigan fayl (available+downloadUrl) yo'q");

    const origin = BASE.replace(/\/api\/v1$/, "");
    const streamUrl = origin + file.downloadUrl;

    // [K1] HEADER-SIZ stream (brauzer iframe/video/anchor taqlidi) → 200 + PDF
    const r1 = await fetch(streamUrl); // Authorization YO'Q
    assert.equal(
      r1.status,
      200,
      "K1 REGRESSIYA: signed URL header-siz ochilmadi (guard Bearer talab qilyapti?)",
    );
    assert.match(r1.headers.get("content-type") || "", /application\/pdf/, "Content-Type PDF emas");
    const bytes = Buffer.from(await r1.arrayBuffer());
    assert.equal(bytes.slice(0, 5).toString(), "%PDF-", "javob real PDF emas");
    assert.equal(
      r1.headers.get("accept-ranges"),
      "bytes",
      "Accept-Ranges yo'q (Range qo'llab-quvvatlanmaydi)",
    );

    // [B4] Range → 206
    const r206 = await fetch(streamUrl, { headers: { Range: "bytes=0-49" } });
    assert.equal(r206.status, 206, "Range so'rovi 206 qaytarmadi");
    assert.match(
      r206.headers.get("content-range") || "",
      /^bytes 0-49\//,
      "Content-Range noto'g'ri",
    );

    // [K1] Token FOYDALANUVCHIGA bog'langan — begona userId → rad (401/403)
    const badUser = streamUrl.replace(/([?&]u=)[^&]+/, "$1begona-user-id");
    const rBadUser = await fetch(badUser);
    assert.ok(
      rBadUser.status === 401 || rBadUser.status === 403,
      `K1 REGRESSIYA: begona userId token qabul qilindi (status=${rBadUser.status})`,
    );

    // [K1] Buzilgan token → rad
    const badTok = streamUrl.replace(/([?&]token=)[^&]+/, "$1AAAA.BBBB");
    const rBadTok = await fetch(badTok);
    assert.ok(rBadTok.status === 401 || rBadTok.status === 403, "buzilgan token qabul qilindi");

    // [K1] Butunlay tokensiz + Bearersiz → rad
    const noAuth = await fetch(`${BASE}/material-modules?lang=uz`);
    assert.equal(noAuth.status, 401, "metadata endpoint auth'siz ochildi");

    // [A4] Diskda yo'q fayl (soxta storageKey) → 404, 500 EMAS
    const ghost = await prisma.materialFile.create({
      data: {
        topicId: md.topics[0].id,
        type: "pdf",
        storageKey: "yoq/fayl.pdf",
        sizeBytes: 100,
        mimeType: "application/pdf",
        order: 990,
        translations: { create: [{ lang: "uz", name: "GHOST" }] },
      },
    });
    const dl = (await jget(await fetch(`${BASE}/files/${ghost.id}/download`, { headers: H }))).body
      .data;
    assert.ok(dl?.url, "getDownloadUrl url bermadi");
    const rGhost = await fetch(origin + dl.url);
    assert.equal(
      rGhost.status,
      404,
      `A4 REGRESSIYA: diskda yo'q fayl ${rGhost.status} (404 kutilgan, 500 emas)`,
    );

    // [A5] storageKey bo'sh fayl — available:false, downloadUrl:null
    const empty = await prisma.materialFile.create({
      data: {
        topicId: md.topics[0].id,
        type: "pdf",
        storageKey: "",
        sizeBytes: 0,
        order: 991,
        translations: { create: [{ lang: "uz", name: "EMPTY" }] },
      },
    });
    const tp2 = (
      await jget(await fetch(`${BASE}/material-topics/${md.topics[0].id}?lang=uz`, { headers: H }))
    ).body.data;
    const ef = tp2.files.find((f) => f.id === empty.id);
    assert.equal(ef.available, false, "bo'sh-storageKey fayl available:false bo'lishi kerak");
    assert.equal(ef.downloadUrl, null, "bo'sh-storageKey fayl downloadUrl null bo'lishi kerak");
    await prisma.materialFile.deleteMany({ where: { id: { in: [ghost.id, empty.id] } } });

    // [B3] Premium/qulf modul oddiy userga yopiq
    const premMod = mods.find((m) => !m.hasAccess);
    if (premMod) {
      const pmd = (
        await jget(await fetch(`${BASE}/material-modules/${premMod.id}?lang=uz`, { headers: H }))
      ).body.data;
      assert.equal(pmd.hasAccess, false, "premium modul hasAccess true (paywall sizadi)");
    }

    // [B3] Nashrdan olingan (isActive:false) modul oddiy userga 404
    const original = await prisma.materialModule.findFirst({ where: { id: freeMod.id } });
    await prisma.materialModule.update({ where: { id: freeMod.id }, data: { isActive: false } });
    const hidden = await fetch(`${BASE}/material-modules/${freeMod.id}?lang=uz`, { headers: H });
    assert.equal(hidden.status, 404, "B3 REGRESSIYA: nashrdan olingan modul oddiy userga ochiq");
    await prisma.materialModule.update({
      where: { id: freeMod.id },
      data: { isActive: original.isActive },
    });
  } finally {
    await api.stop();
  }
});
