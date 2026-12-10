/**
 * Characterization of the admin content routes: simulators and situations, courses and lessons, modules and topics.
 * Every response is recorded in golden/admin-content-a2.json (ids and dates replaced by placeholders in order of
 * appearance). The run must match the golden file exactly. Re-record only on a deliberate change: ADMIN_CHAR_RECORD=1.
 */
import { test } from "vitest";
import assert from "node:assert";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi, login, prerequisitesMissing } from "./_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, "golden", "admin-content-a2.json");
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const DATE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g;
const UNKNOWN = "00000000-0000-0000-0000-000000000000";

/** Replace ids and dates by placeholders, numbered in the order they first appear. */
function normalize(value) {
  const ids = new Map();
  const text = JSON.stringify(value).replace(UUID, (id) => {
    if (!ids.has(id)) ids.set(id, `<id${ids.size + 1}>`);
    return ids.get(id);
  });
  return JSON.parse(text.replace(DATE, "<date>"));
}

test("admin content A2: responses match the recorded behaviour", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9940, tag: "admin-a2" });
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
    await login(BASE, person(999430001));
    await prisma.user.update({ where: { telegramId: "999430001" }, data: { role: "admin" } });
    const { H: admin } = await login(BASE, person(999430001));
    await login(BASE, person(999430002));
    const { H: user } = await login(BASE, person(999430002));

    // ── simulators and situations ──
    const sim = await call("create simulator", "POST", "/admin/simulators", {
      H: admin,
      body: {
        moduleId: null,
        order: 3,
        tier: "free",
        isDemo: true,
        passPercent: 55,
        color: "#ffffff",
        stats: [{ key: "a", label: "A", color: "red", initial: 5 }],
        ranks: [{ min: 0, name: "R", emoji: "x", desc: "d" }],
        translations: [{ lang: "uz", name: "Sim", introText: "i", description: "d" }],
        situations: [
          {
            order: 1,
            translations: [{ lang: "uz", content: "S1" }],
            choices: [
              { order: 1, statEffects: { a: 1 }, translations: [{ lang: "uz", text: "c1" }] },
              { translations: [{ lang: "uz", text: "c2" }] },
            ],
          },
        ],
      },
    });
    await call("create simulator (defaults)", "POST", "/admin/simulators", {
      H: admin,
      body: { translations: [{ lang: "uz", name: "Sim 2" }] },
    });
    await call("list simulators", "GET", "/admin/simulators", { H: admin });
    await call("simulator detail", "GET", `/admin/simulators/${sim.id}/detail`, { H: admin });
    await call("simulator detail ru", "GET", `/admin/simulators/${sim.id}/detail?lang=ru`, {
      H: admin,
    });
    await call("update simulator", "PATCH", `/admin/simulators/${sim.id}`, {
      H: admin,
      body: { passPercent: 70, stats: [], isActive: false, color: null },
    });
    await call("update simulator ranks", "PATCH", `/admin/simulators/${sim.id}`, {
      H: admin,
      body: { ranks: [{ min: 1, name: "Q" }] },
    });
    const sit = await call("add situation", "POST", `/admin/simulators/${sim.id}/situations`, {
      H: admin,
      body: {
        translations: [{ lang: "uz", content: "S2" }],
        choices: [
          { statEffects: { a: -1 }, translations: [{ lang: "uz", text: "x" }] },
          { translations: [{ lang: "uz", text: "y" }] },
        ],
      },
    });
    await call("add situation with one choice", "POST", `/admin/simulators/${sim.id}/situations`, {
      H: admin,
      body: { translations: [{ lang: "uz", content: "S3" }], choices: [{ translations: [] }] },
    });
    await call(
      "add situation to unknown simulator",
      "POST",
      `/admin/simulators/${UNKNOWN}/situations`,
      {
        H: admin,
        body: { translations: [], choices: [{ translations: [] }, { translations: [] }] },
      },
    );
    await call("detail after situation", "GET", `/admin/simulators/${sim.id}/detail`, { H: admin });
    await call("delete situation", "DELETE", `/admin/situations/${sit.id}`, { H: admin });
    await call("delete unknown situation", "DELETE", `/admin/situations/${UNKNOWN}`, { H: admin });
    await call("delete simulator", "DELETE", `/admin/simulators/${sim.id}`, { H: admin });
    await call("list simulators after delete", "GET", "/admin/simulators", { H: admin });
    await call("update unknown simulator", "PATCH", `/admin/simulators/${UNKNOWN}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete unknown simulator", "DELETE", `/admin/simulators/${UNKNOWN}`, { H: admin });
    await call("detail unknown simulator", "GET", `/admin/simulators/${UNKNOWN}/detail`, {
      H: admin,
    });

    // ── courses and lessons ──
    const course = await call("create course", "POST", "/admin/courses", {
      H: admin,
      body: {
        moduleId: null,
        category: "algebra",
        order: 1,
        tier: "free",
        isPremium: false,
        isDemo: true,
        translations: [{ lang: "uz", title: "K", description: "d" }],
        lessons: [{ tier: "free", translations: [{ lang: "uz", title: "L1", body: "b" }] }],
      },
    });
    await call("create course (defaults)", "POST", "/admin/courses", {
      H: admin,
      body: {
        category: "geo",
        translations: [{ lang: "uz", title: "K2", description: null }],
        lessons: [],
      },
    });
    await call("list courses", "GET", "/admin/courses", { H: admin });
    await call("update course", "PATCH", `/admin/courses/${course.id}`, {
      H: admin,
      body: { category: "geo", isPremium: true, order: 4 },
    });
    const lesson = await call("add lesson", "POST", `/admin/courses/${course.id}/lessons`, {
      H: admin,
      body: {
        order: 2,
        tier: "premium",
        translations: [{ lang: "uz", title: "L2", body: "b2", stepsJson: "[]" }],
      },
    });
    await call("update lesson", "PATCH", `/admin/lessons/${lesson.id}`, {
      H: admin,
      body: { order: 5, tier: "free", translations: [{ lang: "uz", title: "L2x", body: "bx" }] },
    });
    await call("update lesson translation with steps", "PATCH", `/admin/lessons/${lesson.id}`, {
      H: admin,
      body: { translations: [{ lang: "ru", title: "L2r", body: "br", stepsJson: "[1]" }] },
    });
    await call("add lesson to unknown course", "POST", `/admin/courses/${UNKNOWN}/lessons`, {
      H: admin,
      body: { translations: [] },
    });
    await call("update unknown lesson", "PATCH", `/admin/lessons/${UNKNOWN}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete lesson", "DELETE", `/admin/lessons/${lesson.id}`, { H: admin });
    await call("delete unknown lesson", "DELETE", `/admin/lessons/${UNKNOWN}`, { H: admin });
    await call("update unknown course", "PATCH", `/admin/courses/${UNKNOWN}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete course", "DELETE", `/admin/courses/${course.id}`, { H: admin });
    await call("delete unknown course", "DELETE", `/admin/courses/${UNKNOWN}`, { H: admin });
    await call("list courses after delete", "GET", "/admin/courses", { H: admin });

    // ── modules and topics ──
    const modules = await call("list modules", "GET", "/admin/modules", { H: admin });
    const moduleId = modules[0].id;
    const topic = await call("create topic", "POST", "/admin/topics", {
      H: admin,
      body: { moduleId, order: 1, translations: [{ lang: "uz", name: "Mavzu" }] },
    });
    await call("create topic (defaults)", "POST", "/admin/topics", {
      H: admin,
      body: { moduleId, translations: [{ lang: "ru", name: "Тема" }] },
    });
    await call("create topic in unknown module", "POST", "/admin/topics", {
      H: admin,
      body: { moduleId: UNKNOWN, translations: [] },
    });
    await call("list topics", "GET", "/admin/topics", { H: admin });
    await call("list topics of module", "GET", `/admin/topics?moduleId=${moduleId}`, { H: admin });
    await call("update topic", "PATCH", `/admin/topics/${topic.id}`, {
      H: admin,
      body: { order: 9, isActive: false, translations: [{ lang: "uz", name: "Mavzu 2" }] },
    });
    await call("update unknown topic", "PATCH", `/admin/topics/${UNKNOWN}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete topic", "DELETE", `/admin/topics/${topic.id}`, { H: admin });
    await call("delete unknown topic", "DELETE", `/admin/topics/${UNKNOWN}`, { H: admin });
    await call("list topics after delete", "GET", `/admin/topics?moduleId=${moduleId}`, {
      H: admin,
    });

    // ── who may call ──
    await call("user list simulators", "GET", "/admin/simulators", { H: user });
    await call("user create course", "POST", "/admin/courses", { H: user, body: {} });
    await call("user delete topic", "DELETE", `/admin/topics/${UNKNOWN}`, { H: user });
    await call("no token list courses", "GET", "/admin/courses", {});

    const normalized = normalize(log);
    if (process.env.ADMIN_CHAR_RECORD === "1") {
      mkdirSync(dirname(GOLDEN), { recursive: true });
      writeFileSync(GOLDEN, JSON.stringify(normalized, null, 2) + "\n");
      assert.ok(normalized.length > 20, "recorded the scenario");
      return;
    }
    assert.ok(existsSync(GOLDEN), "golden file missing: record it with ADMIN_CHAR_RECORD=1");
    assert.deepEqual(normalized, JSON.parse(readFileSync(GOLDEN, "utf8")));
  } finally {
    await api.stop();
  }
});
