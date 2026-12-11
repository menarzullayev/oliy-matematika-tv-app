/**
 * Healthchecks heartbeat (0008.11c). Sends nothing without HC_PING_KEY; otherwise /start first, then a plain
 * ping when ready and /fail when not. A failing ping never throws into the process.
 */
import { test } from "vitest";
import assert from "node:assert";
import { startHealthchecks } from "../src/shared/infrastructure/healthchecks/healthchecks.ts";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("no key: nothing is sent", async () => {
  const calls = [];
  const stop = startHealthchecks({
    key: undefined,
    slug: "oliy-api",
    ready: async () => true,
    intervalMs: 5,
    fetchFn: async (url) => calls.push(url),
  });
  await sleep(20);
  assert.equal(stop, undefined);
  assert.deepEqual(calls, []);
});

test("with key: /start first, then plain ping when ready and /fail when not", async () => {
  const calls = [];
  let ready = true;
  const stop = startHealthchecks({
    key: "K",
    slug: "oliy-api",
    ready: async () => ready,
    intervalMs: 5,
    fetchFn: async (url) => calls.push(url),
  });
  await sleep(15);
  ready = false;
  await sleep(15);
  stop();
  assert.equal(calls[0], "https://hc-ping.com/K/oliy-api/start?create=1");
  assert.ok(calls.includes("https://hc-ping.com/K/oliy-api?create=1"));
  assert.ok(calls.includes("https://hc-ping.com/K/oliy-api/fail?create=1"));
});

test("a failing ping does not throw into the process", async () => {
  const stop = startHealthchecks({
    key: "K",
    slug: "oliy-api",
    ready: async () => true,
    intervalMs: 5,
    fetchFn: async () => {
      throw new TypeError("network");
    },
  });
  await sleep(15);
  stop();
});
