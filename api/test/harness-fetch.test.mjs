/** The e2e harness fetch guard: a request that never gets an answer fails with a named error, quickly, instead of hanging. */
import { test } from "vitest";
import assert from "node:assert";
import { createServer } from "node:net";
import { apiFetch } from "./_harness.mjs";

test("apiFetch: a server that accepts and never answers -> named timeout error, not a hang", async () => {
  const srv = createServer((sock) => {
    // accept and keep silent: the request is never answered
    sock.on("error", () => {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const started = Date.now();
  try {
    await assert.rejects(
      () => apiFetch("probe", `http://127.0.0.1:${port}/api/v1/x/y`, { method: "POST" }, 300),
      (e) => {
        assert.match(e.message, /^probe POST \/api\/v1\/x\/y: no response in 300 ms$/);
        return true;
      },
    );
    assert.ok(Date.now() - started < 5_000, "failed at the deadline, not at the test timeout");
  } finally {
    srv.close();
  }
});

test("apiFetch: a closed port -> the error names the label, method and path", async () => {
  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r));
  await assert.rejects(
    () =>
      apiFetch("login", `http://127.0.0.1:${port}/api/v1/auth/login`, { method: "POST" }, 2_000),
    (e) => {
      assert.match(e.message, /^login POST \/api\/v1\/auth\/login: /);
      return true;
    },
  );
});
