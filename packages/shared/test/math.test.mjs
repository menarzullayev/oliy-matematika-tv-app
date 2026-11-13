import { test } from "node:test";
import assert from "node:assert";
import { splitMath } from "../dist/index.js";

test("splitMath: inline/display/oddiy matn aralash", () => {
  assert.deepEqual(splitMath("A \\( x^{2} \\) B \\[ \\dfrac{1}{2} \\] C"), [
    { kind: "text", value: "A " },
    { kind: "math", value: "x^{2}", display: false },
    { kind: "text", value: " B " },
    { kind: "math", value: "\\dfrac{1}{2}", display: true },
    { kind: "text", value: " C" },
  ]);
});

test("splitMath: formulasiz matn, bo'sh va noto'g'ri kirishlar", () => {
  assert.deepEqual(splitMath("oddiy matn"), [{ kind: "text", value: "oddiy matn" }]);
  assert.deepEqual(splitMath(""), []);
  assert.deepEqual(splitMath(undefined), []);
  assert.deepEqual(splitMath(null), []);
  assert.deepEqual(splitMath(5), []);
});

test("splitMath: yopilmagan ajratgich formula hisoblanmaydi (xom matn qoladi); ko'p qatorli formula", () => {
  assert.deepEqual(splitMath("narx \\( x + y"), [{ kind: "text", value: "narx \\( x + y" }]);
  const r = splitMath("\\(a\n+b\\)");
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, "math");
});

test("splitMath: dollar belgisi (narx) formula EMAS", () => {
  assert.deepEqual(splitMath("Narx $5 va $6"), [{ kind: "text", value: "Narx $5 va $6" }]);
});

test("splitMath: manbadagi haqiqiy savol shakli", () => {
  const s = "\\( (0{,}2)^{-2} \\cdot 5^{2} \\) ifodaning qiymati:";
  const r = splitMath(s);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { kind: "math", value: "(0{,}2)^{-2} \\cdot 5^{2}", display: false });
  assert.equal(r[1].value, " ifodaning qiymati:");
});
