import { test } from "node:test";
import assert from "node:assert";
import {
  TELEGRAM_ALLOWED_UPDATES,
  BOT_COMMANDS,
  publishBotCommands,
} from "../dist/telegram-config.js";

test("allowed_updates: kerakli turlar bor, takror yo'q", () => {
  for (const u of [
    "message",
    "my_chat_member",
    "callback_query",
    "guest_message",
    "message_reaction",
    "pre_checkout_query",
    "stopped_message_generation",
    "subscription",
  ]) {
    assert.ok(TELEGRAM_ALLOWED_UPDATES.includes(u), u);
  }
  assert.equal(new Set(TELEGRAM_ALLOWED_UPDATES).size, TELEGRAM_ALLOWED_UPDATES.length);
  assert.throws(() => TELEGRAM_ALLOWED_UPDATES.push("x"), TypeError);
});

test("buyruqlar: har tilda /start /solve /til /help, tavsif 3-256", () => {
  for (const k of ["default", "uz", "ru", "en"]) {
    assert.deepEqual(
      BOT_COMMANDS[k].map((c) => c.command),
      ["start", "solve", "til", "help"],
    );
    for (const c of BOT_COMMANDS[k]) {
      assert.match(c.command, /^[a-z0-9_]{1,32}$/);
      assert.ok(c.description.length >= 3 && c.description.length <= 256);
    }
  }
});

test("publishBotCommands: default + uz/ru/en chaqiriladi; xato bo'lsa ham yutadi", async () => {
  const calls = [];
  const fails = await publishBotCommands({
    setMyCommands: async (l, o) => {
      calls.push(o?.language_code ?? "default");
      if (o?.language_code === "ru") throw new Error("x");
    },
  });
  assert.deepEqual(calls, ["default", "uz", "ru", "en"]);
  assert.equal(fails, 1);
});
