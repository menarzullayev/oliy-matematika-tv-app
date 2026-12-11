/**
 * Bot Sentry (0008.11e): a real init with a fake transport. One handler failure gives one envelope with the error
 * type and its frames; no token, no message text, no update text reaches the envelope.
 */
import { afterAll, test } from "vitest";
import assert from "node:assert";
import { getClient } from "@sentry/node";
import { initSentry, reportHandlerError } from "../src/sentry.ts";
import { logBotError } from "../src/error-log.ts";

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

// Built at run time, so the source holds no real-looking secret.
const TOKEN = ["123456789", "AAbbCCddEEffGGhhIIjjKKllMMnnOOppQQ"].join(":");
const UPDATE_TEXT = ["my", "phone", "is", "+99890", "1234567"].join(" ");
const flush = () => getClient()?.flush(2000);

function failingHandler() {
  throw new Error(`getMe failed at https://api.telegram.org/bot${TOKEN}/getMe for ${UPDATE_TEXT}`);
}

async function runHandlerError() {
  const before = envelopes.length;
  const ctx = {
    update: { update_id: 77, message: { text: UPDATE_TEXT } },
    from: { id: 555 },
    chat: { id: 666 },
  };
  let error;
  try {
    failingHandler();
  } catch (e) {
    error = e;
  }
  logBotError({ error, ctx }, reportHandlerError);
  await flush();
  return envelopes.slice(before);
}

test("one handler failure gives one envelope with the error type and the frame", async () => {
  const sent = await runHandlerError();
  assert.strictEqual(sent.length, 1, "exactly one event");
  const wire = JSON.stringify(sent);
  assert.match(wire, /"type":"Error"/);
  assert.match(wire, /"function":"failingHandler"/);
});

test("no token, no message text, no update text in the envelope; ids are tags", async () => {
  const sent = await runHandlerError();
  const wire = JSON.stringify(sent);
  assert.ok(!wire.includes(TOKEN), "token");
  assert.ok(!wire.includes("api.telegram.org"), "url");
  assert.ok(!wire.includes("getMe failed"), "message text");
  assert.ok(!wire.includes(UPDATE_TEXT), "update text");
  assert.ok(!wire.includes("+99890"), "phone");
  assert.match(wire, /"update_id":"77"/);
  assert.match(wire, /"update_kind":"message"/);
});

test("no SENTRY_DSN: Sentry does not start", () => {
  assert.strictEqual(initSentry({}, transport), false);
});

afterAll(() => {
  envelopes.length = 0;
});
