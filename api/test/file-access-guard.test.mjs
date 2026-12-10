/**
 * Auth boundary: query parameters are narrowed at runtime. An array (`?u=a&u=b`), a missing value or a
 * non-string token is refused with 401 (no bearer). jwtSecret() is the single JWT secret source.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { FileAccessGuard, queryString } = require("../dist/auth/presentation/file-access.guard.js");
const { jwtSecret } = require("../dist/common/jwt-secret.js");
const { JwtService } = require("@nestjs/jwt");
const { UnauthorizedException } = require("@nestjs/common");

const guard = new FileAccessGuard(new JwtService({ secret: "x".repeat(32) }));
const ctx = (req) => ({ switchToHttp: () => ({ getRequest: () => req }) });
const refusedWith401 = (query) => {
  try {
    guard.canActivate(ctx({ headers: {}, params: { id: "f1" }, query }));
    return false;
  } catch (e) {
    return e instanceof UnauthorizedException;
  }
};

test("file access: an array userId (?u=a&u=b) is refused with 401", () => {
  assert.equal(refusedWith401({ token: "t", u: ["a", "b"] }), true);
});

test("file access: a missing userId or token is refused with 401", () => {
  assert.equal(refusedWith401({ token: "t" }), true);
  assert.equal(refusedWith401({ u: "a" }), true);
  assert.equal(refusedWith401({}), true);
});

test("file access: a non-string token (?token[]=x) is refused with 401", () => {
  assert.equal(refusedWith401({ token: ["t"], u: "a" }), true);
});

test("queryString keeps strings only", () => {
  assert.equal(queryString("a"), "a");
  assert.equal(queryString(["a"]), undefined);
  assert.equal(queryString(undefined), undefined);
});

test("jwtSecret: JWT_SECRET, else the dev fallback", () => {
  assert.equal(jwtSecret({ JWT_SECRET: "abc" }), "abc");
  assert.equal(jwtSecret({}), "dev-insecure-secret-change-me");
});
