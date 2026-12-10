/**
 * A request body that does not fit its schema answers 400 with "path: message" and no value; no admin alert and no
 * internal-error log line (checked on the real server log).
 */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, prerequisitesMissing } from "./_harness.mjs";

test("zod: missing, wrong-type and very long fields answer 400 without the value, and no internal error is logged", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9990, tag: "zod-body" });
  const post = async (path, body) => {
    const res = await fetch(`${api.BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  };
  try {
    const missing = await post("/auth/login", {});
    assert.equal(missing.status, 400);
    assert.equal(
      JSON.parse(missing.text).message,
      "initData: Invalid input: expected string, received undefined",
    );

    const wrongType = await post("/auth/login", { initData: 12345 });
    assert.equal(wrongType.status, 400);
    assert.equal(
      JSON.parse(wrongType.text).message,
      "initData: Invalid input: expected string, received number",
    );
    assert.ok(!wrongType.text.includes("12345"), "the received value is not sent back");

    const long = "Q".repeat(5000);
    const longWrong = await post("/auth/refresh", { refreshToken: ["Q".repeat(5000)] });
    assert.equal(longWrong.status, 400);
    assert.ok(!longWrong.text.includes(long.slice(0, 200)), "a long value is not sent back");
    assert.ok(longWrong.text.length < 500, "the answer stays short");

    const missingRefresh = await post("/auth/refresh", {});
    assert.equal(missingRefresh.status, 400);
    assert.equal(
      JSON.parse(missingRefresh.text).message,
      "refreshToken: Invalid input: expected string, received undefined",
    );

    const log = api.serverLog();
    assert.ok(
      !log.includes('"msg":"unhandled_exception"'),
      "a malformed body is not an internal error",
    );
    assert.ok(!log.includes("Q".repeat(50)), "the value is not logged either");
  } finally {
    await api.stop();
  }
});
