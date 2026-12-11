/**
 * Guard: the e2e harness must never talk to a server it did not start. A foreign process holds the port the
 * harness prefers (here on 0.0.0.0, where another test or tool could be listening); the harness must pick
 * another port, reach only its own child, and never send that foreign server a request.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createServer } from "node:http";
import { prerequisitesMissing, startApi } from "./_harness.mjs";

async function freeOsPort() {
  return await new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
}

test("startApi never talks to a foreign server holding the preferred port", async () => {
  prerequisitesMissing();
  const taken = await freeOsPort();
  let foreignHits = 0;
  // A foreign server on the preferred port, answering /health like the real API would.
  const foreign = createServer((req, res) => {
    foreignHits++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", service: "foreign" }));
  });
  await new Promise((r, j) => {
    foreign.once("error", j);
    foreign.listen(taken, "0.0.0.0", r);
  });
  // portBase chosen so the harness's preferred port (portBase + pid % 900) is exactly `taken`.
  const portBase = taken - (process.pid % 900);
  assert.ok(portBase > 0, "preferred port must be a valid base");

  let api;
  try {
    api = await startApi({ portBase, tag: "guard" });
    const port = Number(new URL(api.BASE).port);
    assert.notStrictEqual(port, taken, "harness must not reuse the foreign server's port");
    assert.ok(
      api
        .serverLog()
        .split("\n")
        .some((l) => {
          try {
            const j = JSON.parse(l);
            return j.msg === "api_started" && j.port === port;
          } catch {
            return false;
          }
        }),
      "the answering server must be the child that logged api_started on this port",
    );
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await health.json();
    assert.strictEqual(
      body.data.service,
      "oliymat-api",
      "/health must come from the harness child",
    );
    assert.strictEqual(foreignHits, 0, "the foreign server must receive no requests");
  } finally {
    if (api) await api.stop();
    await new Promise((r) => foreign.close(r));
  }
});
