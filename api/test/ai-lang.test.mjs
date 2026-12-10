import { test } from "vitest";
import assert from "node:assert";
import { detectReplyLang, resolveReplyLang, isReplyLang } from "../dist/ai/domain/lang.js";

test("detectReplyLang: uz-Latin / uz-Cyrillic / ru", () => {
  assert.equal(detectReplyLang("Salom"), "uz_latn");
  assert.equal(detectReplyLang("x^2-5x+6=0 ni yeching"), "uz_latn");
  assert.equal(detectReplyLang("Привет, реши уравнение x+1=2"), "ru");
  assert.equal(detectReplyLang("Спасибо большое"), "ru");
  assert.equal(detectReplyLang("Салом, ечинг"), "uz_cyrl");
  assert.equal(detectReplyLang("Ассалому алайкум"), "uz_cyrl");
  assert.equal(detectReplyLang("Қандай ечилади?"), "uz_cyrl");
  assert.equal(detectReplyLang("Ўзбекча"), "uz_cyrl");
});

test("detectReplyLang: dalil yo'q -> null (formula, raqam, emoji, bo'sh, teng)", () => {
  for (const t of [
    "",
    "   ",
    "12345",
    "x^2=4",
    "sin(x)+cos(x)=1",
    "lim x->0 sin x / x",
    "∫ x dx",
    "👍",
    "?!",
    "ab аб",
  ]) {
    assert.equal(detectReplyLang(t), null, JSON.stringify(t));
  }
});

test("detectReplyLang: noto'g'ri tur / juda uzun matn xavfsiz", () => {
  for (const t of [null, undefined, 42, {}, []]) assert.equal(detectReplyLang(t), null);
  assert.equal(detectReplyLang("а".repeat(100000) + " ы"), "ru");
});

test("detectReplyLang: rus harfi 'ы' o'zbek kirillida uchramaydi; 'ў' rus emas", () => {
  assert.equal(detectReplyLang("мы решили"), "ru");
  assert.equal(detectReplyLang("ўқитувчи"), "uz_cyrl");
});

test("resolveReplyLang: saqlangan qiymat ustun, yaroqsiz qiymat e'tiborsiz, tg ru ishorasi", () => {
  assert.equal(resolveReplyLang("ru", "uz"), "ru");
  assert.equal(resolveReplyLang(null, "ru"), "ru");
  assert.equal(resolveReplyLang(undefined, "ru-RU"), "ru");
  assert.equal(resolveReplyLang(null, "uz"), "uz_latn");
  assert.equal(resolveReplyLang("klingon", null), "uz_latn");
  assert.equal(resolveReplyLang("", "en"), "uz_latn");
  assert.ok(isReplyLang("uz_cyrl") && !isReplyLang("en") && !isReplyLang(null));
});
