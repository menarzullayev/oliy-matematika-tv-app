/**
 * Bot ops server (0008.22): /health, /ready, /metrics on 127.0.0.1 only. A busy port rejects (the caller logs it).
 */
import { test } from "vitest";
import assert from "node:assert";
import { createServer } from "node:net";
import { startOpsServer } from "../src/ops-server.ts";

async function start(ready) {
  const server = await startOpsServer({ port: 0, ready, version: "test" });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, close: () => new Promise((r) => server.close(r)) };
}

test("bot ops server binds 127.0.0.1 only", async () => {
  const { server, close } = await start(() => true);
  try {
    assert.equal(server.address().address, "127.0.0.1");
  } finally {
    await close();
  }
});

test("/ready follows readiness; /health is 200; POST refused", async () => {
  let ok = false;
  const { base, close } = await start(() => ok);
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/ready`)).status, 503);
    ok = true;
    assert.equal((await fetch(`${base}/ready`)).status, 200);
    assert.equal((await fetch(`${base}/ready`, { method: "POST" })).status, 405);
  } finally {
    await close();
  }
});

test("/metrics uses the oliy_bot prefix and no user labels", async () => {
  const { base, close } = await start(() => true);
  try {
    const body = await (await fetch(`${base}/metrics`)).text();
    assert.match(body, /^oliy_bot_ready 1$/m);
    assert.doesNotMatch(body, /user_id|chat_id/);
  } finally {
    await close();
  }
});

test("a busy port rejects instead of crashing the process", async () => {
  const blocker = createServer();
  await new Promise((r) => blocker.listen(0, "127.0.0.1", r));
  const port = blocker.address().port;
  try {
    await assert.rejects(() => startOpsServer({ port, ready: () => true, version: "t" }), {
      code: "EADDRINUSE",
    });
  } finally {
    await new Promise((r) => blocker.close(r));
  }
});
