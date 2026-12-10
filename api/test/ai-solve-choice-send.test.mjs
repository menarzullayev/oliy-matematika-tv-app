/** Characterization of AiSolveService.sendChoice (the "which problem?" message), before its send moves behind a port. No DB, Telegram stubbed. */
import { test } from "vitest";
import assert from "node:assert";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";

const JOB = "11111111-2222-4333-8444-555555555555";
const make = () => {
  const calls = [];
  const svc = new AiSolveService({}, { bonus: null });
  svc.tgCall = async (method, body) => {
    calls.push({ method, body });
    return { ok: true, result: { message_id: 1 } };
  };
  return { svc, calls };
};

test("sendChoice: one message with a button per problem, then all and cancel; reply to the photo", async () => {
  const { svc, calls } = make();
  await svc.sendChoice(
    9400,
    JOB,
    [
      { n: "1", title: "a" },
      { n: "3", title: "b" },
    ],
    7,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "sendMessage");
  const b = calls[0].body;
  assert.equal(b.chat_id, 9400);
  assert.equal(b.text, "🖼 Rasmda <b>2</b> ta masala topdim. Qaysi birini yechay?");
  assert.equal(b.parse_mode, "HTML");
  assert.deepEqual(b.reply_markup.inline_keyboard, [
    [{ text: "1 — a", callback_data: `ai:${JOB}:0` }],
    [{ text: "3 — b", callback_data: `ai:${JOB}:1` }],
    [
      { text: "✅ Hammasini yechish", callback_data: `ai:${JOB}:all` },
      { text: "❌ Bekor", callback_data: `ai:${JOB}:cancel` },
    ],
  ]);
  assert.deepEqual(b.reply_parameters, { message_id: 7, allow_sending_without_reply: true });
});

test("sendChoice: no reply parameters when there is no message to reply to", async () => {
  const { svc, calls } = make();
  await svc.sendChoice(9400, JOB, [{ n: "1", title: "a" }], undefined);
  assert.equal("reply_parameters" in calls[0].body, false);
});

test("sendChoice: a button label is cut to 56 characters", async () => {
  const { svc, calls } = make();
  await svc.sendChoice(
    9400,
    JOB,
    [
      { n: "12", title: "x".repeat(100) },
      { n: "2", title: "y" },
    ],
    1,
  );
  const label = calls[0].body.reply_markup.inline_keyboard[0][0];
  assert.equal(label.text.length, 56);
  assert.equal(label.callback_data, `ai:${JOB}:0`);
});
