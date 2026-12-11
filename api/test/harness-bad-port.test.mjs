/**
 * Fetch bad ports (the e2e harness). Node's fetch refuses these ports before connecting ("bad port"), so a server
 * on one of them can never answer /health. The first case re-checks the list against the running Node; the second
 * shows that a preferred port of 10080 gives another port that fetch accepts.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createServer } from "node:http";
import { FETCH_BAD_PORTS, freePort } from "./_harness.mjs";

test("every port on the list is refused by fetch as a bad port; 10080 is one of them", async () => {
  assert.ok(FETCH_BAD_PORTS.has(10080));
  for (const p of FETCH_BAD_PORTS) {
    const err = await fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(2_000) }).then(
      () => null,
      (e) => e,
    );
    assert.ok(err, `port ${p} must not be fetchable`);
    assert.strictEqual(err.cause?.message ?? err.message, "bad port", `port ${p}`);
  }
});

test("a preferred port of 10080 gives another port, and fetch reaches a server on it", async () => {
  const port = await freePort(10080);
  assert.notStrictEqual(port, 10080);
  assert.ok(!FETCH_BAD_PORTS.has(port));
  const srv = createServer((_req, res) => res.end("ok"));
  await new Promise((r) => srv.listen(port, "127.0.0.1", r));
  try {
    const body = await (await fetch(`http://127.0.0.1:${port}/health`)).text();
    assert.strictEqual(body, "ok");
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
