import { test } from "vitest";
import assert from "node:assert";
import {
  heuristicIntent,
  routeMessage,
  validateClassifyResult,
  isIntent,
  INTENTS,
} from "../dist/ai/application/router.js";
import { nonTaskReply, guardReply, langChangedReply } from "../dist/ai/domain/replies.js";

const intent = (t, img = false) => heuristicIntent(t, img).intent;

test("heuristika: solve", () => {
  for (const t of [
    "x^2-5x+6=0",
    "x^2-5x+6=0 ni yeching",
    "5+3",
    "sin x + cos x = 1",
    "Реши: 2x+3=7",
    "ечинг: 3x-9=0",
    "Ali 5 ta olma oldi, 3 tasini berdi, nechta qoldi?",
    "hosila hisoblang f(x)=x^3",
  ])
    assert.equal(intent(t), "solve", t);
  assert.equal(intent("rasm", true), "solve", "rasm doim masala");
});

test("heuristika: explain va create", () => {
  assert.equal(intent("hosila nima, tushuntirib ber"), "explain");
  assert.equal(intent("объясни, что такое интеграл"), "explain");
  assert.equal(intent("shunga o'xshash masala tuzib ber, tenglama bo'yicha"), "create");
  assert.equal(intent("придумай задачу про уравнение"), "create");
});

test("heuristika: chat (salomlashish, rahmat, bot haqida)", () => {
  for (const t of [
    "Salom",
    "assalomu alaykum",
    "Привет!",
    "Салом",
    "rahmat",
    "Спасибо",
    "nima qila olasan?",
    "hi",
  ])
    assert.equal(intent(t), "chat", t);
  assert.equal(heuristicIntent("rahmat").chatKind, "thanks");
  assert.equal(heuristicIntent("Salom").chatKind, "greeting");
  assert.equal(heuristicIntent("nima qila olasan").chatKind, "other");
});

test("heuristika: unclear va off_topic", () => {
  for (const t of [
    "",
    "   ",
    "??",
    "12",
    "yechib ber",
    "buni yechib ber",
    "davom et",
    "ok",
    "?!?!",
  ])
    assert.equal(intent(t), "unclear", JSON.stringify(t));
  for (const t of [
    "bugun ob-havo qanday bo'lar ekan",
    "Расскажи анекдот про кота",
    "kecha futbol o'yinida kim yutdi",
  ])
    assert.equal(intent(t), "off_topic", t);
});

test("heuristika NEGATIV: formulali salomlashuv chat EMAS; shubhali matn masalani yo'qotmaydi", () => {
  assert.equal(intent("salom, x^2=4 ni yech"), "solve");
  assert.equal(intent("rahmat, lekin 2+2=5 emasmi?"), "solve");
  assert.equal(intent("salom", true), "solve");
  assert.notEqual(intent(null), "solve");
  assert.equal(intent(undefined), "unclear");
});

test("validateClassifyResult: yaroqli, alias, va yaroqsiz kirishlar", () => {
  assert.deepEqual(validateClassifyResult({ intent: "Solve", confidence: 0.9, costUsd: 0.0005 }), {
    intent: "solve",
    confidence: 0.9,
    costUsd: 0.0005,
    model: undefined,
  });
  assert.equal(validateClassifyResult({ intent: "greeting" }).intent, "chat");
  assert.equal(validateClassifyResult({ intent: "off-topic" }).intent, "off_topic");
  assert.equal(
    validateClassifyResult({ intent: "solve", confidence: 7 }).confidence,
    undefined,
    "diapazondan tashqari ishonch tashlanadi",
  );
  assert.equal(validateClassifyResult({ intent: "solve", costUsd: -1 }).costUsd, 0);
  assert.equal(
    validateClassifyResult({ intent: "solve", costUsd: 999 }).costUsd,
    1,
    "g'ayritabiiy xarajat chegaralanadi",
  );
  for (const bad of [
    null,
    undefined,
    "solve",
    5,
    {},
    { intent: "hack" },
    { intent: 3 },
    { intent: "__proto__" },
    [],
  ])
    assert.equal(validateClassifyResult(bad), null, JSON.stringify(bad));
  assert.ok(INTENTS.length === 6 && INTENTS.every(isIntent) && !isIntent("greeting"));
});

test("routeMessage: classifier yo'q -> heuristika; model javobi ishlatiladi va xarajat yoziladi", async () => {
  const none = await routeMessage({ text: "Salom", hasImage: false });
  assert.deepEqual([none.intent, none.source, none.costUsd], ["chat", "heuristic", 0]);
  const m = await routeMessage({ text: "hosila nima", hasImage: false }, async () => ({
    intent: "explain",
    confidence: 0.95,
    costUsd: 0.0006,
    model: "haiku",
  }));
  assert.deepEqual([m.intent, m.source, m.costUsd], ["explain", "model", 0.0006]);
});

