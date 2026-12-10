/**
 * Characterization of the admin announcements (CRUD) and the analytics overview.
 * Responses are recorded in golden/admin-c.json (ids and dates replaced by placeholders). The run must match exactly.
 * Re-record only on a deliberate change: ADMIN_CHAR_RECORD=1.
 */
import { test } from "vitest";
import assert from "node:assert";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi, login, prerequisitesMissing } from "./_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, "golden", "admin-c.json");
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

test("admin C: announcements and analytics match the recorded behaviour", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9960, tag: "admin-c" });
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
    await login(BASE, person(999460001));
    await prisma.user.update({ where: { telegramId: "999460001" }, data: { role: "admin" } });
    const { H: admin } = await login(BASE, person(999460001));
    const { H: user } = await login(BASE, person(999460002));

    await call("analytics before", "GET", "/admin/analytics", { H: admin });

    const first = await call("create announcement", "POST", "/admin/announcements", {
      H: admin,
      body: {
        order: 2,
        isActive: false,
        startsAt: "2026-01-01T00:00:00Z",
        endsAt: null,
        translations: [{ lang: "uz", title: "E1", body: "b" }],
      },
    });
    await call("create announcement (defaults)", "POST", "/admin/announcements", {
      H: admin,
      body: {
        translations: [
          { lang: "uz", title: "E2" },
          { lang: "ru", title: "Е2", body: "тело" },
        ],
      },
    });
    await call("list announcements", "GET", "/admin/announcements", { H: admin });
    await call("update announcement", "PATCH", `/admin/announcements/${first.id}`, {
      H: admin,
      body: {
        order: 5,
        isActive: true,
        startsAt: null,
        endsAt: "2027-01-01T00:00:00Z",
        translations: [{ lang: "uz", title: "E1x", body: null }],
      },
    });
    await call("update announcement: add a language", "PATCH", `/admin/announcements/${first.id}`, {
      H: admin,
      body: { translations: [{ lang: "ru", title: "Е1", body: "т" }] },
    });
    await call("update announcement: empty body", "PATCH", `/admin/announcements/${first.id}`, {
      H: admin,
      body: {},
    });
    await call("list announcements after update", "GET", "/admin/announcements", { H: admin });
    await call("delete announcement", "DELETE", `/admin/announcements/${first.id}`, { H: admin });
    await call("update deleted announcement", "PATCH", `/admin/announcements/${first.id}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete deleted announcement", "DELETE", `/admin/announcements/${first.id}`, {
      H: admin,
    });
    await call("update unknown announcement", "PATCH", `/admin/announcements/${UNKNOWN}`, {
      H: admin,
      body: { order: 1 },
    });
    await call("delete unknown announcement", "DELETE", `/admin/announcements/${UNKNOWN}`, {
      H: admin,
    });
    await call("list announcements at the end", "GET", "/admin/announcements", { H: admin });

    await call("analytics after", "GET", "/admin/analytics", { H: admin });

    await call("user reads analytics", "GET", "/admin/analytics", { H: user });
    await call("user creates announcement", "POST", "/admin/announcements", { H: user, body: {} });
    await call("user deletes announcement", "DELETE", `/admin/announcements/${UNKNOWN}`, {
      H: user,
    });
    await call("no token reads announcements", "GET", "/admin/announcements", {});

    const normalized = normalize(log);
    if (process.env.ADMIN_CHAR_RECORD === "1") {
      mkdirSync(dirname(GOLDEN), { recursive: true });
      writeFileSync(GOLDEN, JSON.stringify(normalized, null, 2) + "\n");
      assert.ok(normalized.length > 15, "recorded the scenario");
      return;
    }
    assert.ok(existsSync(GOLDEN), "golden file missing: record it with ADMIN_CHAR_RECORD=1");
    assert.deepEqual(normalized, JSON.parse(readFileSync(GOLDEN, "utf8")));
  } finally {
    await api.stop();
  }
});
