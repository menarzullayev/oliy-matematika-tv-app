/**
 * Characterization of the admin content routes: tests, questions, options, test collections.
 * Every response of the scenario is recorded in golden/admin-content-a1.json (ids and dates replaced by
 * placeholders in order of appearance). The first run after a change must match the golden file exactly.
 * Re-record only on a deliberate behaviour change: ADMIN_CHAR_RECORD=1.
 */
import { test } from "vitest";
import assert from "node:assert";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi, login, prerequisitesMissing } from "./_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, "golden", "admin-content-a1.json");
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const DATE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g;

/** Replace ids and dates by placeholders, numbered in the order they first appear. */
function normalize(value) {
  const ids = new Map();
  const text = JSON.stringify(value).replace(UUID, (id) => {
    if (!ids.has(id)) ids.set(id, `<id${ids.size + 1}>`);
    return ids.get(id);
  });
  return JSON.parse(text.replace(DATE, "<date>"));
}

test("admin content A1: responses match the recorded behaviour", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9930, tag: "admin-a1" });
  const { BASE, prisma } = api;
  const log = [];
  const call = async (label, method, path, { H, body } = {}) => {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(H ?? {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* empty body */
    }
    log.push({ label, method, path, status: res.status, body: json });
    return json?.data;
  };
  try {
    const person = (id) => ({ id, first_name: "C", language_code: "uz" });
    await login(BASE, person(999420001));
    await prisma.user.update({ where: { telegramId: "999420001" }, data: { role: "admin" } });
    const { H: admin } = await login(BASE, person(999420001));
    await login(BASE, person(999420002));
    const { H: user } = await login(BASE, person(999420002));

    // ── tests ──
    const created = await call("create test", "POST", "/admin/tests", {
      H: admin,
      body: {
        moduleId: null,
        timeLimit: 15,
        tier: "standart",
        kind: "test",
        translations: [{ lang: "uz", title: "Test 1", description: "d" }],
        questions: [
          {
            translations: [{ lang: "uz", content: "Savol 1", explanation: "izoh" }],
            options: [
              { isCorrect: true, translations: [{ lang: "uz", text: "a" }] },
              { isCorrect: false, translations: [{ lang: "uz", text: "b" }] },
            ],
          },
        ],
      },
    });
    const testId = created.id;
    await call("create test (defaults)", "POST", "/admin/tests", {
      H: admin,
      body: { translations: [{ lang: "uz", title: "Test 2" }], questions: [] },
    });
    await call("list tests", "GET", "/admin/tests", { H: admin });
    await call("test detail", "GET", `/admin/tests/${testId}`, { H: admin });
    await call("test detail ru", "GET", `/admin/tests/${testId}?lang=ru`, { H: admin });
    await call("update test", "PATCH", `/admin/tests/${testId}`, {
      H: admin,
      body: { timeLimit: 10, isActive: false, passScore: 70, moduleId: null },
    });
    await call("test detail after update", "GET", `/admin/tests/${testId}`, { H: admin });

    // ── questions and options ──
    const q = await call("add question", "POST", `/admin/tests/${testId}/questions`, {
      H: admin,
      body: {
        type: "multi_choice",
        points: 2,
        translations: [{ lang: "uz", content: "Savol 2" }],
        options: [{ isCorrect: true, translations: [{ lang: "uz", text: "x" }] }],
      },
    });
    const questionId = q.id;
    await call("update question", "PATCH", `/admin/questions/${questionId}`, {
      H: admin,
      body: {
        points: 3,
        order: 5,
        translations: [{ lang: "uz", content: "Savol 2 yangi", explanation: null }],
      },
    });
    const opt = await call("add option", "POST", `/admin/questions/${questionId}/options`, {
      H: admin,
      body: { isCorrect: false, translations: [{ lang: "uz", text: "y" }] },
    });
    await call("update option", "PATCH", `/admin/options/${opt.id}`, {
      H: admin,
      body: { isCorrect: true, order: 4, translations: [{ lang: "uz", text: "y2" }] },
    });
    await call("delete option", "DELETE", `/admin/options/${opt.id}`, { H: admin });
    await call("detail after option delete", "GET", `/admin/tests/${testId}`, { H: admin });
    await call("delete question", "DELETE", `/admin/questions/${questionId}`, { H: admin });
    await call("detail after question delete", "GET", `/admin/tests/${testId}`, { H: admin });

    // ── collections ──
    const coll = await call("create collection", "POST", "/admin/test-collections", {
      H: admin,
      body: {
        order: 2,
        translations: [{ lang: "uz", title: "Yig'ma", description: "d" }],
        testIds: [testId],
      },
    });
    await call("list collections", "GET", "/admin/test-collections", { H: admin });
    await call("update collection tests", "PATCH", `/admin/test-collections/${coll.id}`, {
      H: admin,
      body: { order: 3, isActive: false, testIds: [] },
    });
    await call("list collections after update", "GET", "/admin/test-collections", { H: admin });
    await call("delete collection", "DELETE", `/admin/test-collections/${coll.id}`, { H: admin });
    await call("delete test", "DELETE", `/admin/tests/${testId}`, { H: admin });
    await call("list tests after delete", "GET", "/admin/tests", { H: admin });

    // ── errors: unknown ids ──
    await call("detail unknown test", "GET", "/admin/tests/00000000-0000-0000-0000-000000000000", {
      H: admin,
    });
    await call(
      "update unknown test",
      "PATCH",
      "/admin/tests/00000000-0000-0000-0000-000000000000",
      {
        H: admin,
        body: { timeLimit: 1 },
      },
    );
    await call(
      "add question unknown test",
      "POST",
      "/admin/tests/00000000-0000-0000-0000-000000000000/questions",
      {
        H: admin,
        body: { translations: [], options: [] },
      },
    );
    await call(
      "update unknown question",
      "PATCH",
      "/admin/questions/00000000-0000-0000-0000-000000000000",
      {
        H: admin,
        body: { points: 1 },
      },
    );
    await call(
      "delete unknown option",
      "DELETE",
      "/admin/options/00000000-0000-0000-0000-000000000000",
      { H: admin },
    );

    // ── who may call: no token, plain user ──
    for (const [label, method, path] of [
      ["no token list tests", "GET", "/admin/tests"],
      ["user list tests", "GET", "/admin/tests"],
      ["user create test", "POST", "/admin/tests"],
      ["user delete test", "DELETE", "/admin/tests/x"],
      ["user list collections", "GET", "/admin/test-collections"],
    ]) {
      await call(label, method, path, {
        H: label.startsWith("no token") ? {} : user,
        body: method === "POST" ? {} : undefined,
      });
    }

    const normalized = normalize(log);
    if (process.env.ADMIN_CHAR_RECORD === "1") {
      mkdirSync(dirname(GOLDEN), { recursive: true });
      writeFileSync(GOLDEN, JSON.stringify(normalized, null, 2) + "\n");
      assert.ok(normalized.length > 20, "recorded the scenario");
      return;
    }
    assert.ok(existsSync(GOLDEN), "golden file missing: record it with ADMIN_CHAR_RECORD=1");
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
    assert.deepEqual(normalized, golden);
  } finally {
    await api.stop();
  }
});
