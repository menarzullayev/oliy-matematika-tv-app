/**
 * Ops server (0008.22): /health, /ready and /metrics on 127.0.0.1 only. Negative cases: a failing readiness
 * never reports ready, POST is refused, unknown paths are 404, metrics carry no user or chat labels.
 */
import { test } from "vitest";
import assert from "node:assert";
import { startOpsServer } from "../src/shared/infrastructure/ops/ops-server.ts";

async function start(ready) {
  const server = await startOpsServer({ port: 0, ready, version: "test" });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, close: () => new Promise((r) => server.close(r)) };
}

test("ops server binds 127.0.0.1 only", async () => {
  const { server, close } = await start(async () => true);
  try {
    assert.equal(server.address().address, "127.0.0.1");
  } finally {
    await close();
  }
});

test("/health is 200; /ready follows readiness; /ready is 503 when readiness fails", async () => {
  let ok = false;
  const { base, close } = await start(async () => ok);
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/ready`)).status, 503);
    ok = true;
    assert.equal((await fetch(`${base}/ready`)).status, 200);
  } finally {
    await close();
  }
});

test("a readiness check that throws reports not ready, not a crash", async () => {
  const { base, close } = await start(async () => {
    throw new Error("db down");
  });
  try {
    assert.equal((await fetch(`${base}/ready`)).status, 503);
  } finally {
    await close();
  }
});

test("POST and unknown paths are refused", async () => {
  const { base, close } = await start(async () => true);
  try {
    assert.equal((await fetch(`${base}/ready`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  } finally {
    await close();
  }
});

test("/metrics exposes readiness and no user or chat labels", async () => {
  const { base, close } = await start(async () => true);
  try {
    const body = await (await fetch(`${base}/metrics`)).text();
    assert.match(body, /^oliy_ready 1$/m);
    assert.doesNotMatch(body, /user_id|chat_id/);
  } finally {
    await close();
  }
});
