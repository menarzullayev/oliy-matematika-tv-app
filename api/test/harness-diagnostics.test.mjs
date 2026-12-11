/**
 * Readiness diagnostics (test harness): a failing start names who listens on the port and whether the child
 * is that listener. A foreign listener on the port must show up as a listener that is not the child.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createServer } from "node:net";
import { portOwners, readinessDiagnostics } from "./_harness.mjs";

test("diagnostics name a foreign listener and say the child is not it", async () => {
  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    const owners = portOwners(port);
    const diag = await readinessDiagnostics(port, 999_999);
    assert.match(diag, new RegExp(`tcp connect to 127.0.0.1:${port} ok`));
    assert.match(diag, /child pid 999999 is NOT a listener/);
    // This test process listens here, so it shows up as an owner (netstat or ss found it).
    assert.ok(
      owners.some((o) => o.pid === process.pid),
      `this process (${process.pid}) is listed: ${JSON.stringify(owners)}`,
    );
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("diagnostics with no listener: tcp connect failed, none found", async () => {
  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r));
  const diag = await readinessDiagnostics(port, 999_998);
  assert.match(diag, new RegExp(`tcp connect to 127.0.0.1:${port} failed`));
  assert.match(diag, /listeners: none found/);
});
