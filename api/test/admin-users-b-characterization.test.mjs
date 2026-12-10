/**
 * Characterization of the admin user routes: list, and update of role, isPremium and isBlocked, including who may
 * change whom (admin against superadmin, self). Responses are recorded in golden/admin-users-b.json (ids and dates
 * replaced by placeholders). The run must match exactly. Re-record only on a deliberate change: ADMIN_CHAR_RECORD=1.
 * MONEY-12 (manual isPremium) stays as it is: these tests pin the current behaviour.
 */
import { test } from "vitest";
import assert from "node:assert";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi, login, prerequisitesMissing } from "./_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, "golden", "admin-users-b.json");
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

test("admin users B: responses match the recorded behaviour", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9950, tag: "admin-b" });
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
    // Users are created by login; roles are set in the database, and a fresh login issues a token with that role.
    const person = (id) => ({ id, first_name: "B", language_code: "uz" });
    const withRole = async (telegramId, role) => {
      await login(BASE, person(telegramId));
      if (role !== "user")
        await prisma.user.update({ where: { telegramId: String(telegramId) }, data: { role } });
      return (await login(BASE, person(telegramId))).H;
    };
    const admin = await withRole(999440001, "admin");
    const superadmin = await withRole(999440002, "superadmin");
    const { H: plain } = await login(BASE, person(999440003));
    await login(BASE, person(999440010)); // target: plain user
    await login(BASE, person(999440011)); // target: plain user
    // targets need a row only; the login route allows 10 calls a minute, so no second login for them
    await login(BASE, person(999440020));
    await prisma.user.update({ where: { telegramId: "999440020" }, data: { role: "superadmin" } });
    await login(BASE, person(999440030));
    await prisma.user.update({ where: { telegramId: "999440030" }, data: { role: "admin" } });
    const u1 = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999440010" } });
    const u2 = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999440011" } });
    const sup2 = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999440020" } });
    const adm2 = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999440030" } });
    const self = await prisma.user.findUniqueOrThrow({ where: { telegramId: "999440001" } });

    // ── list ──
    await call("list users", "GET", "/admin/users", { H: admin });
    await call("list users by role", "GET", "/admin/users?role=superadmin", { H: admin });
    await call("search users", "GET", "/admin/users?search=99944001", { H: admin });
    await call("page 2 of size 1", "GET", "/admin/users?page=2&pageSize=1", { H: admin });
    await call("page 0 and size 500 are clamped", "GET", "/admin/users?page=0&pageSize=500", {
      H: admin,
    });
    await call("page beyond the end", "GET", "/admin/users?page=99", { H: admin });

    // ── admin: flags on plain users ──
    await call("admin sets isPremium", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { isPremium: true },
    });
    await call("admin sets isBlocked", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { isBlocked: true },
    });
    await call("admin clears isBlocked", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { isBlocked: false },
    });
    await call("admin sends null flags", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { isPremium: null, isBlocked: null },
    });
    await call("admin sends an empty body", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: {},
    });
    await call("admin sends role as empty string", "PATCH", `/admin/users/${u2.id}`, {
      H: admin,
      body: { role: "" },
    });

    // ── admin: role change is refused, whatever the target ──
    await call("admin sets role admin", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { role: "admin" },
    });
    await call("admin sets role superadmin", "PATCH", `/admin/users/${u1.id}`, {
      H: admin,
      body: { role: "superadmin", isPremium: true },
    });

    // ── admin against superadmin and admin targets: flags are not restricted by the target's role ──
    await call("admin blocks a superadmin", "PATCH", `/admin/users/${sup2.id}`, {
      H: admin,
      body: { isBlocked: true },
    });
    await call("admin sets isPremium on another admin", "PATCH", `/admin/users/${adm2.id}`, {
      H: admin,
      body: { isPremium: true },
    });
    await call("admin blocks itself", "PATCH", `/admin/users/${self.id}`, {
      H: admin,
      body: { isBlocked: true },
    });
    await call("admin clears own block", "PATCH", `/admin/users/${self.id}`, {
      H: admin,
      body: { isBlocked: false },
    });

    // ── superadmin: may change roles ──
    await call("superadmin sets role admin", "PATCH", `/admin/users/${u2.id}`, {
      H: superadmin,
      body: { role: "admin" },
    });
    await call("superadmin demotes a superadmin", "PATCH", `/admin/users/${sup2.id}`, {
      H: superadmin,
      body: { role: "user" },
    });
    await call("superadmin demotes an admin to user", "PATCH", `/admin/users/${adm2.id}`, {
      H: superadmin,
      body: { role: "user", isBlocked: false },
    });
    await call("superadmin sets role and flags", "PATCH", `/admin/users/${u1.id}`, {
      H: superadmin,
      body: { role: "admin", isPremium: false, isBlocked: true },
    });
    await call("superadmin sets an unknown role", "PATCH", `/admin/users/${u1.id}`, {
      H: superadmin,
      body: { role: "wizard" },
    });
    await call("superadmin on unknown user", "PATCH", `/admin/users/${UNKNOWN}`, {
      H: superadmin,
      body: { role: "admin" },
    });
    await call("admin on unknown user with role", "PATCH", `/admin/users/${UNKNOWN}`, {
      H: admin,
      body: { role: "admin" },
    });

    // ── refused for plain users and without a token ──
    await call("plain user lists users", "GET", "/admin/users", { H: plain });
    await call("plain user updates a user", "PATCH", `/admin/users/${u1.id}`, {
      H: plain,
      body: { isBlocked: true },
    });
    await call("no token lists users", "GET", "/admin/users", {});
    await call("no token updates a user", "PATCH", `/admin/users/${u1.id}`, {
      body: { isBlocked: true },
    });

    // final state of the touched rows
    await call("list users at the end", "GET", "/admin/users", { H: admin });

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
