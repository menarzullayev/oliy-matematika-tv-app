/** [workstream U] colored buttons, brand emoji, Pro upsell keyboard, style-rejected retry (pure, no network). */
import { test } from "vitest";
import assert from "node:assert";
import {
  btn,
  brandEmojiId,
  mainBtn,
  callWithStyleFallback,
  proUpsellKeyboard,
  quotaDeniedKeyboard,
  PRO_OPEN_DATA,
} from "../dist/ai/infrastructure/ui.js";
import { markupHasStyle, stripButtonStyle } from "@malakapro/bot-core";

test("btn: style only from the Bot API 9.4 set; garbage style/emoji dropped", () => {
  assert.deepEqual(btn("A", "a"), { text: "A", callback_data: "a" });
  assert.equal(btn("A", "a", "success").style, "success");
  assert.equal(btn("A", "a", "danger").style, "danger");
  assert.equal(btn("A", "a", "primary").style, "primary");
  assert.equal(
    "style" in btn("A", "a", "rainbow"),
    false,
    "unknown style never sent (Telegram would reject the message)",
  );
  assert.equal("icon_custom_emoji_id" in btn("A", "a", "success", "not-a-number"), false);
  assert.equal(
    btn("A", "a", "success", "5368324170671202286").icon_custom_emoji_id,
    "5368324170671202286",
  );
});

test("brand custom emoji: env digits -> icon on the main button; empty/garbage -> plain button", () => {
  assert.equal(
    brandEmojiId({ BRAND_CUSTOM_EMOJI_ID: " 5368324170671202286 " }),
    "5368324170671202286",
  );
  assert.equal(brandEmojiId({}), undefined);
  assert.equal(brandEmojiId({ BRAND_CUSTOM_EMOJI_ID: "abc<script>" }), undefined);
  const withIcon = mainBtn("Go", "x", { BRAND_CUSTOM_EMOJI_ID: "5368324170671202286" });
  assert.equal(withIcon.style, "success");
  assert.equal(withIcon.icon_custom_emoji_id, "5368324170671202286");
  assert.equal("icon_custom_emoji_id" in mainBtn("Go", "x", {}), false);
});

test("stripButtonStyle / markupHasStyle", () => {
  const m = {
    inline_keyboard: [
      [btn("A", "a", "success", "5368324170671202286"), { text: "B", callback_data: "b" }],
    ],
  };
  assert.equal(markupHasStyle(m), true);
  const s = stripButtonStyle(m);
  assert.equal(markupHasStyle(s), false);
  assert.deepEqual(s.inline_keyboard[0][0], { text: "A", callback_data: "a" });
  assert.equal(markupHasStyle(m), true, "the original is not mutated");
  assert.equal(markupHasStyle({ inline_keyboard: [[{ text: "B", callback_data: "b" }]] }), false);
  assert.equal(markupHasStyle(undefined), false);
});

const styled = {
  chat_id: 1,
  text: "x",
  reply_markup: { inline_keyboard: [[btn("A", "a", "success")]] },
};

test("fallback: Telegram rejects colored buttons -> retried ONCE without style", async () => {
  const calls = [];
  const r = await callWithStyleFallback(
    async (m, b) => {
      calls.push(b);
      return calls.length === 1
        ? { ok: false, description: "Bad Request: BUTTON_STYLE_INVALID" }
        : { ok: true };
    },
    "sendMessage",
    styled,
  );
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(markupHasStyle(calls[0].reply_markup), true);
  assert.equal(markupHasStyle(calls[1].reply_markup), false);
  assert.equal(calls[1].text, "x");
});

test("fallback: still failing after the retry -> exactly 2 calls (no loop)", async () => {
  let n = 0;
  const r = await callWithStyleFallback(
    async () => (n++, { ok: false, description: "Bad Request: nope" }),
    "sendMessage",
    styled,
  );
  assert.equal(r.ok, false);
  assert.equal(n, 2);
});

test("fallback: permanent delivery errors are NOT retried; unstyled markup is never retried", async () => {
  let n = 0;
  await callWithStyleFallback(
    async () => (n++, { ok: false, description: "Forbidden: bot was blocked by the user" }),
    "sendMessage",
    styled,
  );
  assert.equal(n, 1);
  n = 0;
  await callWithStyleFallback(
    async () => (n++, { ok: false, description: "Bad Request: x" }),
    "sendMessage",
    {
      chat_id: 1,
      text: "x",
      reply_markup: { inline_keyboard: [[{ text: "A", callback_data: "a" }]] },
    },
  );
  assert.equal(n, 1);
  n = 0;
  await callWithStyleFallback(async () => (n++, { ok: true }), "sendMessage", styled);
  assert.equal(n, 1, "success: one call");
});

test("fallback: a thrown network error with colored buttons is retried once without style; unstyled rethrows", async () => {
  let n = 0;
  const r = await callWithStyleFallback(
    async () => {
      if (++n === 1) throw new Error("socket hang up");
      return { ok: true };
    },
    "sendMessage",
    styled,
  );
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  await assert.rejects(
    callWithStyleFallback(
      async () => {
        throw new Error("boom");
      },
      "sendMessage",
      { chat_id: 1 },
    ),
    /boom/,
  );
});

test("Pro upsell: ACTIVE button (no `disabled`), callback pro:open, localized; only the DAILY limit shows it", () => {
  const k = proUpsellKeyboard("uz_latn");
  const b = k.inline_keyboard[0][0];
  assert.equal(b.callback_data, "pro:open");
  assert.equal(PRO_OPEN_DATA, "pro:open");
  assert.match(b.text, /Pro'ga o'tish/);
  assert.equal("disabled" in b, false, "the button must be active");
  assert.match(proUpsellKeyboard("ru").inline_keyboard[0][0].text, /Pro/);
  assert.ok(quotaDeniedKeyboard("daily_limit", "solve", "uz_latn"));
  assert.equal(
    quotaDeniedKeyboard("budget", "solve", "uz_latn"),
    undefined,
    "service-wide stop: no upsell",
  );
  assert.equal(quotaDeniedKeyboard("disabled", "solve", "uz_latn"), undefined);
});
