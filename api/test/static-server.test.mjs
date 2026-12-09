/** static-server.cjs: private ops yo'li o'chiq, yo'l chegarasi, buzuq URL — DEF-018. Haqiqiy server jarayoni. */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { apiDir } from "./_harness.mjs";

const appDir = join(apiDir, "..");
const dist = join(appDir, "webapp", "dist");
const sibling = join(appDir, "webapp", "dist-secret"); // ".../dist" prefiksiga mos keladigan QARINDOSH katalog
let proc;
let base;

const freePort = () =>
  new Promise((res) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
const get = (path) =>
  new Promise((resolve) => {
    import("node:http").then(({ request }) => {
      const r = request(
        { host: "127.0.0.1", port: Number(new URL(base).port), path, method: "GET" },
        (rs) => {
          let b = "";
          rs.on("data", (d) => (b += d));
          rs.on("end", () => resolve({ status: rs.statusCode, body: b }));
        },
      );
      r.on("error", (e) => resolve({ status: 0, body: String(e) }));
      r.end();
    });
  });

beforeAll(async () => {
  if (!existsSync(join(dist, "index.html")))
    throw new Error("webapp/dist yo'q — avval webapp build");
  mkdirSync(sibling, { recursive: true });
  writeFileSync(join(sibling, "secret.txt"), "TOP-SECRET-SIBLING");
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [join(appDir, "scripts", "static-server.cjs")], {
    env: { ...process.env, STATIC_PORT: String(port), STATIC_USAGE_ROOT: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 40; i++) {
    if ((await get("/")).status === 200) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("static server ko'tarilmadi");
});
afterAll(() => {
  proc?.kill();
  rmSync(sibling, { recursive: true, force: true });
});

test("asosiy sahifa va SPA fallback ishlaydi", async () => {
  const r = await get("/");
  assert.equal(r.status, 200);
  assert.ok(r.body.includes("<title>Oliy Matematika TV</title>"));
  assert.equal((await get("/nomalum/yoq")).status, 200, "SPA fallback");
});

test("DEF-018: privat usage dashboard yo'li standartda O'CHIQ (SPA ko'rsatiladi, fayl emas)", async () => {
  const r = await get("/usage-f18f38e9f8/");
  assert.equal(r.status, 200);
  assert.ok(
    r.body.includes('<div id="root">') || r.body.includes("Oliy Matematika"),
    "usage mazmuni oshkor bo'ldi yoki SPA emas",
  );
  assert.ok(
    !/usage|claude/i.test(r.body.replace(/<script[\s\S]*?<\/script>/g, "").slice(0, 2000)) ||
      r.body.includes("Oliy Matematika"),
  );
});

test("yo'l chegarasi: qarindosh katalog (dist-secret) va ../ ochilmaydi", async () => {
  for (const p of [
    "/../dist-secret/secret.txt",
    "/%2e%2e/dist-secret/secret.txt",
    "/..%2fdist-secret%2fsecret.txt",
    "/assets/../../dist-secret/secret.txt",
  ]) {
    const r = await get(p);
    assert.ok(!r.body.includes("TOP-SECRET-SIBLING"), `sizib chiqdi: ${p}`);
  }
});

test("buzuq URL (noto'g'ri %-ketma-ketlik) serverni YIQITMAYDI", async () => {
  const r = await get("/%E0%A4%A");
  assert.equal(r.status, 400);
  assert.equal((await get("/")).status, 200, "server yiqildi");
});
