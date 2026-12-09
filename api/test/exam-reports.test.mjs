import { test } from "vitest";
import assert from "node:assert";
import { canReview, validateReport } from "../dist/exam-reports/domain/moderation.js";
import { cleanText, dedupeKey } from "../dist/shared/domain/text.js";

test("canReview: pending -> approved/rejected; approved -> taken_down; qolgani terminal", () => {
  assert.ok(canReview("pending", "approved"));
  assert.ok(canReview("pending", "rejected"));
  assert.ok(canReview("approved", "taken_down"));
  assert.ok(!canReview("pending", "taken_down"), "ko'rilmagan yozuvni takedown qilib bo'lmaydi");
  assert.ok(!canReview("rejected", "approved"), "rad etilgan qayta tasdiqlanmaydi");
  assert.ok(!canReview("taken_down", "approved"), "qaytarib olingan qayta nashr bo'lmaydi");
  assert.ok(!canReview("approved", "pending"));
  assert.ok(!canReview("x", "approved"));
});

test("cleanText: nol-kenglik, bidi-override va boshqaruv belgilari olib tashlanadi", () => {
  assert.equal(cleanText("a​b‮c\u0000d"), "abcd");
  assert.equal(cleanText("  a   b \n\n\n\n c "), "a b \n\n c");
});

test("dedupeKey: registr/tinish belgisi/bo'shliq farqi bir xil kalit beradi", () => {
  assert.equal(dedupeKey("Tenglamani yeching: x^2=4!"), dedupeKey("tenglamani   yeching x 2 4"));
  assert.notEqual(dedupeKey("x^2=4 ni yeching"), dedupeKey("x^2=9 ni yeching"));
});

test("validateReport: chegaralar va tur tekshiruvi", () => {
  assert.equal(validateReport({ examName: "Milliy", text: "kamida o'n besh belgi matn" }).ok, true);
  for (const bad of [
    { examName: "M", text: "kamida o'n besh belgi matn" },
    { examName: "Milliy", text: "qisqa" },
    { examName: "Milliy", text: "x".repeat(2001) },
    { examName: 5, text: "kamida o'n besh belgi matn" },
    { examName: "Milliy", text: ["a"] },
    {},
  ]) {
    assert.equal(validateReport(bad).ok, false, JSON.stringify(bad).slice(0, 40));
  }
  const bidi = validateReport({ examName: "Milliy", text: "‮" + "a".repeat(5) });
  assert.equal(bidi.ok, false, "tozalangandan keyin qisqa bo'lib qoladi");
});
