/** Admin receipt view: only admins get the uploaded bytes, and the bytes can never run as a page. */
import { test } from "vitest";
import assert from "node:assert";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { startApi, login, jget, apiDir, prerequisitesMissing } from "./_harness.mjs";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const HTML = Buffer.from("<!doctype html><script>alert(1)</script>");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

test("Admin receipt: same bytes for admins, refused for others, safe headers", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9920, tag: "receipt" });
  const { BASE, prisma } = api;
  try {
    const person = (id) => ({ id, first_name: "R", language_code: "uz" });
    const withRole = async (id, role) => {
      await login(BASE, person(id));
      await prisma.user.update({ where: { telegramId: String(id) }, data: { role } });
      return (await login(BASE, person(id))).H;
    };
    const admin = await withRole(999410001, "admin");
    const superadmin = await withRole(999410002, "superadmin");
    const { H: payer } = await login(BASE, person(999410003));
    const { H: stranger } = await login(BASE, person(999410004));

    const upload = async (file) => {
      const res = await fetch(`${BASE}/payment/requests`, {
        method: "POST",
        headers: { ...payer, "Content-Type": "application/json" },
        body: JSON.stringify({ tier: "standart", ...file }),
      }).then(jget);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.data.id;
    };
    const receipt = (id, H = {}) =>
      fetch(`${BASE}/admin/payment-requests/${id}/receipt`, { headers: H });

    const png = await upload({ base64: PNG.toString("base64"), ext: "png", mime: "image/png" });
    for (const H of [admin, superadmin]) {
      const res = await receipt(png, H);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
    }

    // nobody else, not even the user who sent it
    assert.equal((await receipt(png, stranger)).status, 403);
    assert.equal((await receipt(png, payer)).status, 403);
    assert.equal((await receipt(png)).status, 401);

    // the type comes from the bytes, never from what the uploader says
    const uploads = [
      [png, "image/png"],
      [
        await upload({ base64: HTML.toString("base64"), ext: "html", mime: "text/html" }),
        "application/octet-stream",
      ],
      [
        await upload({ base64: SVG.toString("base64"), ext: "svg", mime: "image/svg+xml" }),
        "application/octet-stream",
      ],
      [
        await upload({ base64: HTML.toString("base64"), ext: "png", mime: "image/png" }),
        "application/octet-stream",
      ],
    ];
    for (const [id, type] of uploads) {
      const res = await receipt(id, admin);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), type);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.match(res.headers.get("content-disposition"), /^attachment;/);
      assert.equal(res.headers.get("content-security-policy"), "default-src 'none'; sandbox");
      assert.equal(res.headers.get("cache-control"), "private, no-store");
    }

    // no such request, no receipt, file gone from storage
    assert.equal((await receipt("nope", admin)).status, 404);
    assert.equal((await receipt(await upload({}), admin)).status, 404);
    const { receiptStorageKey } = await prisma.paymentRequest.findUniqueOrThrow({
      where: { id: png },
    });
    rmSync(join(apiDir, "prisma", "e2e-storage", receiptStorageKey));
    assert.equal((await receipt(png, admin)).status, 404);
  } finally {
    await api.stop();
  }
});
