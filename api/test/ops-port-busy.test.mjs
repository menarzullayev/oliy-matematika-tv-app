/**
 * A busy OPS_PORT must not stop the API (rule 15): the API keeps answering on its public port and logs
 * `ops_port_unavailable` with the port and the error code, nothing else.
 */
import { createServer } from "node:net";
import { test } from "vitest";
import assert from "node:assert";
import { prerequisitesMissing, startApi, sleep } from "./_harness.mjs";

test("busy OPS_PORT: the API still answers and logs ops_port_unavailable", async () => {
  prerequisitesMissing();
  const blocker = createServer();
  await new Promise((r, j) => {
    blocker.once("error", j);
    blocker.listen(0, "127.0.0.1", r);
  });
  const busy = blocker.address().port;
  const prev = process.env.OPS_PORT;
  process.env.OPS_PORT = String(busy);
  let api;
  try {
    api = await startApi({ tag: "opsbusy" });
    const res = await fetch(`${api.BASE.replace("/api/v1", "")}/health`);
    assert.strictEqual(res.status, 200);
    await sleep(50);
    const line = api
      .serverLog()
      .split("\n")
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .find((j) => j?.msg === "ops_port_unavailable");
    assert.ok(line, "ops_port_unavailable logged");
    assert.strictEqual(line.port, busy);
    assert.strictEqual(line.code, "EADDRINUSE");
    assert.strictEqual(Object.keys(line).sort().join(","), "code,level,msg,port,ts");
  } finally {
    if (prev === undefined) delete process.env.OPS_PORT;
    else process.env.OPS_PORT = prev;
    if (api) await api.stop();
    await new Promise((r) => blocker.close(r));
  }
});
