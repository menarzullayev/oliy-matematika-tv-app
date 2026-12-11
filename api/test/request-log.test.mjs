/**
 * The error line of a failing route, through a real Nest app with the real AllExceptionsFilter and the
 * requestId middleware. The line carries request_id and, for a guarded route, user_id. The client answer is
 * uniform for 500s; the log line keeps the message.
 */
import { afterEach, beforeEach, describe, test } from "vitest";
import assert from "node:assert";
import { startFailingApp, USER_ID } from "./support/failing-app.mjs";

let app;
let lines;
const realError = console.error;
const realWarn = console.warn;

beforeEach(async () => {
  lines = [];
  console.error = (line) => lines.push(line);
  console.warn = (line) => lines.push(line);
  app = await startFailingApp();
});

afterEach(async () => {
  console.error = realError;
  console.warn = realWarn;
  await app.close();
});

const parsed = () => lines.map((l) => JSON.parse(l));

describe("failing routes: log line with request_id and user_id", () => {
  test("a 500 on a guarded route: one error line with the request id and the user id", async () => {
    const res = await fetch(`${app.base}/fixture/fail`, {
      headers: { Authorization: "Bearer x", "X-Request-Id": "req-abcdef12" },
    });
    assert.strictEqual(res.status, 500);
    assert.strictEqual(res.headers.get("x-request-id"), "req-abcdef12");
    const errors = parsed().filter((l) => l.level === "error");
    assert.strictEqual(errors.length, 1, "exactly one error line");
    assert.strictEqual(errors[0].msg, "unhandled_exception");
    assert.strictEqual(errors[0].request_id, "req-abcdef12");
    assert.strictEqual(errors[0].user_id, USER_ID);
    assert.strictEqual(errors[0].path, "/fixture/fail");
  });

  test("an invalid incoming X-Request-Id is replaced, and the new id is the one logged", async () => {
    const res = await fetch(`${app.base}/fixture/fail`, {
      headers: { Authorization: "Bearer x", "X-Request-Id": "bad id!" },
    });
    const sent = res.headers.get("x-request-id");
    assert.match(sent, /^[0-9a-f-]{36}$/);
    const line = parsed().find((l) => l.msg === "unhandled_exception");
    assert.strictEqual(line.request_id, sent);
  });

  test("a 400 on an unguarded route: a warn line with the request id and no user id", async () => {
    const res = await fetch(`${app.base}/fixture/bad-request`, {
      headers: { "X-Request-Id": "req-zzzz9999" },
    });
    assert.strictEqual(res.status, 400);
    const warns = parsed().filter((l) => l.msg === "http_exception");
    assert.strictEqual(warns.length, 1);
    assert.strictEqual(warns[0].request_id, "req-zzzz9999");
    assert.strictEqual(warns[0].user_id, undefined);
  });
});