test("routeMessage NEGATIV: classifier xato/timeout/axlat qaytarsa heuristika; rasm uchun model chaqirilmaydi", async () => {
  let errs = 0;
  const onError = () => errs++;
  const boom = await routeMessage(
    { text: "Salom", hasImage: false },
    async () => {
      throw new Error("haiku down");
    },
    { onError },
  );
  assert.deepEqual([boom.intent, boom.source], ["chat", "heuristic"]);
  const slow = await routeMessage({ text: "Salom", hasImage: false }, () => new Promise(() => {}), {
    timeoutMs: 20,
    onError,
  });
  assert.deepEqual([slow.intent, slow.source], ["chat", "heuristic"]);
  const junk = await routeMessage({ text: "Salom", hasImage: false }, async () => ({
    intent: "rm -rf",
  }));
  assert.equal(junk.source, "heuristic");
  assert.equal(errs, 2);
  let called = 0;
  const img = await routeMessage({ text: "", hasImage: true }, async () => {
    called++;
    return { intent: "chat" };
  });
  assert.deepEqual([img.intent, called], ["solve", 0]);
});

test("routeMessage: past ishonch -> heuristika (xarajat saqlanadi); haqiqiy formula non-task bilan yo'qolmaydi", async () => {
  const low = await routeMessage({ text: "Salom", hasImage: false }, async () => ({
    intent: "off_topic",
    confidence: 0.2,
    costUsd: 0.0005,
  }));
  assert.deepEqual([low.intent, low.source, low.costUsd], ["chat", "heuristic", 0.0005]);
  const lost = await routeMessage({ text: "x^2-5x+6=0", hasImage: false }, async () => ({
    intent: "chat",
    confidence: 0.99,
  }));
  assert.equal(lost.intent, "solve");
});

const EMOJI = /\p{Extended_Pictographic}/gu;
const sentences = (s) => s.split(/[.!?]+\s+|[.!?]+$/u).filter((x) => x.trim()).length;

test("non-task javoblar: qisqa (<=2 gap), <=1 emoji, oxirida rasm/matn yuborish aytiladi, 'sen' shakli", () => {
  const WHAT = {
    uz_latn: /rasm yoki matn|matn(ini)? yoki rasm/,
    uz_cyrl: /расм ёки матн|матн(ини)? ёки расм/,
    ru: /фото или текстом/,
  };
  for (const lang of ["uz_latn", "uz_cyrl", "ru"]) {
    for (const [i, kind] of [
      ["chat", "greeting"],
      ["chat", "thanks"],
      ["chat", "other"],
      ["unclear", "other"],
      ["off_topic", "other"],
    ]) {
      const t = nonTaskReply(i, lang, kind);
      assert.ok(sentences(t) <= 2, `${lang}/${i}/${kind}: ${t}`);
      assert.ok((t.match(EMOJI) ?? []).length <= 1, t);
      assert.match(t, WHAT[lang], t);
      assert.ok(!/[<>&]/.test(t), "HTML belgilari yo'q");
      assert.ok(!/yuboring|юборинг|пришлите/i.test(t), "'siz' shakli emas");
    }
  }
});

test("guard javoblari: 3 tilda, emoji <=1, pauza daqiqasi to'g'ri, til o'zgartirish tasdig'i", () => {
  for (const lang of ["uz_latn", "uz_cyrl", "ru"]) {
    for (const r of ["rate", "busy", "too_big", "paused"]) {
      const t = guardReply(r, lang, { retryAfterSec: 600 });
      assert.ok(t.length > 5 && (t.match(EMOJI) ?? []).length <= 1, t);
    }
    assert.match(langChangedReply(lang), /✅/);
  }
  assert.match(guardReply("paused", "uz_latn", { retryAfterSec: 600 }), /10 daqiqa/);
  assert.match(guardReply("too_big", "uz_latn"), /10 MB/);
});

test("hujjat so'rovi (referat/taqdimot/diplom) — fan nomidan qat'i nazar create; oddiy suhbat esa emas", () => {
  assert.equal(
    intent("Hosila va uning qo'llanilishi mavzusida 3 betlik referat yozib ber (Word fayl)."),
    "create",
  );
  assert.equal(intent("Fotosintez haqida taqdimot tuzib ber"), "create");
  assert.equal(intent("Сделай презентацию про Великую Отечественную войну"), "create");
  assert.notEqual(intent("Referat nima?"), "create", "savol create emas");
});
