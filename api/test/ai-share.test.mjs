/** [workstream F] share helpers: watermark, share url/button, story caption (pure). */
import { test } from "vitest";
import assert from "node:assert";
import {
  botHandle,
  DEFAULT_BOT_USERNAME,
  referralLink,
  shareButton,
  shareToStoryCaption,
  shareUrl,
  STORY_CAPTION_MAX,
  watermarkLine,
  withWatermark,
} from "../dist/ai/infrastructure/share.js";

const UID = "123e4567-e89b-12d3-a456-426614174000";

test("withWatermark: qisqa qator oxiriga qo'shiladi, ikki marta qo'shilmaydi", () => {
  assert.equal(withWatermark("Javob: x=2"), "Javob: x=2\n\n🤖 @OliyMatematikaTVbot");
  const once = withWatermark("Javob: x=2");
  assert.equal(withWatermark(once), once, "idempotent");
  assert.equal(withWatermark(""), "🤖 @OliyMatematikaTVbot");
  assert.equal(withWatermark("a  \n", "@MyBot"), "a\n\n🤖 @MyBot");
});

test("botHandle: noto'g'ri/bo'sh username -> standart bot (xavfli belgilar URLga o'tmaydi)", () => {
  assert.equal(botHandle(""), DEFAULT_BOT_USERNAME);
  assert.equal(botHandle(undefined), DEFAULT_BOT_USERNAME);
  assert.equal(botHandle("bad name&x=1"), DEFAULT_BOT_USERNAME);
  assert.equal(botHandle("@abc_bot"), "abc_bot");
  assert.equal(
    watermarkLine("x"),
    "🤖 @" + DEFAULT_BOT_USERNAME,
    "3 belgidan qisqa username yaroqsiz",
  );
});

test("shareUrl / shareButton: t.me/share/url, ichki havola kodlangan, ref_<userId>", () => {
  const b = shareButton(UID, "tbot_x");
  assert.equal(b.text, "📤 Ulashish");
  const u = new URL(b.url);
  assert.equal(u.origin + u.pathname, "https://t.me/share/url");
  assert.equal(u.searchParams.get("url"), `https://t.me/tbot_x?start=ref_${UID}`);
  assert.ok(u.searchParams.get("text").length > 5 && u.searchParams.get("text").length < 120);
  assert.equal(referralLink(UID), `https://t.me/${DEFAULT_BOT_USERNAME}?start=ref_${UID}`);
  assert.ok(!b.url.includes("callback_data"));
  assert.ok(shareUrl(UID, "tbot_x", "a&b=c d").includes("text=a%26b%3Dc%20d"), "matn kodlanadi");
});

test("shareToStoryCaption: <= 200 belgi, watermark bilan tugaydi, formula/HTML tozalanadi, widget havolasi ref", () => {
  const long = "## Yechim\n**Shart.** $\\frac{a}{b}$ " + "uzun matn ".repeat(80);
  const c = shareToStoryCaption(long, UID, "tbot_x");
  assert.ok(c.text.length <= STORY_CAPTION_MAX, String(c.text.length));
  assert.ok(c.text.endsWith("🤖 @tbot_x"));
  assert.ok(!/[$*#\\]/.test(c.text));
  assert.ok(c.text.includes("(a)/(b)"));
  assert.equal(c.widgetLink.url, `https://t.me/tbot_x?start=ref_${UID}`);
  assert.equal(shareToStoryCaption("", UID).text, watermarkLine());
});
