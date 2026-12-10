/**
 * The live gateway answers a failed event with the client text, and logs an internal error with its real text:
 * event name, session id, user id and the error. Called on the compiled class with fake sockets and services.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { LiveGateway } = require("../dist/live/presentation/live.gateway.js");
const { BadRequestException } = require("@nestjs/common");

const SECRET_TEXT = "SELECT * FROM live_participants WHERE phone = '+998901234567'";

function fakeSocket(userId) {
  const emitted = [];
  return {
    emitted,
    data: { userId },
    join: async () => undefined,
    emit: (event, payload) => emitted.push({ event, payload }),
  };
}

function captureLogs(fn) {
  const lines = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  for (const level of ["log", "warn", "error"])
    console[level] = (...args) => lines.push(args.map(String).join(" "));
  return fn()
    .finally(() => Object.assign(console, saved))
    .then((value) => ({ value, logs: lines.join("\n") }));
}

test("live gateway: an internal error is logged with event, session and user, and the client gets the generic text", async () => {
  const live = {
    complete: async () => {
      throw new Error(SECRET_TEXT);
    },
  };
  const gw = new LiveGateway({}, live, {});
  const client = fakeSocket("USER-1");
  const { logs } = await captureLogs(() => gw.onComplete(client, { sessionId: "SESSION-9" }));

  const last = client.emitted.at(-1);
  assert.equal(last.event, "live_error");
  assert.equal(last.payload.message, "Internal server error");
  assert.ok(
    !JSON.stringify(client.emitted).includes("live_participants"),
    "the client never gets the internal text",
  );

  assert.ok(logs.includes('"msg":"live_error"'), "the event name is logged");
  assert.ok(logs.includes('"sessionId":"SESSION-9"'), "the session id is logged");
  assert.ok(logs.includes('"userId":"USER-1"'), "the user id is logged");
  assert.ok(logs.includes("live_participants"), "the real text is logged");
});

test("live gateway: an HttpException is answered with its text and not logged as an internal error", async () => {
  const live = {
    complete: async () => {
      throw new BadRequestException("Sessiya tugagan");
    },
  };
  const gw = new LiveGateway({}, live, {});
  const client = fakeSocket("USER-2");
  const { logs } = await captureLogs(() => gw.onComplete(client, { sessionId: "SESSION-10" }));

  assert.equal(client.emitted.at(-1).payload.message, "Sessiya tugagan");
  assert.ok(
    !logs.includes('"msg":"live_error"'),
    "a client error is not logged as an internal error",
  );
});

test("duel gateway: an internal error on duel_answer is logged with the duel id and answered generically", async () => {
  const duel = {
    answer: async () => {
      throw new Error(SECRET_TEXT);
    },
  };
  const gw = new LiveGateway({}, {}, duel);
  const client = fakeSocket("USER-3");
  const { logs } = await captureLogs(() =>
    gw.onDuelAnswer(client, { duelId: "DUEL-7", questionId: "Q1", optionId: "O1" }),
  );

  const last = client.emitted.at(-1);
  assert.equal(last.event, "duel_error");
  assert.equal(last.payload.message, "Internal server error");
  assert.ok(logs.includes('"sessionId":"DUEL-7"'));
  assert.ok(logs.includes("live_participants"));
});
