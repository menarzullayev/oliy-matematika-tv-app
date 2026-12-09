import { test } from "vitest";
import assert from "node:assert";
import { SUPPORTED_LANGS, DEFAULT_LANG, TIERS, ROLES, LoginRequest } from "../dist/index.js";

test("tillar: uz default", () => {
  assert.ok(SUPPORTED_LANGS.includes("uz"));
  assert.equal(DEFAULT_LANG, "uz");
});
test("tariflar va rollar", () => {
  assert.deepEqual(TIERS, ["free", "standart", "pro"]);
  assert.ok(ROLES.includes("superadmin"));
});
test("LoginRequest: valid", () => {
  assert.equal(LoginRequest.parse({ initData: "abc" }).initData, "abc");
});
test("LoginRequest: bo'sh initData rad etiladi", () => {
  assert.throws(() => LoginRequest.parse({ initData: "" }));
});
