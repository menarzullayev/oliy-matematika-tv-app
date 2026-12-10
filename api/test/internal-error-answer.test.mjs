/**
 * The HTTP answer for an internal error carries no internal text; the log keeps it.
 * A real Nest application (compiled dist) with the global AllExceptionsFilter and a probe controller that throws:
 *   - a Prisma-like error with its name, its SQL-ish text and a phone number  -> 500, generic text only
 *   - a plain Error with a secret-looking text                               -> 500, generic text only
 *   - a zod error (the way the request bodies fail)                          -> 400, "path: message"
 *   - BadRequestException with a text, and with a validation array           -> 400, unchanged
 *   - a 404 NotFoundException                                                -> 404, unchanged
 */
import { test } from "vitest";
import assert from "node:assert";
import { createRequire } from "node:module";
import { z } from "zod";

const require = createRequire(import.meta.url);
const { NestFactory } = require("@nestjs/core");
const {
  Controller,
  Get,
  Module,
  BadRequestException,
  NotFoundException,
} = require("@nestjs/common");
const { AllExceptionsFilter } = require("../dist/common/exception.filter.js");

const PHONE = "+998901234567";
const SECRET = "SELECT * FROM users WHERE phone = '+998901234567'";

class PrismaLikeError extends Error {
  constructor(message) {
    super(message);
    this.name = "PrismaClientKnownRequestError";
  }
}

// Probe controller, decorated through the decorator functions (no TypeScript in this test).
class Probe {
  prisma() {
    throw new PrismaLikeError(`Invalid \`prisma.user.findUnique()\` invocation: ${SECRET}`);
  }
  plain() {
    throw new Error(`connect ECONNREFUSED ${SECRET}`);
  }
  zod() {
    z.object({ initData: z.string().min(1) }).parse({});
  }
  bad() {
    throw new BadRequestException("Telefon raqami noto'g'ri");
  }
  validation() {
    throw new BadRequestException(["name must be a string", "age must be a number"]);
  }
  missing() {
    throw new NotFoundException("Topilmadi");
  }
}
for (const key of ["prisma", "plain", "zod", "bad", "validation", "missing"]) {
  const desc = Object.getOwnPropertyDescriptor(Probe.prototype, key);
  require("@nestjs/common").Get(key)(Probe.prototype, key, desc);
}
Controller("probe")(Probe);
function ProbeModule() {
  return undefined;
}
Module({ controllers: [Probe] })(ProbeModule);

function captureOutput(fn) {
  const chunks = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  for (const level of ["log", "warn", "error"]) {
    console[level] = (...args) => chunks.push(args.map(String).join(" "));
  }
  return fn()
    .finally(() => Object.assign(console, saved))
    .then((v) => ({ value: v, output: chunks.join("\n") }));
}

test("internal errors answer with a generic text; the log keeps the real one; client errors are unchanged", async () => {
  const app = await NestFactory.create(ProbeModule, { logger: false });
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.listen(0, "127.0.0.1");
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  try {
    const get = async (path) => {
      const res = await fetch(`${base}/probe/${path}`);
      return { status: res.status, body: await res.json() };
    };

    const prisma = await captureOutput(() => get("prisma"));
    assert.equal(prisma.value.status, 500);
    assert.equal(prisma.value.body.message, "Internal server error");
    const wire = JSON.stringify(prisma.value.body);
    for (const leak of [PHONE, "prisma", "PrismaClientKnownRequestError", "SELECT", "findUnique"]) {
      assert.ok(!wire.includes(leak), `the answer must not contain ${leak}`);
    }
    assert.ok(prisma.output.includes(PHONE), "the log keeps the real text");

    const plain = await get("plain");
    assert.equal(plain.status, 500);
    assert.equal(plain.body.message, "Internal server error");
    assert.ok(!JSON.stringify(plain.body).includes("ECONNREFUSED"));

    // a body that does not fit its schema is a client error: 400, the issue path and message, no value
    const zod = await get("zod");
    assert.equal(zod.status, 400);
    assert.equal(zod.body.message, "initData: Invalid input: expected string, received undefined");

    const bad = await get("bad");
    assert.equal(bad.status, 400);
    assert.equal(bad.body.message, "Telefon raqami noto'g'ri");

    const validation = await get("validation");
    assert.equal(validation.status, 400);
    assert.equal(validation.body.message, "name must be a string, age must be a number");

    const missing = await get("missing");
    assert.equal(missing.status, 404);
    assert.equal(missing.body.message, "Topilmadi");
  } finally {
    await app.close();
  }
});
