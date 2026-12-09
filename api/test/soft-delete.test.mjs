import { test } from "node:test";
import assert from "node:assert";
import { applySoftDeleteWhere, SOFT_DELETE_MODELS } from "../dist/prisma/soft-delete.js";

// ─────────────── applySoftDeleteWhere ───────────────
test("applySoftDeleteWhere: bo'sh args → isDeleted:false qo'shiladi", () => {
  const out = applySoftDeleteWhere(undefined);
  assert.deepEqual(out, { where: { isDeleted: false } });
});

test("applySoftDeleteWhere: mavjud where saqlanadi + isDeleted:false qo'shiladi", () => {
  const out = applySoftDeleteWhere({ where: { id: "abc" } });
  assert.deepEqual(out, { where: { id: "abc", isDeleted: false } });
});

test("applySoftDeleteWhere: chaqiruvchi isDeleted bersa OVERRIDE qilinmaydi (restore/trash)", () => {
  const out = applySoftDeleteWhere({ where: { isDeleted: true } });
  assert.deepEqual(out, { where: { isDeleted: true } });
});

test("applySoftDeleteWhere: chaqiruvchi isDeleted:false bersa dublikat yaratilmaydi", () => {
  const out = applySoftDeleteWhere({ where: { isDeleted: false, id: "x" } });
  assert.deepEqual(out, { where: { isDeleted: false, id: "x" } });
});

test("applySoftDeleteWhere: OR bo'lsa avtomatik filtr qo'shilmaydi (murakkab so'rov chaqiruvchida)", () => {
  const w = { OR: [{ isDeleted: false }, { isDeleted: null }] };
  const out = applySoftDeleteWhere({ where: w });
  assert.deepEqual(out.where, w);
});

test("applySoftDeleteWhere: kirish argumentini mutatsiya qilmaydi", () => {
  const args = { where: { id: "a" } };
  applySoftDeleteWhere(args);
  assert.deepEqual(args, { where: { id: "a" } }); // o'zgarmagan
});

// ─────────────── SOFT_DELETE_MODELS ───────────────
test("SOFT_DELETE_MODELS: kontent modellari mavjud, log/attempt modellari yo'q", () => {
  for (const m of [
    "Test",
    "Question",
    "Option",
    "Simulator",
    "Course",
    "Lesson",
    "MaterialFile",
    "LiveTest",
    "Certificate",
  ]) {
    assert.ok(SOFT_DELETE_MODELS.has(m), `${m} kontent modeli bo'lishi kerak`);
  }
  for (const m of ["Attempt", "AnswerLog", "Duel", "LiveSession", "SimulatorAttempt", "User"]) {
    assert.ok(!SOFT_DELETE_MODELS.has(m), `${m} soft-delete modeli EMAS`);
  }
});
