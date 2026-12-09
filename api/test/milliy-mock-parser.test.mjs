import { test } from "node:test";
import assert from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { buildImport, parseQuestions, tableToLines } from "../scripts/milliy-mock-parser.mjs";

const Q = `# Matematika

## A. Y-1 — yopiq test (1–30)

### 1-savol · Sonlar va amallar
\\( (0{,}2)^{-2} \\cdot 5^{2} \\) ifodaning qiymati:
- A) 25
- B) 125
- C) 625
- D) 5

### 2-savol · Algebra
48 va 72 ning EKUB i:
- A) 12
- B) 16
- C) 24
- D) 36

---

## B. Y-2 — moslashtirish

### 3-savol
| Tushuncha | Ifoda |
|-----------|-------|
| 1) Kombinatsiya | a) X |
| 2) Permutatsiya | b) Y |

- A) 1-a, 2-b
- B) 1-b, 2-a
- C) 1-a, 2-a
- D) 1-b, 2-b

---

## C. O — ochiq

### 4-savol · Sonlar
60 va 84 uchun:
- **a)** EKUB
- **b)** EKUK
`;
const S = `# Yechimlar

## A. Y-1 yechimlari

### 1-savol
\\( 0{,}2=\\dfrac{1}{5} \\).
Natija 625.
**Javob: C**

### 2-savol
EKUB 24.
**Javob: C**

### 3-savol
Moslik.
**Javob: A**

## Javoblar varag'i

| # | Javob | # | Javob |
|---|-------|---|-------|
| 1 | C | 2 | C |
| 3 | A | 4 | a) 12; b) 420 |
`;

test("parser: Y-1 / Y-2 / O ajratiladi, jadval qatorlarga aylanadi, LaTeX o'zgarmaydi", () => {
  const r = buildImport(Q, S);
  assert.deepEqual(r.problems, []);
  assert.equal(r.questions.length, 3);
  assert.equal(r.unsupported.length, 1);
  assert.equal(r.unsupported[0].n, 4);
  const q1 = r.questions[0];
  assert.equal(q1.kind, "Y1");
  assert.equal(q1.correct, "C");
  assert.equal(q1.options.length, 4);
  assert.ok(q1.text.includes("\\( (0{,}2)^{-2} \\cdot 5^{2} \\)"), "LaTeX buzildi");
  assert.ok(q1.explanation.includes("\\dfrac{1}{5}") && !q1.explanation.includes("Javob:"));
  const q3 = r.questions[2];
  assert.equal(q3.kind, "Y2");
  assert.equal(q3.topic, "Moslashtirish");
  assert.ok(!q3.text.includes("|"), "jadval belgilari qoldi");
  assert.ok(q3.text.includes("1) Kombinatsiya   ·   a) X"));
});

test("validatsiya: yechim != varaq, variant yo'q, harf yo'q — nuqson sifatida qaytadi (jim o'tmaydi)", () => {
  const badS = S.replace("| 1 | C |", "| 1 | B |");
  assert.ok(
    buildImport(Q, badS).problems.some((p) => p.includes("yechimdagi javob (C) != varaq (B)")),
  );
  const noAns = S.replace("**Javob: C**\n\n### 2-savol", "\n\n### 2-savol");
  assert.ok(
    buildImport(Q, noAns).problems.some(
      (p) => p.startsWith("1:") && p.includes("javob harfi yo'q"),
    ),
  );
  const threeOpts = Q.replace("- D) 5\n", "");
  assert.ok(buildImport(threeOpts, S).problems.some((p) => p.includes("variantlar soni 3")));
});

test("tableToLines: sarlavha va ajratuvchi tashlanadi", () => {
  assert.deepEqual(tableToLines(["| A | B |", "|---|---|", "| 1 | x |", "oddiy"]), [
    "1   ·   x",
    "oddiy",
  ]);
});

test("parseQuestions: bo'sh kirish xato bermaydi", () => {
  assert.deepEqual(parseQuestions(""), []);
});

// Haqiqiy manba (mavjud bo'lsa): butun matematika to'plami — kutilgan hajm va 0 nuqson
const SRC = "C:/Users/nsn/milliy-mock/fanlar/01-matematika";
test(
  "HAQIQIY manba: 35 MCQ + 10 ochiq, 0 nuqson (manba mavjud bo'lsa)",
  { skip: !existsSync(SRC + "/savollar.md") },
  () => {
    const r = buildImport(
      readFileSync(SRC + "/savollar.md", "utf-8"),
      readFileSync(SRC + "/yechimlar.md", "utf-8"),
    );
    assert.deepEqual(r.problems, []);
    assert.equal(r.questions.length, 35);
    assert.equal(r.unsupported.length, 10);
    assert.equal(r.questions.filter((q) => q.kind === "Y1").length, 30);
    assert.equal(r.questions.filter((q) => q.kind === "Y2").length, 5);
  },
);
