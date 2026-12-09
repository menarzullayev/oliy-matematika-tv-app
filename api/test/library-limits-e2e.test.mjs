/** Library limits E2E (REQ-006): daily limit, duplicate, parallel identical suggest, parallel limit boundary. */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

const problem = (i) => ({
  topic: "Algebra",
  statement: `masala raqam ${i}: x^2 + ${i}x = 0 tenglamani yeching`,
  steps: ["x(x + k) = 0", "ildizlar: 0 va -k"],
  finalAnswer: `x=0, x=-${i}`,
});

test("Library: kunlik limit, takror, parallel bir xil va parallel limit chegarasi", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9820, tag: "library-limits" });
  const { BASE } = api;
  try {
    const user = async (id) =>
      send(BASE, (await login(BASE, { id, first_name: "U", language_code: "uz" })).H);
    const U1 = await user(999000900);
    const U2 = await user(999000901);
    const U3 = await user(999000902);

    // 1) kunlik limit: 10 ta muvaffaqiyatli, 11-chisi 429
    for (let i = 1; i <= 10; i++) {
      const r = await U1("POST", "/library/problems", problem(i));
      assert.equal(r.status, 201, `taklif ${i}: ${JSON.stringify(r.body)}`);
    }
    assert.equal(
      (await U1("POST", "/library/problems", problem(11))).status,
      429,
      "limit ishlamadi",
    );

    // 2) takror: bir xil statement qayta -> 409 (limit hali tugamagan U2 uchun)
    const dup = problem(50); // a statement U1 has not sent, so U2's first post is new
    assert.equal((await U2("POST", "/library/problems", dup)).status, 201);
    assert.equal((await U2("POST", "/library/problems", dup)).status, 409, "takror 409 emas");

    // 3) parallel bir xil taklif, ikki foydalanuvchi: aynan bittasi yaratiladi
    const same = problem(500);
    const [a, b] = await Promise.all([
      U3("POST", "/library/problems", same),
      U2("POST", "/library/problems", same),
    ]);
    assert.deepEqual(
      [a.status, b.status].sort(),
      [201, 409],
      `parallel bir xil: ${a.status}, ${b.status}`,
    );
    const rows = await api.prisma.libraryProblem.count({ where: { statement: same.statement } });
    assert.equal(rows, 1, "parallel bir xil taklif ikki qator yaratdi");

    // 4) limit chegarasi parallel: 8 ta bor, 5 ta parallel -> aniq 2 ta 201, 3 ta 429
    const L = await user(999000903);
    for (let i = 1; i <= 8; i++) {
      assert.equal((await L("POST", "/library/problems", problem(600 + i))).status, 201);
    }
    const batch = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => L("POST", "/library/problems", problem(700 + i))),
    );
    const codes = batch.map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 201, 429, 429, 429], `parallel limit: ${codes.join(",")}`);
  } finally {
    await api.stop();
  }
});
