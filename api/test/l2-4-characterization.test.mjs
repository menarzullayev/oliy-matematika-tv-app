/**
 * L2-4 characterization (materials): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server; responses are checked by their complete key set.
 * The channel gate is off in the test environment (no MATERIALS_CHANNEL_ID), so gate="channel" is not used here.
 */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const keys = (o) => Object.keys(o).sort();
const d = (r) => r.body.data;
const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

async function adminOf(BASE, prisma, id) {
  await login(BASE, { id, first_name: "Adm", language_code: "uz" });
  await prisma.user.updateMany({ where: { telegramId: String(id) }, data: { role: "admin" } });
  return send(BASE, (await login(BASE, { id, first_name: "Adm", language_code: "uz" })).H);
}

test("L2-4 characterization: materials", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10370, tag: "l24mat" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999370001);
    const ulog = await login(BASE, { id: 999370002, first_name: "U", language_code: "uz" });
    const U = send(BASE, ulog.H);
    const P = send(
      BASE,
      (await login(BASE, { id: 999370003, first_name: "P", language_code: "uz" })).H,
    );
    await prisma.user.updateMany({ where: { telegramId: "999370003" }, data: { isPremium: true } });

    assert.equal((await fetch(`${BASE}/material-modules`)).status, 401, "MAT-1 auth required");
    assert.equal(
      (await U("POST", "/admin/material-modules", { category: "x", translations: [] })).status,
      403,
      "MAT-9 admin only",
    );

    const free = await admin("POST", "/admin/material-modules", {
      category: "algebra",
      tier: "free",
      order: 1,
      translations: [{ lang: "uz", name: "Bepul modul", description: "Tavsif" }],
      topics: [{ order: 1, translations: [{ lang: "uz", name: "Mavzu 1" }] }],
    });
    assert.equal(free.status, 201);
    assert.deepEqual(keys(d(free)), ["id", "topicsCount"], "MAT-8 create module key set");
    const paid = d(
      await admin("POST", "/admin/material-modules", {
        category: "algebra",
        tier: "standart",
        order: 2,
        translations: [{ lang: "uz", name: "Premium modul" }],
      }),
    );
    const topic = d(
      await admin("POST", `/admin/material-modules/${d(free).id}/topics`, {
        order: 1,
        translations: [{ lang: "uz", name: "Mavzu 2" }],
      }),
    );
    assert.deepEqual(keys(topic), ["id", "moduleId"], "MAT-8 create topic key set");
    const topicId = (
      await prisma.materialTopic.findFirst({
        where: { moduleId: d(free).id, order: 1 },
        orderBy: { createdAt: "asc" },
      })
    ).id;

    const up = await admin("POST", `/admin/materials/${topicId}/upload`, {
      type: "pdf",
      order: 1,
      mime: "application/pdf",
      base64: Buffer.from("%PDF-1.4 test").toString("base64"),
      translations: [{ lang: "uz", name: "Konspekt" }],
    });
    assert.equal(up.status, 201, "MAT-8 upload");
    assert.deepEqual(
      keys(d(up)),
      ["id", "sizeBytes", "storageKey", "topicId", "type"],
      "MAT-8 upload key set",
    );
    const fileId = d(up).id;
    const premTopic = await admin("POST", `/admin/material-modules/${paid.id}/topics`, {
      order: 1,
      translations: [{ lang: "uz", name: "Premium mavzu" }],
    });
    const premTopicId = d(premTopic).id;
    const premUp = await admin("POST", `/admin/materials/${premTopicId}/upload`, {
      type: "pdf",
      order: 1,
      mime: "application/pdf",
      base64: Buffer.from("%PDF-1.4 premium").toString("base64"),
      translations: [{ lang: "uz", name: "Premium konspekt" }],
    });
    const premFileId = d(premUp).id;

    const list = d(await U("GET", "/material-modules"));
    const item = list.find((m) => m.id === d(free).id);
    assert.deepEqual(
      keys(item),
      [
        "category",
        "description",
        "filesCount",
        "hasAccess",
        "id",
        "isDemo",
        "isPremium",
        "name",
        "tier",
        "topicsCount",
      ],
      "MAT-2 list key set",
    );
    assert.equal(item.hasAccess, true, "MAT-2 free module open");
    assert.equal(item.filesCount, 1, "MAT-2 files counted");
    assert.equal(
      list.find((m) => m.id === paid.id).hasAccess,
      false,
      "MAT-2 premium module closed for a user",
    );
    assert.equal(
      d(await P("GET", "/material-modules")).find((m) => m.id === paid.id).hasAccess,
      true,
      "MAT-2 premium user",
    );

    const mod = d(await U("GET", `/material-modules/${d(free).id}`));
    assert.deepEqual(
      keys(mod),
      [
        "category",
        "description",
        "hasAccess",
        "id",
        "isDemo",
        "isPremium",
        "name",
        "tier",
        "topics",
        "topicsCount",
      ],
      "MAT-3 module detail key set",
    );
    assert.deepEqual(
      keys(mod.topics[0]),
      ["filesCount", "id", "name", "order"],
      "MAT-3 topic item key set",
    );

    const t1 = d(await U("GET", `/material-topics/${topicId}`));
    assert.deepEqual(
      keys(t1),
      ["files", "hasAccess", "id", "moduleId", "name", "order"],
      "MAT-4 topic key set",
    );
    assert.deepEqual(
      keys(t1.files[0]),
      [
        "available",
        "deliverVia",
        "downloadUrl",
        "gate",
        "hasAccess",
        "id",
        "name",
        "order",
        "sizeBytes",
        "type",
      ],
      "MAT-4 file key set",
    );
    assert.equal(t1.files[0].available, true);
    assert.equal(typeof t1.files[0].downloadUrl, "string", "MAT-4 signed URL for an open file");

    const pt = d(await U("GET", `/material-topics/${premTopicId}`));
    assert.equal(pt.files[0].hasAccess, false, "MAT-5 premium file closed");
    assert.equal(pt.files[0].downloadUrl, null, "MAT-5 no URL for a closed file");
    assert.equal((await U("GET", `/material-topics/${premTopicId}`)).status, 200);

    const dl = await U("GET", `/files/${fileId}/download`);
    assert.equal(dl.status, 200, "MAT-6 download as JSON");
    assert.deepEqual(
      keys(d(dl)),
      ["expiresIn", "fileId", "sizeBytes", "type", "url"],
      "MAT-6 download key set",
    );
    assert.equal(d(dl).fileId, fileId);
    assert.equal(dl.body.status_code, 200);
    const forbidden = await U("GET", `/files/${premFileId}/download`);
    assert.equal(
      forbidden.status >= 400 ? forbidden.status : 0,
      forbidden.status,
      "MAT-7 premium download refused",
    );
    assert.notEqual(forbidden.status, 200, "MAT-7 premium download is not 200");

    const adm = d(await admin("GET", "/admin/material-modules"));
    const arow = adm.find((m) => m.id === d(free).id);
    assert.deepEqual(
      keys(arow),
      ["category", "id", "isDemo", "isPremium", "name", "tier", "topicsCount"],
      "MAT-8 admin list key set",
    );

    // MAT-10 inactive module is hidden from users and shown to admins
    const patch = await admin("PATCH", `/admin/material-modules/${paid.id}`, { isActive: false });
    assert.equal(patch.status, 200);
    assert.equal(
      (await P("GET", `/material-modules/${paid.id}`)).status,
      404,
      "MAT-10 inactive hidden from a user",
    );
    assert.equal(
      (await admin("GET", `/material-modules/${paid.id}`)).status,
      200,
      "MAT-10 admin sees it",
    );

    // MAT-11 module soft delete cascades to topics and files
    const del = await admin("DELETE", `/admin/material-modules/${d(free).id}`);
    assert.equal(del.status, 200);
    assert.deepEqual(keys(d(del)), ["deleted", "id"], "MAT-11 delete key set");
    assert.equal(
      (await U("GET", `/material-modules/${d(free).id}`)).status,
      404,
      "MAT-11 module gone for users",
    );
    const fileRow = await prisma.materialFile.findUnique({ where: { id: fileId } });
    assert.equal(fileRow.isDeleted, true, "MAT-11 cascade marks the file deleted");
  } finally {
    await api.stop();
  }
});
