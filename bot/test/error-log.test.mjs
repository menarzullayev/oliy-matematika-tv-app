/**
 * bot.catch line (line 13): one error line with update_id, user_id, chat_id and the update kind. The message text
 * and the error message never appear (they can carry a token or a URL).
 */
import { afterEach, test, vi } from "vitest";
import assert from "node:assert";
import { logBotError, updateKind } from "../src/error-log.ts";

afterEach(() => vi.restoreAllMocks());

test("a failing message update: ids and kind, no text, no error message", () => {
  const lines = [];
  vi.spyOn(console, "error").mockImplementation((...a) => lines.push(a));
  const secretText = "my phone is +998901234567";
  const secretToken = "123456789:AAsecretsecretsecretsecretsecretsecret";
  logBotError({
    error: new Error(`getMe failed for ${secretToken}`),
    ctx: {
      update: { update_id: 42, message: { text: secretText } },
      from: { id: 7 },
      chat: { id: 9 },
    },
  });
  assert.equal(lines.length, 1);
  const [tag, fields] = lines[0];
  assert.equal(tag, "[oliy-bot] handler_error");
  assert.deepEqual(fields, {
    update_id: 42,
    user_id: 7,
    chat_id: 9,
    kind: "message",
    err: "Error",
  });
  const wire = JSON.stringify(lines);
  assert.ok(!wire.includes(secretText));
  assert.ok(!wire.includes(secretToken));
});

test("callback query kind and missing from/chat", () => {
  assert.equal(updateKind({ update_id: 1, callback_query: {} }), "callback_query");
  const lines = [];
  vi.spyOn(console, "error").mockImplementation((...a) => lines.push(a));
  logBotError({ error: "plain", ctx: { update: { update_id: 5 } } });
  assert.deepEqual(lines[0][1], {
    update_id: 5,
    user_id: undefined,
    chat_id: undefined,
    kind: "unknown",
    err: "unknown",
  });
});
