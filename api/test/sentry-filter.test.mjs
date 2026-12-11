/**
 * Server errors reach Sentry through the global filter (one envelope per 5xx), client errors never do.
 * A real Sentry init with a fake transport; the routes run through the real Nest app and filter.
 */
import { test } from "vitest";
import assert from "node:assert";
import { getClient } from "@sentry/node";
import { captureError, initSentry } from "../src/sentry.ts";
import { startFailingApp } from "./support/failing-app.mjs";

const envelopes = [];
const transport = () => ({
  send: async (envelope) => {
    envelopes.push(envelope);
    return { statusCode: 200 };
  },
  flush: async () => true,
});
assert.strictEqual(
  initSentry(
    { SENTRY_DSN: "https://publickey@o1.ingest.sentry.io/1", NODE_ENV: "test" },
    transport,
  ),
  true,
);

const flush = () => getClient()?.flush(2000);

test("a 500 through the filter: exactly one envelope with the error type and no private values", async () => {
  const app = await startFailingApp({ report: captureError });
  try {
    const before = envelopes.length;
    const res = await fetch(`${app.base}/fixture/fail`, { headers: { Authorization: "Bearer x" } });
    assert.strictEqual(res.status, 500);
    await flush();
    const sent = envelopes.slice(before);
    assert.strictEqual(sent.length, 1, "exactly one event");
    const wire = JSON.stringify(sent);
    assert.match(wire, /"type":"Error"/);
    assert.match(wire, /"function":"FixtureController.fail"/);
    assert.ok(!wire.includes("boom"), "message text is scrubbed");
    assert.ok(!wire.includes("internal detail"), "message text is scrubbed");
  } finally {
    await app.close();
  }
});

test("a 400 through the filter: no envelope", async () => {
  const app = await startFailingApp({ report: captureError });
  try {
    const before = envelopes.length;
    const res = await fetch(`${app.base}/fixture/bad-request`);
    assert.strictEqual(res.status, 400);
    await flush();
    assert.strictEqual(envelopes.length - before, 0);
  } finally {
    await app.close();
  }
});
