/**
 * Characterization of the Telegram bodies and fallbacks of AiSolveService.sendDraft, sendRich and sendText,
 * before their message bodies move behind the application layer. No DB; tgCall is replaced by a recorder.
 */
import { test, beforeEach, afterEach } from "vitest";
import assert from "node:assert";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { BF_TEXT } from "../dist/ai/domain/batafsil.js";

let calls, replies, savedToken;
beforeEach(() => {
  savedToken = process.env.BOT_TOKEN;
  process.env.BOT_TOKEN = "test-token";
  calls = [];
  replies = [];
});
afterEach(() => {
  if (savedToken === undefined) delete process.env.BOT_TOKEN;
  else process.env.BOT_TOKEN = savedToken;
});

const make = () => {
  const svc = new AiSolveService({}, { bonus: null });
  svc.tgCall = async (method, body) => {
    calls.push({ method, body });
    return replies.length ? replies.shift() : { ok: true, result: { message_id: 1 } };
  };
  return svc;
};
const REPLY = { reply_parameters: { message_id: 7, allow_sending_without_reply: true } };

test("sendDraft: can_stop is sent first; a rejection drops it for the retry and for every later draft", async () => {
  const svc = make();
  replies.push({ ok: false, description: "Bad Request: unknown parameter can_stop" });
  await svc.sendDraft(1, 2, "hi", true);
  assert.deepEqual(calls, [
    { method: "sendMessageDraft", body: { chat_id: 1, draft_id: 2, text: "hi", can_stop: true } },
    { method: "sendMessageDraft", body: { chat_id: 1, draft_id: 2, text: "hi" } },
  ]);
  calls.length = 0;
  await svc.sendDraft(1, 3, "again", true);
  assert.deepEqual(calls, [
    { method: "sendMessageDraft", body: { chat_id: 1, draft_id: 3, text: "again" } },
  ]);
});

test("sendDraft: an accepted can_stop is not repeated; canStop false sends no can_stop", async () => {
  const svc = make();
  await svc.sendDraft(1, 2, "a", true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.can_stop, true);
  calls.length = 0;
  await svc.sendDraft(1, 2, "b", false);
  assert.deepEqual(calls, [
    { method: "sendMessageDraft", body: { chat_id: 1, draft_id: 2, text: "b" } },
  ]);
});

test("sendDraft: no bot token -> nothing is sent", async () => {
  delete process.env.BOT_TOKEN;
  const svc = make();
  await svc.sendDraft(1, 2, "x", true);
  assert.equal(calls.length, 0);
});

test("sendRich: returns the solution message id; the reply parameters are kept", async () => {
  const svc = make();
  replies.push({ ok: true, result: { message_id: 99 } });
  const id = await svc.sendRich(1, "**2**", 7);
  assert.equal(id, 99);
  assert.deepEqual(calls, [
    {
      method: "sendRichMessage",
      body: { chat_id: 1, rich_message: { markdown: "**2**" }, ...REPLY },
    },
  ]);
});

test("sendRich: rejected with a keyboard -> plain rich retry, then the keyboard on a short follow-up", async () => {
  const svc = make();
  const markup = { inline_keyboard: [[{ text: "x", callback_data: "y" }]] };
  replies.push(
    { ok: false, description: "keyboard not allowed" },
    { ok: true, result: { message_id: 55 } },
  );
  const id = await svc.sendRich(1, "md", 7, markup);
  assert.equal(id, 55);
  assert.deepEqual(calls, [
    {
      method: "sendRichMessage",
      body: { chat_id: 1, rich_message: { markdown: "md" }, ...REPLY, reply_markup: markup },
    },
    { method: "sendRichMessage", body: { chat_id: 1, rich_message: { markdown: "md" }, ...REPLY } },
    { method: "sendMessage", body: { chat_id: 1, text: BF_TEXT.askLine, reply_markup: markup } },
  ]);
});

test("sendRich: rich rejected without a keyboard -> escaped HTML copy (3900 source characters), id from that copy", async () => {
  const svc = make();
  replies.push({ ok: false }, { ok: true, result: { message_id: 77 } });
  const id = await svc.sendRich(1, "a<b & " + "c".repeat(4000), undefined);
  assert.equal(id, 77);
  const fallback = calls[calls.length - 1];
  assert.equal(fallback.method, "sendMessage");
  assert.equal(fallback.body.parse_mode, "HTML");
  assert.equal("reply_parameters" in fallback.body, false);
  assert.ok(fallback.body.text.startsWith("a&lt;b &amp; "));
  assert.equal(fallback.body.text.length, 3900 + 3 + 4); // 3900 source chars; '<' adds 3 when escaped, '// 3900 source chars; '<' becomes 4 chars... see below' adds 4
});

test("sendText: escaped text in an HTML message, reply parameters kept", async () => {
  const svc = make();
  await svc.sendText(1, "x < y & z", 7);
  assert.deepEqual(calls, [
    {
      method: "sendMessage",
      body: { chat_id: 1, text: "x &lt; y &amp; z", parse_mode: "HTML", ...REPLY },
    },
  ]);
});
