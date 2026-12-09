/** Solver E2E — REQ-001 (mock provayder; tashqi chaqiruv YO'Q). Auth, tana whitelist, rasm tekshiruvi, kvota. */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const PNG_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString(
  "base64",
);

const post = (BASE, H, body) =>
  fetch(`${BASE}/solver/solve`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(jget);

test("Solver: auth, whitelist, rasm turi, kvota, provayder o'chiq -> 503", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  process.env.SOLVER_PROVIDER = "mock";
  process.env.SOLVER_LIMIT_FREE = "2";
  const api = await startApi({ portBase: 9500, tag: "solver" });
  const { BASE } = api;
  try {
    const u = await login(BASE, { id: 999000500, first_name: "S", language_code: "uz" });
    const noauth = await fetch(`${BASE}/solver/solve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(noauth.status, 401);

    assert.equal(
      (await post(BASE, u.H, { imageBase64: PNG_B64, role: "admin" })).status,
      400,
      "ortiqcha maydon o'tdi",
    );
    assert.equal((await post(BASE, u.H, {})).status, 400);
    assert.equal(
      (await post(BASE, u.H, { imageBase64: Buffer.from("<svg onload=1>").toString("base64") }))
        .status,
      400,
      "SVG o'tdi",
    );
    assert.equal(
      (await post(BASE, u.H, { imageBase64: "A".repeat(20_000_000) })).status,
      413,
      "katta rasm o'tdi yoki 500 bo'ldi",
    );
    assert.equal(
      (await post(BASE, u.H, { imageBase64: "A".repeat(12_000_000) })).status,
      400,
      "8MB dan katta rasm o'tdi",
    );
    // yuqoridagi rad etilganlar kvotani yemasligi kerak
    const r1 = await post(BASE, u.H, { imageBase64: PNG_B64 });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    const d = r1.body.data ?? r1.body;
    assert.equal(d.status, "solved");
    assert.ok(d.solution.steps.length >= 2);
    assert.equal((await post(BASE, u.H, { imageBase64: PNG_B64 })).status, 201);
    const r3 = await post(BASE, u.H, { imageBase64: PNG_B64 });
    assert.equal(r3.status, 429, "free kvota (2) oshib ketdi");

    // boshqa foydalanuvchining kvotasi alohida
    const u2 = await login(BASE, { id: 999000501, first_name: "S2", language_code: "uz" });
    assert.equal((await post(BASE, u2.H, { imageBase64: PNG_B64 })).status, 201);
  } finally {
    await api.stop();
  }

  // provayder sozlanmagan -> 503, kvota sarflanmaydi
  delete process.env.SOLVER_PROVIDER;
  const api2 = await startApi({ portBase: 9510, tag: "solver-off" });
  try {
    const u = await login(api2.BASE, { id: 999000502, first_name: "S3", language_code: "uz" });
    for (let i = 0; i < 4; i++) {
      assert.equal(
        (await post(api2.BASE, u.H, { imageBase64: PNG_B64 })).status,
        503,
        `urinish ${i}`,
      );
    }
  } finally {
    await api2.stop();
  }
});
