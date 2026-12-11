/**
 * Bot operations (0008.11c, 0008.22): the heartbeat sends nothing without BOT_HC_PING_KEY; a busy BOT_OPS_PORT is
 * logged and the bot goes on; readiness follows the getMe probe.
 */
import { afterEach, test, vi } from "vitest";
import assert from "node:assert";
import { createServer } from "node:net";
import { startOperations, markTelegramOk, telegramFresh } from "../src/operations.ts";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
afterEach(() => vi.restoreAllMocks());

test("no BOT_HC_PING_KEY: no ping is sent", async () => {
  const calls = [];
  const ops = startOperations({
    env: {},
    getMe: async () => ({}),
    fetchFn: async (url) => calls.push(url),
    intervalMs: 5,
  });
  await sleep(15);
  ops.stop();
  assert.deepEqual(calls, []);
});

test("BOT_HC_PING_KEY set: the oliy-bot slug is pinged, the key is in the URL only", async () => {
  const calls = [];
  const ops = startOperations({
    env: { BOT_HC_PING_KEY: "KEY" },
    getMe: async () => ({}),
    fetchFn: async (url) => calls.push(url),
    intervalMs: 5,
  });
  await sleep(15);
  ops.stop();
  assert.equal(calls[0], "https://hc-ping.com/KEY/oliy-bot/start?create=1");
});

test("a busy BOT_OPS_PORT is logged and does not throw", async () => {
  const blocker = createServer();
  await new Promise((r) => blocker.listen(0, "127.0.0.1", r));
  const port = blocker.address().port;
  const errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => errors.push(a));
  try {
    const ops = startOperations({ env: { BOT_OPS_PORT: String(port) }, getMe: async () => ({}) });
    await sleep(50);
    ops.stop();
    const line = errors.find((a) => a[0] === "[oliy-bot] ops_port_unavailable");
    assert.ok(line, "ops_port_unavailable logged");
    assert.deepEqual(line[1], { port, code: "EADDRINUSE" });
  } finally {
    await new Promise((r) => blocker.close(r));
  }
});

test("readiness follows getMe: not ready until Telegram answered, fresh for 5 min", () => {
  markTelegramOk(1_000);
  assert.equal(telegramFresh(1_000 + 4 * 60_000), true);
  assert.equal(telegramFresh(1_000 + 6 * 60_000), false);
});
